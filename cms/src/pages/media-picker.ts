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
  /** 博客图片是否同时列出其他文章的图片（默认 false，只列本文；封面等 frontmatter 字段仍只选本文） */
  includeOtherArticles?: boolean
  onPick: (picked: PickedMedia[], imageLayout?: ImageLayout) => void
}

export function openMediaPicker(opts: PickerOptions) {
  // 允许的来源与初始标签：只有一个来源时连标签栏都不用画
  const scopes: MediaScope[] = opts.scopes && opts.scopes.length ? opts.scopes : ['blog', 'public']
  const kinds: MediaKind[] = opts.kinds && opts.kinds.length ? opts.kinds : ['image']
  const allowedKinds = new Set<MediaKind>(kinds)
  const videoOnly = kinds.length === 1 && kinds[0] === 'video'
  // 正文插图可以引用其他文章的图片（跨文章相对路径）；封面等场景仍只列本文
  const includeOther = !!opts.includeOtherArticles && scopes.includes('blog') && kinds.includes('image')
  let scope: MediaScope = scopes[0]
  let q = ''
  // 多张图片插入时的排版样式：自动 = 不加 ::: 框，由站点配置决定默认样式
  let imageLayout: ImageLayout = 'auto'
  let loadSeq = 0
  let timer = 0
  let items: MediaItem[] = []
  // 文章目录 -> 标题：分组标题显示用（来自媒体库接口的文章列表）
  let articleTitles = new Map<string, string>()

  const allowMultiple = opts.multiple !== false
  // 多选默认开启：编辑器里最常见的是「一次挑几张图」；关掉后恢复点一张即插入并关闭
  let multiMode = allowMultiple
  // 按点选顺序记录：插入正文的顺序就是点选顺序，跨标签页也能混选
  const picked = new Map<string, PickedMedia>()

  const keyOf = (item: MediaItem, itemScope: MediaScope = scope) => `${itemScope}:${item.path}`

  const scopeTabs = (
    [
      {
        scope: 'blog',
        label: videoOnly
          ? t('mediaPicker.tabBlogVideo')
          : includeOther
            ? t('mediaPicker.tabBlogImageAll')
            : t('mediaPicker.tabBlogImage'),
      },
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
  // 列表容器：公共图片 / 仅本文图片是单个网格，文章图片（跨文章）按文章分组渲染
  const listEl = el('div', { class: 'picker-list' }, [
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
            if (scope === 'blog' && !items.some((existing) => existing.path === item.path)) {
              // 新上传的图片属于本文：放到最前，让当前文章分组始终排在第一
              items.unshift(item)
            }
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
    for (const card of listEl.querySelectorAll<HTMLElement>('.picker-item')) {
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

  function emptyText() {
    if (q) return videoOnly ? t('mediaPicker.emptySearchVideo') : t('mediaPicker.emptySearchImage')
    if (scope === 'blog') {
      if (includeOther) return t('mediaPicker.emptyAllBlogImage')
      return videoOnly
        ? t('mediaPicker.emptyBlogVideo', { dir: opts.articleDir })
        : t('mediaPicker.emptyBlogImage', { dir: opts.articleDir })
    }
    return videoOnly ? t('mediaPicker.emptyPublicVideo') : t('mediaPicker.emptyPublicImage')
  }

  function groupHead(dir: string) {
    const nodes: (HTMLElement | string)[] = []
    if (dir === opts.articleDir) {
      // 当前文章排在最前并用强调色标出，方便一眼区分
      nodes.push(el('span', { class: 'picker-group-badge' }, [t('mediaPicker.groupCurrent')]))
      if (dir) nodes.push(el('span', { class: 'picker-group-dir' }, [dir]))
      return nodes
    }
    if (dir === '.') {
      nodes.push(el('span', { class: 'picker-group-title' }, [t('mediaPicker.groupUnfiled')]))
      return nodes
    }
    const title = articleTitles.get(dir)
    nodes.push(el('span', { class: 'picker-group-title' }, [title || dir]))
    if (title && title !== dir) nodes.push(el('span', { class: 'picker-group-dir' }, [dir]))
    return nodes
  }

  function mediaCard(item: MediaItem) {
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
    return card
  }

  function render() {
    listEl.textContent = ''
    countEl.textContent = items.length
      ? videoOnly
        ? t('mediaPicker.videosCount', { count: items.length })
        : t('mediaPicker.imagesCount', { count: items.length })
      : ''

    if (!items.length) {
      listEl.append(el('div', { class: 'picker-empty' }, [emptyText()]))
      updateSelectionUi()
      return
    }

    if (!includeOther || scope !== 'blog') {
      listEl.append(el('div', { class: 'picker-grid' }, items.map(mediaCard)))
      updateSelectionUi()
      return
    }

    // 按所属文章分组，保持 items 的顺序（本文在最前，其余沿用媒体库的博客顺序）
    const groups = new Map<string, MediaItem[]>()
    for (const item of items) {
      const dir = item.articleDir || item.dir || '.'
      if (!groups.has(dir)) groups.set(dir, [])
      groups.get(dir)!.push(item)
    }
    const wrap = el('div', { class: 'picker-groups' })
    for (const [dir, groupItems] of groups) {
      wrap.append(
        el('section', { class: 'picker-group', 'data-dir': dir }, [
          el('div', { class: 'picker-group-head' }, [
            ...groupHead(dir),
            el('span', { class: 'picker-group-count' }, [
              t('mediaPicker.imagesCount', { count: groupItems.length }),
            ]),
          ]),
          el('div', { class: 'picker-grid' }, groupItems.map(mediaCard)),
        ]),
      )
    }
    listEl.append(wrap)
    updateSelectionUi()
  }

  async function load() {
    const seq = ++loadSeq
    // 清掉上一轮结果：「全选当前」在请求期间不能把旧列表按新 scope 选中
    items = []
    updateSelectionUi()
    listEl.textContent = ''
    listEl.append(el('div', { class: 'picker-empty' }, [t('common.loading')]))
    try {
      const list = await api.mediaList({ scope, q })
      if (seq !== loadSeq) return
      articleTitles = new Map(list.articles.map((article) => [article.dir, article.title || article.dir]))
      const groups = list.groups
        .map((group) => ({
          dir: group.dir,
          items: group.items.filter((item) => allowedKinds.has(item.kind)),
        }))
        .filter((group) => group.items.length)
      if (scope === 'blog' && !includeOther) {
        items = groups.flatMap((group) => group.items).filter(inCurrentArticle)
      } else if (scope === 'blog') {
        // 本文分组固定排最前；未归类图片（根目录）排最后，其余保持媒体库的博客顺序
        const current = groups.filter((group) => group.dir === opts.articleDir)
        const others = groups.filter((group) => group.dir !== opts.articleDir && group.dir !== '.')
        const root = groups.filter((group) => group.dir === '.')
        items = [...current, ...others, ...root].flatMap((group) => group.items)
      } else {
        items = groups.flatMap((group) => group.items)
      }
      render()
    } catch (e) {
      if (seq !== loadSeq) return
      items = []
      listEl.textContent = ''
      listEl.append(el('div', { class: 'picker-empty' }, [(e as Error).message]))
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
      el('div', { class: 'picker-scroll' }, [listEl]),
      actions,
      hint,
    ]),
  )
  opts.root.append(overlay)
  syncMode()
  search.focus()
  void load()
}
