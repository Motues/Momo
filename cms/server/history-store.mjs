// history.mjs — 保存前把旧文件内容写入 .momo/history/，可按数量与大小自动清理
import { createHash, randomBytes } from 'node:crypto'
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HISTORY_DIR = fileURLToPath(new URL('../../.momo/history/', import.meta.url))

const MAX_ITEMS_PER_KEY = 30
const MAX_BYTES_PER_KEY = 5 * 1024 * 1024

function keyDir(kind, path, lang) {
  const key = `${kind}:${path}:${lang || ''}`
  const hash = createHash('sha1').update(key).digest('hex')
  return join(HISTORY_DIR, kind, hash)
}

function safeId(raw) {
  const id = String(raw || '')
  return /^[A-Za-z0-9_-]+$/.test(id) ? id : null
}

/** 记录一版即将被覆盖的旧内容；返回快照 id 或 null */
export async function recordHistory({ kind, path, lang = '', content }) {
  if (typeof content !== 'string' || !content) return null
  const dir = keyDir(kind, path, lang)
  await mkdir(dir, { recursive: true })
  const now = new Date()
  const id = `${now.getTime()}-${randomBytes(4).toString('hex')}`
  const entry = {
    id,
    kind,
    path,
    lang: lang || '',
    savedAt: now.toISOString(),
    size: Buffer.byteLength(content, 'utf8'),
    content,
  }
  await writeFile(join(dir, `${id}.json`), JSON.stringify(entry), 'utf8')
  await prune(dir)
  return id
}

async function prune(dir) {
  const names = (await readdir(dir).catch(() => []))
    .filter((name) => name.endsWith('.json'))
    .sort()
    .reverse()
  let bytes = 0
  let count = 0
  for (const name of names) {
    const file = join(dir, name)
    const raw = await readFile(file).catch(() => null)
    if (!raw) continue
    const size = raw.length
    const keep = count < MAX_ITEMS_PER_KEY && bytes + size <= MAX_BYTES_PER_KEY
    if (keep) {
      count += 1
      bytes += size
    } else {
      await rm(file, { force: true })
    }
  }
}

/** 列出某篇文章 / 某条碎碎念的历史版本（新的在前，不含正文） */
export async function listHistory({ kind, path, lang = '' }) {
  const dir = keyDir(kind, path, lang)
  const names = (await readdir(dir).catch(() => []))
    .filter((name) => name.endsWith('.json'))
    .sort()
    .reverse()
  const items = []
  for (const name of names) {
    const raw = await readFile(join(dir, name), 'utf-8').catch(() => null)
    if (!raw) continue
    try {
      const entry = JSON.parse(raw)
      if (entry.kind !== kind || entry.path !== path || (entry.lang || '') !== (lang || '')) continue
      items.push({ id: entry.id, savedAt: entry.savedAt, size: entry.size || raw.length })
    } catch {
      /* 损坏的快照忽略 */
    }
  }
  return items
}

/** 读取单个历史快照（校验 kind / path / lang，避免跨文件取用） */
export async function getHistorySnapshot({ kind, path, lang = '', id }) {
  const safe = safeId(id)
  if (!safe) return null
  const dir = keyDir(kind, path, lang)
  const raw = await readFile(join(dir, `${safe}.json`), 'utf-8').catch(() => null)
  if (!raw) return null
  try {
    const entry = JSON.parse(raw)
    if (entry.kind !== kind || entry.path !== path || (entry.lang || '') !== (lang || '')) return null
    return entry
  } catch {
    return null
  }
}
