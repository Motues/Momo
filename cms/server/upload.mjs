// upload.mjs — 封面图上传 API（与媒体库共用 ingestImage 管线）
import { Hono } from 'hono'
import { join, extname } from 'node:path'
import { safeRel, blogPath } from './store.mjs'
import { ingestImage, normalizeQuality } from './ingest.mjs'

const upload = new Hono()

// POST /api/upload  (multipart: file + path + quality?)
// 封面默认落在 <文章目录>/images/，返回相对路径 ./images/xxx.png
upload.post('/', async (c) => {
  const form = await c.req.parseBody().catch(() => null)
  if (!form) return c.json({ error: '无法解析表单' }, 400)

  const file = form['file']
  const path = String(form['path'] || '')

  if (typeof File === 'undefined' || !(file instanceof File)) {
    return c.json({ error: '缺少文件字段 file' }, 400)
  }

  const rel = safeRel(path)
  if (!rel) return c.json({ error: '无效的文章路径' }, 400)

  const dir = join(blogPath(rel), 'images')
  const quality = normalizeQuality(form['quality'])
  const data = Buffer.from(await file.arrayBuffer())
  const result = await ingestImage({
    data,
    filename: file.name || 'cover.png',
    quality,
    dir,
    dedupeDirs: [dir],
  })
  if (result.error) return c.json({ error: result.error }, 400)

  const url = './images/' + result.name
  return c.json({
    name: result.name,
    url,
    size: result.size,
    compressed: result.compressed,
    quality,
    duplicate: !!result.duplicate,
    ext: extname(result.name).toLowerCase(),
  })
})

export { upload }
