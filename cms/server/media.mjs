// media.mjs — 媒体库 API：管理 src/content/blog/** 下的图片，以及 public/** 下的图片与视频
// 所有路径都必须经 safeRel + 根目录边界双重校验，禁止目录穿越。
import { Hono } from 'hono'
import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile, mkdir, stat, unlink, rename } from 'node:fs/promises'
import { join, dirname, basename, extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BLOG_DIR, safeRel, scanArticles } from './store.mjs'
import { getImageBedStatus, saveImageBedConfig, uploadToImageBed } from './imagebed.mjs'
import { serveFile } from './serve-file.mjs'

export const PUBLIC_DIR = fileURLToPath(new URL('../../public/', import.meta.url))
// 引用扫描范围：文章 / 页面文案、组件、样式与根目录配置（构建期真正会读到图片的地方）
const ROOT_DIR = fileURLToPath(new URL('../../', import.meta.url))
const SRC_DIR = fileURLToPath(new URL('../../src/', import.meta.url))
const CONTENT_DIR = fileURLToPath(new URL('../../src/content/', import.meta.url))
const ROOT_CONFIG_FILES = ['astro.config.mjs', 'ec.config.mjs']

const MEDIA_ROOTS = { blog: BLOG_DIR, public: PUBLIC_DIR }

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.svg', '.ico'])
const VIDEO_EXTS = new Set(['.mp4', '.m4v', '.webm', '.ogv', '.mov'])
const MEDIA_EXTS = new Set([...IMAGE_EXTS, ...VIDEO_EXTS])
const IGNORED_DIRS = new Set([
  'node_modules', 'dist', '.astro', '.git', '.backup', '.momo', '.cache', '.vite',
])
const MIME = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.ogv': 'video/ogg',
  '.mov': 'video/quicktime',
}

const MAX_FILES = 2000
const MAX_UPLOAD = 20 * 1024 * 1024 // 20MB
const MAX_VIDEO_UPLOAD = 512 * 1024 * 1024 // 512MB，视频原样保存不压缩
const LONG_EDGE = 2400
const QUALITY = 82
const IO_CONCURRENCY = 8
// 媒体库分组顺序：default 与文章列表一致（置顶 → 发布日期倒序），id 按文章路径字母序
const ORDER_DEFAULT = 'blog'
const ORDERS = new Set(['blog', 'id'])

// sharp 是原生依赖，加载失败时退化：上传不压缩、宽高走文件头解析
let sharp = null
try {
  sharp = (await import('sharp')).default
} catch {
  sharp = null
}

// ---------- 通用小工具 ----------

function normalizeScope(value) {
  return value === 'blog' || value === 'public' ? value : null
}

function relOf(root, abs) {
  return abs.slice(resolve(root).length).replace(/\\/g, '/').replace(/^\//, '')
}

function dirOf(rel) {
  const dir = dirname(rel).replace(/\\/g, '/')
  return dir === '.' || dir === '' ? '.' : dir
}

// 把相对路径拼到根目录下并确认结果仍在根目录内（safeRel 已挡住 `..`，这里再兜一层）
function inside(root, rel) {
  const base = resolve(root)
  const abs = resolve(base, ...rel.split('/').filter(Boolean))
  if (abs !== base && !abs.startsWith(base + sep)) return null
  return abs
}

function isImageName(name) {
  return IMAGE_EXTS.has(extname(name).toLowerCase())
}

function isVideoName(name) {
  return VIDEO_EXTS.has(extname(name).toLowerCase())
}

function isMediaName(name) {
  return isImageName(name) || isVideoName(name)
}

function kindOfName(name) {
  return isVideoName(name) ? 'video' : 'image'
}

// 文章目录只放图片；视频只允许放在 public（默认 public/videos）
function allowedInScope(scope, name) {
  return isImageName(name) || (scope === 'public' && isVideoName(name))
}

function altNameOf(rel) {
  return basename(rel, extname(rel))
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function fileUrl(scope, rel) {
  return `/api/media/file?scope=${encodeURIComponent(scope)}&path=${rel.split('/').map(encodeURIComponent).join('/')}`
}

// 有界并发 map，顺序与输入一致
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

// ---------- 目录扫描 ----------

// 递归收集图片；同时记录「含 markdown 的目录」，用于把 blog 图片归到它所属的文章下
async function scanScope(scope) {
  const root = MEDIA_ROOTS[scope]
  const files = []
  const articleDirs = new Set()
  const dirs = new Set()
  let truncated = false
  const queue = [root]

  while (queue.length) {
    const dir = queue.shift()
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name)) continue
        dirs.add(relOf(root, full))
        queue.push(full)
        continue
      }
      if (!entry.isFile()) continue
      if (
        scope === 'blog' &&
        extname(entry.name).toLowerCase() === '.md' &&
        !entry.name.startsWith('_')
      ) {
        articleDirs.add(relOf(root, dir))
      }
      if (!allowedInScope(scope, entry.name)) continue
      if (files.length >= MAX_FILES) {
        truncated = true
        break
      }
      files.push(full)
    }
    // 达到上限就停止遍历，避免超大目录把一次列表请求拖到很久
    if (truncated) break
  }

  return { root, files, articleDirs, dirs, truncated }
}

