// 站点配置（src/config.ts）读写 API
import { Hono } from 'hono'
import { readConfig, writeConfig } from './config-file.mjs'
import { validateConfigValues } from './config-validation.mjs'

const config = new Hono()

// GET /api/config -> { path, source, values }
config.get('/', async (c) => c.json(await readConfig()))

// PUT /api/config { values, removedFriendLinks?, restoredFriendLinks? } -> { path, source, values, commentedFriendLinks, changed }
// removedFriendLinks 是本次删掉的友链在原文数组里的下标：这些项会整段注释保留在 config.ts 里；
// restoredFriendLinks 是还原时取消注释的已注释友链下标（按 GET 返回的 commentedFriendLinks 顺序）
config.put('/', async (c) => {
  const body = await c.req.json().catch(() => null)
  if (!body || typeof body.values !== 'object' || body.values === null) {
    return c.json({ error: '无效请求体，应为 { values }' }, 400)
  }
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
