// 站点配置（src/config.ts）读写 API
import { Hono } from 'hono'
import {
  CONFIG_REL,
  previewConfig,
  readConfig,
  restoreConfig,
  writeConfig,
} from './config-file.mjs'
import { validateConfigValues } from './config-validation.mjs'
import { getHistorySnapshot, listHistory } from './history-store.mjs'

const config = new Hono()

// GET /api/config -> { path, source, values }
config.get('/', async (c) => c.json(await readConfig()))

function readConfigBody(body) {
  if (!body || typeof body.values !== 'object' || body.values === null) return null
  return body
}

// POST /api/config/preview { values, removedFriendLinks?, restoredFriendLinks? }
// 只计算写回后的源码（用于保存前 diff 预览），不修改文件
config.post('/preview', async (c) => {
  const body = readConfigBody(await c.req.json().catch(() => null))
  if (!body) return c.json({ error: '无效请求体，应为 { values }' }, 400)
  try {
    const invalid = validateConfigValues(body.values)
    if (invalid) return c.json({ error: invalid }, 400)
    return c.json(
      await previewConfig(body.values, {
        removedFriendLinks: body.removedFriendLinks,
        restoredFriendLinks: body.restoredFriendLinks,
      }),
    )
  } catch (e) {
    return c.json({ error: e?.message || '保存失败' }, 400)
  }
})

// GET /api/config/history -> 配置历史快照列表（新的在前）
config.get('/history', async (c) => {
  const items = await listHistory({ kind: 'config', path: CONFIG_REL })
  return c.json({ items })
})

// POST /api/config/history/restore { id } -> 用历史快照覆盖 src/config.ts
config.post('/history/restore', async (c) => {
  const body = await c.req.json().catch(() => null)
  const id = typeof body?.id === 'string' ? body.id : ''
  if (!id) return c.json({ error: '无效的历史查询' }, 400)
  const snapshot = await getHistorySnapshot({ kind: 'config', path: CONFIG_REL, id })
  if (!snapshot) return c.json({ error: '历史版本不存在' }, 404)
  try {
    return c.json(await restoreConfig(snapshot.content))
  } catch (e) {
    return c.json({ error: e?.message || '保存失败' }, 400)
  }
})

// PUT /api/config { values, removedFriendLinks?, restoredFriendLinks? } -> { path, source, values, commentedFriendLinks, changed }
// removedFriendLinks 是本次删掉的友链在原文数组里的下标：这些项会整段注释保留在 config.ts 里；
// restoredFriendLinks 是还原时取消注释的已注释友链下标（按 GET 返回的 commentedFriendLinks 顺序）
config.put('/', async (c) => {
  const body = readConfigBody(await c.req.json().catch(() => null))
  if (!body) return c.json({ error: '无效请求体，应为 { values }' }, 400)
  // 不在这里兜底成 []：写回层会严格校验（非法下标直接报错），免得悄悄退回「真删除」
  const { removedFriendLinks, restoredFriendLinks } = body
  try {
    const invalid = validateConfigValues(body.values)
    if (invalid) return c.json({ error: invalid }, 400)
    return c.json(await writeConfig(body.values, { removedFriendLinks, restoredFriendLinks }))
  } catch (e) {
    return c.json({ error: e?.message || '保存失败' }, 400)
  }
})

export { config }
