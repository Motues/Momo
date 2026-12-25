import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  localDateString,
  isValidArticleDate,
  validateArticleFields,
  isSafeSlugId,
} from '../shared/article-validation.ts'

const sharedPath = fileURLToPath(new URL('../shared/article-validation.ts', import.meta.url))

function validData(overrides = {}) {
  return {
    title: '标题',
    pubDate: '2026-12-25',
    slugId: '2026/2026-12-25',
    pinTop: 0,
    draft: true,
    description: '',
    category: '',
    image: '',
    ...overrides,
  }
}

test('必填字段与日期 / 标题格式校验', () => {
  assert.equal(validateArticleFields(validData()).length, 0)
  assert.ok(validateArticleFields(validData({ title: '  ' })).some((e) => e.code === 'titleRequired'))
  assert.ok(validateArticleFields(validData({ pubDate: '' })).some((e) => e.code === 'pubDateRequired'))
  assert.ok(validateArticleFields(validData({ pubDate: '2023-02-29' })).some((e) => e.code === 'pubDateInvalid'))
  assert.ok(validateArticleFields(validData({ pubDate: '2026-12-25 25:00:00' })).some((e) => e.code === 'pubDateInvalid'))
  assert.equal(isValidArticleDate('2024-02-29'), true)
  assert.equal(isValidArticleDate('2026-12-25 23:59:59'), true)
  assert.equal(isValidArticleDate('2026-12-25 23:59:60'), false)
})

test('slugId 安全性、重复与封面 / 置顶 / 密码校验', () => {
  assert.equal(isSafeSlugId('2026/2026-12-25'), true)
  assert.equal(isSafeSlugId('../escape'), false)
  assert.equal(isSafeSlugId('/abs'), false)
  assert.ok(validateArticleFields(validData({ slugId: 'a/../b' })).some((e) => e.code === 'slugIdInvalid'))
  const dup = validateArticleFields(validData({ slugId: '2026/2026-12-25' }), {
    currentPath: 'other',
    existingSlugIds: { '2026/2026-12-25': '2026/2026-12-25' },
  })
  assert.ok(dup.some((e) => e.code === 'slugIdDuplicate' && e.params?.path === '2026/2026-12-25'))
  assert.equal(
    validateArticleFields(validData({ slugId: '2026/2026-12-25' }), {
      currentPath: '2026/2026-12-25',
      existingSlugIds: { '2026/2026-12-25': '2026/2026-12-25' },
    }).length,
    0,
  )
  assert.ok(validateArticleFields(validData({ pinTop: -1 })).some((e) => e.code === 'pinTopInvalid'))
  assert.ok(validateArticleFields(validData({ image: 'javascript:alert(1)' })).some((e) => e.code === 'imageInvalid'))
  assert.ok(validateArticleFields(validData({ image: './images/a.png' })).length === 0)
  assert.ok(validateArticleFields(validData({ password: '' })).some((e) => e.code === 'passwordRequired'))
  assert.equal(validateArticleFields(validData({ password: 'secret' })).length, 0)
})

test('本地日期在 UTC+14 与 UTC−12 边界都与本地路径一致', () => {
  const run = (tz) => {
    const code = `import('${sharedPath}').then((m) => process.stdout.write(m.localDateString(new Date('2026-01-01T10:30:00Z'))))`
    return execFileSync(process.execPath, ['--input-type=module', '-e', code], {
      env: { ...process.env, TZ: tz },
      encoding: 'utf8',
    })
  }
  assert.equal(run('Pacific/Kiritimati'), '2026-01-02')
  assert.equal(run('Etc/GMT+12'), '2025-12-31')
  assert.equal(localDateString(new Date(2026, 0, 2, 0, 30)), '2026-01-02')
})
