import { api } from '../api'
import type { ArticleSummary, Stats, StatsHeatmap } from '../types'
import { el, encodePath, escapeHtml } from '../dom'
import { pageHeader } from './header'
import { openNewModal } from './new-article'
import { intlLocale, t } from '../i18n'

const fmt = new Intl.NumberFormat('zh-CN')
// 星期标签只标周一 / 周三 / 周五，避免 7 行小字过于拥挤
const HEATMAP_WEEKDAY_ROWS = [1, 3, 5]

export async function renderOverview(root: HTMLElement) {
  const main = el('main', { class: 'cms-main' }, [
    el('div', { class: 'cms-empty' }, [t('overview.loading')]),
  ])
  root.append(
    pageHeader(
      'overview',
      el('button', { class: 'btn btn-primary', id: 'btn-new', onclick: () => openNewModal(root, categories) }, [
        t('overview.newPost'),
      ]),
    ),
    main,
  )

  let categories: string[] = []
  try {
    const stats = await api.stats()
    categories = stats.categories.map((c) => c.name)
    main.innerHTML = ''
    renderStats(main, stats)
  } catch (e) {
    main.innerHTML = ''
    main.append(el('div', { class: 'cms-error' }, [escapeHtml((e as Error).message)]))
  }
}

function renderStats(main: HTMLElement, s: Stats) {
  const card = (label: string, value: string, sub = '') =>
    el('div', { class: 'stat-card' }, [
      el('div', { class: 'stat-label' }, [label]),
      el('div', { class: 'stat-value' }, [value]),
      sub ? el('div', { class: 'stat-sub' }, [sub]) : null,
    ])

  const publishPct = s.total ? Math.round((s.published / s.total) * 100) : 0

  main.append(
    el('div', { class: 'stat-grid' }, [
      card(t('overview.totalPosts'), fmt.format(s.total)),
      card(t('overview.published'), fmt.format(s.published), t('overview.publishedPct', { pct: publishPct })),
      card(t('overview.drafts'), fmt.format(s.drafts)),
      card(t('overview.pinned'), fmt.format(s.pinned)),
      card(t('overview.categories'), fmt.format(s.categories.length)),
      card(
        t('overview.words'),
        fmt.format(s.words.total),
        t('overview.wordsBreakdown', {
          cjk: fmt.format(s.words.cjk),
          latin: fmt.format(s.words.latin),
        }),
      ),
    ]),
    heatmapPanel(s.heatmap),
    el('div', { class: 'overview-cols' }, [
      categoryPanel(s),
      langPanel(s),
    ]),
    recentPanel(s),
  )
}

function parseDayKey(key: string) {
  const [year, month, day] = key.split('-').map(Number)
  return new Date(year, month - 1, day)
}

function heatmapPanel(h: StatsHeatmap) {
  const locale = intlLocale()
  const monthFmt = new Intl.DateTimeFormat(locale, { month: 'short' })
  const weekdayFmt = new Intl.DateTimeFormat(locale, { weekday: 'short' })
  const dayFmt = new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })

  // 月份标签放在每月第一周所在列
  const monthLabels: HTMLElement[] = []
  let lastMonth = -1
  for (let week = 0; week < h.weeks; week++) {
    const first = h.days[week * 7]
    if (!first) continue
    const date = parseDayKey(first.date)
    const month = date.getMonth()
    if (month === lastMonth) continue
    lastMonth = month
    monthLabels.push(
      el('span', { class: 'heatmap-month', style: `grid-column: ${week + 1}`, 'aria-hidden': 'true' }, [
        monthFmt.format(date),
      ]),
    )
  }

  // 7 行星期标签，与热力图网格的行一一对应；2024-01-07 是周日
  const weekdayLabels = Array.from({ length: 7 }, (_, row) =>
    el('span', { class: 'heatmap-weekday' }, [
      HEATMAP_WEEKDAY_ROWS.includes(row) ? weekdayFmt.format(new Date(2024, 0, 7 + row)) : '',
    ]),
  )

  const cells = h.days.map((day) => {
    const label = t('overview.heatmapCell', {
      date: dayFmt.format(parseDayKey(day.date)),
      articles: fmt.format(day.articles),
      words: fmt.format(day.words),
    })
    return el('span', {
      class: day.date > h.today ? 'heatmap-cell is-future' : 'heatmap-cell',
      role: 'gridcell',
      'data-level': String(day.level),
      'data-date': day.date,
      title: label,
      'aria-label': label,
    })
  })

  const legend = el('div', { class: 'heatmap-legend' }, [
    el('span', {}, [t('overview.heatmapLess')]),
    ...Array.from({ length: 5 }, (_, level) =>
      el('span', { class: 'heatmap-cell', 'data-level': String(level), 'aria-hidden': 'true' }),
    ),
    el('span', {}, [t('overview.heatmapMore')]),
  ])

  return el('div', { class: 'panel heatmap-panel' }, [
    el('h2', { class: 'panel-title' }, [t('overview.heatmapTitle')]),
    el('div', { class: 'heatmap-scroll' }, [
      el('div', { class: 'heatmap-canvas' }, [
        el('div', { class: 'heatmap-month-row' }, [
          el('span', { class: 'heatmap-weekday-spacer', 'aria-hidden': 'true' }),
          el('div', { class: 'heatmap-months' }, monthLabels),
        ]),
        el('div', { class: 'heatmap-body' }, [
          el('div', { class: 'heatmap-weekdays', 'aria-hidden': 'true' }, weekdayLabels),
          el('div', { class: 'heatmap-grid', role: 'grid', 'aria-label': t('overview.heatmapTitle') }, cells),
        ]),
      ]),
    ]),
    legend,
  ])
}

