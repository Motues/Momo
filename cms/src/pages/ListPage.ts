import { api } from '../api'
import type { ArticleSummary } from '../types'
import { navigate } from '../router'
import { el, encodePath } from '../dom'
import { createSelect, type SelectControl } from '../select'
import { toast } from '../ui'
import { pageHeader } from './header'
import { openNewModal } from './new-article'
import { t } from '../i18n'

type ViewMode = 'card' | 'table'

const VIEW_KEY = 'cms-list-view'
const FILTER_KEY = 'cms-list-filters'
const DRAFT_VALUES = new Set(['all', 'published', 'drafts'])
const SORT_VALUES = new Set([
  'default',
  'date-desc',
  'date-asc',
  'title-asc',
  'title-desc',
  'path-asc',
  'path-desc',
  'category-asc',
])

interface AppRoot extends HTMLElement {
  __cleanup?: () => void
}

interface ListState {
  q: string
  category: string
  draft: string
  categories: string[]
  view: ViewMode
  sort: string
  articles: ArticleSummary[]
  /** 批量模式：默认关闭，关闭时列表里没有任何多选框与批量操作条 */
  batchMode: boolean
  /** 批量操作选中的文章路径（只保留当前筛选结果里仍然可见的） */
  selected: Set<string>
}

interface ListUi {
  batchMode: boolean
  isSelected(path: string): boolean
  toggle(path: string, checked: boolean): void
  allSelected(): boolean
  someSelected(): boolean
  toggleAll(checked: boolean): void
}

function loadView(): ViewMode {
  try {
    return localStorage.getItem(VIEW_KEY) === 'table' ? 'table' : 'card'
  } catch {
    return 'card'
  }
}

interface ListFilters {
  q: string
  category: string
  draft: string
  sort: string
}

// 列表筛选记在 sessionStorage：从编辑器 / 其他页面返回（含浏览器后退、顶栏导航）时沿用上次的下拉选择。
// 会话结束自动清掉；存储不可用（隐私模式等）时退回默认筛选，不影响列表本身。
function loadFilters(): ListFilters {
  const fallback: ListFilters = { q: '', category: '', draft: 'all', sort: 'default' }
  try {
    const raw = sessionStorage.getItem(FILTER_KEY)
    if (!raw) return fallback
    const saved = JSON.parse(raw) as Partial<ListFilters> | null
    if (!saved || typeof saved !== 'object') return fallback
    return {
      q: typeof saved.q === 'string' ? saved.q : '',
      category: typeof saved.category === 'string' ? saved.category : '',
      draft: typeof saved.draft === 'string' && DRAFT_VALUES.has(saved.draft) ? saved.draft : 'all',
      sort: typeof saved.sort === 'string' && SORT_VALUES.has(saved.sort) ? saved.sort : 'default',
    }
  } catch {
    return fallback
  }
}

function saveFilters(state: Pick<ListState, 'q' | 'category' | 'draft' | 'sort'>) {
  try {
    const filters: ListFilters = {
      q: state.q,
      category: state.category,
      draft: state.draft,
      sort: state.sort,
    }
    sessionStorage.setItem(FILTER_KEY, JSON.stringify(filters))
  } catch {
    /* sessionStorage 不可用时只在本次渲染内保留 */
  }
}

