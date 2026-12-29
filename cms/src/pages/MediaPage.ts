// MediaPage.ts — 媒体库：浏览 / 图床弹窗上传 / 复制引用 / 重命名 / 替换 / 移动 / 删除 / 未引用清理
import { api } from '../api'
import type { MediaItem, MediaOrder, MediaScope } from '../types'
import { el } from '../dom'
import { toast } from '../ui'
import { t } from '../i18n'
import {
  closeActiveOverlays,
  copyText,
  formatSize,
  isMediaFile,
  markdownFor,
  mediaThumb,
} from '../media-shared'
import { pageHeader } from './header'
import { memosEditable } from '../memo-status'
import type { MediaContext, MediaState } from './media/state'
import { openLightbox } from './media/lightbox'
import { openUploadModal } from './media/upload'
import { openImageBedSettings } from './media/imagebed'
import { openUnusedModal } from './media/unused'

interface AppRoot extends HTMLElement {
  __cleanup?: () => void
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

  const ctx: MediaContext = {
    root,
    state,
    load,
    setScope,
    showDuplicate,
    syncHostButton,
    loadHost,
  }

  // ---------------- 顶部 / 工具栏 ----------------

  const uploadBtn = el('button', {
    class: 'btn btn-primary',
    id: 'media-upload',
    onclick: () => openUploadModal(ctx, { scope: state.scope }),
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
    onclick: () => openUnusedModal(ctx),
  }, [t('media.unusedButton')])

  const hostBtn = el('button', {
    class: 'btn btn-sm',
    id: 'media-host',
    type: 'button',
    title: t('media.hostButtonTitle'),
    onclick: () => openImageBedSettings(ctx),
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
        else openLightbox(ctx, item)
      },
    }, [mediaThumb(item, 'media-thumb-inner')])

    return el('figure', {
      class: 'media-card' + (selected ? ' is-selected' : ''),
      'data-path': item.path,
      onclick: () => {
        if (state.batchMode) toggleItem(item.path, !state.selected.has(item.path))
        else openLightbox(ctx, item)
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
              onclick: () => openUploadModal(ctx, { scope: state.scope, dir: group.dir === '.' ? '' : group.dir }),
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
    if (files.length) openUploadModal(ctx, { scope: state.scope, files })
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
