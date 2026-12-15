// media-picker.ts — 编辑器里的「从媒体库导入」选媒体弹窗（默认选图片，可只列视频）
import { api } from '../api'
import type { MediaItem, MediaKind, MediaScope } from '../types'
import { el } from '../dom'
import { toast } from '../ui'
import {
  createOverlay,
  formatSize,
  mediaThumb,
  mediaRef,
} from '../media-shared'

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
  onPick: (picked: PickedMedia[]) => void
}

export function openMediaPicker(opts: PickerOptions) {
  // 允许的来源与初始标签：只有一个来源时连标签栏都不用画
  const scopes: MediaScope[] = opts.scopes && opts.scopes.length ? opts.scopes : ['blog', 'public']
  const kinds: MediaKind[] = opts.kinds && opts.kinds.length ? opts.kinds : ['image']
  const allowedKinds = new Set<MediaKind>(kinds)
  const videoOnly = kinds.length === 1 && kinds[0] === 'video'
  const unit = videoOnly ? '个' : '张'
  const kindLabel = videoOnly ? '视频' : '图片'
  let scope: MediaScope = scopes[0]
  let q = ''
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
      { scope: 'blog', label: videoOnly ? '本文视频' : '本文图片' },
      { scope: 'public', label: videoOnly ? 'public 视频' : 'public 图片' },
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
    placeholder: videoOnly ? '搜索视频文件名 / 路径…' : '搜索文件名 / 路径…',
    oninput: (e: Event) => {
      q = (e.target as HTMLInputElement).value
      clearTimeout(timer)
      timer = window.setTimeout(() => void load(), 250)
    },
  })

  const countEl = el('span', { class: 'cms-count' })
  const grid = el('div', { class: 'picker-grid' }, [el('div', { class: 'picker-empty' }, ['加载中…'])])

  const multiBtn = allowMultiple
    ? el('button', {
        class: 'btn btn-sm' + (multiMode ? ' is-active' : ''),
        id: 'picker-multi',
        type: 'button',
        'aria-pressed': String(multiMode),
        title: '开启后点选多张图片，再统一插入正文；关闭后点一张即插入',
        onclick: () => setMultiMode(!multiMode),
      }, ['多选'])
    : null

  // 多选时的底部操作条：已选数量 / 全选当前 / 清空 / 插入
  const selectedCount = el('span', { class: 'picker-selected-count' })
  const selectCurrentBtn = el('button', {
    class: 'btn btn-sm',
    type: 'button',
    onclick: () => selectCurrent(),
  }, ['全选当前'])
  const clearBtn = el('button', {
    class: 'btn btn-sm',
    type: 'button',
    onclick: () => clearPicked(),
  }, ['清空'])
  const insertBtn = el('button', {
    class: 'btn btn-primary btn-sm',
    id: 'picker-insert',
    type: 'button',
    disabled: true,
    onclick: () => commit(),
  }, ['插入所选'])
  const actions = el('div', { class: 'picker-actions', id: 'picker-actions', hidden: !multiMode }, [
    selectedCount,
    selectCurrentBtn,
    clearBtn,
    el('span', { class: 'batch-sep' }),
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
          ? '点选多个视频后点「插入 N 个」；插入顺序就是点选顺序，每个视频插入一段 HTML5 <video>。'
          : '点选多张图片后点「插入 N 张」；插入顺序就是点选顺序。',
      )
    } else {
      if (videoOnly) {
        hint.append(
          '点击视频插入 HTML5 片段：',
          el('code', {}, ['<video muted loop playsinline controls>']),
          '，来源写 ',
          el('code', {}, ['/videos/xxx.mp4']),
          '。',
        )
      } else {
        hint.append(
          '点击图片插入引用：',
          el('code', {}, ['./images/xxx.png']),
          '（public 图片用 ',
          el('code', {}, ['/xxx.png']),
          '）',
        )
      }
    }
    updateSelectionUi()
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
    selectedCount.textContent = `已选 ${count} ${unit}`
    insertBtn.textContent = count ? `插入 ${count} ${unit}` : '插入所选'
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
    opts.onPick(list)
    close()
  }

  function render() {
    grid.textContent = ''
    countEl.textContent = items.length ? `${items.length} ${unit}` : ''

    if (!items.length) {
      grid.append(
        el('div', { class: 'picker-empty' }, [
          q
            ? `没有匹配的${kindLabel}`
            : scope === 'blog'
              ? `本文（${opts.articleDir}）还没有${kindLabel}，可以在媒体库把${kindLabel}移动/上传到这里。`
              : videoOnly
                ? 'public 下还没有视频，请先到媒体库上传视频（推荐 public/videos）。'
                : 'public 下还没有图片。',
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
          ? `${item.path}\n点击${selected ? '取消选择' : '选择'}（可多选）`
          : videoOnly
            ? `${item.path}\n点击插入视频片段`
            : `${item.path}\n点击插入 ${ref}`,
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
            ? ['视频', formatSize(item.size)].join(' · ')
            : [
                item.width && item.height ? `${item.width}×${item.height}` : '尺寸未知',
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
    grid.append(el('div', { class: 'picker-empty' }, ['加载中…']))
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
        'aria-label': '关闭',
        onclick: () => close(),
      }, ['×']),
      el('h2', { class: 'modal-title' }, [opts.title || '从媒体库选择图片']),
      el('div', { class: 'picker-toolbar' }, [
        scopeTabs.length > 1
          ? el('div', { class: 'media-tabs', role: 'tablist' }, scopeTabs.map((tab) => tab.btn))
          : null,
        search,
        countEl,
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
