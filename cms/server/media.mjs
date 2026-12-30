// media.mjs — 媒体库 API：管理 src/content/blog/** 下的图片，以及 public/** 下的图片与视频
// 所有路径都必须经 safeRel + 根目录边界双重校验，禁止目录穿越。
import { Hono } from 'hono'
import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile, mkdir, stat, unlink, rename } from 'node:fs/promises'
import { join, dirname, basename, extname, resolve, sep, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BLOG_DIR, safeRel, scanArticles, invalidateCacheFile } from './store.mjs'
import { getImageBedStatus, saveImageBedConfig, uploadToImageBed } from './imagebed.mjs'
import { serveFile } from './serve-file.mjs'
import { moveToTrash } from './trash.mjs'
import {
  IMAGE_EXTS,
  QUALITY,
  MAX_IMAGE_UPLOAD,
  normalizeQuality,
  prepareImage,
  prepareImageUpload,
  compressible,
  sanitizeImageName,
  uniqueName,
  sha256,
  hasSharp,
} from './ingest.mjs'

export const PUBLIC_DIR = fileURLToPath(new URL('../../public/', import.meta.url))
const MEMO_DIR = fileURLToPath(new URL('../../src/content/memos/', import.meta.url))
const MEMO_IMAGES_DIR = join(MEMO_DIR, 'images')
// 引用扫描范围：文章 / 页面文案、组件、样式与根目录配置（构建期真正会读到图片的地方）
const ROOT_DIR = fileURLToPath(new URL('../../', import.meta.url))
const SRC_DIR = fileURLToPath(new URL('../../src/', import.meta.url))
const CONTENT_DIR = fileURLToPath(new URL('../../src/content/', import.meta.url))
const ROOT_CONFIG_FILES = ['astro.config.mjs', 'ec.config.mjs']

const MEDIA_ROOTS = { blog: BLOG_DIR, public: PUBLIC_DIR, memos: MEMO_IMAGES_DIR }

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
const MAX_UPLOAD = MAX_IMAGE_UPLOAD // 20MB
export const MAX_VIDEO_UPLOAD = 100 * 1024 * 1024 // 100MB，视频原样保存不压缩，建议先转码/压缩后再上传
export function exceedsVideoUploadLimit(size) {
  return size > MAX_VIDEO_UPLOAD
}
const IO_CONCURRENCY = 8
// 媒体库分组顺序：default 与文章列表一致（置顶 → 发布日期倒序），id 按文章路径字母序
const ORDER_DEFAULT = 'blog'
const ORDERS = new Set(['blog', 'id'])

const sharp = hasSharp()

// ---------- 通用小工具 ----------

function normalizeScope(value) {
  return value === 'blog' || value === 'public' || value === 'memos' ? value : null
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
    : scope === 'memos'
      ? []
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

function safeName(raw) {
  return sanitizeImageName(raw)
}

// 媒体库上传 / 估算：scope=public 时同时接受视频；blog 仅图片
function safeMediaName(raw, scope = 'public') {
  return sanitizeName(raw, scope === 'public' ? MEDIA_EXTS : IMAGE_EXTS)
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


// 媒体移动 / 重命名后的引用改写：只改 src/content 下的 Markdown / MDX 文本文件，
// 覆盖 Markdown 图片与链接、引用式链接、frontmatter image、HTML src/href/poster 与 CSS url()。
const CONTENT_MD_EXTS = new Set(['.md', '.mdx'])

async function contentMarkdownFiles() {
  return (await collectTextFiles(CONTENT_DIR)).filter((file) =>
    CONTENT_MD_EXTS.has(extname(file).toLowerCase()),
  )
}

function publicPathFor(absTarget) {
  const base = resolve(PUBLIC_DIR)
  const target = resolve(absTarget)
  if (target === base || target.startsWith(base + sep)) {
    return '/' + target.slice(base.length + 1).replace(/\\/g, '/')
  }
  return null
}

function refForTarget(absTarget, fromDir) {
  const pub = publicPathFor(absTarget)
  if (pub !== null) return pub
  const rel = relative(fromDir, resolve(absTarget)).replace(/\\/g, '/')
  if (!rel) return '.'
  return rel.startsWith('.') ? rel : './' + rel
}

const MD_LINK_RE = /(!?\[[^\]]*\]\(\s*)(?:<([^>\s]+)>|([^\s)]+))((?:\s+["'][^"']*["'])?\s*\))/g
const MD_DEF_RE = /^(\s*\[[^\]]+\]:\s*)(\S+)(.*)$/gm
const ATTR_REF_RE = /(\b(?:src|href|poster)\s*=\s*["'])([^"']+)(["'])/gi
const CSS_REF_RE = /(url\(\s*["']?)([^"')]+)(["']?\s*\))/gi
const FM_IMAGE_RE = /^(\s*image\s*:\s*["']?)([^"'\r\n#]+?)(["']?)\s*$/gm

