import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildHeatmap,
  collectHeatmapDays,
  heatmapLevel,
  normalizeHeatmapDate,
} from '../server/heatmap.mjs'

const NOW = new Date(2026, 11, 30, 12, 0, 0) // 2026-12-30 周三

function article(pubDate, words, lang = 'zh-cn', extra = {}) {
  return { files: { [lang]: { pubDate, words }, ...extra } }
}

test('热力图固定为周日对齐的 52 周，含当前周且未来日期为空', () => {
  const heatmap = buildHeatmap([], { now: NOW })
  assert.equal(heatmap.weeks, 52)
  assert.equal(heatmap.start, '2026-01-04')
  assert.equal(heatmap.end, '2027-01-02')
  assert.equal(heatmap.today, '2026-12-30')
  assert.equal(heatmap.days.length, 52 * 7)
  assert.equal(heatmap.days[0].date, '2026-01-04')
  // 每列第一格都是周日
  for (let week = 0; week < 52; week++) {
    const [year, month, day] = heatmap.days[week * 7].date.split('-').map(Number)
    assert.equal(new Date(year, month - 1, day).getDay(), 0)
  }
  // 当前周之后的日期为空
  assert.deepEqual(
    heatmap.days.filter((day) => day.date > heatmap.today).map((day) => day.date),
    ['2026-12-31', '2027-01-01', '2027-01-02'],
  )
  for (const day of heatmap.days.filter((d) => d.date > heatmap.today)) {
    assert.deepEqual(day, { date: day.date, articles: 0, words: 0, score: 0, level: 0 })
  }
})

test('任意日期都对齐到当前周的周日列', () => {
  for (const now of [new Date(2026, 0, 4), new Date(2026, 6, 1), new Date(2026, 11, 31)]) {
    const heatmap = buildHeatmap([], { now })
    const [y, m, d] = heatmap.start.split('-').map(Number)
    assert.equal(new Date(y, m - 1, d).getDay(), 0)
    assert.equal(heatmap.days.length, 364)
    assert.equal(heatmap.end, heatmap.days.at(-1).date)
    assert.ok(heatmap.days.some((day) => day.date === heatmap.today))
  }
})

test('按文章目录聚合：双语只算 1 篇，字数合计，日期取基础语言，草稿也计入', () => {
  const articles = [
    // 双语文章：基础语言是 zh-cn（12-30），字数取两个语言文件之和，只算 1 篇
    {
      files: {
        'zh-cn': { pubDate: '2026-12-30', words: 100 },
        en: { pubDate: '2026-12-31', words: 50 },
      },
    },
    // 仅英文的草稿：基础语言是 en，带时分秒按当天计，草稿也计入
    { draft: true, files: { en: { pubDate: '2026-12-30 08:30:00', words: 20 } } },
    // 缺日期 / 非法日期 / 空目录都跳过
    article('', 10),
    article('not-a-date', 10),
    { files: {} },
    // 范围外与未来日期不进统计
    article('2026-01-03', 999),
    article('2026-12-31', 100),
    // 范围第一天
    article('2026-01-04', 10),
  ]
  const heatmap = buildHeatmap(articles, { now: NOW })
  const byDate = new Map(heatmap.days.map((day) => [day.date, day]))

  assert.deepEqual(byDate.get('2026-12-30'), {
    date: '2026-12-30',
    articles: 2,
    words: 170,
    score: 170 + 500 * 2,
    level: 4,
  })
  assert.deepEqual(byDate.get('2026-01-04'), {
    date: '2026-01-04',
    articles: 1,
    words: 10,
    score: 510,
    level: 2,
  })
  // 未来日期即使有文章也保持为空；最大综合分只统计今天及以前
  assert.deepEqual(byDate.get('2026-12-31'), {
    date: '2026-12-31',
    articles: 0,
    words: 0,
    score: 0,
    level: 0,
  })
  assert.equal(heatmap.maxScore, 1170)
  assert.equal(byDate.has('2026-01-03'), false)
})

test('未来文章不参与最大综合分', () => {
  const heatmap = buildHeatmap([article('2026-12-31', 99999)], { now: NOW })
  assert.equal(heatmap.maxScore, 0)
  assert.ok(heatmap.days.every((day) => day.level === 0))
})

test('综合值按相对最大综合值分成 0-4 档', () => {
  assert.equal(heatmapLevel(0, 1000), 0)
  assert.equal(heatmapLevel(100, 0), 0)
  assert.equal(heatmapLevel(250, 1000), 1)
  assert.equal(heatmapLevel(251, 1000), 2)
  assert.equal(heatmapLevel(500, 1000), 2)
  assert.equal(heatmapLevel(501, 1000), 3)
  assert.equal(heatmapLevel(750, 1000), 3)
  assert.equal(heatmapLevel(751, 1000), 4)
  assert.equal(heatmapLevel(1000, 1000), 4)
})

test('日期归一化兼容带时分秒的 pubDate 并校验日历', () => {
  assert.equal(normalizeHeatmapDate('2026-12-30'), '2026-12-30')
  assert.equal(normalizeHeatmapDate('2026-12-30 23:59:59'), '2026-12-30')
  assert.equal(normalizeHeatmapDate('2024-02-29'), '2024-02-29')
  assert.equal(normalizeHeatmapDate('2023-02-29'), '')
  assert.equal(normalizeHeatmapDate(''), '')
  assert.equal(normalizeHeatmapDate(undefined), '')
})

test('collectHeatmapDays 汇总同一日期', () => {
  const days = collectHeatmapDays([article('2026-12-30', 10), article('2026-12-30', 30, 'en')])
  assert.deepEqual(days, [{ date: '2026-12-30', articles: 2, words: 40 }])
})