function categoryPanel(s: Stats) {
  const max = s.categories.length ? s.categories[0].count : 0
  const rows =
    s.categories.length === 0
      ? el('div', { class: 'panel-empty' }, [t('overview.noCategories')])
      : el('div', { class: 'bar-list' }, s.categories.map((c) => barRow(c.name, c.count, max)))
  return el('div', { class: 'panel' }, [
    el('h2', { class: 'panel-title' }, [t('overview.categoryDistribution')]),
    rows,
  ])
}

function barRow(name: string, count: number, max: number) {
  const pct = max ? Math.round((count / max) * 100) : 0
  return el('div', { class: 'bar-row' }, [
    el('span', { class: 'bar-label', title: name }, [name]),
    el('div', { class: 'bar-track' }, [el('div', { class: 'bar-fill', style: `width: ${pct}%` })]),
    el('span', { class: 'bar-count' }, [String(count)]),
  ])
}

function langPanel(s: Stats) {
  const zh = s.langs['zh-cn'] || 0
  const en = s.langs['en'] || 0
  const zhOnly = Math.max(0, zh - s.both)
  const enOnly = Math.max(0, en - s.both)
  const total = Math.max(1, s.total)
  const seg = (w: number, cls: string, title: string) =>
    el('span', { class: cls, title, style: `width: ${(w / total) * 100}%` })

  return el('div', { class: 'panel' }, [
    el('h2', { class: 'panel-title' }, [t('overview.languages')]),
    el('div', { class: 'lang-bar' }, [
      seg(zhOnly, 'lang-seg lang-seg-zh', t('overview.langZhOnlyTitle', { count: zhOnly })),
      seg(s.both, 'lang-seg lang-seg-both', t('overview.langBothTitle', { count: s.both })),
      seg(enOnly, 'lang-seg lang-seg-en', t('overview.langEnOnlyTitle', { count: enOnly })),
    ]),
    el('div', { class: 'lang-legend' }, [
      el('span', { class: 'legend-item' }, [el('i', { class: 'legend-dot lang-seg-zh' }), t('overview.langZh', { count: fmt.format(zh) })]),
      el('span', { class: 'legend-item' }, [el('i', { class: 'legend-dot lang-seg-both' }), t('overview.langBoth', { count: fmt.format(s.both) })]),
      el('span', { class: 'legend-item' }, [el('i', { class: 'legend-dot lang-seg-en' }), t('overview.langEn', { count: fmt.format(en) })]),
    ]),
  ])
}

function recentPanel(s: Stats) {
  const list =
    s.recent.length === 0
      ? el('div', { class: 'panel-empty' }, [t('overview.noPosts')])
      : el('div', { class: 'recent-list' }, s.recent.map((a) => recentItem(a)))
  return el('div', { class: 'panel' }, [
    el('h2', { class: 'panel-title' }, [t('overview.recentPosts')]),
    list,
    s.recent.length > 0 ? el('a', { class: 'recent-more', href: '#/list' }, [t('overview.viewAll')]) : null,
  ])
}

function recentItem(a: ArticleSummary) {
  const badges: (HTMLElement | string)[] = []
  if (a.draft) badges.push(el('span', { class: 'badge badge-draft' }, [t('overview.badgeDraft')]))
  if (a.pinTop) badges.push(el('span', { class: 'badge badge-pin' }, [t('overview.badgePinned')]))
  return el('a', { class: 'recent-item', href: `#/edit/${encodePath(a.path)}` }, [
    el('div', { class: 'recent-main' }, [
      el('div', { class: 'recent-title' }, [a.title || a.path]),
      el('div', { class: 'recent-meta' }, [
        a.category ? el('span', { class: 'tag' }, [a.category]) : null,
        el('span', {}, [a.pubDate || '—']),
        el('span', { class: 'recent-path' }, [a.path]),
      ]),
    ]),
    el('div', { class: 'recent-badges' }, badges),
  ])
}
