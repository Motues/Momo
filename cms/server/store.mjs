// store.mjs — 博客文章文件（src/content/blog/**/*.md）的统一读写层
import matter from 'gray-matter'
import { readdir, readFile, writeFile, mkdir, rm, stat } from 'node:fs/promises'
import { join, dirname, basename, extname, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { recordHistory } from './history-store.mjs'
import { moveToTrash } from './trash.mjs'
import { buildHeatmap } from './heatmap.mjs'
import {
  validateArticleFields,
  articleErrorText,
  localDateString,
  localDateTimeString,
} from '../shared/article-validation.ts'

// 博客内容根目录：cms/server/ -> ../../src/content/blog/
export const BLOG_DIR = fileURLToPath(new URL('../../src/content/blog/', import.meta.url))
const PUBLIC_DIR = fileURLToPath(new URL('../../public/', import.meta.url))

export const LANGS = ['zh-cn', 'en']

// 并发读取上限
const READ_CONCURRENCY = 32

// ---------- 解析结果缓存 ----------
// 以 (mtimeMs, size) 为键：文件没变直接复用解析结果；保存 / 删除路径还会主动失效
const parseCache = new Map() // absPath -> { key, data, words }

// 正文字数：忽略代码块 / 行内代码，中文按字、英文按词粗略统计
function countWords(content) {
  const body = content.replace(/```[\s\S]*?```/g, '').replace(/`[^`]*`/g, '')
  return {
    cjk: (body.match(/[\u4e00-\u9fff]/g) || []).length,
    latin: (body.match(/[A-Za-z0-9]+/g) || []).length,
  }
}

// 用 mtime + 文件大小作为缓存键；文件不存在返回 null
async function fileKey(file) {
  const st = await stat(file).catch(() => null)
  if (!st?.isFile()) return null
  return `${st.mtimeMs}:${st.size}`
}

// 读取并解析单个 markdown（带缓存）
async function loadParsed(file) {
  const key = await fileKey(file)
  if (!key) return null
  const cached = parseCache.get(file)
  if (cached && cached.key === key) return cached
  const raw = await readFile(file, 'utf-8').catch(() => null)
  if (raw === null) return null
  const parsed = matter(raw)
  const entry = { key, data: parsed.data, words: countWords(parsed.content) }
  parseCache.set(file, entry)
  return entry
}

// 有界并发 map，返回值顺序与输入一致
async function mapLimit(items, limit, fn) {
  const results = new Array(items.length)
  let cursor = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const i = cursor++
      results[i] = await fn(items[i], i)
    }
  })
  await Promise.all(workers)
  return results
}

// 手动失效缓存（写入 / 删除路径使用）
function forget(file) {
  parseCache.delete(file)
}

/** 外部（媒体批量改写等）改写文章文件后让解析缓存失效 */
export function invalidateCacheFile(file) {
  forget(file)
}

function forgetUnder(dir) {
  const prefix = dir.endsWith(sep) ? dir : dir + sep
  for (const key of [...parseCache.keys()]) {
    if (key.startsWith(prefix)) parseCache.delete(key)
  }
}

// 校验相对路径（防止目录穿越）
export function safeRel(rel) {
  if (!rel || typeof rel !== 'string') return null
  const normalized = rel.replace(/\\/g, '/').replace(/^\/+/, '')
  if (!normalized || normalized.includes('..') || normalized.includes('\0')) return null
  return normalized
}

export function blogPath(rel) {
  return join(BLOG_DIR, ...rel.split('/'))
}

// 递归收集目录下所有文件；子目录并发读取，拼接顺序与串行 DFS 一致
async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true })
  const jobs = []
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) jobs.push(walk(full))
    else if (entry.isFile()) jobs.push(Promise.resolve([full]))
  }
  const out = []
  for (const job of jobs) out.push(...(await job))
  return out
}

const pad2 = (n) => String(n).padStart(2, '0')

function localDateTime(date) {
  return localDateTimeString(date)
}

function todayLocal() {
  return localDateString()
}

function sha256(text) {
  return createHash('sha256').update(text).digest('hex')
}

function versionOf(raw, st) {
  return { hash: sha256(raw), mtimeMs: st.mtimeMs, size: st.size }
}

// 当前本地时间（到秒），用于 CMS 自动更新 updatedDate
export function nowDateTime(date = new Date()) {
  return localDateTime(date)
}

// 文章日期字符串：兼容 YYYY-MM-DD 与带时分秒的日期；YAML 解析出来的 Date 转成本地时间
export function dateStr(v) {
  if (!v) return ''
  if (v instanceof Date) {
    if (Number.isNaN(v.valueOf())) return ''
    // YAML 把不带时间的 YYYY-MM-DD 解析成 UTC 零点，这里还原成日期本身
    if (
      v.getUTCHours() === 0 &&
      v.getUTCMinutes() === 0 &&
      v.getUTCSeconds() === 0 &&
      v.getUTCMilliseconds() === 0
    ) {
      return v.toISOString().slice(0, 10)
    }
    return localDateTime(v)
  }
  const raw = String(v).trim()
  if (!raw) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw
  const local = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})[ T](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/.exec(raw)
  if (local) {
    return `${local[1]}-${pad2(local[2])}-${pad2(local[3])} ${pad2(local[4])}:${pad2(local[5])}:${pad2(local[6] ?? 0)}`
  }
  const parsed = new Date(raw)
  return Number.isNaN(parsed.valueOf()) ? raw : localDateTime(parsed)
}

// 规范化 frontmatter 字段
export function normalizeData(data) {
  const d = { ...(data || {}) }
  if (d.pubDate) d.pubDate = dateStr(d.pubDate)
  if (d.updatedDate) d.updatedDate = dateStr(d.updatedDate)
  else delete d.updatedDate
  if (typeof d.draft !== 'boolean') d.draft = d.draft ? true : false
  if (typeof d.pinTop !== 'number') d.pinTop = Number(d.pinTop) || 0
  return d
}

// 每篇文章的“基准语言”：优先 zh-cn，否则取排序后的第一个
function baseLangOf(files) {
  const langs = Object.keys(files).sort()
  return { langs, baseLang: langs.includes('zh-cn') ? 'zh-cn' : langs[0] }
}

// 单次遍历目录，把 .md 文件按“文章路径 -> 语言版本文件”分组
async function collectArticleFiles() {
  const byPath = new Map()
  const all = []
  for (const file of await walk(BLOG_DIR)) {
    if (extname(file) !== '.md') continue
    if (basename(file).startsWith('_')) continue
    const rel = file.slice(BLOG_DIR.length).replace(/\\/g, '/').replace(/^\//, '')
    const parts = rel.split('/')
    const lang = parts.pop().replace(/\.md$/, '')
    if (!LANGS.includes(lang)) continue
    const path = parts.join('/')
    let entry = byPath.get(path)
    if (!entry) byPath.set(path, (entry = { files: {} }))
    entry.files[lang] = file
    all.push(file)
  }
  // 清理已删除文件残留的缓存
  if (parseCache.size) {
    const alive = new Set(all)
    for (const key of parseCache.keys()) if (!alive.has(key)) parseCache.delete(key)
  }
  return { byPath, all }
}

function langSummary(data) {
  const d = data || {}
  return {
    title: d.title || '',
    description: d.description || '',
    category: d.category || '',
    pubDate: dateStr(d.pubDate),
    draft: d.draft ?? false,
    pinTop: typeof d.pinTop === 'number' ? d.pinTop : 0,
    private: !!d.password,
  }
}

// 由 frontmatter 生成列表项；langStates 保留每种语言各自的发布状态 / 标题 / 日期
function toSummary(path, langs, data, langData = {}) {
  const d = data || {}
  const langStates = {}
  for (const lang of langs) langStates[lang] = langSummary(langData[lang] ?? d)
  return {
    path,
    langs,
    title: d.title || '',
    description: d.description || '',
    category: d.category || '',
    pubDate: dateStr(d.pubDate),
    draft: d.draft ?? false,
    pinTop: d.pinTop ?? 0,
    private: !!d.password,
    langStates,
  }
}

// 扫描所有文章（每个文件夹 = 一篇逻辑文章）；同时读每种语言的 frontmatter
export async function scanArticles() {
  const { byPath } = await collectArticleFiles()
  const paths = [...byPath.keys()]
  const parsed = await mapLimit(paths, READ_CONCURRENCY, async (path) => {
    const { files } = byPath.get(path)
    const { langs } = baseLangOf(files)
    const entries = await Promise.all(
      langs.map(async (lang) => [lang, await loadParsed(files[lang])]),
    )
    return { langs, byLang: Object.fromEntries(entries) }
  })
  return paths.map((path, i) => {
    const { langs, byLang } = parsed[i]
    const baseLang = langs.includes('zh-cn') ? 'zh-cn' : langs[0]
    const langData = {}
    for (const lang of langs) langData[lang] = byLang[lang]?.data
    return toSummary(path, langs, byLang[baseLang]?.data, langData)
  })
}

// 读取一篇文章的全部语言版本
export async function readArticle(path) {
  const rel = safeRel(path)
  if (!rel) return null
  const dir = blogPath(rel)
  const loaded = await Promise.all(
    LANGS.map(async (lang) => {
      const file = join(dir, `${lang}.md`)
      const [raw, info] = await Promise.all([
        readFile(file, 'utf-8').catch(() => null),
        stat(file).catch(() => null),
      ])
      if (raw === null || !info?.isFile()) return null
      const { data, content } = matter(raw)
      return [lang, { content, data: normalizeData(data), version: versionOf(raw, info) }]
    }),
  )
  const files = Object.fromEntries(loaded.filter(Boolean))
  if (Object.keys(files).length === 0) return null
  return { path: rel, files }
}

// 全局 slugId 归属：slugId -> 使用它的文章路径列表（同一篇文章的多个语言版本合并）
async function collectSlugOwners() {
  const { byPath } = await collectArticleFiles()
  const jobs = []
  for (const [path, { files }] of byPath) {
    for (const [lang, file] of Object.entries(files)) jobs.push({ path, lang, file })
  }
  const parsed = await mapLimit(jobs, READ_CONCURRENCY, (job) => loadParsed(job.file))
  const owners = new Map()
  jobs.forEach((job, i) => {
    const slug = parsed[i]?.data?.slugId
    if (typeof slug !== 'string' || !slug.trim()) return
    const key = slug.trim()
    if (!owners.has(key)) owners.set(key, new Set())
    owners.get(key).add(job.path)
  })
  const out = {}
  for (const [slug, paths] of owners) out[slug] = [...paths]
  return out
}

async function articleImageExists(image, rel) {
  const raw = typeof image === 'string' ? image.trim() : ''
  if (!raw || /^(https?:|data:image\/)/i.test(raw)) return true
  const file = raw.startsWith('/')
    ? join(PUBLIC_DIR, ...raw.replace(/^\/+/, '').split('/'))
    : join(blogPath(rel), ...raw.replace(/^\.\//, '').split('/'))
  return stat(file).then((st) => st.isFile()).catch(() => false)
}

async function readCurrent(file) {
  const [raw, info] = await Promise.all([
    readFile(file, 'utf-8').catch(() => null),
    stat(file).catch(() => null),
  ])
  if (raw === null || !info?.isFile()) return { raw: null, version: null }
  return { raw, version: versionOf(raw, info) }
}

function conflictPayload(rel, lang, current) {
  if (current.raw === null) return { conflict: true, error: '文件已在外部被删除', current: null, path: rel, lang }
  const parsed = matter(current.raw)
  return {
    conflict: true,
    error: '文件已在外部被修改',
    current: {
      content: parsed.content,
      data: normalizeData(parsed.data),
      version: current.version,
    },
    path: rel,
    lang,
  }
}

// 保存文章；文件夹位置以路径为准，slugId 通常只是元数据（如评论 postSlug，形如 momo/xxx）
export async function saveArticle(path, lang, payload) {
  const rel = safeRel(path)
  if (!rel) return { error: '无效路径' }
  if (!LANGS.includes(lang)) return { error: `不支持的语言: ${lang}` }

  const data = normalizeData(payload.data || {})
  // 每次 CMS 保存都自动更新最后修改时间（非必填字段，旧文章首次保存后补上）
  data.updatedDate = nowDateTime()
  const newRel = safeRel(data.slugId || rel)
  if (!newRel) return { error: '无效的 slugId' }
  data.slugId = newRel

  const currentFile = join(blogPath(rel), `${lang}.md`)
  const current = await readCurrent(currentFile)

  // 外部修改检测：请求带基线版本时，与磁盘当前内容哈希比对；不一致就返回 409 让用户选择
  if (Object.prototype.hasOwnProperty.call(payload, 'baseVersion')) {
    const base = payload.baseVersion
    const baseHash = base && typeof base === 'object' ? base.hash : base
    const diskHash = current.version?.hash ?? null
    if ((baseHash || null) !== diskHash) return conflictPayload(rel, lang, current)
  }

  const slugOwners = await collectSlugOwners()
  const errors = validateArticleFields(data, { existingSlugIds: slugOwners, currentPath: rel })
  if (errors.length) {
    const first = errors[0]
    return { error: articleErrorText(first), field: first.field, code: first.code, errors }
  }
  if (!(await articleImageExists(data.image, rel))) {
    const err = { field: 'image', code: 'imageNotFound' }
    return { error: articleErrorText(err), ...err }
  }

  const oldSlug = current.raw ? String(matter(current.raw).data?.slugId ?? '') : ''

  const writeOne = async (p, l, d, body) => {
    const file = join(blogPath(p), `${l}.md`)
    await mkdir(dirname(file), { recursive: true })
    const text = matter.stringify(body || '', d)
    await writeFile(file, text, 'utf-8')
    forget(file)
    const st = await stat(file).catch(() => null)
    return st ? versionOf(text, st) : null
  }

  // 仅当 slugId 与当前文件夹路径一致（CMS 创建的文章，slugId == 路径）且确实被修改时，
  // 才整体移动文件夹；否则 slugId 只是元数据，绝不改变文件夹位置
  if (newRel !== rel && oldSlug === rel) {
    // 目标目录已存在且不是当前目录 -> 拒绝，避免覆盖
    const exists = await stat(blogPath(newRel)).then((s) => s.isDirectory()).catch(() => false)
    if (exists) return { error: `目标路径已存在: ${newRel}` }

    // 移动所有语言版本，并更新其 slugId；旧版本先写入历史记录
    const oldDir = blogPath(rel)
    for (const l of LANGS) {
      const oldFile = join(oldDir, `${l}.md`)
      const raw = await readFile(oldFile, 'utf-8').catch(() => null)
      if (raw === null) continue
      await recordHistory({ kind: 'article', path: rel, lang: l, content: raw }).catch(() => null)
      // 新路径下的历史入口也能看到改名前的版本
      await recordHistory({ kind: 'article', path: newRel, lang: l, content: raw }).catch(() => null)
      const { data: d, content } = matter(raw)
      d.slugId = newRel
      await writeOne(newRel, l, d, content)
    }
    await rm(oldDir, { recursive: true, force: true })
    forgetUnder(oldDir)
    // 最后写入本次保存的内容（覆盖上面同语言的文件）
    const version = await writeOne(newRel, lang, data, payload.body)
    return { path: newRel, moved: true, version }
  }

  if (current.raw !== null) {
    await recordHistory({ kind: 'article', path: rel, lang, content: current.raw }).catch(() => null)
  }
  const version = await writeOne(rel, lang, data, payload.body)
  return { path: rel, version }
}

// 新建文章（创建文件夹 + 模板文件）；title / category 由新建弹窗传入，缺省时标题取路径最后一段
export async function createArticle(path, lang, fields = {}) {
  const rel = safeRel(path)
  if (!rel) return { error: '无效路径' }
  if (!LANGS.includes(lang)) return { error: `不支持的语言: ${lang}` }

  const dir = blogPath(rel)
  const exists = await stat(join(dir, `${lang}.md`)).then(() => true).catch(() => false)
  if (exists) return { error: '文章已存在' }

  const title = typeof fields.title === 'string' ? fields.title.trim() : ''
  const category = typeof fields.category === 'string' ? fields.category.trim() : ''
  const data = normalizeData({
    title: title || rel.split('/').pop(),
    pubDate: todayLocal(),
    description: '',
    image: '',
    draft: true,
    slugId: rel,
    category,
    pinTop: 0,
  })
  const slugOwners = await collectSlugOwners()
  const errors = validateArticleFields(data, { existingSlugIds: slugOwners, currentPath: rel })
  if (errors.length) {
    const first = errors[0]
    return { error: articleErrorText(first), field: first.field, code: first.code, errors }
  }
  await mkdir(dir, { recursive: true })
  const file = join(dir, `${lang}.md`)
  await writeFile(file, matter.stringify('', data), 'utf-8')
  forget(file)
  return { path: rel }
}

// 删除整篇文章（整个文件夹）
export async function deleteArticle(path) {
  const rel = safeRel(path)
  if (!rel) return { error: '无效路径' }
  const dir = blogPath(rel)
  const st = await stat(dir).then((s) => s).catch(() => null)
  if (!st?.isDirectory()) return { error: '文章不存在' }
  let trashed
  try {
    trashed = await moveToTrash({ kind: 'article', absPath: dir, displayPath: rel })
  } catch (e) {
    return { error: e?.message || '删除失败' }
  }
  forgetUnder(dir)
  return { ok: true, trashId: trashed.id }
}

// 统计分类
export async function categoryStats() {
  const list = await scanArticles()
  const counts = new Map()
  let drafts = 0
  for (const a of list) {
    if (a.draft) drafts++
    if (a.category) counts.set(a.category, (counts.get(a.category) || 0) + 1)
  }
  const categories = [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
  return { total: list.length, drafts, categories }
}

// 概览统计：文章元数据 + 正文字数（需读取全部文件内容）
export async function overviewStats() {
  const { byPath, all } = await collectArticleFiles()
  const parsed = await mapLimit(all, READ_CONCURRENCY, loadParsed)
  const byFile = new Map(all.map((file, i) => [file, parsed[i]]))

  const counts = new Map()
  const list = []
  const heatmapArticles = []
  let drafts = 0
  let pinned = 0
  let both = 0
  const langCount = { 'zh-cn': 0, en: 0 }

  for (const [path, { files }] of byPath) {
    const { langs, baseLang } = baseLangOf(files)
    const langData = {}
    for (const lang of langs) langData[lang] = byFile.get(files[lang])?.data
    const summary = toSummary(path, langs, byFile.get(files[baseLang])?.data, langData)
    list.push(summary)
    // 热力图按文章目录聚合：每个目录 1 篇，字数为各语言文件之和，日期取基础语言
    const heatmapFiles = {}
    for (const lang of langs) {
      const parsed = byFile.get(files[lang])
      const words = parsed?.words
      heatmapFiles[lang] = {
        pubDate: dateStr(parsed?.data?.pubDate),
        words: words ? words.cjk + words.latin : 0,
      }
    }
    heatmapArticles.push({ files: heatmapFiles })
    if (summary.draft) drafts++
    if (summary.pinTop) pinned++
    if (summary.category) counts.set(summary.category, (counts.get(summary.category) || 0) + 1)
    if (langs.includes('zh-cn')) langCount['zh-cn']++
    if (langs.includes('en')) langCount.en++
    if (langs.includes('zh-cn') && langs.includes('en')) both++
  }

  let cjk = 0
  let latin = 0
  for (const file of all) {
    const words = byFile.get(file)?.words
    if (!words) continue
    cjk += words.cjk
    latin += words.latin
  }

  const categories = [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)

  const recent = [...list]
    .sort(
      (a, b) =>
        (b.pinTop - a.pinTop) ||
        (b.pubDate || '').localeCompare(a.pubDate || ''),
    )
    .slice(0, 8)

  return {
    total: list.length,
    published: list.length - drafts,
    drafts,
    pinned,
    categories,
    langs: langCount,
    both,
    words: { cjk, latin, total: cjk + latin },
    recent,
    heatmap: buildHeatmap(heatmapArticles),
  }
}
