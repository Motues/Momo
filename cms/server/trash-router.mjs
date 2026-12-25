// trash-router.mjs — 回收站 API
import { Hono } from 'hono'
import { listTrash, purgeTrash, restoreTrash } from './trash.mjs'

const trash = new Hono()

trash.get('/', async (c) => c.json({ items: await listTrash() }))

trash.post('/restore', async (c) => {
  const body = await c.req.json().catch(() => null)
  if (!body || typeof body.id !== 'string') return c.json({ error: '无效的回收站条目' }, 400)
  const result = await restoreTrash(body.id)
  if (result.error) return c.json(result, 409)
  return c.json(result)
})

trash.delete('/', async (c) => {
  const body = await c.req.json().catch(() => null)
  if (!body || typeof body.id !== 'string') return c.json({ error: '无效的回收站条目' }, 400)
  const result = await purgeTrash(body.id)
  if (result.error) return c.json(result, 404)
  return c.json(result)
})

export { trash }
