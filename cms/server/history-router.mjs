// history-router.mjs — 历史快照 API
import { Hono } from 'hono'
import matter from 'gray-matter'
import { listHistory, getHistorySnapshot } from './history-store.mjs'
import { normalizeData } from './store.mjs'

const history = new Hono()

const KINDS = new Set(['article', 'memo', 'config'])

function readParams(c) {
  const kind = c.req.query('kind') || ''
  const path = c.req.query('path') || ''
  const lang = c.req.query('lang') || ''
  if (!KINDS.has(kind) || !path) return null
  return { kind, path, lang }
}

history.get('/', async (c) => {
  const params = readParams(c)
  if (!params) return c.json({ error: '无效的历史查询' }, 400)
  return c.json({ items: await listHistory(params) })
})

history.get('/item', async (c) => {
  const params = readParams(c)
  const id = c.req.query('id') || ''
  if (!params || !id) return c.json({ error: '无效的历史查询' }, 400)
  const entry = await getHistorySnapshot({ ...params, id })
  if (!entry) return c.json({ error: '历史版本不存在' }, 404)
  const snapshot = {
    id: entry.id,
    savedAt: entry.savedAt,
    kind: entry.kind,
    path: entry.path,
    lang: entry.lang || '',
    content: entry.content,
  }
  if (entry.kind === 'article' || entry.kind === 'memo') {
    try {
      const parsed = matter(entry.content)
      if (entry.kind === 'article') {
        snapshot.data = normalizeData(parsed.data)
        snapshot.body = parsed.content
      } else {
        const rawDate = parsed.data?.date
        if (rawDate instanceof Date && !Number.isNaN(rawDate.getTime())) {
          snapshot.date = rawDate.toISOString().slice(0, 10)
        } else if (typeof rawDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(rawDate)) {
          snapshot.date = rawDate.slice(0, 10)
        }
        snapshot.body = parsed.content
      }
    } catch {
      snapshot.body = entry.content
    }
  }
  return c.json({ snapshot })
})

export { history }
