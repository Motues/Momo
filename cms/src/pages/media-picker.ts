// media-picker.ts — 编辑器里的「从媒体库导入」选媒体弹窗（默认选图片，可只列视频）
import { api } from '../api'
import type { MediaItem, MediaKind, MediaScope } from '../types'
import { el } from '../dom'
import { toast } from '../ui'
import { createSelect } from '../select'
import type { ImageLayout } from '../editor-markdown'
import {
  createOverlay,
  formatSize,
  mediaThumb,
  mediaRef,
  isImageFile,
} from '../media-shared'
import { t } from '../i18n'

export interface PickedMedia {
  item: MediaItem
  scope: MediaScope
  ref: string
}

interface PickerOptions {
  /** 弹窗挂载点（编辑器 shell 的 root） */
  root: HTMLElement
  /** 当前文章目录，用于过滤「本文图片」并计算引用路径 */
  articleDir: string
  title?: string
  /** 是否允许一次插入多张（默认 true）；封面选图传 false */
  multiple?: boolean
  /** 可选的图片来源（默认两个都有）：配置页选 Logo 时只给 public，因为配置里要写 /xxx */
  scopes?: MediaScope[]
  /** 只列出这些类型的媒体（默认只列图片）：插入视频时传 ['video'] */
  kinds?: MediaKind[]
  onPick: (picked: PickedMedia[], imageLayout?: ImageLayout) => void
}