function rewriteTextRefs(text, oldAbs, newAbs, fromDir) {
  const matches = (token) => {
    const abs = resolveImageRef(token, fromDir)
    return abs !== null && samePath(abs, oldAbs)
  }
  const next = (token) => refForTarget(newAbs, fromDir)
  let out = text
  out = out.replace(MD_LINK_RE, (match, head, angle, plain, tail) => {
    const token = angle ?? plain
    if (!matches(token)) return match
    const value = next(token)
    return head + (angle || /\s/.test(value) ? `<${value}>` : value) + tail
  })
  out = out.replace(MD_DEF_RE, (match, head, token, rest) => {
    if (!matches(token)) return match
    return head + next(token) + rest
  })
  out = out.replace(ATTR_REF_RE, (match, head, token, tail) => {
    if (!matches(token)) return match
    return head + next(token) + tail
  })
  out = out.replace(CSS_REF_RE, (match, head, token, tail) => {
    if (!matches(token)) return match
    return head + next(token) + tail
  })
  out = out.replace(FM_IMAGE_RE, (match, head, token, tail) => {
    if (!matches(token)) return match
    return head + next(token) + tail
  })
  out = out.replace(MEDIA_TOKEN, (token) => {
    if (!matches(token)) return token
    return next(token)
  })
  return out
}

function removeTextRefs(text, targetAbs, fromDir) {
  const matches = (token) => {
    const abs = resolveImageRef(token, fromDir)
    return abs !== null && samePath(abs, targetAbs)
  }
  let out = text
  out = out.replace(MD_LINK_RE, (match, head, angle, plain, tail) => {
    const token = angle ?? plain
    if (!matches(token)) return match
    if (match.startsWith('!')) return ''
    const label = /^!?\[([^\]]*)\]/.exec(match)
    return label ? label[1] : ''
  })
  out = out.replace(MD_DEF_RE, (match, head, token, rest) => (matches(token) ? '' : match))
  out = out.replace(ATTR_REF_RE, (match, head, token, tail) => (matches(token) ? '' : match))
  out = out.replace(CSS_REF_RE, (match, head, token, tail) => (matches(token) ? '' : match))
  out = out.replace(FM_IMAGE_RE, (match, head, token, tail) => {
    if (!matches(token)) return match
    const indent = /^\s*/.exec(match)?.[0] || ''
    return `${indent}image: ""`
  })
  return out
}

async function rewriteAllReferences(oldAbs, newAbs, transform) {
  if (samePath(oldAbs, newAbs)) return []
  const rewritten = []
  for (const file of await contentMarkdownFiles()) {
    const text = await readTextCached(file)
    if (!text) continue
    const fromDir = dirname(file)
    const nextText = transform(text, fromDir)
    if (nextText === text) continue
    await writeFile(file, nextText, 'utf-8')
    textCache.delete(file)
    invalidateCacheFile(file)
    rewritten.push(file.slice(CONTENT_DIR.length).replace(/\\/g, '/'))
  }
  return rewritten.sort()
}

async function rewriteReferences(oldAbs, newAbs) {
  return rewriteAllReferences(oldAbs, newAbs, (text, fromDir) =>
    rewriteTextRefs(text, oldAbs, newAbs, fromDir),
  )
}

