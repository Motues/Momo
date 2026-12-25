// ingest.mjs — 封面 / 碎碎念 / 图床 / 媒体库共用的图片摄取管线：
// 格式与大小校验、按 quality 压缩、sha256 去重、唯一文件名落盘。
import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'

export const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.svg', '.ico'])
export const QUALITY = 82
export const MAX_IMAGE_UPLOAD = 20 * 1024 * 1024
const LONG_EDGE = 2400
const IGNORED_DIRS = new Set([
  'node_modules', 'dist', '.astro', '.git', '.backup', '.momo', '.cache', '.vite',
])

// sharp 是原生依赖，加载失败时退化：不压缩、按文件头解析宽高
let sharp = null
try {
  sharp = (await import('sharp')).default
} catch {
  sharp = null
}

export function hasSharp() {
  return !!sharp
}

// 压缩质量：10-100，非法值回落默认 82
export function normalizeQuality(raw) {
  const n = Number(raw)
  if (!Number.isFinite(n)) return QUALITY
  return Math.min(100, Math.max(10, Math.round(n)))
}

export function compressible(ext) {
  return ['.png', '.jpg', '.jpeg', '.webp', '.avif'].includes(ext)
}

// 长边 > 2400 等比缩小；jpeg / webp / avif 按 quality 重编码，PNG 用调色板压缩（100 = 无损），
// SVG / GIF 原样保存。force：替换图片时即使重编码变大也要按目标格式写出。
export async function prepareImage(buf, ext, { force = false, quality = QUALITY } = {}) {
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
export function sanitizeImageName(raw) {
  const base = basename(String(raw || 'media').replace(/\\/g, '/'))
  const ext = extname(base).toLowerCase()
  if (!IMAGE_EXTS.has(ext)) return null
  const stem = basename(base, extname(base))
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '-')
    .replace(/[^\p{L}\p{N}._ -]+/gu, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s-]+|[.\s-]+$/g, '')
  const safe = stem && stem !== '.' && stem !== '..' ? stem : 'image'
  return `${safe}${ext}`
}

export async function uniqueName(dir, name) {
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

export function sha256(data) {
  return createHash('sha256').update(data).digest('hex')
}

/** 校验 + 压缩 + 计算哈希（不写盘）；返回 { error } 或处理后的图片信息 */
export async function prepareImageUpload({
  data,
  filename,
  quality = QUALITY,
  maxSize = MAX_IMAGE_UPLOAD,
  force = false,
}) {
  const name = sanitizeImageName(filename)
  if (!name) return { error: '仅支持 png / jpg / jpeg / gif / webp / avif / svg / ico 图片' }
  if (data.length > maxSize) {
    return { error: `图片大小不能超过 ${Math.round(maxSize / 1024 / 1024)}MB` }
  }
  const ext = extname(name).toLowerCase()
  const q = normalizeQuality(quality)
  const prepared = await prepareImage(data, ext, { quality: q, force })
  return {
    name,
    ext,
    quality: q,
    data: prepared.data,
    compressed: prepared.compressed,
    width: prepared.width,
    height: prepared.height,
    size: prepared.data.length,
    originalSize: data.length,
    hash: sha256(prepared.data),
  }
}

// 在若干目录里按内容哈希查重（跳过隐藏 / 构建目录）
export async function findDuplicateImage(dirs, hash, size) {
  const queue = dirs.filter(Boolean)
  while (queue.length) {
    const dir = queue.shift()
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name)) continue
        queue.push(full)
        continue
      }
      if (!entry.isFile()) continue
      if (!IMAGE_EXTS.has(extname(entry.name).toLowerCase())) continue
      const st = await stat(full).catch(() => null)
      if (!st?.isFile()) continue
      if (typeof size === 'number' && st.size !== size) continue
      const buf = await readFile(full).catch(() => null)
      if (!buf) continue
      if (sha256(buf) === hash) return full
    }
  }
  return null
}

/** 统一入口：准备图片 → 可选去重 → 唯一命名写盘 */
export async function ingestImage({
  data,
  filename,
  quality = QUALITY,
  dir,
  dedupeDirs = [],
  dedupe = true,
  maxSize = MAX_IMAGE_UPLOAD,
  force = false,
}) {
  const prepared = await prepareImageUpload({ data, filename, quality, maxSize, force })
  if (prepared.error) return prepared
  if (dedupe && dedupeDirs.length) {
    const duplicateAbs = await findDuplicateImage(dedupeDirs, prepared.hash, prepared.size)
    if (duplicateAbs) {
      return { ...prepared, name: basename(duplicateAbs), duplicateAbs, duplicate: true, written: false }
    }
  }
  if (!dir) return { ...prepared, written: false }
  await mkdir(dir, { recursive: true })
  const finalName = await uniqueName(dir, prepared.name)
  await writeFile(join(dir, finalName), prepared.data)
  return { ...prepared, name: finalName, written: true }
}