export function openMediaPicker(opts: PickerOptions) {
  // 允许的来源与初始标签：只有一个来源时连标签栏都不用画
  const scopes: MediaScope[] = opts.scopes && opts.scopes.length ? opts.scopes : ['blog', 'public']
  const kinds: MediaKind[] = opts.kinds && opts.kinds.length ? opts.kinds : ['image']
  const allowedKinds = new Set<MediaKind>(kinds)
  const videoOnly = kinds.length === 1 && kinds[0] === 'video'
  let scope: MediaScope = scopes[0]
  let q = ''
  // 多张图片插入时的排版样式：自动 = 不加 ::: 框，由站点配置决定默认样式
  let imageLayout: ImageLayout = 'auto'
  let loadSeq = 0
  let timer = 0
  let items: MediaItem[] = []

  const allowMultiple = opts.multiple !== false
  // 多选默认开启：编辑器里最常见的是「一次挑几张图」；关掉后恢复点一张即插入并关闭
  let multiMode = allowMultiple
  // 按点选顺序记录：插入正文的顺序就是点选顺序，跨标签页也能混选
  const picked = new Map<string, PickedMedia>()

  const keyOf = (item: MediaItem, itemScope: MediaScope = scope) => `${itemScope}:${item.path}`

  const scopeTabs = (
    [
      { scope: 'blog', label: videoOnly ? t('mediaPicker.tabBlogVideo') : t('mediaPicker.tabBlogImage') },
      { scope: 'public', label: videoOnly ? t('mediaPicker.tabPublicVideo') : t('mediaPicker.tabPublicImage') },
    ] as const
  )
    .filter((tab) => scopes.includes(tab.scope))
    .map((tab) => ({
      scope: tab.scope,
      btn: el('button', {
        class: 'media-tab' + (tab.scope === scope ? ' active' : ''),
        type: 'button',
        'aria-selected': String(tab.scope === scope),
        onclick: () => setScope(tab.scope),
      }, [tab.label]),
    }))

  const search = el('input', {
    class: 'input input-search',
    type: 'search',
    placeholder: videoOnly ? t('mediaPicker.searchVideoPlaceholder') : t('mediaPicker.searchPlaceholder'),
    oninput: (e: Event) => {
      q = (e.target as HTMLInputElement).value
      clearTimeout(timer)
      timer = window.setTimeout(() => void load(), 250)
    },
  })

  const countEl = el('span', { class: 'cms-count' })
  const grid = el('div', { class: 'picker-grid' }, [
    el('div', { class: 'picker-empty' }, [t('common.loading')]),
  ])

  const multiBtn = allowMultiple
    ? el('button', {
        class: 'btn btn-sm' + (multiMode ? ' is-active' : ''),
        id: 'picker-multi',
        type: 'button',
        'aria-pressed': String(multiMode),
        title: t('mediaPicker.multiTooltip'),
        onclick: () => setMultiMode(!multiMode),
      }, [t('mediaPicker.multi')])
    : null

  const allowUpload = !!opts.articleDir && scopes.includes('blog') && kinds.includes('image')
  const uploadBtn = allowUpload
    ? el('button', {
        class: 'btn btn-sm',
        id: 'picker-upload',
        type: 'button',
        title: t('mediaPicker.uploadHint'),
        onclick: () => void pickUpload(),
      }, [t('mediaPicker.uploadToArticle')])
    : null

  function pickUpload() {
    if (!opts.articleDir) return
    const input = el('input', { type: 'file', accept: 'image/*', multiple: true }) as HTMLInputElement
    input.addEventListener('change', () => {
      const files = Array.from(input.files || []).filter(isImageFile)
      if (!files.length) return
      void (async () => {
        if (uploadBtn) {
          uploadBtn.disabled = true
          uploadBtn.textContent = t('mediaPicker.uploading')
        }
        for (const file of files) {
          try {
            const item = await api.mediaUpload(file, 'blog', `${opts.articleDir}/images`, 82)
            const ref = mediaRef(item, 'blog', opts.articleDir)
            if (!items.some((existing) => existing.path === item.path)) items.push(item)
            picked.set(keyOf(item, 'blog'), { item, scope: 'blog', ref })
            toast(t('mediaPicker.uploaded', { name: item.name }))
          } catch (e) {
            toast(`${t('mediaPicker.uploadFailed')}: ${(e as Error).message}`, 'error')
          }
        }
        if (uploadBtn) {
          uploadBtn.disabled = false
          uploadBtn.textContent = t('mediaPicker.uploadToArticle')
        }
        if (scope === 'blog') render()
        else setScope('blog')
        updateSelectionUi()
      })()
    })
    input.click()
  }

  // 多选时的底部操作条：已选数量 / 全选当前 / 清空 / 插入
  const selectedCount = el('span', { class: 'picker-selected-count' })
  const selectCurrentBtn = el('button', {
    class: 'btn btn-sm',
    type: 'button',
    onclick: () => selectCurrent(),
  }, [t('mediaPicker.selectCurrent')])
  const clearBtn = el('button', {
    class: 'btn btn-sm',
    type: 'button',
    onclick: () => clearPicked(),
  }, [t('mediaPicker.clear')])
  const insertBtn = el('button', {
    class: 'btn btn-primary btn-sm',
    id: 'picker-insert',
    type: 'button',
    disabled: true,
    onclick: () => commit(),
  }, [t('mediaPicker.insertSelected')])
  const styleSelect = kinds.includes('image')
    ? createSelect({
        id: 'picker-style',
        class: 'picker-style-select',
        title: t('mediaPicker.insertStyle'),
        value: 'auto',
        options: [
          { value: 'auto', label: t('mediaPicker.styleAuto') },
          { value: 'collage', label: t('mediaPicker.styleCollage') },
          { value: 'stack', label: t('mediaPicker.styleStack') },
        ],
        onChange: (value) => {
          imageLayout = value as ImageLayout
        },
      })
    : null
  styleSelect?.setAttribute('aria-label', t('mediaPicker.insertStyle'))
  const styleControl = styleSelect
    ? el('div', { class: 'picker-style' }, [
        el('span', { class: 'picker-style-label' }, [t('mediaPicker.insertStyle')]),
        styleSelect,
      ])
    : null
  const actions = el('div', { class: 'picker-actions', id: 'picker-actions', hidden: !multiMode }, [
    selectedCount,
    selectCurrentBtn,
    clearBtn,
    el('span', { class: 'batch-sep' }),
    ...(styleControl ? [styleControl] : []),
    insertBtn,
  ])

  const hint = el('div', { class: 'picker-hint' })

  const { overlay, close } = createOverlay('media-picker', () => {
    clearTimeout(timer)
    loadSeq++
  })

  function setScope(next: MediaScope) {
    if (scope === next) return
    scope = next
    for (const tab of scopeTabs) {
      tab.btn.classList.toggle('active', tab.scope === next)
      tab.btn.setAttribute('aria-selected', String(tab.scope === next))
    }
    void load()
  }

  function inCurrentArticle(item: MediaItem) {
    if (item.articleDir === opts.articleDir) return true
    return item.path.startsWith(opts.articleDir + '/')
  }

  // 多选开关：关闭时清空已选，恢复「点一张即插入」的单选模式
  function setMultiMode(on: boolean) {
    if (multiMode === on) return
    multiMode = on
    if (!on) picked.clear()
    render()
    syncMode()
  }

  function syncMode() {
    if (multiBtn) {
      multiBtn.classList.toggle('is-active', multiMode)
      multiBtn.setAttribute('aria-pressed', String(multiMode))
    }
    actions.hidden = !multiMode
    hint.textContent = ''
    if (multiMode) {
      hint.append(
        videoOnly
          ? t('mediaPicker.hintMultiVideo')
          : t('mediaPicker.hintMultiImage'),
      )
    } else {
      if (videoOnly) {
        appendHint(t('mediaPicker.hintVideo'), {
          tag: '<video muted loop playsinline controls>',
          src: '/videos/xxx.mp4',
        })
      } else {
        appendHint(t('mediaPicker.hintImage'), {
          path: './images/xxx.png',
          publicPath: '/xxx.png',
        })
      }
    }
    updateSelectionUi()
  }

  // 提示模板里嵌入代码片段：按 {name} 占位符切分，其余文字原样保留
  function appendHint(template: string, slots: Record<string, string>) {
    for (const part of template.split(/(\{\w+\})/)) {
      const name = part.slice(1, -1)
      if (part.startsWith('{') && name in slots) hint.append(el('code', {}, [slots[name]]))
      else if (part) hint.append(part)
    }
  }

  function syncCard(card: HTMLElement, key: string) {
    const on = picked.has(key)
    card.classList.toggle('is-selected', on)
    card.setAttribute('aria-pressed', String(on))
    card.querySelector('.picker-check')?.classList.toggle('is-on', on)
  }

  function syncAllCards() {
    for (const card of grid.querySelectorAll<HTMLElement>('.picker-item')) {
      const key = card.dataset.key
      if (key) syncCard(card, key)
    }
  }

  function updateSelectionUi() {
    const count = picked.size
    selectedCount.textContent = videoOnly
      ? t('mediaPicker.selectedVideos', { count })
      : t('mediaPicker.selectedImages', { count })
    insertBtn.textContent = count
      ? videoOnly
        ? t('mediaPicker.insertVideos', { count })
        : t('mediaPicker.insertImages', { count })
      : t('mediaPicker.insertSelected')
    insertBtn.disabled = count === 0
    selectCurrentBtn.disabled = items.length === 0
    clearBtn.disabled = count === 0
  }

  function selectCurrent() {
    for (const item of items) {
      const key = keyOf(item)
      if (!picked.has(key)) {
        picked.set(key, { item, scope, ref: mediaRef(item, scope, opts.articleDir) })
      }
    }
    syncAllCards()
    updateSelectionUi()
  }

  function clearPicked() {
    picked.clear()
    syncAllCards()
    updateSelectionUi()
  }

  function commit() {
    if (!picked.size) return
    const list = [...picked.values()]
    opts.onPick(list, imageLayout)
    close()
  }

  function render() {
    grid.textContent = ''
    countEl.textContent = items.length
      ? videoOnly
        ? t('mediaPicker.videosCount', { count: items.length })
        : t('mediaPicker.imagesCount', { count: items.length })
      : ''

    if (!items.length) {
      grid.append(
        el('div', { class: 'picker-empty' }, [
          q
            ? videoOnly
              ? t('mediaPicker.emptySearchVideo')
              : t('mediaPicker.emptySearchImage')
            : scope === 'blog'
              ? videoOnly
                ? t('mediaPicker.emptyBlogVideo', { dir: opts.articleDir })
                : t('mediaPicker.emptyBlogImage', { dir: opts.articleDir })
              : videoOnly
                ? t('mediaPicker.emptyPublicVideo')
                : t('mediaPicker.emptyPublicImage'),
        ]),
      )
      updateSelectionUi()
      return
    }

    for (const item of items) {
      const ref = mediaRef(item, scope, opts.articleDir)
      const key = keyOf(item)
      const selected = picked.has(key)
      const card: HTMLButtonElement = el('button', {
        class: `picker-item${multiMode ? ' is-multi' : ''}${selected ? ' is-selected' : ''}`,
        type: 'button',
        'data-key': key,
        'aria-pressed': multiMode ? String(selected) : undefined,
        title: multiMode
          ? selected
            ? t('mediaPicker.cardDeselect', { path: item.path })
            : t('mediaPicker.cardSelect', { path: item.path })
          : videoOnly
            ? t('mediaPicker.cardInsertVideo', { path: item.path })
            : t('mediaPicker.cardInsertImage', { path: item.path, ref }),
        onclick: () => {
          const current = { item, scope, ref }
          if (multiMode) {
            if (picked.has(key)) picked.delete(key)
            else picked.set(key, current)
            syncCard(card, key)
            updateSelectionUi()
          } else {
            opts.onPick([current])
            close()
          }
        },
      }, [
        multiMode
          ? el('span', {
              class: 'picker-check' + (selected ? ' is-on' : ''),
              'aria-hidden': 'true',
            })
          : null,
        mediaThumb(item, 'picker-thumb'),
        el('div', { class: 'picker-name' }, [item.name]),
        el('div', { class: 'picker-sub' }, [
          item.kind === 'video'
            ? [t('mediaPicker.kindVideo'), formatSize(item.size)].join(' · ')
            : [
                item.width && item.height ? `${item.width}×${item.height}` : t('mediaPicker.unknownSize'),
                formatSize(item.size),
              ].join(' · '),
        ]),
        el('div', { class: 'picker-ref' }, [ref]),
      ])
      grid.append(card)
    }
    updateSelectionUi()
  }

  async function load() {
    const seq = ++loadSeq
    // 清掉上一轮结果：「全选当前」在请求期间不能把旧列表按新 scope 选中
    items = []
    updateSelectionUi()
    grid.textContent = ''
    grid.append(el('div', { class: 'picker-empty' }, [t('common.loading')]))
    try {
      const list = await api.mediaList({ scope, q })
      if (seq !== loadSeq) return
      const all = list.groups.flatMap((group) => group.items)
      const matching = all.filter((item) => allowedKinds.has(item.kind))
      items = scope === 'blog' ? matching.filter(inCurrentArticle) : matching
      render()
    } catch (e) {
      if (seq !== loadSeq) return
      items = []
      grid.textContent = ''
      grid.append(el('div', { class: 'picker-empty' }, [(e as Error).message]))
      updateSelectionUi()
      toast((e as Error).message, 'error')
    }
  }

  overlay.append(
    el('div', { class: 'media-dialog media-picker-dialog' }, [
      el('button', {
        class: 'media-lightbox-close',
        type: 'button',
        'aria-label': t('common.close'),
        onclick: () => close(),
      }, ['×']),
      el('h2', { class: 'modal-title' }, [opts.title || t('mediaPicker.defaultTitle')]),
      el('div', { class: 'picker-toolbar' }, [
        scopeTabs.length > 1
          ? el('div', { class: 'media-tabs', role: 'tablist' }, scopeTabs.map((tab) => tab.btn))
          : null,
        search,
        countEl,
        uploadBtn,
        multiBtn,
      ]),
      el('div', { class: 'picker-scroll' }, [grid]),
      actions,
      hint,
    ]),
  )
  opts.root.append(overlay)
  syncMode()
  search.focus()
  void load()
}
