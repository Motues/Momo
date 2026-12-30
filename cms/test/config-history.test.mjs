import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, rm } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { diffLines } from '../src/config-diff.ts'
import { CONFIG_PATH, previewConfig, readConfig, restoreConfig } from '../server/config-file.mjs'
import { getHistorySnapshot, listHistory, recordHistory } from '../server/history-store.mjs'

test('diffLines 只保留改动与上下文，并标记新增 / 删除 / 省略', () => {
  const before = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k'].join('\n')
  const after = ['a', 'b', 'X', 'd', 'e', 'f', 'g', 'h', 'i', 'Y', 'k'].join('\n')
  const lines = diffLines(before, after, 1)
  assert.ok(lines.some((line) => line.kind === 'del' && line.text === 'c'))
  assert.ok(lines.some((line) => line.kind === 'add' && line.text === 'X'))
  assert.ok(lines.some((line) => line.kind === 'del' && line.text === 'j'))
  assert.ok(lines.some((line) => line.kind === 'add' && line.text === 'Y'))
  assert.ok(lines.some((line) => line.kind === 'gap'))
  assert.ok(lines.some((line) => line.kind === 'same' && line.text === 'b'))
  assert.deepEqual(diffLines(before, before), [])
})

test('配置预览只计算源码，不修改 config.ts', async () => {
  const original = await readFile(CONFIG_PATH, 'utf8')
  const current = await readConfig()
  const next = structuredClone(current.values)
  next.siteConfig.pageSize = Number(next.siteConfig.pageSize) + 1
  const preview = await previewConfig(next)
  assert.equal(preview.changed, true)
  assert.equal(preview.before, original)
  assert.notEqual(preview.source, original)
  assert.equal(preview.values.siteConfig.pageSize, next.siteConfig.pageSize)
  assert.equal(await readFile(CONFIG_PATH, 'utf8'), original)

  const unchanged = await previewConfig(current.values)
  assert.equal(unchanged.changed, false)
  assert.equal(unchanged.source, original)

  const restored = await restoreConfig(original)
  assert.equal(restored.changed, false)
  assert.deepEqual(restored.values, current.values)
})

test('配置历史快照可写入、列出并读取', async () => {
  const content = await readFile(CONFIG_PATH, 'utf8')
  const id = await recordHistory({ kind: 'config', path: 'src/config.ts', content })
  assert.ok(id)
  const items = await listHistory({ kind: 'config', path: 'src/config.ts' })
  assert.ok(items.some((item) => item.id === id))
  const snapshot = await getHistorySnapshot({ kind: 'config', path: 'src/config.ts', id })
  assert.equal(snapshot.content, content)
  const hash = createHash('sha1').update('config:src/config.ts:').digest('hex')
  const file = join(fileURLToPath(new URL('../../.momo/history/config/', import.meta.url)), hash, `${id}.json`)
  await rm(file, { force: true })
})