// 找图片所属的文章目录：从所在目录往上找第一个含 .md 的目录
function articleDirOf(rel, articleDirs) {
  let dir = dirOf(rel)
  while (true) {
    if (articleDirs.has(dir)) return dir
    if (dir === '.' || !dir) return null
    const i = dir.lastIndexOf('/')
    dir = i < 0 ? '.' : dir.slice(0, i)
  }
}

// 上传 / 重命名后单张图片使用：按文件系统实际检查，不依赖整次目录扫描
async function resolveArticleDir(root, rel) {
  let dir = dirOf(rel)
  while (true) {
    const abs = dir === '.' ? root : join(root, ...dir.split('/'))
    const entries = await readdir(abs).catch(() => [])
    if (entries.some((name) => name.endsWith('.md') && !name.startsWith('_'))) return dir
    if (dir === '.' || !dir) return null
    const i = dir.lastIndexOf('/')
    dir = i < 0 ? '.' : dir.slice(0, i)
  }
}

// ---------- 宽高读取（sharp 优先，失败时解析文件头） ----------

const metaCache = new Map() // absPath -> { key, width, height }

async function imageMeta(file, st) {
  const key = `${st.mtimeMs}:${st.size}`
  const cached = metaCache.get(file)
  if (cached && cached.key === key) return cached

  let width = null
  let height = null
  if (sharp) {
    try {
      const meta = await sharp(file).metadata()
      width = meta.width ?? null
      height = meta.height ?? null
    } catch {
      /* 交给下面的文件头解析 */
    }
  }
  if (!width || !height) {
    const dim = await readSize(file)
    width = width ?? dim?.width ?? null
    height = height ?? dim?.height ?? null
  }

  const entry = { key, width, height }
  metaCache.set(file, entry)
  return entry
}

async function readSize(file) {
  const buf = await readFile(file).catch(() => null)
  if (!buf) return null
  if (extname(file).toLowerCase() === '.svg') return svgSize(buf)
  return headerSize(buf)
}

function headerSize(buf) {
  // PNG：8 字节签名 + IHDR
  if (buf.length >= 24 && buf.readUInt32BE(0) === 0x89504e47) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
  }
  // GIF：逻辑屏幕宽高
  if (buf.length >= 10 && buf.toString('ascii', 0, 3) === 'GIF') {
    return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) }
  }
  // WebP：RIFF....WEBP
  if (
    buf.length >= 30 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return webpSize(buf)
  }
  // JPEG：扫描 SOF 段
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) return jpegSize(buf)
  return null
}

function webpSize(buf) {
  const chunk = buf.toString('ascii', 12, 16)
  if (chunk === 'VP8X') {
    return {
      width: 1 + buf.readUIntLE(24, 3),
      height: 1 + buf.readUIntLE(27, 3),
    }
  }
  if (chunk === 'VP8 ') {
    return {
      width: buf.readUInt16LE(26) & 0x3fff,
      height: buf.readUInt16LE(28) & 0x3fff,
    }
  }
  if (chunk === 'VP8L' && buf.length >= 25) {
    const bits = buf.readUInt32LE(21)
    return {
      width: (bits & 0x3fff) + 1,
      height: ((bits >> 14) & 0x3fff) + 1,
    }
  }
  return null
}

function jpegSize(buf) {
  let i = 2
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) {
      i++
      continue
    }
    const marker = buf[i + 1]
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2
      continue
    }
    if (marker === 0xda || marker === 0xd9) return null // 进入压缩数据，后面没有 SOF 了
    const len = buf.readUInt16BE(i + 2)
    if (len < 2) return null
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) }
    }
    i += 2 + len
  }
  return null
}