async function removeReferences(targetAbs) {
  return rewriteAllReferences(
    targetAbs,
    resolve(targetAbs, '__removed__'),
    (text, fromDir) => removeTextRefs(text, targetAbs, fromDir),
  )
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
  if (!scope) return c.json({ error: 'scope 只能是 blog、public 或 memos' }, 400)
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
  if (!scope) return c.json({ error: 'scope 只能是 blog、public 或 memos' }, 400)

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
  if (isVideo && exceedsVideoUploadLimit(file.size)) return c.json({ error: '视频大小不能超过 100MB' }, 400)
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
    ? { data: original, compressed: false, width: null, height: null, name, hash: sha256(original), size: original.length }
    : await prepareImageUpload({ data: original, filename: file.name, quality })
  if (prepared.error) return c.json({ error: prepared.error }, 400)
  const hash = prepared.hash
  const duplicate = await findByHash(scope, hash, prepared.data.length)
  if (duplicate) {
    return c.json({ ...duplicate, duplicate, compressed: prepared.compressed, ...(video ? {} : { quality }) })
  }

  await mkdir(target, { recursive: true })
  const finalName = await uniqueName(target, prepared.name)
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
    if (exceedsVideoUploadLimit(file.size)) return c.json({ error: '视频大小不能超过 100MB' }, 400)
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
    if (exceedsVideoUploadLimit(file.size)) return c.json({ error: '视频大小不能超过 100MB' }, 400)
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
  const rewritten = await rewriteReferences(srcAbs, dstAbs).catch(() => [])
  return c.json({ ...item, movedFrom: { scope, path: rel }, rewritten })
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
  const original = Buffer.from(await file.arrayBuffer())
  // 与本地图片共用校验 / 压缩 / 命名规则，图床只负责存
  const prepared = await prepareImageUpload({
    data: original,
    filename: file.name,
    quality: normalizeQuality(form['quality']),
  })
  if (prepared.error) return c.json({ error: prepared.error }, 400)
  try {
    const uploaded = await uploadToImageBed({ data: prepared.data, name: prepared.name, mime: MIME[prepared.ext] })
    return c.json({
      ...uploaded,
      size: prepared.size,
      compressed: prepared.compressed,
      quality: prepared.quality,
    })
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
  if (!scope) return c.json({ error: 'scope 只能是 blog、public 或 memos' }, 400)
  return c.json(await listUnused(scope))
})

// DELETE /api/media?scope=&path=&removeRefs=1 —— 删除单个图片 / 视频（移入回收站）
media.delete('/', async (c) => {
  const scope = normalizeScope(c.req.query('scope'))
  const rel = safeRel(c.req.query('path') || '')
  if (!scope || !rel || !allowedInScope(scope, rel)) return c.json({ error: '无效的媒体路径' }, 400)
  const abs = inside(MEDIA_ROOTS[scope], rel)
  if (!abs) return c.json({ error: '无效的媒体路径' }, 400)
  const st = await stat(abs).catch(() => null)
  if (!st?.isFile()) return c.json({ error: '媒体文件不存在' }, 404)

  const refs = await findReferences(scope, rel)
  const removeRefs = c.req.query('removeRefs') === '1'
  if (refs.length && !removeRefs) {
    return c.json({ error: '媒体仍被文章引用', refs, requireConfirm: true }, 409)
  }
  const rewritten = refs.length ? await removeReferences(abs).catch(() => []) : []
  let trashed
  try {
    trashed = await moveToTrash({ kind: 'media', absPath: abs, scope, displayPath: rel })
  } catch (error) {
    return c.json({ error: error?.message || '删除媒体失败' }, 500)
  }
  hashCache.delete(abs)
  metaCache.delete(abs)
  return c.json({ ok: true, path: rel, trashId: trashed.id, rewritten })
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
  const rewritten = []
  if (basename(abs) !== name) {
    const dir = dirname(abs)
    const finalName = await uniqueName(dir, name)
    next = join(dir, finalName)
    await rename(abs, next)
    hashCache.delete(abs)
    metaCache.delete(abs)
    rewritten.push(...(await rewriteReferences(abs, next).catch(() => [])))
  }

  const articleDirs = new Set()
  if (scope === 'blog') {
    const articleDir = await resolveArticleDir(MEDIA_ROOTS[scope], relOf(MEDIA_ROOTS[scope], next))
    if (articleDir !== null) articleDirs.add(articleDir)
  }
  const item = await toItem(scope, MEDIA_ROOTS[scope], next, articleDirs)
  return c.json({ ...item, rewritten })
})

export { media, listMedia, prepareImage, safeName, altNameOf, headerSize, jpegSize }
