// serve-file.mjs — 读取本地静态文件（支持视频拖动进度条所需的 HTTP Range）
import { open, stat } from 'node:fs/promises'

/**
 * 把根目录内的文件作为响应返回：图片走 200，视频 / 大文件按 Range 返回 206。
 * headers 由调用方决定 MIME、缓存与 CORS，避免两个静态路由各维护一套。
 */
export async function serveFile(c, abs, headers) {
  const info = await stat(abs).catch(() => null)
  if (!info?.isFile()) return c.notFound()

  const base = { ...headers, 'Accept-Ranges': 'bytes', 'Content-Length': String(info.size) }
  const range = c.req.header('range')
  if (!range) {
    const handle = await open(abs, 'r')
    try {
      const buf = Buffer.alloc(info.size)
      if (info.size) await handle.read(buf, 0, info.size, 0)
      return c.body(buf, 200, base)
    } finally {
      await handle.close()
    }
  }

  const match = /^bytes=(\d*)-(\d*)$/i.exec(range.trim())
  if (!match || (!match[1] && !match[2])) {
    return c.body(null, 416, { ...base, 'Content-Range': `bytes */${info.size}` })
  }
  let start
  let end
  if (match[1]) {
    start = Number(match[1])
    end = match[2] ? Number(match[2]) : info.size - 1
  } else {
    // 后缀范围：bytes=-500 表示最后 500 字节
    const suffix = Number(match[2])
    start = Math.max(0, info.size - suffix)
    end = info.size - 1
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= info.size) {
    return c.body(null, 416, { ...base, 'Content-Range': `bytes */${info.size}` })
  }
  end = Math.min(end, info.size - 1)
  const length = end - start + 1
  const buf = Buffer.alloc(length)
  const handle = await open(abs, 'r')
  try {
    await handle.read(buf, 0, length, start)
  } finally {
    await handle.close()
  }
  return c.body(buf, 206, {
    ...base,
    'Content-Length': String(length),
    'Content-Range': `bytes ${start}-${end}/${info.size}`,
  })
}