function svgSize(buf) {
  const text = buf.toString('utf8', 0, Math.min(buf.length, 8192))
  const width = text.match(/\swidth\s*=\s*["']?\s*([\d.]+)/i)
  const height = text.match(/\sheight\s*=\s*["']?\s*([\d.]+)/i)
  if (width && height) {
    return { width: Math.round(Number(width[1])) || null, height: Math.round(Number(height[1])) || null }
  }
  const viewBox = text.match(/viewBox\s*=\s*["']([^"']+)["']/i)
  if (viewBox) {
    const parts = viewBox[1].trim().split(/[\s,]+/).map(Number)
    if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
      return { width: Math.round(parts[2]), height: Math.round(parts[3]) }
    }
  }
  return null
}

// ---------- 列表项 ----------

async function toItem(scope, root, file, articleDirs) {
  const st = await stat(file).catch(() => null)
  if (!st?.isFile()) return null
  const rel = relOf(root, file)
  const kind = kindOfName(rel)
  const meta = kind === 'video' ? { width: null, height: null } : await imageMeta(file, st)
  const articleDir = scope === 'blog' ? articleDirOf(rel, articleDirs) : null
  return {
    kind,
    path: rel,
    name: basename(rel),
    dir: scope === 'blog' ? (articleDir ?? '.') : dirOf(rel),
    articleDir,
    url: fileUrl(scope, rel),
    size: st.size,
    width: meta.width,
    height: meta.height,
    mtime: st.mtime.toISOString(),
    altName: altNameOf(rel),
  }
}

async function listMedia(scope, q, order = ORDER_DEFAULT) {
  const sortOrder = ORDERS.has(order) ? order : ORDER_DEFAULT
  const { root, files, articleDirs, dirs, truncated } = await scanScope(scope)
  const parsed = await mapLimit(files, IO_CONCURRENCY, (file) => toItem(scope, root, file, articleDirs))
  let list = parsed.filter(Boolean)
  if (q) {
    const needle = q.toLowerCase()
    list = list.filter((item) => `${item.path} ${item.name}`.toLowerCase().includes(needle))
  }
  list.sort((a, b) => a.path.localeCompare(b.path))

  const groups = new Map()
  for (const item of list) {
    if (!groups.has(item.dir)) groups.set(item.dir, [])
    groups.get(item.dir).push(item)
  }

  // 上传弹窗的目标列表：两个 scope 都返回文章目录，图片统一落到 <文章目录>/images
  // 顺序与文章列表的默认排序一致：置顶优先 → 发布日期倒序 → 路径兜底
  const articles = (await scanArticles())
    .map((a) => ({
      dir: a.path,
      title: a.title || a.path,
      pubDate: a.pubDate || '',
      pinTop: a.pinTop || 0,
    }))
    .sort(
      (a, b) =>
        b.pinTop - a.pinTop ||
        (b.pubDate || '').localeCompare(a.pubDate || '') ||
        a.dir.localeCompare(b.dir),
    )

  // 分组顺序：blog = 按上面 articles 的顺序（置顶 → 日期）；id = 按文章路径字母序。
  // 不在任何文章目录下的图片（blog 的 "."、public 的分组）在 blog 顺序里排在最后。
  const articleRank = new Map(articles.map((a, i) => [a.dir, i]))
  const grouped = [...groups.entries()]
    .map(([dir, items]) => ({ dir, items }))
    .sort((a, b) => {
      if (sortOrder === 'blog') {
        const ra = articleRank.get(a.dir)
        const rb = articleRank.get(b.dir)
        if (ra !== undefined || rb !== undefined) {
          return (ra ?? Number.MAX_SAFE_INTEGER) - (rb ?? Number.MAX_SAFE_INTEGER)
        }
      }
      return a.dir === '.' ? -1 : b.dir === '.' ? 1 : a.dir.localeCompare(b.dir)
    })

  // 上传目录候选：blog 用「含 markdown 的文章目录」，public 用实际存在的目录；
  // 即使某个目录还没有图片（例如刚建好文章）也要能作为上传目标出现
  const uploadDirs = scope === 'blog'
    ? [...new Set([...articleDirs, ...dirs])].filter((dir) => dir !== '').sort((a, b) => a.localeCompare(b))
    : [...new Set([...dirs, 'videos'])].sort((a, b) => a.localeCompare(b))

  return {
    scope,
    order: sortOrder,
    total: list.length,
    truncated,
    sharp: !!sharp,
    dirs: uploadDirs,
    articles,
    groups: grouped,
  }
}

// ---------- 上传：压缩 + 去重 ----------

function compressible(ext) {
  return ['.png', '.jpg', '.jpeg', '.webp', '.avif'].includes(ext)
}

// 压缩质量：10-100，非法值回落默认 82
function normalizeQuality(raw) {
  const n = Number(raw)
  if (!Number.isFinite(n)) return QUALITY
  return Math.min(100, Math.max(10, Math.round(n)))
}

// 长边 > 2400 等比缩小；jpeg / webp / avif 按 quality 重编码，PNG 用调色板压缩（100 = 无损），
// SVG / GIF 原样保存。force：替换图片时即使重编码变大也要按目标格式写出。
async function prepareImage(buf, ext, { force = false, quality = QUALITY } = {}) {
  if (!sharp || !compressible(ext)) return { data: buf, compressed: false, width: null, height: null }
  const q = normalizeQuality(quality)
  try {
    const meta = await sharp(buf).metadata()
    const longEdge = Math.max(meta.width || 0, meta.height || 0)
    let pipe = sharp(buf)
    if (longEdge > LONG_EDGE) {
      pipe = pipe.resize({ width: LONG_EDGE, height: LONG_EDGE, fit: 'inside', withoutEnlargement: true })
    }
    if (ext === '.png') {
      pipe = q < 100
        ? pipe.png({ compressionLevel: 9, palette: true, quality: q })
        : pipe.png({ compressionLevel: 9 })
    } else if (ext === '.jpg' || ext === '.jpeg') pipe = pipe.jpeg({ quality: q, mozjpeg: true })
    else if (ext === '.webp') pipe = pipe.webp({ quality: q })
    // AVIF 的 quality 刻度比 JPEG 更「高」：同样 82 会明显更大，按比例折算（82 → 60）
    else if (ext === '.avif') pipe = pipe.avif({ quality: Math.max(1, Math.round(q * 0.73)) })
    else return { data: buf, compressed: false, width: meta.width ?? null, height: meta.height ?? null }

    const out = await pipe.toBuffer()
    // 没有缩图、重编码反而变大时保留原图（PNG 重编码偶尔会这样）
    if (!force && out.length >= buf.length && longEdge <= LONG_EDGE) {
      return { data: buf, compressed: false, width: meta.width ?? null, height: meta.height ?? null }
    }
    const outMeta = await sharp(out).metadata().catch(() => ({}))
    return {
      data: out,
      compressed: out.length !== buf.length,
      width: outMeta.width ?? meta.width ?? null,
      height: outMeta.height ?? meta.height ?? null,
    }
  } catch {
    return { data: buf, compressed: false, width: null, height: null }
  }
}

// 只保留安全字符：沿用原名，非法字符换成连字符；扩展名必须在允许集合内
function sanitizeName(raw, allowed) {
  const base = basename(String(raw || 'media').replace(/\\/g, '/'))
  const ext = extname(base).toLowerCase()
  if (!allowed.has(ext)) return null
  const stem = basename(base, extname(base))
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '-')
    .replace(/[^\p{L}\p{N}._ -]+/gu, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s-]+|[.\s-]+$/g, '')
  const safe = stem && stem !== '.' && stem !== '..' ? stem : VIDEO_EXTS.has(ext) ? 'video' : 'image'
  return `${safe}${ext}`
}

// 图片上传（封面 / 碎碎念沿用）：只接受图片扩展名
function safeName(raw) {
  return sanitizeName(raw, IMAGE_EXTS)
}

// 媒体库上传 / 估算：scope=public 时同时接受视频；blog 仅图片
function safeMediaName(raw, scope = 'public') {
  return sanitizeName(raw, scope === 'public' ? MEDIA_EXTS : IMAGE_EXTS)
}

async function uniqueName(dir, name) {
  const ext = extname(name)
  const stem = basename(name, ext)
  let candidate = name
  for (let i = 1; i < 1000; i++) {
    const exists = await stat(join(dir, candidate)).then(() => true).catch(() => false)
    if (!exists) return candidate
    candidate = `${stem}-${i}${ext}`
  }
  return `${stem}-${Date.now()}${ext}`
}

const hashCache = new Map() // absPath -> { key, hash }

async function hashFile(file, st) {
  const key = `${st.mtimeMs}:${st.size}`
  const cached = hashCache.get(file)
  if (cached && cached.key === key) return cached.hash
  const buf = await readFile(file).catch(() => null)
  if (!buf) return null
  const hash = createHash('sha256').update(buf).digest('hex')
  hashCache.set(file, { key, hash })
  return hash
}

// 在整个 scope 内按内容哈希找重复媒体：先按文件大小过滤，避免每次上传都去读大视频
async function findByHash(scope, hash, size) {
  const { root, files, articleDirs } = await scanScope(scope)
  const matches = await mapLimit(files, IO_CONCURRENCY, async (file) => {
    const st = await stat(file).catch(() => null)
    if (!st?.isFile()) return null
    if (typeof size === 'number' && st.size !== size) return null
    return (await hashFile(file, st)) === hash ? file : null
  })
  const found = matches.find(Boolean)
  if (!found) return null
  return toItem(scope, root, found, articleDirs)
}

// ---------- 引用扫描：详情面板与「未引用图片」清理 ----------

const TEXT_EXTS = new Set([
  '.md', '.mdx', '.astro', '.ts', '.tsx', '.js', '.mjs', '.cjs', '.jsx',
  '.svelte', '.css', '.json', '.yml', '.yaml', '.html', '.txt', '.xml',
])

// 递归收集文本文件；跳过依赖 / 构建产物目录
async function collectTextFiles(dir, out = []) {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue
      await collectTextFiles(full, out)
    } else if (entry.isFile() && TEXT_EXTS.has(extname(entry.name).toLowerCase())) {
      out.push(full)
    }
  }
  return out
}

