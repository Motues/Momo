// MediaPage.ts — 媒体库：浏览 / 图床弹窗上传 / 复制引用 / 重命名 / 替换 / 移动 / 删除 / 未引用清理
import { api } from '../api'
import type {
  ImageBedProvider,
  ImageBedStatus,
  ImageBedUpload,
  MediaArticleTarget,
  MediaEstimate,
  MediaItem,
  MediaKind,
  MediaList,
  MediaOrder,
  MediaScope,
} from '../types'
import { el } from '../dom'
import { createSelect, type SelectControl } from '../select'
import { toast } from '../ui'
import { cmsSwitch } from '../switch'
import { t } from '../i18n'
import {
  altFor,
  closeActiveOverlays,
  copyText,
  createOverlay,
  formatDate,
  formatSize,
  isMediaFile,
  markdownFor,
  mediaKindOfFile,
  mediaThumb,
  stripExt,
} from '../media-shared'
import { pageHeader } from './header'
import { memosEditable } from '../memo-status'

interface MediaState {
  scope: MediaScope
  q: string
  /** 分组顺序：博客顺序（置顶 → 日期）/ ID 顺序（文章路径） */
  order: MediaOrder
  list: MediaList | null
  /** 图床设置（GET /api/media/host）：上传弹窗与设置弹窗共用 */
  host: ImageBedStatus | null
  /** 批量选择：默认关闭，关闭时卡片上没有多选框 */
  batchMode: boolean
  selected: Set<string>
}

interface AppRoot extends HTMLElement {
  __cleanup?: () => void
}

type QueueStatus = 'pending' | 'uploading' | 'done' | 'duplicate' | 'error'

/** 上传目标：两个本地范围 + 图床（图床只上传，不在媒体库里浏览） */
type UploadTarget = MediaScope | 'imagebed'

interface QueueItem {
  id: number
  file: File
  url: string
  name: string
  size: number
  kind: MediaKind
  status: QueueStatus
  error?: string
  result?: MediaItem
}

interface UploadResult {
  key: string
  name: string
  kind: MediaKind
  /** 预览地址（本地图片走 /api/media/file，外链直接用原地址） */
  url: string
  markdown: string
  /** 本地图片的路径；外链为空 */
  path: string
  note: string
}

function statusText(status: QueueStatus) {
  if (status === 'pending') return t('media.statusPending')
  if (status === 'uploading') return t('media.uploading')
  if (status === 'done') return t('media.statusDone')
  if (status === 'duplicate') return t('media.statusDuplicate')
  return t('media.statusError')
}

// 把模板里的 {name} 占位符替换成 <code> 节点，保留原文的行内代码样式
function inlineHint(template: string, values: Record<string, string>) {
  return template.split(/(\{\w+\})/).map((part) => {
    const match = /^\{(\w+)\}$/.exec(part)
    if (!match) return part
    return el('code', {}, [values[match[1]] ?? ''])
  })
}

// 分组顺序记在 localStorage：下次打开媒体库沿用上次的选择
const ORDER_KEY = 'cms-media-order'

function readOrder(): MediaOrder {
  try {
    return localStorage.getItem(ORDER_KEY) === 'id' ? 'id' : 'blog'
  } catch {
    return 'blog'
  }
}

