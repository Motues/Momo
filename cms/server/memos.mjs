// memos.mjs — 本地碎碎念（src/content/memos/*.md）的读写 API
// 一个 Markdown 文件一条；文件名 YYYY-MM-DD.md，同一天多条用 -2、-3 后缀。
// 只有 siteConfig.memos.enable 打开、且数据源是 local 时才允许访问（远程 memos-api 由博客前端直接请求）。
import { Hono } from 'hono'
import matter from 'gray-matter'
import { readdir, readFile, writeFile, mkdir, stat, unlink } from 'node:fs/promises'
import { join, extname, basename, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

import { readConfig } from './config-file.mjs'
import { safeRel } from './store.mjs'
import { prepareImage, safeName } from './media.mjs'

// cms/server/ -> 仓库根 -> src/content/memos/
export const MEMO_DIR = fileURLToPath(new URL('../../src/content/memos/', import.meta.url))
export const MEMO_IMAGES_DIR = join(MEMO_DIR, 'images')

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const FILE_DATE_RE = /^(\d{4}-\d{2}-\d{2})(?:-(\d+))?\.md$/
const MAX_UPLOAD = 20 * 1024 * 1024

const MIME = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
}

// ---------- 通用 ----------

function pad(n) {
  return String(n).padStart(2, '0')
}

