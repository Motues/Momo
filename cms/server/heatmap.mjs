// heatmap.mjs — 首页写作热力图的纯聚合逻辑（不读写文件，便于单测）
export const HEATMAP_WEEKS = 52

// 综合分：字数 + 每篇文章 500 分，避免只有标题没有正文的文章不显示
export const HEATMAP_ARTICLE_WEIGHT = 500

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})/

function pad2(n) {
  return String(n).padStart(2, '0')
}

// 本地日期 YYYY-MM-DD；不要用 toISOString，它按 UTC 取日期
function dayKey(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

// 只取日期部分并校验日历合法性；带时分秒的 pubDate 也按当天计
export function normalizeHeatmapDate(value) {
  if (typeof value !== 'string') return ''
  const match = DAY_RE.exec(value.trim())
  if (!match) return ''
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(year, month - 1, day)
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return ''
  return `${match[1]}-${match[2]}-${match[3]}`
}

function addDays(date, days) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)
}

/**
 * 综合值分档：0 为空，1-4 按相对最大综合值四等分（边界归入较低档）：
 * score * 4 <= max -> 1；score * 2 <= max -> 2；score * 4 <= max * 3 -> 3；其余 -> 4。
 */
export function heatmapLevel(score, maxScore) {
  if (!(score > 0) || !(maxScore > 0)) return 0
  if (score * 4 <= maxScore) return 1
  if (score * 2 <= maxScore) return 2
  if (score * 4 <= maxScore * 3) return 3
  return 4
}

/**
 * 把文章目录聚合为按天数据。articles 每项对应一个文章目录：
 *   { files: { [lang]: { pubDate?: string, words?: number } } }
 * 每个目录只算 1 篇文章；字数取所有语言文件之和；日期取基础语言（zh-cn 优先）的 pubDate。
 */
export function collectHeatmapDays(articles) {
  const byDate = new Map()
  for (const article of articles || []) {
    const files = article?.files || {}
    const langs = Object.keys(files).sort()
    if (!langs.length) continue
    const baseLang = langs.includes('zh-cn') ? 'zh-cn' : langs[0]
    const date = normalizeHeatmapDate(files[baseLang]?.pubDate)
    if (!date) continue
    let words = 0
    for (const lang of langs) {
      const count = Number(files[lang]?.words)
      if (Number.isFinite(count) && count > 0) words += Math.round(count)
    }
    const day = byDate.get(date) || { date, articles: 0, words: 0 }
    day.articles += 1
    day.words += words
    byDate.set(date, day)
  }
  return [...byDate.values()]
}

/**
 * 生成完整 52 周（周日对齐的 52 列 × 7 天）日期序列。
 * 当前周保留到周六，未来日期为空；范围外的文章日期忽略。
 */
export function buildHeatmap(articles, { now = new Date(), weeks = HEATMAP_WEEKS } = {}) {
  const count = Math.max(1, Math.floor(weeks) || HEATMAP_WEEKS)
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const todayKey = dayKey(today)
  const start = addDays(today, -today.getDay() - (count - 1) * 7)
  const dates = []
  for (let i = 0; i < count * 7; i++) dates.push(dayKey(addDays(start, i)))

  const byDate = new Map(collectHeatmapDays(articles).map((day) => [day.date, day]))
  let maxScore = 0
  const days = dates.map((date) => {
    const source = date <= todayKey ? byDate.get(date) : null
    const articleCount = source ? source.articles : 0
    const wordCount = source ? source.words : 0
    const score = wordCount + HEATMAP_ARTICLE_WEIGHT * articleCount
    if (score > maxScore) maxScore = score
    return { date, articles: articleCount, words: wordCount, score, level: 0 }
  })
  for (const day of days) day.level = heatmapLevel(day.score, maxScore)

  return {
    weeks: count,
    start: dates[0],
    end: dates[dates.length - 1],
    today: todayKey,
    maxScore,
    days,
  }
}
