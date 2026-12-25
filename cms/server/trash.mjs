// trash.mjs — 可恢复删除：文章目录 / 媒体文件 / 碎碎念都移入 .momo/trash/<id>/
import { randomBytes } from 'node:crypto'
import { cp, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const TRASH_DIR = join(ROOT, '.momo', 'trash')

function toPosix(value) {
  return value.split(sep).join('/')
}

function safeId(raw) {
  const id = String(raw || '')
  return /^[A-Za-z0-9_-]+$/.test(id) ? id : null
}

async function exists(file) {
  return stat(file).then(() => true).catch(() => false)
}

async function movePath(src, dst) {
  await mkdir(dirname(dst), { recursive: true })
  try {
    await rename(src, dst)
  } catch (error) {
    if (error?.code !== 'EXDEV') throw error
    await cp(src, dst, { recursive: true })
    await rm(src, { recursive: true, force: true })
  }
}

async function readMeta(id) {
  const safe = safeId(id)
  if (!safe) return null
  const raw = await readFile(join(TRASH_DIR, safe, 'meta.json'), 'utf-8').catch(() => null)
  if (!raw) return null
  try {
    const meta = JSON.parse(raw)
    if (!meta || meta.id !== safe || typeof meta.relPath !== 'string') return null
    return meta
  } catch {
    return null
  }
}

/** 把文件 / 目录移入回收站；absPath 必须位于仓库目录内 */
export async function moveToTrash({ kind, absPath, scope = '', displayPath = '' }) {
  const source = resolve(absPath)
  if (source !== ROOT && !source.startsWith(ROOT.endsWith(sep) ? ROOT : ROOT + sep)) {
    throw new Error('无效的回收站路径')
  }
  const st = await stat(source).catch(() => null)
  if (!st) throw new Error('文件不存在')
  const id = `${Date.now()}-${randomBytes(4).toString('hex')}`
  const entryDir = join(TRASH_DIR, id)
  await mkdir(entryDir, { recursive: true })
  const relPath = toPosix(relative(ROOT, source))
  const meta = {
    id,
    kind,
    scope,
    relPath,
    originalPath: displayPath || relPath,
    name: relPath.split('/').pop() || relPath,
    isDirectory: st.isDirectory(),
    deletedAt: new Date().toISOString(),
  }
  await movePath(source, join(entryDir, 'payload'))
  await writeFile(join(entryDir, 'meta.json'), JSON.stringify(meta, null, 2), 'utf8')
  return meta
}

/** 回收站列表（新的在前） */
export async function listTrash() {
  const entries = (await readdir(TRASH_DIR, { withFileTypes: true }).catch(() => []))
    .filter((entry) => entry.isDirectory())
  const items = []
  for (const entry of entries) {
    const meta = await readMeta(entry.name)
    if (!meta) continue
    const payload = join(TRASH_DIR, entry.name, 'payload')
    const info = await stat(payload).catch(() => null)
    if (!info) continue
    items.push({
      id: meta.id,
      kind: meta.kind,
      scope: meta.scope || '',
      originalPath: meta.originalPath || meta.relPath,
      name: meta.name,
      isDirectory: !!meta.isDirectory,
      deletedAt: meta.deletedAt,
      size: meta.isDirectory ? null : info.size,
    })
  }
  return items.sort((a, b) => String(b.deletedAt).localeCompare(String(a.deletedAt)))
}

/** 恢复回收站条目；目标位置已存在时拒绝覆盖 */
export async function restoreTrash(id) {
  const meta = await readMeta(id)
  if (!meta) return { error: '回收站条目不存在' }
  const safe = safeId(id)
  const entryDir = join(TRASH_DIR, safe)
  const payload = join(entryDir, 'payload')
  if (!(await exists(payload))) return { error: '回收站条目文件缺失' }
  const target = resolve(ROOT, ...meta.relPath.split('/'))
  if (target !== ROOT && !target.startsWith(ROOT.endsWith(sep) ? ROOT : ROOT + sep)) {
    return { error: '无效的恢复路径' }
  }
  if (await exists(target)) return { error: '目标位置已存在，无法恢复' }
  await movePath(payload, target)
  await rm(entryDir, { recursive: true, force: true })
  return { ok: true, kind: meta.kind, originalPath: meta.originalPath, path: meta.relPath }
}

/** 永久删除回收站条目 */
export async function purgeTrash(id) {
  const meta = await readMeta(id)
  if (!meta) return { error: '回收站条目不存在' }
  await rm(join(TRASH_DIR, safeId(id)), { recursive: true, force: true })
  return { ok: true }
}
