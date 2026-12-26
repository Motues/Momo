// audit.js — pnpm momo audit：统计构建产物的首屏体积指标，用于优化前后对比
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  c,
  fail,
  formatBytes,
  fromRoot,
  listFiles,
  log,
  pathExists,
  pathSize,
  readJson,
  writeJson,
} from '../lib.js'
import { msg } from '../i18n.js'

const FONT_EXT = /\.(woff2?|ttf|otf|eot)$/i
const LINK_TAG_RE = /<link\b[^>]*>/gi
const SCRIPT_TAG_RE = /<script\b[^>]*>/gi
const REL_RE = /rel\s*=\s*["']([^"']+)["']/i
const HREF_RE = /href\s*=\s*["']([^"']+)["']/i
const SRC_RE = /src\s*=\s*["']([^"']+)["']/i

/** 统计字符串里某个正则的匹配次数 */
function countMatches(text, re) {
  return (text.match(re) ?? []).length
}

/** 把 HTML 里的资源地址还原成 dist 下的绝对路径；第三方地址返回 null */
function resolveAsset(href, distDir) {
  const clean = href.split(/[?#]/)[0]
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(clean) || clean.startsWith('//')) return null
  return join(distDir, clean.replace(/^\//, ''))
}

/** 解析单个 HTML 页面：阻塞/非阻塞样式表、外链脚本、内联脚本、类名用量 */
async function auditPage(relPath, distDir) {
  const file = join(distDir, relPath)
  if (!(await pathExists(file))) return null

  const html = await readFile(file, 'utf8')

  // <noscript> 里的样式表只在禁用 JS 时生效，算作非阻塞
  const noscriptRanges = []
  for (const match of html.matchAll(/<noscript\b[^>]*>([\s\S]*?)<\/noscript>/gi)) {
    noscriptRanges.push([match.index, match.index + match[0].length])
  }
  const inNoscript = (index) => noscriptRanges.some(([start, end]) => index >= start && index < end)

  // 同一个 href 可能同时出现在非阻塞链接与 <noscript> 兜底里，按 href 去重
  const sheets = new Map()
  for (const match of html.matchAll(LINK_TAG_RE)) {
    const tag = match[0]
    const rel = (tag.match(REL_RE)?.[1] ?? '').toLowerCase()
    const isStylesheet = rel.includes('stylesheet')
    const isPreloadStyle = rel.includes('preload') && /as\s*=\s*["']style["']/i.test(tag)
    if (!isStylesheet && !isPreloadStyle) continue
    const href = tag.match(HREF_RE)?.[1]
    if (!href) continue
    const deferred = isPreloadStyle || /media\s*=\s*["']print["']/i.test(tag) || inNoscript(match.index)
    const entry = sheets.get(href) ?? { href, deferred: true, asset: resolveAsset(href, distDir) }
    // 只要有一次是阻塞加载，这一份样式表就是阻塞的
    entry.deferred = entry.deferred && deferred
    sheets.set(href, entry)
  }

  const stylesheets = []
  for (const entry of sheets.values()) {
    const exists = entry.asset ? await pathExists(entry.asset) : false
    const css = exists ? await readFile(entry.asset, 'utf8') : ''
    stylesheets.push({
      href: entry.href,
      name: entry.href.split('/').pop(),
      deferred: entry.deferred,
      bytes: exists ? await pathSize(entry.asset) : 0,
      fontFaces: countMatches(css, /@font-face/g),
    })
  }
  stylesheets.sort((a, b) => Number(a.deferred) - Number(b.deferred) || b.bytes - a.bytes)

  const scripts = []
  for (const tag of html.match(SCRIPT_TAG_RE) ?? []) {
    const src = tag.match(SRC_RE)?.[1]
    if (!src) continue
    const asset = resolveAsset(src, distDir)
    const exists = asset ? await pathExists(asset) : false
    scripts.push({ src, bytes: exists ? await pathSize(asset) : 0 })
  }

  const sum = (list, key) => list.reduce((total, item) => total + item[key], 0)
  const blocking = stylesheets.filter((sheet) => !sheet.deferred)
  const deferredSheets = stylesheets.filter((sheet) => sheet.deferred)

  return {
    path: relPath,
    htmlBytes: Buffer.byteLength(html),
    stylesheets,
    blockingCount: blocking.length,
    blockingBytes: sum(blocking, 'bytes'),
    deferredCount: deferredSheets.length,
    deferredBytes: sum(deferredSheets, 'bytes'),
    fontFaceCount: sum(stylesheets, 'fontFaces'),
    blockingFontFaces: sum(blocking, 'fontFaces'),
    scripts,
    scriptCount: scripts.length,
    scriptBytes: sum(scripts, 'bytes'),
    inlineScripts: countMatches(html, /<script(?![^>]*\bsrc=)[^>]*>/gi),
    transitionAll: countMatches(html, /transition-all/g),
    backdrop: countMatches(html, /backdrop-(?:blur|filter)/g),
  }
}

/** 统计 dist 下的字体与 _astro 资源总量 */
async function auditAssets(distDir) {
  const files = await listFiles(distDir).catch(() => [])
  const astroDir = join(distDir, '_astro')
  const fonts = files.filter((file) => FONT_EXT.test(file))
  const astro = files.filter((file) => file.startsWith(astroDir))
  const sumSizes = async (list, filter) => {
    let total = 0
    for (const file of list) {
      if (filter && !filter(file)) continue
      total += await pathSize(file)
    }
    return total
  }
  return {
    distBytes: await sumSizes(files),
    fontFiles: fonts.length,
    fontBytes: await sumSizes(fonts),
    astroCssBytes: await sumSizes(astro, (file) => file.endsWith('.css')),
    astroJsBytes: await sumSizes(astro, (file) => file.endsWith('.js')),
  }
}

/** 找一个有代表性的文章页（优先 intro/comment，其次任意 blog 页） */
async function pickArticlePage(distDir) {
  const preferred = ['blog', 'intro', 'comment', 'index.html'].join('/')
  if (await pathExists(join(distDir, ...preferred.split('/')))) return preferred
  const candidates = (await listFiles(join(distDir, 'blog')).catch(() => []))
    .filter((file) => file.endsWith(`${'index.html'}`))
    .sort()
  if (!candidates.length) return null
  return candidates[0].slice(distDir.length + 1).split('\\').join('/')
}

async function pickPages(distDir) {
  const wanted = [
    'blog/intro/comment/index.html',
    'blog/intro/config/index.html',
    'about/index.html',
    'index.html',
  ]
  const pages = []
  for (const rel of wanted) {
    if (!(await pathExists(join(distDir, ...rel.split('/'))))) continue
    if (pages.includes(rel)) continue
    pages.push(rel)
  }
  const article = await pickArticlePage(distDir)
  if (article && !pages.includes(article)) pages.unshift(article)
  return pages
}

function showReport(report) {
  log.title(msg('构建产物审计', 'Build output audit'))
  log.hint(msg(`dist/ 共 ${formatBytes(report.distBytes)}`, `dist/ total: ${formatBytes(report.distBytes)}`))

  for (const page of report.pages) {
    log.raw()
    log.raw(c.bold(page.path))
    log.table([
      [msg('HTML 体积', 'HTML size'), c.bold(formatBytes(page.htmlBytes))],
      [
        msg('阻塞样式表', 'Blocking stylesheets'),
        msg(`${page.blockingCount} 个 / ${formatBytes(page.blockingBytes)}`, `${page.blockingCount} / ${formatBytes(page.blockingBytes)}`),
      ],
      [
        msg('非阻塞样式表', 'Non-blocking stylesheets'),
        msg(`${page.deferredCount} 个 / ${formatBytes(page.deferredBytes)}`, `${page.deferredCount} / ${formatBytes(page.deferredBytes)}`),
      ],
      [
        msg('其中 @font-face', '@font-face rules'),
        msg(
          `${page.fontFaceCount} 条（阻塞部分 ${page.blockingFontFaces} 条）`,
          `${page.fontFaceCount} (${page.blockingFontFaces} in blocking CSS)`,
        ),
      ],
      [
        msg('外链 JS', 'External JS'),
        msg(`${page.scriptCount} 个 / ${formatBytes(page.scriptBytes)}`, `${page.scriptCount} / ${formatBytes(page.scriptBytes)}`),
      ],
      [msg('内联 <script>', 'Inline <script>'), msg(`${page.inlineScripts} 个`, `${page.inlineScripts}`)],
      ['transition-all', msg(`${page.transitionAll} 处`, `${page.transitionAll}`)],
      [msg('backdrop 模糊', 'backdrop blur'), msg(`${page.backdrop} 处`, `${page.backdrop}`)],
    ])

    if (page.stylesheets.length) {
      log.table(
        page.stylesheets.map((sheet) => [
          c.gray(sheet.name),
          formatBytes(sheet.bytes),
          `@font-face ${sheet.fontFaces}`,
          sheet.deferred ? c.yellow(msg('非阻塞', 'non-blocking')) : '',
        ]),
        { indent: 6, aligns: ['left', 'right', 'left', 'left'] },
      )
    }
  }

  log.raw()
  log.raw(c.bold(msg('全站资源', 'Site assets')))
  log.table([
    [msg('dist 字体文件', 'dist font files'), msg(`${report.fontFiles} 个 / ${formatBytes(report.fontBytes)}`, `${report.fontFiles} / ${formatBytes(report.fontBytes)}`)],
    ['dist/_astro CSS', formatBytes(report.astroCssBytes)],
    ['dist/_astro JS', formatBytes(report.astroJsBytes)],
  ])
}

const SIZE_LABELS = /体积|CSS|JS|字节|HTML|size|bytes/i

/** 只看指标名，不看页面路径（否则 index.html 会让计数项也被当成体积） */
export const isSizeMetric = (key) => {
  const separator = key.indexOf(' · ')
  const label = separator >= 0 ? key.slice(separator + 3) : key
  return SIZE_LABELS.test(label)
}

/** 把审计结果拍平成「指标名 -> 数值」，便于逐项对比 */
export function flatten(data) {
  const out = {}
  for (const page of data.pages ?? []) {
    const prefix = page.path.replace(/\/index\.html$/, '') || 'index'
    out[`${prefix} · ${msg('HTML 体积', 'HTML size')}`] = page.htmlBytes
    out[`${prefix} · ${msg('阻塞 CSS', 'Blocking CSS')}`] = page.blockingBytes
    out[`${prefix} · ${msg('非阻塞 CSS', 'Non-blocking CSS')}`] = page.deferredBytes
    out[`${prefix} · ${msg('阻塞 @font-face', 'Blocking @font-face')}`] = page.blockingFontFaces
    out[`${prefix} · ${msg('外链 JS', 'External JS')}`] = page.scriptBytes
    out[`${prefix} · ${msg('内联 script', 'Inline script')}`] = page.inlineScripts
    out[`${prefix} · transition-all`] = page.transitionAll
    out[`${prefix} · backdrop`] = page.backdrop
  }
  const site = msg('全站', 'Site')
  out[`${site} · ${msg('字体文件数', 'Font files')}`] = data.fontFiles
  out[`${site} · ${msg('字体体积', 'Font size')}`] = data.fontBytes
  out[`${site} · _astro CSS`] = data.astroCssBytes
  out[`${site} · _astro JS`] = data.astroJsBytes
  return out
}

/**
 * 解析 --max-increase 的百分比：只接受非负有限数字
 * @param {unknown} value
 * @returns {{ok: true, value: number} | {ok: false, reason: 'missing'|'invalid'|'negative', raw: string}}
 */
export function parseMaxIncrease(value) {
  const raw = value === undefined || value === null ? '' : String(value).trim()
  if (!raw) return { ok: false, reason: 'missing', raw }
  const percent = Number(raw)
  if (!Number.isFinite(percent)) return { ok: false, reason: 'invalid', raw }
  if (percent < 0) return { ok: false, reason: 'negative', raw }
  return { ok: true, value: percent }
}

/**
 * 对照基线检查体积指标是否超出允许的增长比例
 * 基线缺失的指标不计入违规；基线为 0 且当前值大于 0 直接算超出。
 * @returns {Array<{metric: string, current: number, baseline: number, increase: number, percent: number|null}>}
 */
export function evaluateBudget(current, baseline, maxIncrease) {
  const before = flatten(baseline)
  const after = flatten(current)
  const limit = Number(maxIncrease)
  const violations = []
  if (!Number.isFinite(limit) || limit < 0) return violations

  for (const [metric, currentValue] of Object.entries(after)) {
    if (!isSizeMetric(metric)) continue
    const baselineValue = before[metric]
    // 基线 JSON 可能来自旧版本：缺少的指标不参与预算判断
    if (baselineValue === undefined || baselineValue === null) continue
    const currentNumber = Number(currentValue)
    const baselineNumber = Number(baselineValue)
    if (!Number.isFinite(currentNumber) || !Number.isFinite(baselineNumber)) continue

    const increase = currentNumber - baselineNumber
    if (increase <= 0) continue

    const exceeded = baselineNumber === 0
      ? currentNumber > 0
      : increase * 100 > limit * baselineNumber + 1e-9
    if (!exceeded) continue

    violations.push({
      metric,
      current: currentNumber,
      baseline: baselineNumber,
      increase,
      percent: baselineNumber === 0 ? null : (increase / baselineNumber) * 100,
    })
  }
  return violations
}

/** --max-increase 校验失败时的人读消息 */
function maxIncreaseError(result) {
  if (result.reason === 'missing') {
    return msg('--max-increase 需要一个百分比数值', '--max-increase requires a percentage value')
  }
  if (result.reason === 'negative') {
    return msg(`--max-increase 不能为负数（收到 ${result.raw}）`, `--max-increase cannot be negative (got ${result.raw})`)
  }
  return msg(`--max-increase 必须是数字（收到 ${result.raw}）`, `--max-increase must be a number (got ${result.raw})`)
}

/** 增长量的展示文本：基线为 0 时不显示百分比 */
function budgetIncreaseText(violation) {
  const amount = `+${formatBytes(violation.increase)}`
  if (violation.baseline === 0) return msg(`${amount}（基线为 0）`, `${amount} (baseline is 0)`)
  return `${amount} (${violation.percent.toFixed(1)}%)`
}

/** 人读模式下的体积预算结果 */
function showBudgetReport(violations, maxIncrease) {
  if (!violations.length) {
    log.ok(msg(`体积预算通过：最大增长 ${maxIncrease}%`, `Size budget passed: maximum increase ${maxIncrease}%`))
    return
  }
  log.title(msg(`体积预算超出（最大增长 ${maxIncrease}%）`, `Size budget exceeded (max increase ${maxIncrease}%)`))
  log.table(
    violations.map((violation) => [
      violation.metric,
      c.bold(formatBytes(violation.current)),
      c.gray(formatBytes(violation.baseline)),
      c.red(budgetIncreaseText(violation)),
    ]),
    { aligns: ['left', 'right', 'right', 'right'] },
  )
  log.hint(msg('依次为：当前值 / 基线值 / 增长量', 'Columns: current / baseline / increase'))
}

/** --json 模式下预算信息只写 stderr，保证 stdout 是纯 JSON */
function reportBudgetToStderr(violations, maxIncrease) {
  if (!violations.length) {
    console.error(`${c.green('✓')} ${msg(`体积预算通过：最大增长 ${maxIncrease}%`, `Size budget passed: maximum increase ${maxIncrease}%`)}`)
    return
  }
  console.error(c.red(msg(`体积预算超出（最大增长 ${maxIncrease}%）`, `Size budget exceeded (max increase ${maxIncrease}%)`)))
  for (const violation of violations) {
    console.error(`  ${violation.metric}: ${formatBytes(violation.current)} / ${formatBytes(violation.baseline)} / ${budgetIncreaseText(violation)}`)
  }
  console.error(msg('依次为：当前值 / 基线值 / 增长量', 'Columns: current / baseline / increase'))
}

/** 与基线 JSON 逐项对比，输出「当前 / 基线 / 变化」三列 */
function compareWithBaseline(current, baseline) {
  const before = flatten(baseline)
  const after = flatten(current)

  log.title(msg('与基线对比', 'Comparison with baseline'))
  const rows = []
  for (const [key, value] of Object.entries(after)) {
    const old = before[key]
    const sizeLike = isSizeMetric(key)
    const fmt = (n) => (sizeLike ? formatBytes(n) : String(n))
    if (old === undefined) {
      rows.push([key, fmt(value), c.gray(msg('基线缺少该项', 'Missing from baseline')), ''])
      continue
    }
    const delta = value - old
    const tag = delta === 0
      ? c.gray('±0')
      : delta < 0
        ? c.green(`-${fmt(Math.abs(delta))}`)
        : c.red(`+${fmt(Math.abs(delta))}`)
    rows.push([key, fmt(value), c.gray(fmt(old)), tag])
  }
  log.table(rows, { aligns: ['left', 'right', 'right', 'right'] })

  log.raw()
  log.hint(msg('依次为：当前值 / 基线值 / 变化量（绿色为优化）', 'Columns: current / baseline / change (green means smaller)'))
}

export default {
  name: 'audit',
  summary: msg(
    '统计构建产物的 CSS / JS / 字体体积与页面脚本开销',
    'Measure CSS / JS / font sizes and page script overhead in the build output',
  ),
  usage: msg(
    'pnpm momo audit [--dist <目录>] [--json] [--save <文件>] [--compare <文件>] [--max-increase <百分比>]',
    'pnpm momo audit [--dist <dir>] [--json] [--save <file>] [--compare <file>] [--max-increase <percent>]',
  ),
  details: msg(
    '对 dist/ 做静态统计：页面的外链样式表 / 脚本体积、@font-face 数量、内联脚本数，\n' +
      '以及全站字体文件与 _astro 资源总量。用 --save 存下基线，之后 --compare 一键对比；\n' +
      '再加 --max-increase 可以限制体积指标相对基线的最大增长百分比，超出时退出码为 1。',
    'Statically analyze dist/: linked stylesheet/script sizes, @font-face count, inline script count,\n' +
      'plus total site font files and _astro assets. Use --save to store a baseline and --compare to diff against it;\n' +
      'add --max-increase to cap how much size metrics may grow over the baseline (exit code 1 when exceeded).',
  ),
  options: {
    dist: { type: 'string', desc: msg('构建产物目录，默认 dist', 'Build output directory (default: dist)') },
    json: { type: 'boolean', desc: msg('以 JSON 输出（便于脚本消费）', 'Output JSON (for scripts)') },
    save: { type: 'string', desc: msg('把本次结果写入指定 JSON 文件（作为基线）', 'Write this result to a JSON file (as a baseline)') },
    compare: { type: 'string', desc: msg('与指定的基线 JSON 文件对比', 'Compare with a baseline JSON file') },
    'max-increase': {
      type: 'string',
      desc: msg('与基线相比允许的最大增长百分比（需要 --compare）', 'Maximum allowed increase percentage over the baseline (requires --compare)'),
    },
  },

  async run({ flags }) {
    const hasBudget = flags['max-increase'] !== undefined
    let maxIncrease = null
    if (hasBudget) {
      if (!flags.compare) {
        fail(msg('--max-increase 需要同时指定 --compare <基线 JSON>', '--max-increase requires --compare <baseline JSON>'))
      }
      const parsed = parseMaxIncrease(flags['max-increase'])
      if (!parsed.ok) fail(maxIncreaseError(parsed))
      maxIncrease = parsed.value
    }

    const distDir = fromRoot(flags.dist || 'dist')
    if (!(await pathExists(distDir))) fail(msg('没有找到构建产物，请先执行 pnpm build', 'Build output not found. Run pnpm build first.'))

    const articleRel = await pickArticlePage(distDir)
    const pages = []
    for (const rel of await pickPages(distDir)) {
      const page = await auditPage(rel, distDir)
      if (page) pages.push(page)
    }

    const result = {
      generatedAt: new Date().toISOString(),
      distDir: flags.dist || 'dist',
      ...(await auditAssets(distDir)),
      pages,
    }

    if (flags.save) {
      await writeJson(fromRoot(flags.save), result)
      // --json 时 stdout 只留 JSON，人读的提示改走 stderr，避免脚本 jq 解析失败
      if (flags.json) console.error(`${c.green('✓')} ${msg(`已写入基线：${flags.save}`, `Baseline written: ${flags.save}`)}`)
      else log.ok(msg(`已写入基线：${flags.save}`, `Baseline written: ${flags.save}`))
    }

    if (flags.json) {
      let baseline = null
      if (hasBudget) {
        baseline = await readJson(fromRoot(flags.compare), null)
        if (!baseline) fail(msg(`无法读取基线文件：${flags.compare}`, `Cannot read baseline file: ${flags.compare}`))
      }
      log.raw(JSON.stringify(result, null, 2))
      if (hasBudget) {
        const violations = evaluateBudget(result, baseline, maxIncrease)
        reportBudgetToStderr(violations, maxIncrease)
        if (violations.length) process.exitCode = 1
      }
      return
    }

    showReport(result)

    let baseline = null
    if (flags.compare) {
      baseline = await readJson(fromRoot(flags.compare), null)
      if (!baseline) fail(msg(`无法读取基线文件：${flags.compare}`, `Cannot read baseline file: ${flags.compare}`))
      log.raw()
      compareWithBaseline(result, baseline)
    }

    if (hasBudget) {
      const violations = evaluateBudget(result, baseline, maxIncrease)
      log.raw()
      showBudgetReport(violations, maxIncrease)
      if (violations.length) process.exitCode = 1
    }
  },
}