export async function renderMedia(root: HTMLElement) {
  const state: MediaState = {
    scope: 'blog',
    q: '',
    order: readOrder(),
    list: null,
    host: null,
    batchMode: false,
    selected: new Set(),
  }

  // ---------------- 顶部 / 工具栏 ----------------

  const uploadBtn = el('button', {
    class: 'btn btn-primary',
    id: 'media-upload',
    onclick: () => openUploadModal({ scope: state.scope }),
  }, [t('media.uploadButton')])

  const batchToggle = el('button', {
    class: 'btn btn-sm',
    id: 'media-batch-toggle',
    type: 'button',
    'aria-pressed': 'false',
    title: t('media.batchEnableTitle'),
    onclick: () => setBatchMode(!state.batchMode),
  }, [t('media.batchSelect')])

  const unusedBtn = el('button', {
    class: 'btn btn-sm',
    id: 'media-unused',
    type: 'button',
    title: t('media.unusedButtonTitle'),
    onclick: () => openUnusedModal(),
  }, [t('media.unusedButton')])

  const hostBtn = el('button', {
    class: 'btn btn-sm',
    id: 'media-host',
    type: 'button',
    title: t('media.hostButtonTitle'),
    onclick: () => openImageBedSettings(),
  }, [t('media.hostSettings')])

  const tabBlog = el('button', { class: 'media-tab active', type: 'button', 'aria-selected': 'true' }, [t('media.tabBlog')])
  const tabPublic = el('button', { class: 'media-tab', type: 'button', 'aria-selected': 'false' }, [t('media.tabPublic')])
  const tabMemos = el('button', { class: 'media-tab', type: 'button', 'aria-selected': 'false' }, [t('media.tabMemos')])
  tabMemos.hidden = !memosEditable()
  tabBlog.addEventListener('click', () => setScope('blog'))
  tabPublic.addEventListener('click', () => setScope('public'))
  tabMemos.addEventListener('click', () => setScope('memos'))

  const searchInput = el('input', {
    class: 'input input-search',
    type: 'search',
    placeholder: t('media.searchPlaceholder'),
    oninput: (e: Event) => {
      state.q = (e.target as HTMLInputElement).value
      debouncedLoad()
    },
  })

  // 分组顺序切换：博客顺序（置顶 → 发布日期倒序）/ ID 顺序（文章路径字母序）
  const orderBlogBtn = el('button', {
    class: 'view-btn' + (state.order === 'blog' ? ' active' : ''),
    id: 'media-order-blog',
    type: 'button',
    title: t('media.orderBlogTitle'),
    onclick: () => setOrder('blog'),
  }, [t('media.orderBlog')])
  const orderIdBtn = el('button', {
    class: 'view-btn' + (state.order === 'id' ? ' active' : ''),
    id: 'media-order-id',
    type: 'button',
    title: t('media.orderIdTitle'),
    onclick: () => setOrder('id'),
  }, [t('media.orderId')])
  const orderToggle = el('div', {
    class: 'view-toggle',
    id: 'media-order',
    role: 'group',
    title: t('media.orderGroupLabel'),
    'aria-label': t('media.orderGroupLabel'),
  }, [orderBlogBtn, orderIdBtn])

  const countEl = el('span', { class: 'cms-count', id: 'media-count' })
  const notice = el('div', { class: 'media-notice', id: 'media-notice', hidden: true })
  const truncatedEl = el('div', { class: 'media-truncated', hidden: true }, [
    t('media.truncatedNotice'),
  ])

  const selectAllBox = el('input', {
    type: 'checkbox',
    id: 'media-select-all',
    'aria-label': t('media.selectAllAria'),
  })
  const batchCount = el('span', { class: 'batch-count' })
  const batchDeleteBtn = el('button', {
    class: 'btn btn-sm btn-danger',
    type: 'button',
    disabled: true,
    onclick: () => void removeSelected(),
  }, [t('media.deleteSelected')])
  const batchBar = el('div', { class: 'batch-bar', id: 'media-batch-bar', hidden: true }, [
    el('span', { class: 'batch-title' }, [t('media.batchSelect')]),
    batchCount,
    el('label', { class: 'select-all', title: t('media.selectAllAria') }, [
      selectAllBox,
      el('span', {}, [t('media.selectAll')]),
    ]),
    el('button', {
      class: 'btn btn-sm',
      type: 'button',
      onclick: () => clearSelection(),
    }, [t('media.clearSelection')]),
    el('span', { class: 'batch-sep' }),
    batchDeleteBtn,
  ])

  const grid = el('div', { class: 'media-groups', id: 'media-groups' })
  const emptyEl = el('div', { class: 'cms-empty', id: 'media-empty', hidden: true }, [
    t('media.emptyBlog'),
  ])
  const dropHint = el('div', { class: 'media-drop-hint', hidden: true }, [t('media.dropHint')])
  const dropZone = el('div', { class: 'media-drop' }, [grid, truncatedEl, emptyEl, dropHint])

  const main = el('main', { class: 'cms-main media-main' }, [
    el('div', { class: 'cms-toolbar' }, [
      el('div', { class: 'media-tabs', role: 'tablist' }, [tabBlog, tabPublic, tabMemos]),
      searchInput,
      orderToggle,
      batchToggle,
      unusedBtn,
      hostBtn,
      countEl,
    ]),
    el('p', { class: 'media-hint' }, inlineHint(t('media.hint'), {
      imagesDir: 'images/',
      imageRef: './images/xxx.png',
      publicRef: '/xxx.png',
      videosDir: 'videos/',
      videoRef: '/videos/xxx.mp4',
    })),
    notice,
    batchBar,
    dropZone,
  ])

  root.append(pageHeader('media', uploadBtn), main)

  let timer = 0
  let loadSeq = 0
  let dragging = 0

  function debouncedLoad() {
    clearTimeout(timer)
    timer = window.setTimeout(() => void load(), 250)
  }

  // 排序控件只对博客图片有意义（public 的分组是普通目录，没有博客顺序）
  function syncOrderUi() {
    orderBlogBtn.classList.toggle('active', state.order === 'blog')
    orderIdBtn.classList.toggle('active', state.order === 'id')
    orderToggle.hidden = state.scope !== 'blog'
  }

  function setOrder(order: MediaOrder) {
    if (state.order === order) return
    state.order = order
    try {
      localStorage.setItem(ORDER_KEY, order)
    } catch {
      /* localStorage 不可用时只在本次会话生效 */
    }
    syncOrderUi()
    void load()
  }

  function setScope(scope: MediaScope) {
    if (state.scope === scope) return
    state.scope = scope
    state.selected.clear()
    state.list = null
    notice.hidden = true
    grid.textContent = t('common.loading')
    countEl.textContent = ''
    tabBlog.classList.toggle('active', scope === 'blog')
    tabPublic.classList.toggle('active', scope === 'public')
    tabMemos.classList.toggle('active', scope === 'memos')
    tabBlog.setAttribute('aria-selected', String(scope === 'blog'))
    tabPublic.setAttribute('aria-selected', String(scope === 'public'))
    tabMemos.setAttribute('aria-selected', String(scope === 'memos'))
    tabMemos.hidden = !memosEditable()
    syncOrderUi()
    updateBatchUi()
    void load()
  }

  // ---------------- 批量选择 ----------------

  function setBatchMode(on: boolean) {
    if (state.batchMode === on) return
    state.batchMode = on
    if (!on) state.selected.clear()
    batchToggle.textContent = on ? t('media.batchExit') : t('media.batchSelect')
    batchToggle.classList.toggle('is-active', on)
    batchToggle.setAttribute('aria-pressed', String(on))
    batchToggle.title = on ? t('media.batchDisableTitle') : t('media.batchEnableTitle')
    render()
  }

  function toggleItem(path: string, checked: boolean) {
    if (checked) state.selected.add(path)
    else state.selected.delete(path)
    const cards = root.querySelectorAll<HTMLElement>('[data-path]')
    cards.forEach((card) => {
      if (card.dataset.path !== path) return
      card.classList.toggle('is-selected', checked)
      const box = card.querySelector<HTMLInputElement>('input.media-check')
      if (box) box.checked = checked
    })
    updateBatchUi()
  }

  function toggleAll(checked: boolean) {
    const paths = visiblePaths()
    if (checked) for (const path of paths) state.selected.add(path)
    else state.selected.clear()
    for (const card of root.querySelectorAll<HTMLElement>('[data-path]')) {
      const on = state.selected.has(card.dataset.path || '')
      card.classList.toggle('is-selected', on)
      const box = card.querySelector<HTMLInputElement>('input.media-check')
      if (box) box.checked = on
    }
    updateBatchUi()
  }

  function clearSelection() {
    state.selected.clear()
    for (const card of root.querySelectorAll<HTMLElement>('[data-path]')) {
      card.classList.remove('is-selected')
      const box = card.querySelector<HTMLInputElement>('input.media-check')
      if (box) box.checked = false
    }
    updateBatchUi()
  }

  function updateBatchUi() {
    const count = state.selected.size
    batchCount.textContent = t('media.selectedCount', { count })
    batchBar.hidden = !state.batchMode
    batchDeleteBtn.disabled = count === 0
    const paths = visiblePaths()
    const selectedVisible = paths.filter((p) => state.selected.has(p)).length
    selectAllBox.checked = paths.length > 0 && selectedVisible === paths.length
    selectAllBox.indeterminate = selectedVisible > 0 && selectedVisible < paths.length
  }

  function visiblePaths() {
    const list = state.list
    if (!list) return []
    return list.groups.flatMap((g) => g.items.map((i) => i.path))
  }

  // 切换筛选 / 刷新后只保留仍然可见的选中项
  function pruneSelection() {
    const visible = new Set(visiblePaths())
    for (const path of [...state.selected]) if (!visible.has(path)) state.selected.delete(path)
  }

  async function removeSelected() {
    const paths = [...state.selected]
    if (!paths.length) return
    if (!window.confirm(t('media.confirmDeleteSelected', { count: paths.length }))) return
    const refMap = new Map<string, string[]>()
    for (const path of paths) {
      try {
        const res = await api.mediaRefs(state.scope, path)
        if (res.refs.length) refMap.set(path, res.refs)
      } catch {
        /* 引用查询失败不阻塞删除确认 */
      }
    }
    if (refMap.size) {
      const summary = [...refMap.entries()]
        .map(([path, refs]) => `${path}: ${refs.join(', ')}`)
        .join('\n')
      const total = [...refMap.values()].reduce((sum, refs) => sum + refs.length, 0)
      if (
        !window.confirm(
          t('media.deleteRefsConfirm', {
            path: paths.join(', '),
            count: total,
            refs: summary,
          }),
        )
      ) {
        return
      }
    }
    const failed: string[] = []
    const failedPaths = new Set<string>()
    let ok = 0
    for (const path of paths) {
      try {
        await api.mediaRemove(state.scope, path, refMap.has(path))
        ok++
      } catch (e) {
        failed.push(t('media.itemError', { path, error: (e as Error).message }))
        failedPaths.add(path)
      }
    }
    if (failed.length) toast(t('media.deleteResultMixed', { ok, failed: failed.length }), 'error')
    else toast(t('media.deletedCount', { count: ok }))
    // 失败项保持选中，方便重试
    state.selected = failedPaths
    await load()
  }

  // ---------------- 列表渲染 ----------------

  function showDuplicate(item: MediaItem) {
    notice.textContent = ''
    notice.hidden = false
    notice.append(
      el('span', { class: 'media-notice-text' }, [
        t('media.duplicateNotice', { path: item.path }),
      ]),
      el('button', {
        class: 'btn btn-sm',
        type: 'button',
        onclick: () => copyText(markdownFor(item, state.scope), item.kind === 'video' ? t('media.copiedVideoCode') : t('media.copiedMarkdown')),
      }, [item.kind === 'video' ? t('media.copyVideoCode') : t('media.copyMarkdown')]),
      el('button', {
        class: 'btn btn-sm',
        type: 'button',
        onclick: () => copyText(item.path, t('media.copiedPath')),
      }, [t('media.copyPath')]),
      el('button', {
        class: 'btn btn-sm',
        type: 'button',
        onclick: () => { notice.hidden = true },
      }, [t('common.close')]),
    )
  }

  function mediaCard(item: MediaItem) {
    const selected = state.selected.has(item.path)
    const subParts = item.kind === 'video'
      ? [t('media.videoLabel'), formatSize(item.size)]
      : [
          item.width && item.height ? `${item.width}×${item.height}` : t('media.unknownSize'),
          formatSize(item.size),
        ]

    const check = state.batchMode
      ? el('input', {
          type: 'checkbox',
          class: 'media-check',
          checked: selected,
          'aria-label': t('media.selectItem', { name: item.name }),
          onclick: (e: Event) => e.stopPropagation(),
          onchange: (e: Event) => toggleItem(item.path, (e.target as HTMLInputElement).checked),
        })
      : null

    const thumb = el('button', {
      class: 'media-thumb',
      type: 'button',
      title: item.kind === 'video' ? t('media.viewVideoActions') : t('media.viewImageActions'),
      onclick: (e: Event) => {
        e.stopPropagation()
        if (state.batchMode) toggleItem(item.path, !state.selected.has(item.path))
        else openLightbox(item)
      },
    }, [mediaThumb(item, 'media-thumb-inner')])

    return el('figure', {
      class: 'media-card' + (selected ? ' is-selected' : ''),
      'data-path': item.path,
      onclick: () => {
        if (state.batchMode) toggleItem(item.path, !state.selected.has(item.path))
        else openLightbox(item)
      },
    }, [
      check,
      thumb,
      el('figcaption', { class: 'media-meta' }, [
        el('div', { class: 'media-name', title: item.path }, [item.name]),
        el('div', { class: 'media-sub' }, [subParts.join(' · ')]),
      ]),
    ])
  }

  function render() {
    const list = state.list
    grid.textContent = ''
    if (!list) return
    const hasVideo = list.groups.some((group) => group.items.some((item) => item.kind === 'video'))
    countEl.textContent = hasVideo ? t('media.totalMedia', { count: list.total }) : t('media.totalImages', { count: list.total })
    truncatedEl.hidden = !list.truncated
    emptyEl.hidden = list.total > 0

    for (const group of list.groups) {
      const label = group.dir === '.'
        ? (state.scope === 'blog'
            ? t('media.uncategorized')
            : state.scope === 'memos'
              ? t('media.memosImagesDir')
              : t('media.rootDir'))
        : group.dir
      const cards = el('div', { class: 'media-grid' }, group.items.map(mediaCard))
      const head = el('div', { class: 'media-group-head' }, [
        el('span', { class: 'media-group-dir' }, [label]),
        el('span', { class: 'media-group-count' }, [
          group.items.some((item) => item.kind === 'video')
            ? t('media.groupCountMedia', { count: group.items.length })
            : t('media.groupCountImages', { count: group.items.length }),
        ]),
        group.dir === '.' && state.scope === 'blog'
          ? null
          : el('button', {
              class: 'media-group-upload',
              type: 'button',
              title: t('media.uploadToDirTitle'),
              onclick: () => openUploadModal({ scope: state.scope, dir: group.dir === '.' ? '' : group.dir }),
            }, [t('media.uploadHere')]),
      ])
      grid.append(el('section', { class: 'media-group', 'data-dir': group.dir }, [head, cards]))
    }

    if (!list.sharp) {
      notice.hidden = false
      notice.textContent = ''
      notice.append(el('span', { class: 'media-notice-text' }, [
        t('media.sharpWarning'),
      ]))
    }
    emptyEl.textContent = state.scope === 'blog'
      ? t('media.emptyBlog')
      : state.scope === 'memos'
        ? t('media.memosEmpty')
        : t('media.emptyPublic')
    pruneSelection()
    updateBatchUi()
  }

  async function load() {
    const seq = ++loadSeq
    if (!state.list) grid.textContent = t('common.loading')
    try {
      const list = await api.mediaList({ scope: state.scope, q: state.q, order: state.order })
      if (seq !== loadSeq) return
      state.list = list
      render()
    } catch (e) {
      if (seq !== loadSeq) return
      toast((e as Error).message, 'error')
      grid.textContent = ''
    }
  }

  // ---------------- 图床设置 ----------------

  function syncHostButton() {
    const host = state.host
    if (host?.configured) {
      hostBtn.textContent = t('media.hostConfiguredButton', { label: host.label })
      hostBtn.classList.add('is-active')
      hostBtn.title = t('media.hostConfiguredTitle', { label: host.label })
    } else {
      hostBtn.textContent = t('media.hostSettings')
      hostBtn.classList.remove('is-active')
      hostBtn.title = t('media.hostButtonTitle')
    }
  }

  async function loadHost() {
    try {
      state.host = await api.mediaHostGet()
    } catch {
      state.host = null
    }
    syncHostButton()
  }

  // ---------------- 单张操作 ----------------

  async function removeItem(item: MediaItem, scope: MediaScope = state.scope, onRemoved?: () => void) {
    let refs: string[] = []
    try {
      refs = (await api.mediaRefs(scope, item.path)).refs
    } catch {
      /* 查询失败按无引用处理，服务端仍会二次拦截 */
    }
    const kind = item.kind === 'video' ? t('media.kindVideo') : t('media.kindImage')
    const message = refs.length
      ? t('media.deleteRefsConfirm', { path: item.path, count: refs.length, refs: refs.join('\n') })
      : t('media.confirmDeleteItem', { kind, path: item.path })
    if (!window.confirm(message)) return
    try {
      const res = await api.mediaRemove(scope, item.path, refs.length > 0)
      toast(t('media.deleted'))
      if (res.rewritten?.length) toast(t('media.rewriteDone', { count: res.rewritten.length }))
      onRemoved?.()
      await load()
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }

  async function renameItem(
    item: MediaItem,
    scope: MediaScope = state.scope,
    onRenamed?: (updated: MediaItem) => void,
  ) {
    const kind = item.kind === 'video' ? t('media.renameVideoKind') : t('media.renameImageKind')
    let refs: string[] = []
    try {
      refs = (await api.mediaRefs(scope, item.path)).refs
    } catch {
      /* ignore */
    }

    const returnFocus = document.activeElement as HTMLElement | null
    const input = el('input', {
      class: 'input',
      id: 'media-rename-input',
      type: 'text',
      value: item.name,
      autocomplete: 'off',
      spellcheck: false,
      'aria-label': t('media.renameFieldLabel'),
    }) as HTMLInputElement
    const error = el('p', { class: 'media-dialog-error', role: 'alert', hidden: true })
    const submit = el('button', { class: 'btn btn-primary', type: 'submit' }, [t('media.rename')])
    const cancel = el('button', { class: 'btn', type: 'button', onclick: () => close() }, [t('common.cancel')])
    const refsBox = refs.length
      ? el('div', { class: 'media-rename-refs' }, [
          el('div', {}, [t('media.renameRefsNotice', { path: item.path, count: refs.length })]),
          el('div', { class: 'media-rename-refs-list' }, refs.map((ref) => el('div', {}, [ref]))),
        ])
      : null
    const form = el(
      'form',
      { class: 'media-rename-form', id: 'media-rename-form' },
      [
        el('label', { class: 'modal-field', for: 'media-rename-input' }, [
          t('media.renameFieldLabel'),
          input,
        ]),
        refsBox,
        error,
        el('div', { class: 'modal-actions' }, [cancel, submit]),
      ],
    )

    let busy = false
    const { overlay, close } = createOverlay(
      'media-rename',
      () => {
        if (returnFocus?.isConnected) returnFocus.focus()
      },
      () => !busy,
    )

    function setBusy(next: boolean) {
      busy = next
      input.disabled = next
      submit.disabled = next
      cancel.disabled = next
      submit.textContent = next ? t('media.renaming') : t('media.rename')
    }

    function setError(message: string) {
      error.textContent = message
      error.hidden = !message
    }

    form.addEventListener('submit', async (event) => {
      event.preventDefault()
      if (busy) return
      const name = input.value.trim()
      if (!name) {
        setError(t('media.renameEmpty'))
        input.focus()
        return
      }
      if (name === item.name) {
        close()
        return
      }
      setError('')
      setBusy(true)
      try {
        const res = await api.mediaRename(scope, item.path, name)
        setBusy(false)
        close(true)
        toast(t('media.renamed', { name: res.name }))
        if (res.rewritten?.length) toast(t('media.rewriteDone', { count: res.rewritten.length }))
        onRenamed?.(res)
        await load()
      } catch (e) {
        setBusy(false)
        setError((e as Error).message || t('media.renameFailed'))
        input.focus()
      }
    })

    overlay.append(
      el('div', { class: 'media-dialog media-dialog-sm' }, [
        el('h2', { class: 'modal-title' }, [t('media.renamePrompt', { kind })]),
        el('div', { class: 'media-dialog-path' }, [item.path]),
        form,
      ]),
    )
    root.append(overlay)
    input.focus()
    const dot = item.name.lastIndexOf('.')
    input.setSelectionRange(0, dot > 0 ? dot : item.name.length)
  }

  function replaceItem(
    item: MediaItem,
    scope: MediaScope = state.scope,
    onReplaced?: (updated: MediaItem) => void,
  ) {
    const input = el('input', {
      type: 'file',
      accept: item.kind === 'video' ? 'video/*' : 'image/*',
    }) as HTMLInputElement
    input.addEventListener('change', () => {
      const file = input.files?.[0]
      if (!file) return
      void (async () => {
        try {
          const res = await api.mediaReplace(scope, item.path, file)
          toast(item.kind === 'video'
            ? t('media.replacedVideo', { name: res.name })
            : res.compressed
              ? t('media.replacedCompressed', { name: res.name })
              : t('media.replacedRaw', { name: res.name }))
          onReplaced?.(res)
          await load()
        } catch (e) {
          toast((e as Error).message, 'error')
        }
      })()
    })
    input.click()
  }

  // ---------------- 大图 / 详情 ----------------

  function openLightbox(initial: MediaItem) {
    const scope = state.scope
    let item = initial
    let refsSeq = 0

    const body = el('div', { class: 'media-lightbox-body' })
    const { overlay, close } = createOverlay('media-lightbox', () => {})
    const closeBtn = el('button', {
      class: 'media-lightbox-close',
      type: 'button',
      'aria-label': t('common.close'),
      onclick: () => close(),
    }, ['×'])

    // 替换后文件路径不变、mtime 会变：带上 mtime 让大图 / 视频重新加载，避免浏览器沿用旧内容
    function displayUrl(target: MediaItem) {
      return target.url + (target.url.includes('?') ? '&' : '?') + 'v=' + encodeURIComponent(target.mtime)
    }

    // 详情弹窗保持在最底层，重命名 / 移动 / 替换等弹窗叠在它上面；
    // 操作成功后只更新详情内容，操作失败或取消时详情仍然可见。
    function render() {
      const isVideo = item.kind === 'video'
      const refsEl = el('div', { class: 'media-detail-refs' }, [t('media.findingRefs')])
      const info = el('div', { class: 'media-detail-info' }, [
        el('div', { class: 'media-detail-title' }, [item.name]),
        el('div', { class: 'media-detail-sub' }, [
          isVideo ? t('media.videoLabel') : item.width && item.height ? `${item.width}×${item.height}` : t('media.unknownSize'),
          ' · ',
          formatSize(item.size),
          ' · ',
          formatDate(item.mtime),
        ]),
        el('div', { class: 'media-detail-path' }, [item.path]),
        refsEl,
        el('div', { class: 'media-detail-actions' }, [
          el('button', {
            class: 'btn btn-sm',
            type: 'button',
            onclick: () =>
              copyText(markdownFor(item, scope), isVideo ? t('media.copiedVideoCode') : t('media.copiedMarkdown')),
          }, [isVideo ? t('media.copyVideoCode') : t('media.copyMarkdown')]),
          isVideo
            ? null
            : el('button', {
                class: 'btn btn-sm',
                type: 'button',
                onclick: () => copyText(altFor(item), t('media.copiedAltSuggestion')),
              }, [t('media.copyAlt')]),
          el('button', {
            class: 'btn btn-sm',
            type: 'button',
            onclick: () => copyText(item.path, t('media.copiedPath')),
          }, [t('media.copyPath')]),
          el('span', { class: 'batch-sep' }),
          el('button', {
            class: 'btn btn-sm',
            type: 'button',
            onclick: () => replaceItem(item, scope, (updated) => {
              if (!overlay.isConnected) return
              item = updated
              render()
            }),
          }, [isVideo ? t('media.replaceVideo') : t('media.replaceImage')]),
          el('button', {
            class: 'btn btn-sm',
            type: 'button',
            onclick: () => openMoveModal(item, scope, (moved, targetScope) => {
              if (targetScope !== scope) {
                close()
                return
              }
              if (!overlay.isConnected) return
              item = moved
              render()
            }),
          }, [t('media.moveTo')]),
          el('button', {
            class: 'btn btn-sm',
            type: 'button',
            onclick: () => void renameItem(item, scope, (updated) => {
              if (!overlay.isConnected) return
              item = updated
              render()
            }),
          }, [t('media.rename')]),
          el('button', {
            class: 'btn btn-sm btn-danger',
            type: 'button',
            onclick: () => void removeItem(item, scope, () => close()),
          }, [t('common.delete')]),
        ]),
      ])
      const media = isVideo
        ? el('video', {
            class: 'media-lightbox-media',
            src: displayUrl(item),
            controls: true,
            playsInline: true,
            preload: 'metadata',
          })
        : el('img', { class: 'media-lightbox-img', src: displayUrl(item), alt: altFor(item) })

      body.textContent = ''
      body.append(closeBtn, media, info)

      const seq = ++refsSeq
      api.mediaRefs(scope, item.path)
        .then((res) => {
          if (seq !== refsSeq || !overlay.isConnected) return
          refsEl.textContent = ''
          if (!res.refs.length) {
            refsEl.append(el('span', { class: 'media-detail-muted' }, [t('media.noRefs')]))
            return
          }
          refsEl.append(el('div', {}, [t('media.refsCount', { count: res.refs.length })]))
          const list = el('ul', { class: 'media-detail-list' })
          for (const file of res.refs) list.append(el('li', {}, [file]))
          refsEl.append(list)
        })
        .catch(() => {
          if (seq !== refsSeq || !overlay.isConnected) return
          refsEl.textContent = t('media.refsLoadFailed')
        })
    }

    overlay.append(body)
    root.append(overlay)
    render()
  }

  // ---------------- 移动到其他目录 ----------------

  function openMoveModal(
    item: MediaItem,
    scope: MediaScope = state.scope,
    onMoved?: (updated: MediaItem, targetScope: MediaScope) => void,
  ) {
    const isVideo = item.kind === 'video'
    let targetScope: MediaScope = isVideo ? 'public' : scope
    let targetDirValue = ''
    let refList: string[] = []
    if (targetScope === 'memos') targetScope = 'public'

    const targetSelect: SelectControl = createSelect({
      id: 'move-target',
      title: t('media.moveTargetTitle'),
      options: [{ value: '', label: t('common.loading') }],
      onChange: (value: string) => {
        targetDirValue = value
      },
    })

    const blogTab = el('button', { class: 'media-tab' + (targetScope === 'blog' ? ' active' : ''), type: 'button' }, [t('media.blogDirTab')])
    const publicTab = el('button', { class: 'media-tab' + (targetScope === 'public' ? ' active' : ''), type: 'button' }, [t('media.publicDirTab')])
    if (isVideo) {
      blogTab.hidden = true
    }

    const refsHint = el('div', { class: 'media-move-refs' }, [t('media.checkingRefs')])
    const targetHint = el('small', { class: 'modal-hint' })

    function syncTargets(preselect?: string) {
      const list = state.list
      if (targetScope === 'blog') {
        const articles: MediaArticleTarget[] = list?.articles ?? []
        targetSelect.setOptions(
          articles.length
            ? articles.map((a) => ({ value: a.dir, label: a.title ? t('media.articleOptionLabel', { title: a.title, dir: a.dir }) : a.dir }))
            : [{ value: '', label: t('media.noArticlesShort') }],
          preselect ?? articles[0]?.dir ?? '',
        )
        targetHint.textContent = t('media.moveBlogHint')
      } else {
        const dirs = list?.dirs ?? []
        targetSelect.setOptions(
          [{ value: '', label: t('media.publicRoot') }, ...dirs.map((d) => ({ value: d, label: d }))],
          preselect ?? '',
        )
        targetHint.textContent = t('media.movePublicHint')
      }
      targetDirValue = targetSelect.value
      blogTab.classList.toggle('active', targetScope === 'blog')
      publicTab.classList.toggle('active', targetScope === 'public')
    }

    blogTab.addEventListener('click', () => {
      if (isVideo) return
      targetScope = 'blog'
      syncTargets()
    })
    publicTab.addEventListener('click', () => {
      targetScope = 'public'
      syncTargets()
    })
    syncTargets(targetScope === 'blog' ? item.articleDir ?? undefined : undefined)

    const { overlay, close } = createOverlay('media-move', () => {})
    const moveBtn = el('button', {
      class: 'btn btn-primary',
      type: 'button',
      onclick: () => void doMove(),
    }, [t('media.move')])

    overlay.append(
      el('div', { class: 'media-dialog media-dialog-sm' }, [
        el('h2', { class: 'modal-title' }, [isVideo ? t('media.moveVideoTitle') : t('media.moveImageTitle')]),
        el('div', { class: 'media-dialog-path' }, [item.path]),
        el('label', { class: 'modal-field' }, [
          t('media.targetScope'),
          el('div', { class: 'media-tabs' }, [blogTab, publicTab]),
        ]),
        el('label', { class: 'modal-field' }, [
          t('media.targetDir'),
          targetSelect,
          targetHint,
        ]),
        el('div', { class: 'media-move-warning' }, [
          t('media.moveAutoRewrite'),
        ]),
        refsHint,
        el('div', { class: 'modal-actions' }, [
          el('button', { class: 'btn', type: 'button', onclick: () => close() }, [t('common.cancel')]),
          moveBtn,
        ]),
      ]),
    )
    root.append(overlay)

    api.mediaRefs(scope, item.path)
      .then((res) => {
        refList = res.refs
        const kind = isVideo ? t('media.kindVideo') : t('media.kindImage')
        refsHint.textContent = res.refs.length
          ? `${t('media.refsUsedForMove', { kind, count: res.refs.length, refs: res.refs.join(t('media.listSeparator')) })}\n${t('media.refsWillRewrite', { count: res.refs.length })}`
          : t('media.refsNoneForMove', { kind })
      })
      .catch(() => {
        refsHint.textContent = ''
      })

    async function doMove() {
      const destScope = targetScope
      const dir = destScope === 'blog'
        ? (targetDirValue ? `${targetDirValue}/images` : '')
        : targetDirValue
      if (destScope === 'blog' && !dir) {
        toast(t('media.chooseTargetArticle'), 'error')
        return
      }
      if (
        refList.length &&
        !window.confirm(
          t('media.moveRefsConfirm', {
            path: item.path,
            count: refList.length,
            refs: refList.join('\n'),
          }),
        )
      ) {
        return
      }
      moveBtn.disabled = true
      try {
        const res = await api.mediaMove({
          scope,
          path: item.path,
          targetScope: destScope,
          targetDir: dir,
        })
        toast(t('media.movedTo', { path: (destScope === 'public' ? 'public/' : '') + res.path }))
        if (res.rewritten?.length) toast(t('media.rewriteDone', { count: res.rewritten.length }))
        close()
        onMoved?.(res, destScope)
        await load()
      } catch (e) {
        toast((e as Error).message, 'error')
        moveBtn.disabled = false
      }
    }
  }

  // ---------------- 图床设置弹窗 ----------------

  // 第三方 / 自部署图床：只做「上传 + 给外链」，不把远程图片混进本地媒体库。
  // 配置由服务端写在 .momo/imagebed.json，密钥留空表示保持原值。
  function openImageBedSettings(onSaved?: () => void) {
    const host = state.host
    const draft = {
      provider: (host?.provider || 'none') as ImageBedProvider,
      s3: {
        endpoint: host?.s3.endpoint || '',
        region: host?.s3.region || 'auto',
        bucket: host?.s3.bucket || '',
        accessKeyId: host?.s3.accessKeyId || '',
        secretAccessKey: '',
        publicUrl: host?.s3.publicUrl || '',
        prefix: host?.s3.prefix || '',
        forcePathStyle: host?.s3.forcePathStyle ?? true,
      },
      lsky: {
        apiUrl: host?.lsky.apiUrl || '',
        token: '',
        albumId: host?.lsky.albumId || '',
        strategyId: host?.lsky.strategyId || '',
      },
      custom: {
        url: host?.custom.url || '',
        field: host?.custom.field || 'file',
        jsonPath: host?.custom.jsonPath || 'data.url',
        headers: host?.custom.headers && host.custom.headers !== '{}' ? host.custom.headers : '',
        form: host?.custom.form && host.custom.form !== '{}' ? host.custom.form : '',
      },
    }

    const field = (label: string, control: HTMLElement, hint?: string) =>
      el('label', { class: 'modal-field' }, [
        label,
        control,
        hint ? el('small', { class: 'modal-hint' }, [hint]) : null,
      ])

    const textInput = (
      value: string,
      placeholder: string,
      onInput: (value: string) => void,
      password = false,
    ) =>
      el('input', {
        class: 'input',
        type: password ? 'password' : 'text',
        value,
        placeholder,
        autocomplete: 'off',
        spellcheck: 'false',
        oninput: (e: Event) => onInput((e.target as HTMLInputElement).value),
      })

    const jsonInput = (
      value: string,
      placeholder: string,
      rows: number,
      onInput: (value: string) => void,
    ) => {
      const node = el('textarea', {
        class: 'input cfg-textarea mono',
        rows,
        placeholder,
        spellcheck: 'false',
        oninput: (e: Event) => onInput((e.target as HTMLTextAreaElement).value),
      })
      node.value = value
      return node
    }

    const pathStyleSwitch = cmsSwitch(
      el('input', {
        type: 'checkbox',
        checked: draft.s3.forcePathStyle,
        onchange: (e: Event) => {
          draft.s3.forcePathStyle = (e.target as HTMLInputElement).checked
        },
      }),
    )

    const s3Panel = el('div', {}, [
      field(
        t('media.s3Endpoint'),
        textInput(draft.s3.endpoint, 'https://<account>.r2.cloudflarestorage.com', (v) => { draft.s3.endpoint = v }),
        t('media.s3EndpointHint'),
      ),
      field('Bucket', textInput(draft.s3.bucket, 'momo', (v) => { draft.s3.bucket = v })),
      field(
        t('media.s3Region'),
        textInput(draft.s3.region, 'auto', (v) => { draft.s3.region = v }),
        t('media.s3RegionHint'),
      ),
      field('AccessKey ID', textInput(draft.s3.accessKeyId, 'AKIA…', (v) => { draft.s3.accessKeyId = v })),
      field(
        'Secret Access Key',
        textInput('', host?.s3.hasSecret ? t('media.secretPlaceholder') : '', (v) => { draft.s3.secretAccessKey = v }, true),
      ),
      field(
        t('media.s3PublicUrl'),
        textInput(draft.s3.publicUrl, 'https://img.example.com', (v) => { draft.s3.publicUrl = v }),
        t('media.s3PublicUrlHint'),
      ),
      field(
        t('media.s3Prefix'),
        textInput(draft.s3.prefix, 'blog/', (v) => { draft.s3.prefix = v }),
        t('media.s3PrefixHint'),
      ),
      el('label', { class: 'modal-field' }, [
        t('media.s3ForcePathStyle'),
        el('div', { class: 'modal-switch-row' }, [
          pathStyleSwitch,
          el('small', { class: 'modal-hint' }, [t('media.s3ForcePathStyleHint')]),
        ]),
      ]),
    ])

    const lskyPanel = el('div', {}, [
      field(
        t('media.lskyApiUrl'),
        textInput(draft.lsky.apiUrl, 'https://img.example.com', (v) => { draft.lsky.apiUrl = v }),
        t('media.lskyApiUrlHint'),
      ),
      field(
        'Token',
        textInput('', host?.lsky.hasToken ? t('media.secretPlaceholder') : '', (v) => { draft.lsky.token = v }, true),
        t('media.lskyTokenHint'),
      ),
      field(
        t('media.lskyAlbumId'),
        textInput(draft.lsky.albumId, '', (v) => { draft.lsky.albumId = v }),
      ),
      field(
        t('media.lskyStrategyId'),
        textInput(draft.lsky.strategyId, '', (v) => { draft.lsky.strategyId = v }),
      ),
    ])

    const customPanel = el('div', {}, [
      field(
        t('media.customUrl'),
        textInput(draft.custom.url, 'https://img.example.com/api/upload', (v) => { draft.custom.url = v }),
        t('media.customUrlHint'),
      ),
      field(t('media.customField'), textInput(draft.custom.field, 'file', (v) => { draft.custom.field = v })),
      field(
        t('media.customJsonPath'),
        textInput(draft.custom.jsonPath, 'data.url', (v) => { draft.custom.jsonPath = v }),
        t('media.customJsonPathHint'),
      ),
      field(
        t('media.customHeaders'),
        jsonInput(draft.custom.headers, '{"Authorization": "Bearer xxx"}', 3, (v) => { draft.custom.headers = v }),
      ),
      field(
        t('media.customForm'),
        jsonInput(draft.custom.form, '{"album": "blog"}', 2, (v) => { draft.custom.form = v }),
      ),
    ])

    const noneHint = el('p', { class: 'modal-hint imagebed-note' }, [
      t('media.imagebedNoneHint'),
    ])

    const providerSelect: SelectControl = createSelect({
      id: 'imagebed-provider',
      title: t('media.imagebedProviderTitle'),
      options: [
        { value: 'none', label: t('media.providerNone') },
        { value: 's3', label: t('media.providerS3') },
        { value: 'lsky', label: t('media.providerLsky') },
        { value: 'custom', label: t('media.providerCustom') },
      ],
      value: draft.provider,
      onChange: (value: string) => {
        draft.provider = value as ImageBedProvider
        syncPanels()
      },
    })

    function syncPanels() {
      s3Panel.hidden = draft.provider !== 's3'
      lskyPanel.hidden = draft.provider !== 'lsky'
      customPanel.hidden = draft.provider !== 'custom'
      noneHint.hidden = draft.provider !== 'none'
    }
    syncPanels()

    const envHint = host?.env?.length
      ? el('p', { class: 'modal-hint imagebed-note' }, [
          t('media.imagebedEnvHint', { env: host.env.join(t('media.listSeparator')) }),
        ])
      : null

    const { overlay, close } = createOverlay('media-host-settings', () => {})
    const saveBtn = el('button', {
      class: 'btn btn-primary',
      type: 'button',
      onclick: () => void save(),
    }, [t('common.save')])

    async function save() {
      saveBtn.disabled = true
      try {
        const status = await api.mediaHostSave({
          provider: draft.provider,
          s3: { ...draft.s3 },
          lsky: { ...draft.lsky },
          custom: { ...draft.custom },
        })
        state.host = status
        syncHostButton()
        toast(status.configured ? t('media.imagebedEnabled', { label: status.label }) : t('media.imagebedSaved'))
        close()
        onSaved?.()
      } catch (e) {
        toast((e as Error).message, 'error')
        saveBtn.disabled = false
      }
    }

    overlay.append(
      el('div', { class: 'media-dialog' }, [
        el('h2', { class: 'modal-title' }, [t('media.hostSettings')]),
        el('p', { class: 'modal-hint imagebed-note' }, [
          t('media.imagebedHint'),
        ]),
        envHint,
        field(t('media.imagebedProviderTitle'), providerSelect),
        s3Panel,
        lskyPanel,
        customPanel,
        noneHint,
        el('div', { class: 'modal-actions' }, [
          el('button', { class: 'btn', type: 'button', onclick: () => close() }, [t('common.cancel')]),
          saveBtn,
        ]),
      ]),
    )
    root.append(overlay)
  }

  // ---------------- 未引用图片清理 ----------------

  async function openUnusedModal() {
    const scope = state.scope
    const listEl = el('div', { class: 'media-unused-list' }, [
      el('div', { class: 'media-detail-muted' }, [t('media.scanningRefs')]),
    ])
    const summary = el('div', { class: 'media-unused-summary' })
    const deleteBtn = el('button', {
      class: 'btn btn-danger',
      type: 'button',
      disabled: true,
      onclick: () => void doDelete(),
    }, [t('media.deleteSelected')])

    const { overlay, close } = createOverlay('media-unused', () => {})
    overlay.append(
      el('div', { class: 'media-dialog' }, [
        el('h2', { class: 'modal-title' }, [t('media.unusedTitle')]),
        el('p', { class: 'modal-hint' }, [
          t('media.unusedHint'),
        ]),
        summary,
        listEl,
        el('div', { class: 'modal-actions' }, [
          el('button', { class: 'btn', type: 'button', onclick: () => close() }, [t('common.cancel')]),
          deleteBtn,
        ]),
      ]),
    )
    root.append(overlay)

    let checked = new Set<string>()
    let items: MediaItem[] = []

    function syncSummary() {
      const selected = items.filter((i) => checked.has(i.path))
      const bytes = selected.reduce((sum, i) => sum + i.size, 0)
      summary.textContent = items.length
        ? t('media.unusedSummary', { total: items.length, selected: selected.length, size: formatSize(bytes) })
        : t('media.unusedNone')
      deleteBtn.disabled = selected.length === 0
    }

    function row(item: MediaItem) {
      const box = el('input', {
        type: 'checkbox',
        class: 'media-check',
        checked: true,
        'aria-label': t('media.selectItem', { name: item.name }),
        onchange: (e: Event) => {
          if ((e.target as HTMLInputElement).checked) checked.add(item.path)
          else checked.delete(item.path)
          syncSummary()
        },
      })
      return el('div', { class: 'media-unused-row' }, [
        box,
        mediaThumb(item, 'media-unused-thumb'),
        el('div', { class: 'media-unused-meta' }, [
          el('div', { class: 'media-name', title: item.path }, [item.name]),
          el('div', { class: 'media-sub' }, [
            item.kind === 'video'
              ? t('media.videoMeta', { size: formatSize(item.size), path: item.path })
              : `${item.width && item.height ? `${item.width}×${item.height} · ` : ''}${formatSize(item.size)} · ${item.path}`,
          ]),
        ]),
      ])
    }

    async function scan() {
      try {
        const res = await api.mediaUnused(scope)
        items = res.unused
        checked = new Set(items.map((i) => i.path))
        listEl.textContent = ''
        if (!items.length) listEl.append(el('div', { class: 'media-detail-muted' }, [t('media.unusedEmpty')]))
        else for (const item of items) listEl.append(row(item))
        syncSummary()
      } catch (e) {
        listEl.textContent = ''
        listEl.append(el('div', { class: 'media-detail-muted' }, [(e as Error).message]))
        summary.textContent = ''
      }
    }

    async function doDelete() {
      const paths = items.filter((i) => checked.has(i.path))
      if (!paths.length) return
      if (!window.confirm(t('media.confirmDeleteUnused', { count: paths.length }))) return
      deleteBtn.disabled = true
      let ok = 0
      const failed: string[] = []
      for (const item of paths) {
        try {
          await api.mediaRemove(scope, item.path)
          ok++
        } catch (e) {
          failed.push(t('media.itemError', { path: item.path, error: (e as Error).message }))
        }
      }
      toast(failed.length ? t('media.deleteResultMixed', { ok, failed: failed.length }) : t('media.deletedCount', { count: ok }), failed.length ? 'error' : 'info')
      close()
      await load()
    }

    await scan()
  }

  // ---------------- 上传弹窗（图床） ----------------

  async function openUploadModal(opts: { scope: MediaScope; dir?: string; files?: File[] }) {
    let targetScope: UploadTarget = opts.scope
    let targetDirValue = ''
    let uploading = false
    let seq = 0
    let quality = 82
    let estimateTimer = 0
    let estimateSeq = 0
    let estimating = false
    const queue: QueueItem[] = []
    const results: UploadResult[] = []
    const estimates = new Map<number, MediaEstimate>()
    const estimateCache = new Map<string, MediaEstimate>()
    // public 上传目标目录：当前页若是博客图片，需要单独取一次 public 的目录列表（含 videos）
    let publicDirs: string[] | null = state.list?.scope === 'public' ? [...state.list.dirs] : null

    // 目标选择
    const targetSelect: SelectControl = createSelect({
      id: 'upload-target',
      title: t('media.uploadTargetTitle'),
      options: [{ value: '', label: t('common.loading') }],
      search: true,
      searchPlaceholder: t('media.uploadTargetSearchPlaceholder'),
      onChange: (value: string) => {
        targetDirValue = value
        syncTargetHint()
      },
    })

    const blogTab = el('button', { class: 'media-tab', type: 'button' }, [t('media.uploadBlogTab')])
    const publicTab = el('button', { class: 'media-tab', type: 'button' }, ['public'])
    const memoTab = el('button', { class: 'media-tab', type: 'button' }, [t('media.tabMemos')])
    memoTab.hidden = !memosEditable()
    const hostTab = el('button', {
      class: 'media-tab',
      type: 'button',
      title: t('media.uploadHostTabTitle'),
    }, [t('media.imagebedTab')])
    const targetHint = el('div', { class: 'media-target-hint' })
    const hostSetupBtn = el('button', {
      class: 'btn btn-sm media-host-setup',
      type: 'button',
      hidden: true,
      onclick: () => openImageBedSettings(() => {
        void loadHost().then(() => syncTargets())
      }),
    }, [t('media.configureImagebed')])

    function finalDir() {
      if (targetScope === 'blog') return targetDirValue ? `${targetDirValue}/images` : ''
      return targetDirValue
    }

    const pendingImages = () => queue.filter((q) => q.status === 'pending' && q.kind === 'image')
    const pendingVideos = () => queue.filter((q) => q.status === 'pending' && q.kind === 'video')

    function syncTargetHint() {
      if (targetScope === 'imagebed') {
        const configured = !!state.host?.configured
        targetHint.textContent = configured
          ? t('media.imagebedTargetHint', { label: state.host?.label || '' })
          : t('media.imagebedNotConfiguredHint')
        hostSetupBtn.hidden = configured
        return
      }
      hostSetupBtn.hidden = true
      if (targetScope === 'memos') {
        targetHint.textContent = t('media.uploadMemoHint')
        return
      }
      const dir = finalDir()
      const base = targetScope === 'blog' ? 'src/content/blog/' : 'public/'
      targetHint.textContent = dir
        ? t('media.saveToPath', { path: `${base}${dir}/` })
        : targetScope === 'blog'
          ? t('media.chooseArticleHint')
          : t('media.saveToPublicRoot')
    }

    function syncTargets(preselect?: string) {
      const list = state.list
      blogTab.classList.toggle('active', targetScope === 'blog')
      publicTab.classList.toggle('active', targetScope === 'public')
      memoTab.classList.toggle('active', targetScope === 'memos')
      hostTab.classList.toggle('active', targetScope === 'imagebed')
      targetSelect.disabled = uploading || targetScope === 'imagebed'
      if (targetScope === 'imagebed') {
        targetSelect.setOptions(
          [{ value: '', label: state.host?.configured ? state.host.label : t('media.imagebedNotConfigured') }],
          '',
        )
        targetDirValue = ''
        syncTargetHint()
        syncFooter()
        return
      }
      if (targetScope === 'memos') {
        targetSelect.setOptions([{ value: '', label: t('media.memosImagesDir') }], '')
        targetDirValue = ''
        syncTargetHint()
        syncFooter()
        return
      }
      if (targetScope === 'blog') {
        const articles: MediaArticleTarget[] = list?.articles ?? []
        targetSelect.setOptions(
          articles.length
            ? articles.map((a) => ({ value: a.dir, label: a.title ? t('media.articleOptionLabel', { title: a.title, dir: a.dir }) : a.dir }))
            : [{ value: '', label: t('media.noArticlesCreateFirst') }],
          preselect && articles.some((a) => a.dir === preselect) ? preselect : articles[0]?.dir ?? '',
        )
      } else {
        const dirs = publicDirs?.length ? publicDirs : ['videos']
        const options = dirs.includes('videos') ? dirs : ['videos', ...dirs]
        targetSelect.setOptions(
          [{ value: '', label: t('media.publicRoot') }, ...options.map((d) => ({ value: d, label: d }))],
          preselect ?? '',
        )
      }
      targetDirValue = targetSelect.value
      syncTargetHint()
      syncFooter()
    }

    blogTab.addEventListener('click', () => {
      if (uploading) return
      targetScope = 'blog'
      syncTargets(opts.dir)
    })
    publicTab.addEventListener('click', () => {
      if (uploading) return
      targetScope = 'public'
      syncTargets()
    })
    memoTab.addEventListener('click', () => {
      if (uploading) return
      targetScope = 'memos'
      syncTargets()
    })
    hostTab.addEventListener('click', () => {
      if (uploading) return
      targetScope = 'imagebed'
      syncTargets()
    })

    // 压缩质量 + 预估大小（与上传使用同一套 sharp 参数）
    const qualityValue = el('span', { class: 'media-quality-value' }, ['82'])
    const estimateSummary = el('div', { class: 'media-estimate-summary' }, [t('media.estimateInitial')])
    const qualityInput = el('input', {
      class: 'media-quality-range',
      type: 'range',
      min: '40',
      max: '100',
      step: '1',
      value: '82',
      'aria-label': t('media.compressQuality'),
      oninput: () => applyQuality(),
    }) as HTMLInputElement
    const qualityBox = el('div', { class: 'media-compress' }, [
      el('div', { class: 'media-compress-head' }, [
        el('span', { class: 'media-compress-label' }, [t('media.compressQuality')]),
        qualityValue,
      ]),
      qualityInput,
      el('div', { class: 'modal-hint' }, [
        t('media.compressHint'),
      ]),
      estimateSummary,
    ])

    function applyQuality() {
      quality = Math.min(100, Math.max(40, Number(qualityInput.value) || 82))
      qualityValue.textContent = String(quality)
      // 掉质量后旧预估作废，避免 320ms 防抖窗口里还显示上一档的大小
      estimateSeq++
      for (const item of pendingImages()) estimates.delete(item.id)
      if (!pendingImages().length) estimating = false
      scheduleEstimate()
      updateEstimateSummary()
    }

    function estimateKey(item: QueueItem) {
      return `${item.file.name}:${item.file.size}:${item.file.lastModified}:${quality}`
    }

    function scheduleEstimate(delay = 320) {
      clearTimeout(estimateTimer)
      if (!pendingImages().length) {
        estimating = false
        updateEstimateSummary()
        return
      }
      // 防抖窗口里也显示「预估中」，避免刚拖入图片时闪一下「失败」
      estimating = true
      updateEstimateSummary()
      estimateTimer = window.setTimeout(() => void runEstimate(), delay)
    }

    // 逐个问服务端要「压缩后大小」：只读内存、不写盘，所以预估与真正上传的结果一致
    async function runEstimate() {
      const pending = pendingImages()
      if (!pending.length || uploading) return
      const run = ++estimateSeq
      estimating = true
      renderQueue()
      updateEstimateSummary()
      syncFooter()
      for (const item of pending) {
        const key = estimateKey(item)
        const cached = estimateCache.get(key)
        if (cached) {
          estimates.set(item.id, cached)
          continue
        }
        try {
          const res = await api.mediaEstimate(item.file, quality)
          if (run !== estimateSeq) return
          estimateCache.set(key, res)
          estimates.set(item.id, res)
        } catch {
          if (run !== estimateSeq) return
          estimates.delete(item.id)
        }
        renderQueue()
        updateEstimateSummary()
      }
      if (run !== estimateSeq) return
      estimating = false
      renderQueue()
      updateEstimateSummary()
      syncFooter()
    }

    function updateEstimateSummary() {
      const pending = queue.filter((q) => q.status === 'pending')
      const images = pendingImages()
      const videoCount = pendingVideos().length
      if (!pending.length) {
        estimateSummary.textContent = queue.some((q) => q.kind === 'video')
          ? t('media.videoNotCompressed')
          : t('media.estimateInitial')
        estimateSummary.classList.remove('is-ready')
        return
      }
      if (!images.length) {
        estimateSummary.textContent = t('media.videosNotCompressed', { count: videoCount })
        estimateSummary.classList.remove('is-ready')
        return
      }
      const ready = images
        .map((q) => estimates.get(q.id))
        .filter((e): e is MediaEstimate => !!e)
      if (estimating) {
        estimateSummary.textContent = t('media.estimating', { ready: ready.length, total: images.length })
        estimateSummary.classList.remove('is-ready')
        return
      }
      if (ready.length < images.length) {
        estimateSummary.textContent = t('media.estimateFailed', { count: images.length - ready.length })
        estimateSummary.classList.remove('is-ready')
        return
      }
      const totalSize = ready.reduce((sum, e) => sum + e.size, 0)
      const totalOriginal = ready.reduce((sum, e) => sum + e.originalSize, 0)
      const saved = totalOriginal > 0 ? Math.round((1 - totalSize / totalOriginal) * 100) : 0
      const size = formatSize(totalSize)
      const original = formatSize(totalOriginal)
      estimateSummary.textContent = videoCount
        ? saved > 0
          ? t('media.estimateSummarySavedVideos', { count: images.length, size, original, percent: saved, videos: videoCount })
          : t('media.estimateSummaryVideos', { count: images.length, size, original, videos: videoCount })
        : saved > 0
          ? t('media.estimateSummarySaved', { count: images.length, size, original, percent: saved })
          : t('media.estimateSummary', { count: images.length, size, original })
      estimateSummary.classList.add('is-ready')
    }

    // 拖拽区
    const fileInput = el('input', { type: 'file', accept: 'image/*,video/*', multiple: true }) as HTMLInputElement
    fileInput.style.display = 'none'
    fileInput.addEventListener('change', () => {
      addFiles([...(fileInput.files || [])])
      fileInput.value = ''
    })
    const dropBox = el('div', {
      class: 'media-dropzone',
      role: 'button',
      tabindex: '0',
      onclick: () => fileInput.click(),
      onkeydown: (e: KeyboardEvent) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          fileInput.click()
        }
      },
    }, [
      el('div', { class: 'media-dropzone-icon' }, ['⬆']),
      el('div', { class: 'media-dropzone-title' }, [t('media.dropzoneTitle')]),
      el('div', { class: 'media-dropzone-sub' }, [t('media.dropzoneSub')]),
      fileInput,
    ])

    let dragDepth = 0
    dropBox.addEventListener('dragenter', (e) => {
      e.preventDefault()
      e.stopPropagation()
      dragDepth++
      dropBox.classList.add('is-drag')
    })
    dropBox.addEventListener('dragover', (e) => {
      e.preventDefault()
      e.stopPropagation()
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
    })
    dropBox.addEventListener('dragleave', (e) => {
      e.stopPropagation()
      dragDepth = Math.max(0, dragDepth - 1)
      if (!dragDepth) dropBox.classList.remove('is-drag')
    })
    dropBox.addEventListener('drop', (e) => {
      e.preventDefault()
      e.stopPropagation()
      dragDepth = 0
      dropBox.classList.remove('is-drag')
      addFiles([...(e.dataTransfer?.files || [])])
    })

    // 队列与结果
    const queueEl = el('div', { class: 'media-queue' })
    const resultEl = el('div', { class: 'media-results' })

    // 外链
    const urlInput = el('input', { class: 'input', placeholder: 'https://example.com/a.png' })
    const altInput = el('input', { class: 'input', placeholder: t('media.altPlaceholder') })
    const addUrlBtn = el('button', {
      class: 'btn btn-sm',
      type: 'button',
      onclick: () => addExternal(),
    }, [t('media.addExternal')])
    const externalBox = el('details', { class: 'media-external' }, [
      el('summary', {}, [t('media.externalSummary')]),
      el('div', { class: 'media-external-row' }, [urlInput, altInput, addUrlBtn]),
      el('div', { class: 'modal-hint' }, [t('media.externalHint')]),
    ])

    // 底部按钮
    const submitBtn = el('button', {
      class: 'btn btn-primary',
      type: 'button',
      disabled: true,
      onclick: () => void startUpload(),
    }, [t('common.upload')])
    const cancelBtn = el('button', { class: 'btn', type: 'button' }, [t('common.close')])

    function addFiles(files: File[]) {
      if (uploading) return
      const media = files.filter(isMediaFile)
      if (media.length !== files.length) toast(t('media.onlyMediaFiles'), 'error')
      const hadQueue = queue.length > 0
      let addedVideo = false
      for (const file of media) {
        // 同名同大小同修改时间视为同一个文件，避免重复拖入
        if (queue.some((q) => q.name === file.name && q.size === file.size && q.file.lastModified === file.lastModified)) continue
        const kind = mediaKindOfFile(file)
        if (kind === 'video') addedVideo = true
        queue.push({
          id: ++seq,
          file,
          url: URL.createObjectURL(file),
          name: file.name,
          size: file.size,
          kind,
          status: 'pending',
        })
      }
      // 视频只放在 public：首次加入视频时自动切到 public/videos（用户此前已经选了 public 子目录则尊重原选择）
      if (addedVideo && !hadQueue) {
        if (targetScope === 'blog' || targetScope === 'imagebed' || targetScope === 'memos') {
          targetScope = 'public'
          syncTargets('videos')
        } else if (targetScope === 'public' && !targetDirValue) {
          syncTargets('videos')
        }
      }
      renderQueue()
      syncFooter()
      updateEstimateSummary()
      scheduleEstimate()
    }

    function renderQueue() {
      queueEl.textContent = ''
      for (const item of queue) {
        const estimate = estimates.get(item.id)
        const statusParts: string[] = []
        if (item.error) {
          statusParts.push(t('media.statusWithError', { status: statusText(item.status), error: item.error }))
        } else {
          statusParts.push(statusText(item.status))
          if (item.status === 'pending') {
            if (item.kind === 'video') {
              statusParts.push(t('media.queueVideoPending', { size: formatSize(item.size) }))
            } else if (estimate) {
              const saved = estimate.originalSize > 0
                ? Math.round((1 - estimate.size / estimate.originalSize) * 100)
                : 0
              statusParts.push(
                estimate.compressed && saved > 0
                  ? t('media.queueEstimateCompressed', { original: formatSize(item.size), estimated: formatSize(estimate.size), saved })
                  : t('media.queueEstimateUncompressed', { original: formatSize(item.size), estimated: formatSize(estimate.size) }),
              )
            } else if (estimating) {
              statusParts.push(t('media.queueEstimating', { size: formatSize(item.size) }))
            } else {
              statusParts.push(formatSize(item.size))
            }
          } else if (item.status === 'done' && item.result) {
            statusParts.push(
              item.result.compressed
                ? t('media.queueDoneCompressed', { size: formatSize(item.result.size) })
                : t('media.queueDoneRaw', { size: formatSize(item.result.size) }),
            )
          } else if (item.status === 'duplicate' && item.result) {
            statusParts.push(item.result.path)
          }
        }
        const removeBtn = el('button', {
          class: 'media-queue-remove',
          type: 'button',
          title: t('media.removeFromQueue'),
          disabled: uploading || item.status === 'uploading',
          onclick: (e: Event) => {
            e.stopPropagation()
            const i = queue.indexOf(item)
            if (i >= 0) queue.splice(i, 1)
            estimates.delete(item.id)
            URL.revokeObjectURL(item.url)
            renderQueue()
            syncFooter()
            updateEstimateSummary()
            scheduleEstimate()
          },
        }, ['×'])
        queueEl.append(
          el('div', { class: `media-queue-row is-${item.status}` }, [
            item.kind === 'video'
              ? el('video', {
                  class: 'media-queue-thumb',
                  src: item.url,
                  muted: true,
                  preload: 'metadata',
                  playsInline: true,
                })
              : el('img', { class: 'media-queue-thumb', src: item.url, alt: item.name }),
            el('div', { class: 'media-queue-info' }, [
              el('div', { class: 'media-queue-name', title: item.name }, [item.name]),
              el('div', { class: 'media-queue-status' }, [statusParts.join(' · ')]),
            ]),
            removeBtn,
          ]),
        )
      }
    }

    function pushResult(item: MediaItem, scope: MediaScope, note: string) {
      results.unshift({
        key: `${item.path}:${results.length}`,
        name: item.name,
        kind: item.kind,
        url: item.url,
        markdown: markdownFor(item, scope),
        path: item.path,
        note,
      })
      renderResults()
    }

    function pushHostResult(res: ImageBedUpload) {
      const alt = stripExt(res.name) || 'image'
      results.unshift({
        key: `host:${Date.now()}:${results.length}`,
        name: res.name,
        kind: 'image',
        url: res.url,
        markdown: `![${alt}](${res.url})`,
        path: '',
        note: res.compressed
          ? t('media.hostResultNoteCompressed', { label: state.host?.label || res.provider })
          : t('media.hostResultNoteRaw', { label: state.host?.label || res.provider }),
      })
      renderResults()
    }

    function addExternal() {
      const url = urlInput.value.trim()
      if (!/^https?:\/\/\S+$/i.test(url)) {
        toast(t('media.invalidExternalUrl'), 'error')
        return
      }
      const name = stripExt(url.split('/').pop() || 'image')
      const alt = altInput.value.trim() || name
      results.unshift({
        key: `external:${Date.now()}:${results.length}`,
        name,
        kind: 'image',
        url,
        markdown: `![${alt}](${url})`,
        path: '',
        note: t('media.externalLinkNote'),
      })
      urlInput.value = ''
      altInput.value = ''
      renderResults()
    }

    function renderResults() {
      resultEl.textContent = ''
      if (!results.length) {
        resultEl.hidden = true
        return
      }
      resultEl.hidden = false
      resultEl.append(el('div', { class: 'media-results-title' }, [t('media.resultsTitle')]))
      for (const item of results) {
        const img = item.kind === 'video'
          ? el('video', {
              class: 'media-result-thumb',
              src: item.url,
              muted: true,
              preload: 'metadata',
              playsInline: true,
            })
          : el('img', { class: 'media-result-thumb', src: item.url, alt: item.name })
        if (item.kind !== 'video') {
          img.addEventListener('error', () => img.classList.add('is-broken'))
        }
        const actions: HTMLElement[] = [
          el('button', {
            class: 'btn btn-sm',
            type: 'button',
            onclick: () => copyText(item.markdown, item.kind === 'video' ? t('media.copiedVideoCode') : t('media.copiedMarkdown')),
          }, [item.kind === 'video' ? t('media.copyCode') : t('media.copyMd')]),
        ]
        if (item.path) {
          actions.push(el('button', {
            class: 'btn btn-sm',
            type: 'button',
            onclick: () => copyText(item.path, t('media.copiedPath')),
          }, [t('media.copyPath')]))
        } else if (item.url) {
          actions.push(el('button', {
            class: 'btn btn-sm',
            type: 'button',
            onclick: () => copyText(item.url, t('media.copiedImageLink')),
          }, [t('media.copyLink')]))
        }
        resultEl.append(
          el('div', { class: 'media-result-row' }, [
            img,
            el('div', { class: 'media-result-info' }, [
              el('div', { class: 'media-result-name' }, [item.name]),
              el('code', { class: 'media-result-md' }, [item.markdown]),
              el('div', { class: 'media-result-note' }, [item.note]),
            ]),
            el('div', { class: 'media-result-actions' }, actions),
          ]),
        )
      }
    }

    function syncFooter() {
      const pending = queue.filter((q) => q.status === 'pending')
      const videoCount = pending.filter((q) => q.kind === 'video').length
      submitBtn.textContent = uploading
        ? t('media.uploading')
        : pending.length
          ? videoCount === pending.length && videoCount > 0
            ? t('media.uploadCountVideos', { count: pending.length })
            : videoCount > 0
              ? t('media.uploadCountFiles', { count: pending.length })
              : t('media.uploadCountImages', { count: pending.length })
          : t('common.upload')
      const videoBlocked = videoCount > 0 && (targetScope === 'blog' || targetScope === 'imagebed' || targetScope === 'memos')
      submitBtn.disabled =
        uploading ||
        pending.length === 0 ||
        (targetScope === 'blog' && !finalDir()) ||
        (targetScope === 'imagebed' && !state.host?.configured) ||
        videoBlocked
      blogTab.disabled = uploading || videoCount > 0
      publicTab.disabled = uploading
      memoTab.disabled = uploading || videoCount > 0
      hostTab.disabled = uploading || videoCount > 0
      targetSelect.disabled = uploading || targetScope === 'imagebed'
      qualityInput.disabled = uploading
    }

    async function startUpload() {
      if (uploading) return
      const scopeAtStart = targetScope
      const dir = finalDir()
      if (scopeAtStart === 'blog' && !dir) {
        toast(t('media.chooseUploadArticleError'), 'error')
        return
      }
      if (scopeAtStart === 'imagebed' && !state.host?.configured) {
        toast(t('media.configureImagebedFirst'), 'error')
        return
      }
      const pending = queue.filter((q) => q.status === 'pending')
      if (!pending.length) return
      if (scopeAtStart === 'blog' && pending.some((q) => q.kind === 'video')) {
        toast(t('media.videoPublicOnly'), 'error')
        return
      }
      if (scopeAtStart === 'memos' && pending.some((q) => q.kind === 'video')) {
        toast(t('media.videoPublicOnly'), 'error')
        return
      }
      if (scopeAtStart === 'imagebed' && pending.some((q) => q.kind === 'video')) {
        toast(t('media.imagebedImagesOnly'), 'error')
        return
      }
      // 上传一开始就锁定质量，并取消还在跑的预估
      clearTimeout(estimateTimer)
      estimateSeq++
      estimating = false
      const qualityAtStart = quality
      uploading = true
      let uploadedVideo = false
      syncFooter()
      renderQueue()
      for (const item of pending) {
        item.status = 'uploading'
        renderQueue()
        try {
          if (scopeAtStart === 'imagebed') {
            const res = await api.mediaHostUpload(item.file, qualityAtStart)
            item.status = 'done'
            pushHostResult(res)
          } else {
            const res = await api.mediaUpload(item.file, scopeAtStart, dir, qualityAtStart)
            if (res.duplicate) {
              item.status = 'duplicate'
              item.result = res.duplicate
              if (res.duplicate.kind === 'video') uploadedVideo = true
              pushResult(res.duplicate, scopeAtStart, res.duplicate.kind === 'video' ? t('media.duplicateVideoNote') : t('media.duplicateImageNote'))
              showDuplicate(res.duplicate)
            } else {
              item.status = 'done'
              item.result = res
              if (res.kind === 'video') uploadedVideo = true
              pushResult(
                res,
                scopeAtStart,
                res.kind === 'video'
                  ? t('media.uploadedVideoNote')
                  : res.compressed ? t('media.uploadedCompressedNote') : t('media.uploadedRawNote'),
              )
            }
          }
        } catch (e) {
          item.status = 'error'
          item.error = (e as Error).message
        }
        renderQueue()
      }
      uploading = false
      // 在「博客图片」页上传视频时视频会落到 public：传完自动切到 public 标签让用户马上看到
      if (uploadedVideo && state.scope !== 'public') setScope('public')
      else if (scopeAtStart !== 'imagebed') await load()
      syncFooter()
      updateEstimateSummary()
    }

    // 组装弹窗
    const { overlay, close } = createOverlay(
      'media-upload',
      () => {
        clearTimeout(estimateTimer)
        estimateSeq++
        for (const item of queue) URL.revokeObjectURL(item.url)
      },
      () => {
        if (!uploading) return true
        return window.confirm(t('media.confirmCloseWhileUploading'))
      },
    )

    cancelBtn.addEventListener('click', () => close())

    overlay.append(
      el('div', { class: 'media-dialog media-upload-dialog' }, [
        el('h2', { class: 'modal-title' }, [t('media.uploadDialogTitle')]),
        el('div', { class: 'media-upload-target' }, [
          el('label', { class: 'modal-field' }, [
            t('media.uploadTo'),
            el('div', { class: 'media-tabs' }, [blogTab, publicTab, memoTab, hostTab]),
          ]),
          el('div', { class: 'media-upload-target-select' }, [targetSelect]),
          targetHint,
          hostSetupBtn,
        ]),
        qualityBox,
        dropBox,
        queueEl,
        externalBox,
        resultEl,
        el('div', { class: 'modal-actions' }, [cancelBtn, submitBtn]),
      ]),
    )
    root.append(overlay)

    syncTargets(opts.dir)
    // 从「上传到这里」或整页拖拽打开时预先塞入文件
    if (opts.files?.length) addFiles(opts.files)
    const refreshTargets = () => syncTargets(targetDirValue || opts.dir)
    if (!state.list) void load().then(refreshTargets)
    if (!state.host) void loadHost().then(refreshTargets)
    if (!publicDirs) {
      api
        .mediaList({ scope: 'public' })
        .then((res) => {
          publicDirs = res.dirs
          if (targetScope === 'public') syncTargets(targetDirValue || opts.dir)
        })
        .catch(() => {
          publicDirs = ['videos']
        })
    }
    dropBox.focus()
  }

  // ---------------- 整页拖拽：直接打开上传弹窗 ----------------

  const hasFiles = (e: DragEvent) => [...(e.dataTransfer?.types || [])].includes('Files')
  main.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return
    e.preventDefault()
    dragging++
    dropHint.hidden = false
  })
  main.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return
    e.preventDefault()
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
    dropHint.hidden = false
  })
  main.addEventListener('dragleave', (e) => {
    if (!hasFiles(e)) return
    dragging = Math.max(0, dragging - 1)
    if (!dragging) dropHint.hidden = true
  })
  main.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return
    e.preventDefault()
    dragging = 0
    dropHint.hidden = true
    const files = [...(e.dataTransfer?.files || [])].filter(isMediaFile)
    if (files.length) openUploadModal({ scope: state.scope, files })
    else toast(t('media.onlyMediaFiles'), 'error')
  })

  selectAllBox.addEventListener('change', () => toggleAll(selectAllBox.checked))

  syncOrderUi()
  void loadHost()
  await load()

  ;(root as AppRoot).__cleanup = () => {
    clearTimeout(timer)
    loadSeq++
    // 弹窗里可能有未结束的上传与 blob 预览，换路由时强制关闭
    closeActiveOverlays()
  }
}