export async function renderList(root: HTMLElement) {
  const saved = loadFilters()
  const state: ListState = {
    q: saved.q,
    category: saved.category,
    draft: saved.draft,
    categories: [],
    view: loadView(),
    sort: saved.sort,
    articles: [],
    batchMode: false,
    selected: new Set(),
  }

  let batchBusy = false
  // 批量操作条里会被「无选中 / 执行中」禁用的按钮（清空与退出不受影响）
  const batchActionButtons: HTMLButtonElement[] = []

  const selectAllBox = el('input', {
    type: 'checkbox',
    id: 'select-all',
    'aria-label': t('list.selectAllAria'),
  })

  const batchToggle = el('button', {
    class: 'btn',
    id: 'batch-toggle',
    type: 'button',
    'aria-pressed': 'false',
    title: t('list.enableBatchTitle'),
    onclick: () => setBatchMode(!state.batchMode),
  }, [t('list.batchAction')])

  // 批量分类用哨兵值：选完一次后会复位到它，才能再次选择「未分类」（值为空串）
  const CATEGORY_NONE = '__none__'
  const batchCategory: SelectControl = createSelect({
    id: 'batch-category',
    title: t('list.batchCategoryTitle'),
    options: [{ value: CATEGORY_NONE, label: t('list.batchCategoryPlaceholder') }],
    value: CATEGORY_NONE,
    onChange: (value: string) => {
      if (value === CATEGORY_NONE) return
      void runBatch('category', value)
    },
  })

  const batchCount = el('span', { class: 'batch-count', id: 'batch-count' })
  const batchErrors = el('div', { class: 'batch-errors', id: 'batch-errors', hidden: true })

  function batchButton(label: string, action: string, cls = '') {
    const btn = el('button', {
      class: `btn btn-sm ${cls}`.trim(),
      type: 'button',
      disabled: true,
      onclick: () => void runBatch(action),
    }, [label]) as HTMLButtonElement
    batchActionButtons.push(btn)
    return btn
  }

  const batchBar = el('div', { class: 'batch-bar', id: 'batch-bar', hidden: true }, [
    el('span', { class: 'batch-title' }, [t('list.batchAction')]),
    batchCount,
    el('label', { class: 'select-all', title: t('list.selectAllAria') }, [
      selectAllBox,
      el('span', {}, [t('list.selectAll')]),
    ]),
    el('button', {
      class: 'btn btn-sm',
      id: 'batch-clear',
      type: 'button',
      onclick: () => clearSelection(),
    }, [t('list.clear')]),
    el('span', { class: 'batch-sep' }),
    batchCategory,
    batchButton(t('list.pin'), 'pin'),
    batchButton(t('list.unpin'), 'unpin'),
    batchButton(t('list.setDraft'), 'draft'),
    batchButton(t('list.publish'), 'publish'),
    el('span', { class: 'batch-sep' }),
    batchButton(t('list.exportMarkdown'), 'export'),
    batchButton(t('list.batchDelete'), 'delete', 'btn-danger'),
  ])

  root.append(
    pageHeader(
      'list',
      el('button', { class: 'btn btn-primary', id: 'btn-new', onclick: () => openNewModal(root, state.categories) }, [
        t('list.newPost'),
      ]),
    ),
    el('main', { class: 'cms-main' }, [
      el('div', { class: 'cms-toolbar' }, [
        el('input', {
          class: 'input input-search',
          type: 'search',
          placeholder: t('list.searchPlaceholder'),
          value: state.q,
          oninput: (e: Event) => {
            state.q = (e.target as HTMLInputElement).value
            saveFilters(state)
            debouncedReload()
          },
        }),
        createSelect({
          id: 'filter-category',
          // 先占位再等 /api/meta 填真实分类，避免加载完成前宽度跳一下
          options: [{ value: '', label: t('list.allCategories') }],
          onChange: (v: string) => {
            state.category = v
            saveFilters(state)
            reload()
          },
        }),
        createSelect({
          id: 'filter-draft',
          value: state.draft,
          options: [
            { value: 'all', label: t('list.allStatus') },
            { value: 'published', label: t('list.published') },
            { value: 'drafts', label: t('list.drafts') },
          ],
          onChange: (v: string) => {
            state.draft = v
            saveFilters(state)
            reload()
          },
        }),
        createSelect({
          id: 'sort-by',
          title: t('list.sortTitle'),
          value: state.sort,
          options: [
            { value: 'default', label: t('list.sortDefault') },
            { value: 'date-desc', label: t('list.sortDateDesc') },
            { value: 'date-asc', label: t('list.sortDateAsc') },
            { value: 'title-asc', label: t('list.sortTitleAsc') },
            { value: 'title-desc', label: t('list.sortTitleDesc') },
            { value: 'path-asc', label: t('list.sortPathAsc') },
            { value: 'path-desc', label: t('list.sortPathDesc') },
            { value: 'category-asc', label: t('list.sortCategoryAsc') },
          ],
          onChange: (v: string) => {
            state.sort = v
            saveFilters(state)
            renderListItems(state.articles)
          },
        }),
        el('div', { class: 'view-toggle', role: 'group', title: t('list.viewToggleTitle') }, [
          el('button', {
            class: 'view-btn' + (state.view === 'card' ? ' active' : ''),
            id: 'view-card',
            onclick: () => setView('card'),
          }, [t('list.viewCard')]),
          el('button', {
            class: 'view-btn' + (state.view === 'table' ? ' active' : ''),
            id: 'view-table',
            onclick: () => setView('table'),
          }, [t('list.viewTable')]),
        ]),
        batchToggle,
        el('span', { class: 'cms-count', id: 'count' }),
      ]),
      batchBar,
      batchErrors,
      el('div', { class: 'article-list' + (state.view === 'table' ? ' is-table' : ''), id: 'article-list' }),
      el('div', { class: 'cms-empty', id: 'empty', hidden: true }, [
        t('list.empty'),
      ]),
    ]),
  )

  let timer = 0
  function debouncedReload() {
    clearTimeout(timer)
    timer = window.setTimeout(reload, 250)
  }

  function setView(view: ViewMode) {
    state.view = view
    try {
      localStorage.setItem(VIEW_KEY, view)
    } catch {
      /* localStorage 不可用时忽略 */
    }
    const cardBtn = root.querySelector('#view-card') as HTMLButtonElement | null
    const tableBtn = root.querySelector('#view-table') as HTMLButtonElement | null
    if (cardBtn) cardBtn.classList.toggle('active', view === 'card')
    if (tableBtn) tableBtn.classList.toggle('active', view === 'table')
    const listEl = root.querySelector('#article-list') as HTMLElement
    listEl.classList.toggle('is-table', view === 'table')
    renderListItems(state.articles)
  }

  // 批量模式：默认关闭（列表里没有多选框，也没有批量操作条），点顶部「批量操作」才开启
  function setBatchMode(on: boolean) {
    if (state.batchMode === on) return
    state.batchMode = on
    if (!on) clearSelection()
    batchToggle.textContent = on ? t('list.exitBatch') : t('list.batchAction')
    batchToggle.classList.toggle('is-active', on)
    batchToggle.setAttribute('aria-pressed', String(on))
    batchToggle.title = on ? t('list.exitBatchTitle') : t('list.enableBatchTitle')
    renderListItems(state.articles)
  }

  async function reload() {
    try {
      const { articles } = await api.list({
        q: state.q,
        category: state.category,
        draft: state.draft,
      })
      state.articles = articles
      renderListItems(articles)
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }

  // ---------------- 多选 ----------------

  function visiblePaths() {
    return state.articles.map((a) => a.path)
  }

  // 切换筛选 / 刷新后只保留当前列表里仍可见的选中项，避免批量操作误伤不可见文章
  function pruneSelection() {
    const visible = new Set(visiblePaths())
    for (const path of [...state.selected]) {
      if (!visible.has(path)) state.selected.delete(path)
    }
  }

  function syncRowSelection(path: string) {
    const nodes = root.querySelectorAll<HTMLElement>('[data-path]')
    nodes.forEach((node) => {
      if (node.dataset.path !== path) return
      const selected = state.selected.has(path)
      node.classList.toggle('is-selected', selected)
      const box = node.querySelector<HTMLInputElement>('input[type="checkbox"]')
      if (box) box.checked = selected
    })
  }

  // 全选 / 清空时一次性刷新所有行，避免按行逐个 querySelectorAll
  function syncAllRows() {
    const nodes = root.querySelectorAll<HTMLElement>('[data-path]')
    nodes.forEach((node) => {
      const selected = state.selected.has(node.dataset.path || '')
      node.classList.toggle('is-selected', selected)
      const box = node.querySelector<HTMLInputElement>('input[type="checkbox"]')
      if (box) box.checked = selected
    })
  }

  function updateBatchUi() {
    const count = state.selected.size
    batchCount.textContent = t('list.selectedCount', { count })
    batchBar.hidden = !state.batchMode
    if (!state.batchMode || count === 0) batchErrors.hidden = true
    syncBatchButtons()

    const paths = visiblePaths()
    const selectedVisible = paths.filter((p) => state.selected.has(p)).length
    const all = paths.length > 0 && selectedVisible === paths.length
    const some = selectedVisible > 0 && selectedVisible < paths.length
    for (const box of [selectAllBox, root.querySelector<HTMLInputElement>('#table-select-all')]) {
      if (!box) continue
      box.checked = all
      box.indeterminate = some
    }
  }

  // 没有选中项或正在执行批量动作时禁用动作按钮（清空 / 退出始终可用）
  function syncBatchButtons() {
    const disabled = batchBusy || state.selected.size === 0
    for (const btn of batchActionButtons) btn.disabled = disabled
  }

  function toggleSelect(path: string, checked: boolean) {
    if (checked) state.selected.add(path)
    else state.selected.delete(path)
    syncRowSelection(path)
    updateBatchUi()
  }

  function toggleSelectAll(checked: boolean) {
    const paths = visiblePaths()
    if (checked) for (const path of paths) state.selected.add(path)
    else state.selected.clear()
    syncAllRows()
    updateBatchUi()
  }

  function clearSelection() {
    state.selected.clear()
    syncAllRows()
    batchCategory.value = CATEGORY_NONE
    batchErrors.hidden = true
    updateBatchUi()
  }

  function showBatchErrors(failed: { path: string; error: string }[]) {
    batchErrors.textContent = ''
    batchErrors.append(
      el('div', { class: 'batch-errors-title' }, [t('list.batchFailedTitle', { count: failed.length })]),
    )
    for (const item of failed) {
      batchErrors.append(el('div', { class: 'batch-error-row' }, [t('list.batchErrorRow', { path: item.path, error: item.error })]))
    }
    batchErrors.hidden = false
  }

  function setBatchBusy(busy: boolean) {
    batchBusy = busy
    syncBatchButtons()
  }

  // ---------------- 批量动作 ----------------

  async function runBatch(action: string, value?: string) {
    if (batchBusy) return
    const paths = [...state.selected]
    if (!paths.length) return

    if (action === 'export') {
      const a = el('a', { href: api.batchExportUrl(paths), download: '' })
      document.body.append(a)
      a.click()
      a.remove()
      toast(t('list.exporting', { count: paths.length }))
      return
    }

    if (action === 'delete') {
      if (
        !window.confirm(
          t('list.confirmBatchDelete', { count: paths.length }),
        )
      ) {
        return
      }
      batchBusy = true
      setBatchBusy(true)
      const failed: { path: string; error: string }[] = []
      let ok = 0
      for (const path of paths) {
        try {
          await api.remove(path)
          ok++
        } catch (e) {
          failed.push({ path, error: (e as Error).message })
        }
      }
      state.selected = new Set(failed.map((f) => f.path))
      batchBusy = false
      setBatchBusy(false)
      if (failed.length) {
        showBatchErrors(failed)
        toast(t('list.batchPartial', { ok, failed: failed.length }), 'error')
      } else {
        toast(t('list.batchDeletedOk', { count: ok }))
      }
      await reload()
      updateBatchUi()
      return
    }

    batchBusy = true
    setBatchBusy(true)
    try {
      const res = await api.batchUpdate(paths, action, value)
      const failed = res.failed || []
      if (failed.length) {
        showBatchErrors(failed)
        toast(t('list.batchPartial', { ok: res.ok, failed: failed.length }), 'error')
        // 成功的路径移出选中集合，失败项保持选中方便重试
        const failedPaths = new Set(failed.map((f) => f.path))
        state.selected = new Set(paths.filter((p) => failedPaths.has(p)))
      } else {
        const label =
          action === 'category'
            ? value
              ? t('list.batchCategoryChanged', { count: res.ok, value })
              : t('list.batchCategoryCleared', { count: res.ok })
            : t('list.batchUpdated', { count: res.ok })
        toast(label)
        state.selected.clear()
        batchErrors.hidden = true
      }
      batchCategory.value = CATEGORY_NONE
      await reload()
      updateBatchUi()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      batchBusy = false
      setBatchBusy(false)
    }
  }

  function renderListItems(articles: ArticleSummary[]) {
    const sorted = sortArticles(articles, state.sort)
    const listEl = root.querySelector('#article-list') as HTMLElement
    const emptyEl = root.querySelector('#empty') as HTMLElement
    const countEl = root.querySelector('#count') as HTMLElement
    pruneSelection()
    listEl.innerHTML = ''
    listEl.classList.toggle('is-batch', state.batchMode)
    emptyEl.hidden = sorted.length > 0
    countEl.textContent = t('list.totalCount', { count: sorted.length })

    const ui: ListUi = {
      batchMode: state.batchMode,
      isSelected: (path) => state.selected.has(path),
      toggle: toggleSelect,
      allSelected: () => sorted.length > 0 && sorted.every((a) => state.selected.has(a.path)),
      someSelected: () => sorted.some((a) => state.selected.has(a.path)),
      toggleAll: toggleSelectAll,
    }

    if (state.view === 'table') {
      const wrap = articleTable(sorted, () => reload(), ui)
      listEl.append(wrap)
      fitTableColumns(wrap, tableColumns(state.batchMode))
    } else for (const a of sorted) listEl.append(articleCard(a, ui))
    updateBatchUi()
  }

  async function loadMeta() {
    try {
      const meta = await api.meta()
      state.categories = meta.categories.map((c) => c.name)
      const sel = root.querySelector('#filter-category') as SelectControl | null
      sel?.setOptions([
        { value: '', label: t('list.allCategories') },
        ...meta.categories.map((c) => ({ value: c.name, label: `${c.name} (${c.count})` })),
      ], state.category)
      // 上次选中的分类可能已被删掉 / 改名：下拉归一化到「全部分类」后同步 state 并重新拉列表
      const normalized = sel?.value ?? ''
      if (sel && normalized !== state.category) {
        state.category = normalized
        saveFilters(state)
        void reload()
      }
      batchCategory.setOptions(
        [
          { value: CATEGORY_NONE, label: t('list.batchCategoryPlaceholder') },
          { value: '', label: t('list.uncategorized') },
          ...meta.categories.map((c) => ({ value: c.name, label: c.name })),
        ],
        CATEGORY_NONE,
      )
    } catch {
      /* meta 加载失败不影响列表 */
    }
  }

  selectAllBox.addEventListener('change', () => toggleSelectAll(selectAllBox.checked))

  await Promise.all([loadMeta(), reload()])

  let fitRaf = 0
  const onWindowResize = () => {
    cancelAnimationFrame(fitRaf)
    fitRaf = requestAnimationFrame(() => {
      const wrap = root.querySelector('.table-wrap') as HTMLElement | null
      if (wrap) fitTableColumns(wrap, tableColumns(state.batchMode))
    })
  }
  window.addEventListener('resize', onWindowResize)
  ;(root as AppRoot).__cleanup = () => {
    window.removeEventListener('resize', onWindowResize)
    clearTimeout(timer)
    cancelAnimationFrame(fitRaf)
  }
}

// ---------------- 排序 ----------------

// 中文排序（拼音 + 数字感知）；sensitivity: base 忽略大小写与变音
const collator = new Intl.Collator('zh-Hans-CN', { numeric: true, sensitivity: 'base' })

function sortArticles(articles: ArticleSummary[], sort: string): ArticleSummary[] {
  const list = [...articles]
  const titleKey = (a: ArticleSummary) => a.title || a.path || ''

  // 日期排序：无日期的文章恒排末尾，再按方向比较，最后用路径兜底保证稳定
  const byDate = (a: ArticleSummary, b: ArticleSummary, dir: 1 | -1) => {
    const da = a.pubDate || ''
    const db = b.pubDate || ''
    if (!da && !db) return collator.compare(a.path, b.path)
    if (!da) return 1
    if (!db) return -1
    return dir * da.localeCompare(db) || collator.compare(a.path, b.path)
  }

  switch (sort) {
    case 'date-asc':
      return list.sort((a, b) => byDate(a, b, 1))
    case 'date-desc':
      return list.sort((a, b) => byDate(a, b, -1))
    case 'title-asc':
      return list.sort((a, b) => collator.compare(titleKey(a), titleKey(b)) || collator.compare(a.path, b.path))
    case 'title-desc':
      return list.sort((a, b) => collator.compare(titleKey(b), titleKey(a)) || collator.compare(a.path, b.path))
    case 'path-asc':
      return list.sort((a, b) => collator.compare(a.path, b.path))
    case 'path-desc':
      return list.sort((a, b) => collator.compare(b.path, a.path))
    case 'category-asc':
      return list.sort(
        (a, b) =>
          collator.compare(a.category || '', b.category || '') || collator.compare(titleKey(a), titleKey(b)),
      )
    default:
      // 默认：置顶优先，其次发布日期倒序，最后路径兜底
      return list.sort(
        (a, b) =>
          (b.pinTop - a.pinTop) ||
          (b.pubDate || '').localeCompare(a.pubDate || '') ||
          collator.compare(a.path, b.path),
      )
  }
}

// ---------------- 卡片视图 ----------------

function articleCard(a: ArticleSummary, ui: ListUi) {
  const badges: (HTMLElement | string)[] = []
  if (a.draft) badges.push(el('span', { class: 'badge badge-draft' }, [t('list.badgeDraft')]))
  if (a.private) badges.push(el('span', { class: 'badge badge-private' }, [t('list.badgePrivate')]))
  if (a.pinTop) badges.push(el('span', { class: 'badge badge-pin' }, [t('list.badgePinned')]))
  for (const lang of a.langs) badges.push(el('span', { class: 'badge badge-lang' }, [lang]))

  // 多选框只在批量模式下渲染；平时卡片保持原有的 16px 内边距
  const check = ui.batchMode
    ? el('input', {
        type: 'checkbox',
        class: 'card-check',
        checked: ui.isSelected(a.path),
        'aria-label': t('list.selectPostAria', { title: a.title || a.path }),
        onclick: (e: Event) => e.stopPropagation(),
        onchange: (e: Event) => ui.toggle(a.path, (e.target as HTMLInputElement).checked),
      })
    : null

  return el(
    'div',
    {
      class: 'article-card-wrap' + (ui.isSelected(a.path) ? ' is-selected' : ''),
      'data-path': a.path,
    },
    [
      check,
      el('a', {
        class: 'article-card',
        href: `#/edit/${encodePath(a.path)}`,
        // 批量模式下点卡片是勾选，不跳转编辑器
        onclick: (e: Event) => {
          if (!ui.batchMode) return
          e.preventDefault()
          ui.toggle(a.path, !ui.isSelected(a.path))
        },
        onkeydown: (e: KeyboardEvent) => {
          if (ui.batchMode && e.key === 'Enter') {
            e.preventDefault()
            ui.toggle(a.path, !ui.isSelected(a.path))
          }
        },
      }, [
        el('div', { class: 'article-card-head' }, [
          el('span', { class: 'article-card-title' }, [a.title || a.path]),
          el('div', { class: 'article-card-badges' }, badges),
        ]),
        el('div', { class: 'article-card-meta' }, [
          a.category ? el('span', { class: 'tag' }, [a.category]) : null,
          el('span', {}, [a.pubDate || '—']),
          el('span', { class: 'article-card-path' }, [a.path]),
        ]),
        a.description ? el('p', { class: 'article-card-desc' }, [a.description]) : null,
      ]),
    ],
  )
}

// ---------------- 表格视图 ----------------

// 列定义：min/max 为列宽自适应时的下限与上限（px），列宽由 fitTableColumns 按内容分配
const TABLE_COLUMNS: { key: string; label: () => string; min: number; max: number }[] = [
  { key: 'select', label: () => '', min: 44, max: 44 },
  { key: 'title', label: () => t('list.colTitle'), min: 200, max: 520 },
  { key: 'category', label: () => t('list.colCategory'), min: 88, max: 160 },
  { key: 'status', label: () => t('list.colStatus'), min: 104, max: 132 },
  { key: 'langs', label: () => t('list.colLangs'), min: 106, max: 150 },
  { key: 'date', label: () => t('list.colDate'), min: 96, max: 124 },
  { key: 'path', label: () => t('list.colPath'), min: 150, max: 340 },
  { key: 'actions', label: () => t('list.colActions'), min: 110, max: 118 },
]

// 批量模式下才有多选列；列宽分配必须跟着同一份列定义走
function tableColumns(batchMode: boolean) {
  return batchMode ? TABLE_COLUMNS : TABLE_COLUMNS.filter((c) => c.key !== 'select')
}

function articleTable(articles: ArticleSummary[], onChanged: () => void, ui: ListUi) {
  const columns = tableColumns(ui.batchMode)
  const selectAll = el('input', {
    type: 'checkbox',
    id: 'table-select-all',
    'aria-label': t('list.selectAllAria'),
    checked: ui.allSelected(),
    indeterminate: ui.someSelected() && !ui.allSelected(),
    onchange: (e: Event) => ui.toggleAll((e.target as HTMLInputElement).checked),
  })
  const tbody = el('tbody')
  for (const a of articles) tbody.append(articleRow(a, onChanged, ui))
  const table = el('table', { class: 'article-table' }, [
    el('colgroup', {}, columns.map((c) => el('col', { class: `col-${c.key}` }))),
    el('thead', {}, [
      el('tr', {}, columns.map((c) => {
        if (c.key === 'select') return el('th', { class: 'select-col' }, [selectAll])
        return c.key === 'actions'
          ? el('th', { class: 'actions' }, [c.label()])
          : el('th', {}, [c.label()])
      })),
    ]),
    tbody,
  ])
  return el('div', { class: 'table-wrap' }, [table])
}

// 列宽自适应：先量出每列内容的自然宽度，再在容器宽度内分配；可伸缩列主要是标题与路径。
function fitTableColumns(wrap: HTMLElement, columns = TABLE_COLUMNS) {
  const table = wrap.querySelector<HTMLTableElement>('table.article-table')
  if (!table) return
  const cols = Array.from(table.querySelectorAll<HTMLTableColElement>('colgroup > col'))
  const heads = Array.from(table.querySelectorAll<HTMLElement>('thead > tr > th'))
  if (cols.length !== columns.length || heads.length !== columns.length) return

  // 临时取消宽度约束，让浏览器按内容（不换行）排一次，量出各列自然宽度
  table.style.tableLayout = 'auto'
  table.style.width = 'max-content'
  for (const col of cols) col.style.width = ''
  const measured = heads.map((th) => th.getBoundingClientRect().width)
  // 拿不到布局信息时（如非浏览器环境）恢复浏览器默认的自动布局
  if (!measured.some((w) => w > 0)) {
    table.style.tableLayout = ''
    table.style.width = ''
    table.style.minWidth = ''
    return
  }
  const natural = measured.map((w, i) =>
    Math.min(Math.max(w, columns[i].min), columns[i].max),
  )

  const mins = columns.map((c) => c.min)
  const totalMin = mins.reduce((a, b) => a + b, 0)
  const totalNatural = natural.reduce((a, b) => a + b, 0)
  // 容器比最小列宽之和还窄时，表格保持最小宽度，由 .table-wrap 横向滚动
  const available = Math.max(wrap.clientWidth || totalNatural, totalMin)

  let widths: number[]
  if (totalNatural <= available) {
    // 内容比容器窄：按内容比例摊掉多余空间，铺满整行
    const extra = available - totalNatural
    widths = natural.map((w) => w + (extra * w) / totalNatural)
  } else {
    // 需要收缩：各列先保底最小宽度，余下空间按“可压缩量”比例分配
    const slack = natural.map((w, i) => Math.max(0, w - mins[i]))
    const totalSlack = slack.reduce((a, b) => a + b, 0)
    const budget = available - totalMin
    widths = natural.map((_, i) => mins[i] + (totalSlack > 0 ? (budget * slack[i]) / totalSlack : 0))
  }

  table.style.minWidth = `${totalMin}px`
  table.style.tableLayout = 'fixed'
  table.style.width = '100%'
  cols.forEach((col, i) => {
    col.style.width = `${(widths[i] / available) * 100}%`
  })
}

function articleRow(a: ArticleSummary, onChanged: () => void, ui: ListUi) {
  const badges: (HTMLElement | string)[] = []
  if (a.draft) badges.push(el('span', { class: 'badge badge-draft' }, [t('list.badgeDraft')]))
  if (a.private) badges.push(el('span', { class: 'badge badge-private' }, [t('list.badgePrivate')]))
  if (a.pinTop) badges.push(el('span', { class: 'badge badge-pin' }, [t('list.badgePinned')]))
  const langs = a.langs.map((l) => el('span', { class: 'badge badge-lang' }, [l]))

  const check = ui.batchMode
    ? el('input', {
        type: 'checkbox',
        class: 'row-check',
        checked: ui.isSelected(a.path),
        'aria-label': t('list.selectPostAria', { title: a.title || a.path }),
        onclick: (e: Event) => e.stopPropagation(),
        onchange: (e: Event) => ui.toggle(a.path, (e.target as HTMLInputElement).checked),
      })
    : null

  return el('tr', {
    class: 'article-table-row' + (ui.isSelected(a.path) ? ' is-selected' : ''),
    role: 'link',
    tabindex: '0',
    title: t('list.editPostTitle', { path: a.path }),
    'data-path': a.path,
    // 批量模式下点整行是「选中」；平时才是打开编辑器
    onclick: () => {
      if (ui.batchMode) ui.toggle(a.path, !ui.isSelected(a.path))
      else navigate(`#/edit/${encodePath(a.path)}`)
    },
    onkeydown: (e: KeyboardEvent) => {
      // 焦点在复选框 / 操作按钮上时 Enter 不跳转
      if (e.key === 'Enter' && !(e.target as HTMLElement).closest('button, input, label')) {
        if (ui.batchMode) ui.toggle(a.path, !ui.isSelected(a.path))
        else navigate(`#/edit/${encodePath(a.path)}`)
      }
    },
  }, [
    check ? el('td', { class: 'select-col', onclick: (e: Event) => e.stopPropagation() }, [check]) : null,
    el('td', {}, [
      el('div', { class: 'article-table-title' }, [a.title || a.path]),
      a.description ? el('div', { class: 'article-table-desc' }, [a.description]) : null,
    ]),
    el('td', {}, [a.category ? el('span', { class: 'tag' }, [a.category]) : null]),
    el('td', {}, badges),
    el('td', {}, langs),
    el('td', {}, [a.pubDate || '—']),
    el('td', { class: 'path' }, [a.path]),
    actionsCell(a, onChanged),
  ])
}

// ---------------- 表格行内操作 ----------------

function actionsCell(a: ArticleSummary, onChanged: () => void) {
  const pinBtn = rowActionBtn(
    '<path d="M12 17v5"/><path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z"/>',
    a.pinTop ? t('list.unpin') : t('list.pin'),
    a.pinTop ? 'active' : '',
    () => togglePin(a, onChanged),
  )
  const draftBtn = rowActionBtn(
    '<path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/>',
    a.draft ? t('list.rowMarkPublished') : t('list.rowMarkDraft'),
    a.draft ? 'active' : '',
    () => toggleDraft(a, onChanged),
  )
  const delBtn = rowActionBtn(
    '<path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M10 11v6"/><path d="M14 11v6"/>',
    t('list.deletePost'),
    'row-act-danger',
    () => doRowDelete(a, onChanged),
  )
  return el('td', { class: 'actions' }, [pinBtn, draftBtn, delBtn])
}

// 行内操作按钮：阻止冒泡，避免触发整行的跳转
function rowActionBtn(iconPath: string, title: string, cls: string, onClick: () => void) {
  const span = document.createElement('span')
  span.innerHTML = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPath}</svg>`
  return el('button', {
    class: `row-act ${cls}`.trim(),
    title,
    type: 'button',
    onclick: (e: Event) => {
      e.stopPropagation()
      onClick()
    },
  }, [span])
}

// 切换置顶 / 草稿：写入该文章全部语言版本的 frontmatter
async function setFlag(
  a: ArticleSummary,
  key: 'pinTop' | 'draft',
  value: number | boolean,
  onChanged: () => void,
  onMsg: string,
  offMsg: string,
) {
  try {
    const detail = await api.get(a.path)
    for (const lang of Object.keys(detail.files)) {
      const f = detail.files[lang]
      ;(f.data as Record<string, unknown>)[key] = value
      await api.save(a.path, lang, { data: f.data, body: f.content })
    }
    toast(value ? onMsg : offMsg)
    onChanged()
  } catch (e) {
    toast((e as Error).message, 'error')
  }
}

function togglePin(a: ArticleSummary, onChanged: () => void) {
  return setFlag(a, 'pinTop', a.pinTop ? 0 : 1, onChanged, t('list.toastPinned'), t('list.toastUnpinned'))
}

function toggleDraft(a: ArticleSummary, onChanged: () => void) {
  return setFlag(a, 'draft', !a.draft, onChanged, t('list.toastDraft'), t('list.toastPublished'))
}

async function doRowDelete(a: ArticleSummary, onChanged: () => void) {
  if (!window.confirm(t('list.confirmDelete', { title: a.title || a.path }))) {
    return
  }
  try {
    await api.remove(a.path)
    toast(t('list.deleted'))
    onChanged()
  } catch (e) {
    toast((e as Error).message, 'error')
  }
}
