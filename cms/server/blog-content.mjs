// blog-content.mjs — 文章文件夹内的静态资源（预览图片等）
import { Hono } from 'hono'
import { join, extname } from 'node:path'
import { safeRel, blogPath } from './store.mjs'
import { serveFile } from './serve-file.mjs'

const MIME = {
  '.md': 'text/markdown; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.ogv': 'video/ogg',
  '.mov': 'video/quicktime',
  '.txt': 'text/plain; charset=utf-8',
}

const blogContent = new Hono()

// GET /blog-content/<相对路径>
blogContent.get('/*', async (c) => {
  const rel = safeRel(decodeURIComponent(c.req.path.slice('/blog-content/'.length)))
  if (!rel) return c.json({ error: '无效路径' }, 400)
  const file = blogPath(rel)
  const headers = {
    'Content-Type': MIME[extname(file).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': 'public, max-age=3600',
    // 预览 iframe（srcdoc，origin 为 null）跨源加载文章图片需要放行
    'Access-Control-Allow-Origin': '*',
  }
  return serveFile(c, file, headers)
})

export { blogContent }