const textCache = new Map() // absPath -> { key, text }

async function readTextCached(file) {
  const st = await stat(file).catch(() => null)
  if (!st?.isFile()) return null
  // 单个文件超过 2MB 视为数据 / 构建产物，不参与引用匹配
  if (st.size > 2 * 1024 * 1024) return null
  const key = `${st.mtimeMs}:${st.size}`
  const cached = textCache.get(file)
  if (cached && cached.key === key) return cached.text
  const text = await readFile(file, 'utf-8').catch(() => null)
  if (text === null) return null
  textCache.set(file, { key, text })
  return text
}

// 会读到图片的文本（src/** 与根目录配置文件）拼成一个 haystack，用于判断「有没有人引用」
async function textHaystack() {
  const files = await collectTextFiles(SRC_DIR)
  for (const name of ROOT_CONFIG_FILES) files.push(join(ROOT_DIR, name))
  const parts = []
  for (const file of files) {
    const text = await readTextCached(file)
    if (text) parts.push(text)
  }
  return parts.join('\n')
}

const MEDIA_TOKEN = /[\w.\-\u4e00-\u9fff]+\.(?:png|jpe?g|gif|webp|avif|svg|ico|mp4|m4v|webm|ogv|mov)/gi

// Markdown 图片 / 链接：![alt](./images/a.png "title")、[x](../b/a.png)
const MD_IMAGE_REF = /!?\[[^\]]*\]\(\s*(?:<([^>\s]+)>|([^\s)]+))(?:\s+["'][^"']*["'])?\s*\)/g
// 引用式链接定义：[id]: ./images/a.png
const MD_REF_DEF = /^\s*\[[^\]]+\]:\s*(\S+)/gm
// HTML / MDX 属性：src="…"、href="…"、poster="…"
const ATTR_IMAGE_REF = /\b(?:src|href|poster)\s*=\s*["']([^"']+)["']/gi
// CSS / 行内样式：url(./images/a.png)
const CSS_IMAGE_REF = /url\(\s*["']?([^"')]+)["']?\s*\)/gi
// frontmatter 封面：image: ./cover.jpg
const FRONTMATTER_IMAGE = /^\s*image\s*:\s*["']?([^"'\r\n#]+?)["']?\s*$/gm
const MEDIA_EXT_SUFFIX = /\.(?:png|jpe?g|gif|webp|avif|svg|ico|mp4|m4v|webm|ogv|mov)(?:[?#].*)?$/i

// 从一段 Markdown 文本里收集所有可能是图片引用的候选串（srcset 会拆成多项）
function collectImageRefs(text) {
  const out = []
  const push = (raw) => {
    const value = String(raw || '').trim()
    if (!value) return
    for (const part of value.split(',')) {
      const token = part.trim().split(/\s+/)[0]
      if (token && MEDIA_EXT_SUFFIX.test(token)) out.push(token)
    }
  }
  for (const m of text.matchAll(MD_IMAGE_REF)) push(m[1] || m[2])
  for (const m of text.matchAll(MD_REF_DEF)) push(m[1])
  for (const m of text.matchAll(ATTR_IMAGE_REF)) push(m[1])
  for (const m of text.matchAll(CSS_IMAGE_REF)) push(m[1])
  for (const m of text.matchAll(FRONTMATTER_IMAGE)) push(m[1])
  // 兜底：不依赖语法结构出现的裸路径（如 HTML 里没有引号的 src），按 md 所在目录解析
  for (const m of text.matchAll(MEDIA_TOKEN)) push(m[0])
  return out
}

// 把引用串解析成绝对路径：`/…` 相对 public，其余相对当前 markdown 所在目录
function resolveImageRef(raw, fromDir) {
  let value = String(raw || '').trim().replace(/^<|>$/g, '')
  if (!value) return null
  // 外链 / data URI / 锚点不参与本地引用匹配
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(value)) return null
  value = value.split('#')[0].split('?')[0]
  if (!value) return null
  try {
    value = decodeURIComponent(value)
  } catch {
    /* 非法百分号编码就按原样解析 */
  }
  value = value.replace(/\\/g, '/')
  return value.startsWith('/')
    ? resolve(PUBLIC_DIR, value.replace(/^\/+/, ''))
    : resolve(fromDir, value)
}

// Windows 文件系统不区分大小写；resolve 已消除 `..` 与分隔符差异
function samePath(a, b) {
  const left = resolve(a)
  const right = resolve(b)
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right
}

// 找图片被哪些 markdown 引用：按「解析后的绝对路径」精确匹配。
// ⚠️ 不能只比文件名——不同文章目录下常有同名图片（如 images/1.png），只比名字会把
// 别的文章的引用算进来（曾导致引用统计偏多）。
async function findReferences(scope, rel) {
  const root = MEDIA_ROOTS[scope]
  if (!root) return []
  const target = resolve(root, ...rel.split('/').filter(Boolean))
  const files = (await collectTextFiles(CONTENT_DIR)).filter((file) => {
    const ext = extname(file).toLowerCase()
    return ext === '.md' || ext === '.mdx'
  })
  const refs = []
  for (const file of files) {
    const text = await readTextCached(file)
    if (!text) continue
    const fromDir = dirname(file)
    const referenced = collectImageRefs(text).some((raw) => {
      const abs = resolveImageRef(raw, fromDir)
      return abs !== null && samePath(abs, target)
    })
    if (referenced) refs.push(file.slice(CONTENT_DIR.length).replace(/\\/g, '/'))
  }
  return refs.sort()
}

// 未被任何文本引用的图片（按体积从大到小），供前端确认后批量删除
async function listUnused(scope) {
  const { root, files, articleDirs } = await scanScope(scope)
  const haystack = await textHaystack()
  const tokens = new Set()
  for (const match of haystack.matchAll(MEDIA_TOKEN)) tokens.add(match[0].toLowerCase())
  const lowerHaystack = haystack.toLowerCase()

  const parsed = await mapLimit(files, IO_CONCURRENCY, async (file) => {
    const name = basename(file).toLowerCase()
    if (tokens.has(name)) return null
    // 文件名含空格 / 特殊字符时 token 提取不到，回退到子串匹配
    if (lowerHaystack.includes(name)) return null
    return toItem(scope, root, file, articleDirs)
  })
  const unused = parsed.filter(Boolean).sort((a, b) => b.size - a.size)
  return { scope, total: files.length, unused }
}

// ---------- 路由 ----------

const media = new Hono()

// GET /api/media?scope=blog|public&q=&order=blog|id
media.get('/', async (c) => {
  const scope = normalizeScope(c.req.query('scope'))
  if (!scope) return c.json({ error: 'scope 只能是 blog 或 public' }, 400)
  const q = (c.req.query('q') || '').trim()
  const order = c.req.query('order') || ORDER_DEFAULT
  return c.json(await listMedia(scope, q, order))
})

// GET /api/media/file?scope=&path= —— 媒体库缩略图 / 原图 / 视频（只读两个根目录内的媒体，支持 Range）
media.get('/file', async (c) => {
  const scope = normalizeScope(c.req.query('scope'))
  const rel = safeRel(c.req.query('path') || '')
  if (!scope || !rel || !allowedInScope(scope, rel)) return c.json({ error: '无效的媒体路径' }, 400)
  const abs = inside(MEDIA_ROOTS[scope], rel)
  if (!abs) return c.json({ error: '无效的媒体路径' }, 400)
  return serveFile(c, abs, {
    'Content-Type': MIME[extname(rel).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': 'no-cache',
    'Access-Control-Allow-Origin': '*',
  })
})

// POST /api/media/upload  (multipart: file + scope + dir)
media.post('/upload', async (c) => {
  const form = await c.req.parseBody().catch(() => null)
  if (!form) return c.json({ error: '无法解析表单' }, 400)

  const file = form['file']
  if (typeof File === 'undefined' || !(file instanceof File)) {
    return c.json({ error: '缺少文件字段 file' }, 400)
  }
  const scope = normalizeScope(form['scope'])
  if (!scope) return c.json({ error: 'scope 只能是 blog 或 public' }, 400)

  const rawDir = String(form['dir'] || '').trim().replace(/^\/+|\/+$/g, '')
  const dir = rawDir ? safeRel(rawDir) : ''
  if (dir === null) return c.json({ error: '无效的上传目录' }, 400)
  const root = MEDIA_ROOTS[scope]
  const target = inside(root, dir)
  if (!target) return c.json({ error: '无效的上传目录' }, 400)

  const isVideo = isVideoName(String(file.name || ''))
  if (isVideo && scope !== 'public') {
    return c.json({ error: '视频只能上传到 public 目录（推荐 public/videos）' }, 400)
  }
  if (isVideo && file.size > MAX_VIDEO_UPLOAD) return c.json({ error: '视频大小不能超过 512MB' }, 400)
  if (!isVideo && file.size > MAX_UPLOAD) return c.json({ error: '图片大小不能超过 20MB' }, 400)

  const name = safeMediaName(file.name, scope)
  if (!name) {
    return c.json(
      {
        error:
          scope === 'public'
            ? '仅支持 png / jpg / jpeg / gif / webp / avif / svg 图片与 mp4 / m4v / webm / mov / ogv 视频'
            : '仅支持 png / jpg / jpeg / gif / webp / avif / svg 图片',
      },
      400,
    )
  }

  const original = Buffer.from(await file.arrayBuffer())
  const video = isVideoName(name)
  const quality = video ? undefined : normalizeQuality(form['quality'])
  const prepared = video
    ? { data: original, compressed: false, width: null, height: null }
    : await prepareImage(original, extname(name), { quality })
  const hash = createHash('sha256').update(prepared.data).digest('hex')
  const duplicate = await findByHash(scope, hash, prepared.data.length)
  if (duplicate) {
    return c.json({ ...duplicate, duplicate, compressed: prepared.compressed, ...(video ? {} : { quality }) })
  }

  await mkdir(target, { recursive: true })
  const finalName = await uniqueName(target, name)
  const abs = join(target, finalName)
  await writeFile(abs, prepared.data)
  hashCache.delete(abs)
  metaCache.delete(abs)

  const articleDirs = new Set()
  if (scope === 'blog') {
    const articleDir = await resolveArticleDir(root, relOf(root, abs))
    if (articleDir !== null) articleDirs.add(articleDir)
  }
  const item = await toItem(scope, root, abs, articleDirs)
  return c.json({ ...item, compressed: prepared.compressed, ...(video ? {} : { quality }) })
})

// POST /api/media/estimate  (multipart: file + quality) —— 只预估压缩后大小，不写盘
media.post('/estimate', async (c) => {
  const form = await c.req.parseBody().catch(() => null)
  if (!form) return c.json({ error: '无法解析表单' }, 400)

  const file = form['file']
  if (typeof File === 'undefined' || !(file instanceof File)) {
    return c.json({ error: '缺少文件字段 file' }, 400)
  }
  const name = safeMediaName(file.name)
  if (!name) {
    return c.json({ error: '仅支持 png / jpg / jpeg / gif / webp / avif / svg 图片与 mp4 / m4v / webm / mov / ogv 视频' }, 400)
  }
  if (isVideoName(name)) {
    if (file.size > MAX_VIDEO_UPLOAD) return c.json({ error: '视频大小不能超过 512MB' }, 400)
    return c.json({
      kind: 'video',
      name,
      ext: extname(name).toLowerCase(),
      quality: normalizeQuality(form['quality']),
      size: file.size,
      originalSize: file.size,
      width: null,
      height: null,
      compressed: false,
      compressible: false,
    })
  }
  if (file.size > MAX_UPLOAD) return c.json({ error: '图片大小不能超过 20MB' }, 400)

  const ext = extname(name).toLowerCase()
  const quality = normalizeQuality(form['quality'])
  const original = Buffer.from(await file.arrayBuffer())
  const prepared = await prepareImage(original, ext, { quality })
  const size = prepared.data.length
  return c.json({
    kind: 'image',
    name,
    ext,
    quality,
    size,
    originalSize: original.length,
    width: prepared.width,
    height: prepared.height,
    compressed: prepared.compressed,
    // GIF / SVG / ICO 以及没有 sharp 的环境不会重编码
    compressible: compressible(ext) && !!sharp,
  })
})

// POST /api/media/replace  (multipart: file + scope + path) —— 原路径替换图片 / 视频内容
media.post('/replace', async (c) => {
  const form = await c.req.parseBody().catch(() => null)
  if (!form) return c.json({ error: '无法解析表单' }, 400)

  const file = form['file']
  if (typeof File === 'undefined' || !(file instanceof File)) {
    return c.json({ error: '缺少文件字段 file' }, 400)
  }

  const scope = normalizeScope(form['scope'])
  const rel = safeRel(String(form['path'] || ''))
  if (!scope || !rel || !allowedInScope(scope, rel)) return c.json({ error: '无效的媒体路径' }, 400)
  const root = MEDIA_ROOTS[scope]
  const abs = inside(root, rel)
  if (!abs) return c.json({ error: '无效的媒体路径' }, 400)
  const st = await stat(abs).catch(() => null)
  if (!st?.isFile()) return c.json({ error: '媒体文件不存在' }, 404)

  const sourceExt = extname(String(file.name || '')).toLowerCase()
  const targetExt = extname(abs).toLowerCase()
  if (isVideoName(rel)) {
    if (!VIDEO_EXTS.has(sourceExt)) return c.json({ error: '替换视频只能上传视频文件' }, 400)
    if (sourceExt !== targetExt) {
      return c.json({ error: `替换视频需要相同格式的视频（${targetExt}）` }, 400)
    }
    if (file.size > MAX_VIDEO_UPLOAD) return c.json({ error: '视频大小不能超过 512MB' }, 400)
    const original = Buffer.from(await file.arrayBuffer())
    await writeFile(abs, original)
    hashCache.delete(abs)
    metaCache.delete(abs)
    const item = await toItem(scope, root, abs, new Set())
    return c.json({ ...item, compressed: false })
  }
  if (file.size > MAX_UPLOAD) return c.json({ error: '图片大小不能超过 20MB' }, 400)
  if (!IMAGE_EXTS.has(sourceExt)) return c.json({ error: '替换图片只能上传图片文件' }, 400)
  // 路径（含扩展名）保持不变：格式不同时按目标扩展名重编码，GIF / SVG / ICO 只能同格式替换
  const converting = sourceExt !== targetExt
  if (converting && !compressible(targetExt)) {
    return c.json({ error: `替换需要相同格式的图片（${targetExt}）` }, 400)
  }
  if (converting && !sharp) {
    return c.json({ error: '当前环境未加载 sharp，无法转换格式，请上传同格式图片' }, 400)
  }

  const original = Buffer.from(await file.arrayBuffer())
  const prepared = await prepareImage(original, targetExt, {
    force: converting,
    quality: normalizeQuality(form['quality']),
  })
  await writeFile(abs, prepared.data)
  hashCache.delete(abs)
  metaCache.delete(abs)

  const articleDirs = new Set()
  if (scope === 'blog') {
    const articleDir = await resolveArticleDir(root, rel)
    if (articleDir !== null) articleDirs.add(articleDir)
  }
  const item = await toItem(scope, root, abs, articleDirs)
  return c.json({ ...item, compressed: prepared.compressed })
})

// POST /api/media/move  { scope, path, targetScope, targetDir } —— 移动到其他博客目录 / public 目录
media.post('/move', async (c) => {
  const body = await c.req.json().catch(() => null)
  if (!body || typeof body !== 'object') return c.json({ error: '无效请求体' }, 400)

  const scope = normalizeScope(body.scope)
  const targetScope = normalizeScope(body.targetScope)
  const rel = safeRel(body.path || '')
  if (!scope || !targetScope || !rel || !allowedInScope(scope, rel)) {
    return c.json({ error: '无效的媒体路径' }, 400)
  }
  if (isVideoName(rel) && targetScope !== 'public') {
    return c.json({ error: '视频只能放在 public 目录（推荐 public/videos）' }, 400)
  }
  const srcAbs = inside(MEDIA_ROOTS[scope], rel)
  if (!srcAbs) return c.json({ error: '无效的媒体路径' }, 400)
  const st = await stat(srcAbs).catch(() => null)
  if (!st?.isFile()) return c.json({ error: '媒体文件不存在' }, 404)

  const rawDir = String(body.targetDir || '').trim().replace(/^\/+|\/+$/g, '')
  const dirRel = rawDir ? safeRel(rawDir) : ''
  if (dirRel === null) return c.json({ error: '无效的目标目录' }, 400)
  const dstRoot = MEDIA_ROOTS[targetScope]
  const dstDir = inside(dstRoot, dirRel)
  if (!dstDir) return c.json({ error: '无效的目标目录' }, 400)
  if (resolve(dstDir) === resolve(dirname(srcAbs))) {
    return c.json({ error: '目标位置与当前位置相同' }, 400)
  }

  await mkdir(dstDir, { recursive: true })
  const finalName = await uniqueName(dstDir, basename(srcAbs))
  const dstAbs = join(dstDir, finalName)
  if (resolve(dstAbs) === resolve(srcAbs)) return c.json({ error: '目标位置与当前位置相同' }, 400)

  await rename(srcAbs, dstAbs)
  hashCache.delete(srcAbs)
  hashCache.delete(dstAbs)
  metaCache.delete(srcAbs)
  metaCache.delete(dstAbs)

  const articleDirs = new Set()
  if (targetScope === 'blog') {
    const articleDir = await resolveArticleDir(dstRoot, relOf(dstRoot, dstAbs))
    if (articleDir !== null) articleDirs.add(articleDir)
  }
  const item = await toItem(targetScope, dstRoot, dstAbs, articleDirs)
  return c.json({ ...item, movedFrom: { scope, path: rel } })
})

// ---------- 图床（第三方 / 自部署） ----------

// GET /api/media/host —— 图床设置与状态（密钥只返回是否已设置）
media.get('/host', async (c) => c.json(await getImageBedStatus()))

// PUT /api/media/host —— 保存图床设置（写在 .momo/imagebed.json，不进仓库）
media.put('/host', async (c) => {
  const body = await c.req.json().catch(() => null)
  if (!body) return c.json({ error: '无效的图床配置' }, 400)
  try {
    return c.json(await saveImageBedConfig(body))
  } catch (error) {
    return c.json({ error: error?.message || '保存图床设置失败' }, 400)
  }
})

// POST /api/media/host/upload  (multipart: file + quality) —— 压缩后上传到图床，返回外链
media.post('/host/upload', async (c) => {
  const form = await c.req.parseBody().catch(() => null)
  if (!form) return c.json({ error: '无法解析表单' }, 400)

  const file = form['file']
  if (typeof File === 'undefined' || !(file instanceof File)) {
    return c.json({ error: '缺少文件字段 file' }, 400)
  }
  if (file.size > MAX_UPLOAD) return c.json({ error: '图片大小不能超过 20MB' }, 400)

  const name = safeName(file.name)
  if (!name) return c.json({ error: '仅支持 png / jpg / jpeg / gif / webp / avif / svg 图片' }, 400)

  const ext = extname(name).toLowerCase()
  const quality = normalizeQuality(form['quality'])
  const original = Buffer.from(await file.arrayBuffer())
  // 与本地图片一样先按质量滑杆压缩，图床只负责存
  const prepared = await prepareImage(original, ext, { quality })
  try {
    const uploaded = await uploadToImageBed({ data: prepared.data, name, mime: MIME[ext] })
    return c.json({ ...uploaded, size: prepared.data.length, compressed: prepared.compressed, quality })
  } catch (error) {
    return c.json({ error: error?.message || '上传到图床失败' }, 502)
  }
})

// GET /api/media/refs?scope=&path= —— 该图片 / 视频被哪些 markdown 引用
media.get('/refs', async (c) => {
  const scope = normalizeScope(c.req.query('scope'))
  const rel = safeRel(c.req.query('path') || '')
  if (!scope || !rel || !allowedInScope(scope, rel)) return c.json({ error: '无效的媒体路径' }, 400)
  return c.json({ path: rel, refs: await findReferences(scope, rel) })
})

// GET /api/media/unused?scope= —— 扫描未被任何文本引用的图片
media.get('/unused', async (c) => {
  const scope = normalizeScope(c.req.query('scope'))
  if (!scope) return c.json({ error: 'scope 只能是 blog 或 public' }, 400)
  return c.json(await listUnused(scope))
})

// DELETE /api/media?scope=&path= —— 删除单个图片 / 视频
media.delete('/', async (c) => {
  const scope = normalizeScope(c.req.query('scope'))
  const rel = safeRel(c.req.query('path') || '')
  if (!scope || !rel || !allowedInScope(scope, rel)) return c.json({ error: '无效的媒体路径' }, 400)
  const abs = inside(MEDIA_ROOTS[scope], rel)
  if (!abs) return c.json({ error: '无效的媒体路径' }, 400)
  const st = await stat(abs).catch(() => null)
  if (!st?.isFile()) return c.json({ error: '媒体文件不存在' }, 404)
  await unlink(abs)
  hashCache.delete(abs)
  metaCache.delete(abs)
  return c.json({ ok: true, path: rel })
})

// PATCH /api/media  { scope, path, name } —— 重命名（同目录内）
media.patch('/', async (c) => {
  const body = await c.req.json().catch(() => null)
  if (!body || typeof body !== 'object') return c.json({ error: '无效请求体' }, 400)
  const scope = normalizeScope(body.scope)
  const rel = safeRel(body.path || '')
  if (!scope || !rel || !allowedInScope(scope, rel)) return c.json({ error: '无效的媒体路径' }, 400)
  const abs = inside(MEDIA_ROOTS[scope], rel)
  if (!abs) return c.json({ error: '无效的媒体路径' }, 400)
  const st = await stat(abs).catch(() => null)
  if (!st?.isFile()) return c.json({ error: '媒体文件不存在' }, 404)

  const video = isVideoName(rel)
  const name = video ? sanitizeName(body.name, VIDEO_EXTS) : safeName(body.name)
  if (!name) return c.json({ error: '无效的文件名' }, 400)
  if (video && extname(name).toLowerCase() !== extname(rel).toLowerCase()) {
    return c.json({ error: `视频重命名请保留原扩展名 ${extname(rel)}` }, 400)
  }

  let next = abs
  if (basename(abs) !== name) {
    const dir = dirname(abs)
    const finalName = await uniqueName(dir, name)
    next = join(dir, finalName)
    await rename(abs, next)
    hashCache.delete(abs)
    metaCache.delete(abs)
  }

  const articleDirs = new Set()
  if (scope === 'blog') {
    const articleDir = await resolveArticleDir(MEDIA_ROOTS[scope], relOf(MEDIA_ROOTS[scope], next))
    if (articleDir !== null) articleDirs.add(articleDir)
  }
  const item = await toItem(scope, MEDIA_ROOTS[scope], next, articleDirs)
  return c.json(item)
})

export { media, listMedia, prepareImage, safeName, altNameOf, headerSize, jpegSize }