function localDate(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function today() {
  return localDate(new Date())
}

// 真正合法的 YYYY-MM-DD（拒绝 2022-02-30 这种）
function validDate(value) {
  const match = DATE_RE.exec(String(value || ''))
  if (!match) return null
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
  if (
    date.getUTCFullYear() !== Number(match[1]) ||
    date.getUTCMonth() !== Number(match[2]) - 1 ||
    date.getUTCDate() !== Number(match[3])
  ) {
    return null
  }
  return match[0]
}

function countWords(content) {
  const body = String(content || '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/`[^`]*`/g, '')
  const cjk = (body.match(/[\u4e00-\u9fff]/g) || []).length
  const latin = (body.match(/[A-Za-z0-9]+/g) || []).length
  return cjk + latin
}

function normalizeBody(text) {
  return String(text ?? '').replace(/\r\n?/g, '\n')
}

// 文件名（不含目录）：只允许 memos 根目录下的 .md，禁止目录穿越与 _ 开头的忽略文件
function memoFile(raw) {
  const name = String(raw || '').replace(/\\/g, '/')
  if (!name || name.includes('/') || name.includes('..') || name.includes('\0')) return null
  if (!name.endsWith('.md') || name.startsWith('_')) return null
  return name
}

async function exists(file) {
  return stat(file).then(() => true).catch(() => false)
}

// 同一天的下一个可用文件名：YYYY-MM-DD.md -> YYYY-MM-DD-2.md -> ...
async function nextMemoFile(date, exclude = '') {
  for (let i = 1; i < 1000; i++) {
    const name = i === 1 ? `${date}.md` : `${date}-${i}.md`
    if (name === exclude) continue
    if (!(await exists(join(MEMO_DIR, name)))) return name
  }
  throw new Error('同一天的碎碎念太多了')
}

async function uniqueImageName(dir, name) {
  const ext = extname(name)
  const stem = basename(name, ext)
  let candidate = name
  for (let i = 1; i < 1000; i++) {
    if (!(await exists(join(dir, candidate)))) return candidate
    candidate = `${stem}-${i}${ext}`
  }
  return `${stem}-${Date.now()}${ext}`
}

// ---------- 配置开关 ----------

async function memosStatus() {
  const parsed = await readConfig().catch(() => null)
  const memos = parsed?.values?.siteConfig?.memos ?? {}
  const provider = typeof memos.provider === 'string' && memos.provider ? memos.provider : 'local'
  const enabled = memos.enable === true
  return { enabled, provider, editable: enabled && provider === 'local' }
}

// ---------- 读取 ----------

function dateOf(data, file, mtime) {
  const value = data?.date
  if (value instanceof Date && !Number.isNaN(value.getTime())) return localDate(value)
  if (typeof value === 'string') {
    const head = value.slice(0, 10)
    if (validDate(head)) return head
  }
  const match = FILE_DATE_RE.exec(file)
  if (match) return match[1]
  return localDate(mtime)
}

function seqOf(file) {
  const match = FILE_DATE_RE.exec(file)
  return match?.[2] ? Number(match[2]) : 0
}

async function readMemos() {
  const entries = await readdir(MEMO_DIR, { withFileTypes: true }).catch(() => [])
  const files = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md') && !entry.name.startsWith('_'))
    .map((entry) => entry.name)

  const list = await Promise.all(
    files.map(async (file) => {
      const abs = join(MEMO_DIR, file)
      const [raw, info] = await Promise.all([
        readFile(abs, 'utf-8').catch(() => null),
        stat(abs).catch(() => null),
      ])
      if (raw === null || !info?.isFile()) return null
      const { data, content } = matter(raw)
      return {
        file,
        date: dateOf(data, file, info.mtime),
        seq: seqOf(file),
        content,
        words: countWords(content),
        mtime: info.mtime.toISOString(),
      }
    }),
  )

  return list
    .filter(Boolean)
    .sort(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        b.seq - a.seq ||
        b.file.localeCompare(a.file),
    )
}

// ---------- 写入 ----------

async function createMemo({ date, content }) {
  const day = validDate(date || today())
  if (!day) return { error: '日期格式应为 YYYY-MM-DD' }
  const body = normalizeBody(content)
  if (!body.trim()) return { error: '碎碎念内容不能为空' }

  await mkdir(MEMO_DIR, { recursive: true })
  const file = await nextMemoFile(day)
  await writeFile(join(MEMO_DIR, file), matter.stringify(body, { date: day }), 'utf-8')
  return { file }
}

async function updateMemo(file, { date, content }) {
  const name = memoFile(file)
  if (!name) return { error: '无效的碎碎念文件名' }
  const day = validDate(date || today())
  if (!day) return { error: '日期格式应为 YYYY-MM-DD' }
  const body = normalizeBody(content)
  if (!body.trim()) return { error: '碎碎念内容不能为空' }

  const abs = join(MEMO_DIR, name)
  const raw = await readFile(abs, 'utf-8').catch(() => null)
  if (raw === null) return { error: '碎碎念不存在' }

  const parsed = matter(raw)
  const data = { ...parsed.data, date: day }

  // 日期变了就跟着改文件名（自定义文件名保持不动，只更新 frontmatter）
  let target = name
  const match = FILE_DATE_RE.exec(name)
  if (match && match[1] !== day) target = await nextMemoFile(day, name)

  const text = matter.stringify(body, data)
  if (target === name) {
    await writeFile(abs, text, 'utf-8')
  } else {
    await writeFile(join(MEMO_DIR, target), text, 'utf-8')
    await unlink(abs)
  }
  return { file: target }
}

async function deleteMemo(file) {
  const name = memoFile(file)
  if (!name) return { error: '无效的碎碎念文件名' }
  const abs = join(MEMO_DIR, name)
  if (!(await exists(abs))) return { error: '碎碎念不存在' }
  await unlink(abs)
  return { ok: true }
}

// ---------- 路由 ----------

const memos = new Hono()

// GET /api/memos/status —— 导航与页面用它决定是否显示入口
memos.get('/status', async (c) => c.json(await memosStatus()))

// GET /api/memos —— 列表（内容很小，直接连正文一起返回，编辑器不用再请求详情）
memos.get('/', async (c) => {
  const status = await memosStatus()
  if (!status.editable) return c.json({ ...status, memos: [] })
  return c.json({ ...status, memos: await readMemos() })
})

// POST /api/memos { date, content }
memos.post('/', async (c) => {
  if (!(await memosStatus()).editable) {
    return c.json({ error: '碎碎念未启用或数据源不是 local' }, 403)
  }
  const body = await c.req.json().catch(() => null)
  if (!body || typeof body !== 'object') return c.json({ error: '无效请求体' }, 400)
  const result = await createMemo(body)
  return result.error ? c.json(result, 400) : c.json(result)
})

// POST /api/memos/upload  (multipart: file) —— 图片统一放到 src/content/memos/images/
memos.post('/upload', async (c) => {
  if (!(await memosStatus()).editable) {
    return c.json({ error: '碎碎念未启用或数据源不是 local' }, 403)
  }
  const form = await c.req.parseBody().catch(() => null)
  if (!form) return c.json({ error: '无法解析表单' }, 400)

  const file = form['file']
  if (typeof File === 'undefined' || !(file instanceof File)) {
    return c.json({ error: '缺少文件字段 file' }, 400)
  }
  if (file.size > MAX_UPLOAD) return c.json({ error: '图片大小不能超过 20MB' }, 400)

  const name = safeName(file.name)
  if (!name) {
    return c.json({ error: '仅支持 png / jpg / jpeg / gif / webp / avif / svg 图片' }, 400)
  }

  const original = Buffer.from(await file.arrayBuffer())
  const prepared = await prepareImage(original, extname(name))
  await mkdir(MEMO_IMAGES_DIR, { recursive: true })
  const finalName = await uniqueImageName(MEMO_IMAGES_DIR, name)
  await writeFile(join(MEMO_IMAGES_DIR, finalName), prepared.data)

  return c.json({
    name: finalName,
    url: `./images/${finalName}`,
    markdown: `![${basename(finalName, extname(finalName))}](./images/${finalName})`,
    size: prepared.data.length,
    compressed: prepared.compressed,
  })
})

// PUT /api/memos { file, date, content }
// ⚠️ 文件名不能放在路径里：Vite dev server 会把以 .md 结尾的 URL 当成静态模块处理，
// 请求根本到不了 Hono（表现为返回 SPA 的 index.html），所以用查询参数 / 请求体传文件名。
memos.put('/', async (c) => {
  if (!(await memosStatus()).editable) {
    return c.json({ error: '碎碎念未启用或数据源不是 local' }, 403)
  }
  const body = await c.req.json().catch(() => null)
  if (!body || typeof body !== 'object') return c.json({ error: '无效请求体' }, 400)
  const result = await updateMemo(String(body.file ?? ''), body)
  return result.error ? c.json(result, result.error === '碎碎念不存在' ? 404 : 400) : c.json(result)
})

// POST /api/memos/delete { file }
// 同样不能用 DELETE /api/memos?file=x.md：URL 里出现 .md 会被 Vite dev server 截走
memos.post('/delete', async (c) => {
  if (!(await memosStatus()).editable) {
    return c.json({ error: '碎碎念未启用或数据源不是 local' }, 403)
  }
  const body = await c.req.json().catch(() => null)
  if (!body || typeof body !== 'object') return c.json({ error: '无效请求体' }, 400)
  const result = await deleteMemo(String(body.file ?? ''))
  return result.error ? c.json(result, 404) : c.json(result)
})

export { memos }

// ---------- 碎碎念图片静态服务（预览 iframe 用） ----------

const memoContent = new Hono()

memoContent.get('/*', async (c) => {
  const rel = safeRel(decodeURIComponent(c.req.path.slice('/memo-content/'.length)))
  if (!rel) return c.json({ error: '无效路径' }, 400)
  const base = resolve(MEMO_DIR)
  const abs = resolve(base, ...rel.split('/').filter(Boolean))
  if (abs !== base && !abs.startsWith(base + sep)) {
    return c.json({ error: '无效路径' }, 400)
  }
  const buf = await readFile(abs).catch(() => null)
  if (!buf) return c.notFound()
  const type = MIME[extname(abs).toLowerCase()]
  if (!type) return c.notFound()
  return c.body(buf, 200, {
    'Content-Type': type,
    'Cache-Control': 'public, max-age=3600',
    // 预览 iframe（srcdoc，origin 为 null）跨源加载图片需要放行
    'Access-Control-Allow-Origin': '*',
  })
})

export { memoContent }
