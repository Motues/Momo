import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import {
  isValidDateString,
  parseFrontmatter,
  readSiteConfig,
  runContentCheck,
  shouldFail,
} from '../script/momo/content-check.js'

const BASE_OPTIONS = {
  languages: ['zh-cn', 'en'],
  defaultLanguage: 'zh-cn',
  rootSiteUrl: '',
  memosEnabled: false,
}

function write(root, rel, content) {
  const file = join(root, rel)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, content, 'utf8')
  return file
}

function post({ title, slugId, body = '\nBody\n', extra = '' }) {
  return [
    '---',
    `title: ${title}`,
    'pubDate: 2026-01-02',
    `slugId: ${slugId}`,
    extra,
    '---',
    body,
  ].join('\n')
}

function releaseSitePost(lang) {
  const title = lang === 'zh-cn' ? '版本记录' : 'Release Notes'
  const heading = lang === 'zh-cn' ? '版本信息' : 'Version Information'
  const note = lang === 'zh-cn' ? '说明' : 'note'
  return [
    '---',
    `title: ${title}`,
    'pubDate: 2026-01-01',
    `slugId: demo/release`,
    '---',
    '',
    `## ${heading}`,
    '',
    '### 26.1.1',
    '',
    `* ${note}`,
    '',
  ].join('\n')
}

function writeValidProject(root) {
  const body = [
    '',
    '![cover](./cover.jpg "Cover")',
    '![cover query](./cover.jpg?raw=1#frag)',
    '![cover angle](<./cover.jpg> "Cover")',
    '<img src="./cover.jpg" alt="cover">',
    '![encoded](./images/my%20cover.jpg)',
    '![astro image](/_astro/ignored.png)',
    '[astro link](/_astro/ignored.js)',
    '[about](/about/)',
    '[en about](/en/about/)',
    '[release](/en/blog/intro/release/)',
    '[public](/logo.png)',
    '[feed](/rss.xml)',
    '[relative](./guide.pdf)',
    '[external](https://example.com/missing)',
    '[mail](mailto:me@example.com)',
    '[anchor](#section)',
    '',
    '`![inline missing](./missing-inline.png)` and `[inline](/nope/)`',
    '',
    '```md',
    '![fenced missing](./missing-fenced.png)',
    '[fenced](/nope/)',
    '```',
    '',
    '<!-- ![comment missing](./missing-comment.png) [comment](/nope/) -->',
    '',
  ].join('\n')

  const zhExtra = [
    'updatedDate: 2026-01-03 10:20:30',
    'draft: false',
    'description: desc',
    'category: test',
    'image: ./cover.jpg',
    'pinTop: 1',
    'password: secret',
  ].join('\n')
  const enExtra = ['image: ./cover.jpg', 'draft: true'].join('\n')

  write(root, 'src/content/blog/post-one/zh-cn.md', post({ title: '测试文章', slugId: 'demo/one', body, extra: zhExtra }))
  write(root, 'src/content/blog/post-one/en.md', post({ title: 'Test Post', slugId: 'demo/one', body, extra: enExtra }))
  write(root, 'src/content/blog/post-one/cover.jpg', 'fake image')
  write(root, 'src/content/blog/post-one/images/my cover.jpg', 'fake encoded image')
  write(root, 'src/content/blog/post-one/guide.pdf', 'fake pdf')
  // 以 _ 开头的文件应被所有检查忽略
  write(root, 'src/content/blog/post-one/_draft.md', 'not frontmatter\n\n![ignored](./missing-ignored.png)')

  write(root, 'src/content/blog/intro/release/zh-cn.md', releaseSitePost('zh-cn'))
  write(root, 'src/content/blog/intro/release/en.md', releaseSitePost('en'))

  // doc 版带 CRLF 与行尾空格，站点版是 LF：比较时应归一化后视为一致
  write(root, 'doc/release_zh-cn.md', '# 发行说明\r\n\r\n## 版本信息\r\n\r\n### 26.1.1\r\n\r\n* 说明   \r\n')
  write(root, 'doc/release_en.md', '# Release Notes\n\n## Version Information\n\n### 26.1.1\n\n* note\n')

  write(root, 'public/logo.png', 'fake logo')

  // spec 与 memos 也在链接检查范围内
  write(root, 'src/content/spec/about/zh-cn.md', '\n![spec image](./spec.png)\n[spec link](/about/)\n')
  write(root, 'src/content/spec/about/spec.png', 'fake spec image')
  write(root, 'src/content/memos/2026-01-01.md', '\n![memo image](./images/memo.jpg)\n')
  write(root, 'src/content/memos/images/memo.jpg', 'fake memo image')
}

function createFixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'momo-content-check-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  writeValidProject(root)
  return root
}

function check(root, options = {}) {
  return runContentCheck({ root, ...BASE_OPTIONS, ...options })
}

function append(root, rel, text) {
  const file = join(root, rel)
  writeFileSync(file, `${readFileSync(file, 'utf8')}${text}`, 'utf8')
}

test('frontmatter scalar parser handles quotes, comments, booleans, numbers and null', () => {
  const parsed = parseFrontmatter([
    '---',
    'title: "A # B: C" # comment',
    "slugId: 'it''s/fine'",
    'draft: true',
    'pinTop: 2',
    'description: plain # comment',
    'image:',
    '---',
    'Body',
  ].join('\n'))
  assert.deepEqual(parsed.errors, [])
  assert.equal(parsed.data.title, 'A # B: C')
  assert.equal(parsed.data.slugId, "it's/fine")
  assert.equal(parsed.data.draft, true)
  assert.equal(parsed.data.pinTop, 2)
  assert.equal(parsed.data.description, 'plain')
  assert.equal(parsed.data.image, null)
  assert.equal(parsed.hasFrontmatter, true)
})

test('date validation accepts supported formats and rejects invalid calendar dates', () => {
  for (const value of ['2026-01-02', '2026-01-02 03:04:05', '2026-01-02T03:04:05Z', '2026-01-02T03:04:05+08:00']) {
    assert.equal(isValidDateString(value), true, value)
  }
  for (const value of ['2026-02-30', '2026-13-01', '2026-01-02 25:00:00', 'not-a-date', '2026-1-2']) {
    assert.equal(isValidDateString(value), false, value)
  }
})

test('valid fixture passes all checks', (t) => {
  const root = createFixture(t)
  const result = check(root)
  assert.equal(result.errorCount, 0, JSON.stringify(result.findings, null, 2))
  assert.equal(result.warningCount, 0, JSON.stringify(result.findings, null, 2))
  assert.deepEqual(result.findings, [])
})

test('reports broken markdown images and broken frontmatter images', (t) => {
  const root = createFixture(t)
  const rel = 'src/content/blog/post-one/zh-cn.md'
  const file = join(root, rel)
  const original = readFileSync(file, 'utf8').replace('image: ./cover.jpg', 'image: ./missing-cover.jpg')
  writeFileSync(file, `${original}\n![broken](./missing.png)\n\n<img src="/missing-public.png">\n`, 'utf8')

  const result = check(root)
  const errors = result.findings.filter((item) => item.check === 'links' && item.level === 'error')
  assert.equal(errors.length, 3, JSON.stringify(result.findings, null, 2))
  const text = errors.map((item) => item.message).join('\n')
  assert.ok(text.includes('missing-cover.jpg'))
  assert.ok(text.includes('missing.png'))
  assert.ok(text.includes('missing-public.png'))
  assert.ok(errors.every((item) => item.file === rel))
})

test('reports dead internal links (absolute routes and relative files)', (t) => {
  const root = createFixture(t)
  const rel = 'src/content/blog/post-one/zh-cn.md'
  append(root, rel, '\n[dead](/not-a-route/)\n[dead relative](./missing.pdf)\n')

  const result = check(root)
  const errors = result.findings.filter((item) => item.check === 'links' && item.level === 'error')
  assert.equal(errors.length, 2, JSON.stringify(result.findings, null, 2))
  const text = errors.map((item) => item.message).join('\n')
  assert.ok(text.includes('/not-a-route/'))
  assert.ok(text.includes('./missing.pdf'))
})

test('checks images and links in spec and memos too', (t) => {
  const root = createFixture(t)
  write(root, 'src/content/spec/about/zh-cn.md', '\n![spec missing](./spec-missing.png)\n[spec link](/spec-dead/)\n')
  write(root, 'src/content/memos/2026-01-02.md', '\n![memo missing](./images/missing.jpg)\n[memo link](/memo-dead/)\n')

  const result = check(root)
  const errors = result.findings.filter((item) => item.check === 'links' && item.level === 'error')
  assert.equal(errors.length, 4, JSON.stringify(result.findings, null, 2))
  assert.deepEqual([...new Set(errors.map((item) => item.file))].sort(), [
    'src/content/memos/2026-01-02.md',
    'src/content/spec/about/zh-cn.md',
  ])
})

test('detects duplicate slugId across folders, allowing it within one folder', (t) => {
  const root = createFixture(t)
  // 同一个文件夹里的 zh-cn / en 共用 slugId 已经在 valid fixture 里验证通过
  write(root, 'src/content/blog/post-two/zh-cn.md', post({ title: '另一篇', slugId: 'demo/one' }))
  write(root, 'src/content/blog/post-two/en.md', post({ title: 'Another', slugId: 'demo/one' }))

  const result = check(root)
  const errors = result.findings.filter((item) => item.check === 'slugId' && item.level === 'error')
  assert.equal(errors.length, 4, JSON.stringify(result.findings, null, 2))
  const files = [...new Set(errors.map((item) => item.file))].sort()
  assert.deepEqual(files, [
    'src/content/blog/post-one/en.md',
    'src/content/blog/post-one/zh-cn.md',
    'src/content/blog/post-two/en.md',
    'src/content/blog/post-two/zh-cn.md',
  ])
  assert.ok(errors.every((item) => item.message.includes('demo/one')))
})

test('reports malformed frontmatter fields', (t) => {
  const root = createFixture(t)
  const rel = 'src/content/blog/post-one/zh-cn.md'
  write(
    root,
    rel,
    [
      '---',
      'title: ""',
      'pubDate: 2026-02-30',
      'slugId: /leading/slash',
      'draft: "yes"',
      'description: 42',
      'pinTop: -1',
      'password: ""',
      'image: "unterminated',
      '---',
      '',
      'Body',
      '',
    ].join('\n'),
  )

  const result = check(root)
  const errors = result.findings.filter((item) => item.check === 'frontmatter' && item.level === 'error')
  assert.ok(errors.length >= 7, JSON.stringify(result.findings, null, 2))
  const text = errors.map((item) => item.message).join('\n')
  for (const field of ['title', 'pubDate', 'slugId', 'draft', 'description', 'pinTop', 'password', 'image']) {
    assert.ok(text.includes(field), `missing frontmatter error for ${field}`)
  }
})

test('missing translation is a warning and does not fail --strict', (t) => {
  const root = createFixture(t)
  rmSync(join(root, 'src/content/blog/post-one/en.md'))

  const result = check(root)
  assert.equal(result.errorCount, 0, JSON.stringify(result.findings, null, 2))
  assert.equal(result.warningCount, 1, JSON.stringify(result.findings, null, 2))
  const warnings = result.findings.filter((item) => item.check === 'translation' && item.level === 'warn')
  assert.equal(warnings.length, 1)
  assert.equal(warnings[0].file, 'src/content/blog/post-one')
  assert.ok(warnings[0].message.includes('en'))
  assert.equal(shouldFail(result, true), false)
  assert.equal(shouldFail(result, false), false)
  assert.equal(shouldFail({ ...result, errorCount: 1 }, true), true)
})

test('detects release section mismatches between doc and site post', (t) => {
  const root = createFixture(t)
  const rel = 'doc/release_zh-cn.md'
  const file = join(root, rel)
  writeFileSync(file, readFileSync(file, 'utf8').replace('* 说明', '* 改动'), 'utf8')

  const result = check(root)
  const errors = result.findings.filter((item) => item.check === 'release' && item.level === 'error')
  assert.equal(errors.length, 1, JSON.stringify(result.findings, null, 2))
  assert.equal(errors[0].file, rel)
  assert.ok(errors[0].message.includes('26.1.1'))
})

test('detects version headings that exist only in one language', (t) => {
  const root = createFixture(t)
  append(root, 'doc/release_zh-cn.md', '\n### 26.2.2\n\n* 新版本\n')
  append(root, 'src/content/blog/intro/release/zh-cn.md', '\n### 26.2.2\n\n* 新版本\n')
  append(root, 'doc/release_en.md', '\n### 26.3.3\n\n* new version\n')
  append(root, 'src/content/blog/intro/release/en.md', '\n### 26.3.3\n\n* new version\n')

  const result = check(root)
  const errors = result.findings.filter((item) => item.check === 'release' && item.level === 'error')
  assert.equal(errors.length, 2, JSON.stringify(result.findings, null, 2))
  const text = errors.map((item) => item.message).join('\n')
  assert.ok(text.includes('26.2.2'))
  assert.ok(text.includes('26.3.3'))
})

test('supports a rootSiteUrl base path', (t) => {
  const root = createFixture(t)
  append(root, 'src/content/blog/post-one/zh-cn.md', '\n[base about](/sub/about/)\n')

  const result = check(root, { rootSiteUrl: 'https://example.com/sub/' })
  assert.equal(result.errorCount, 0, JSON.stringify(result.findings, null, 2))
})

test('allows /memos/ only when memos are enabled', (t) => {
  const root = createFixture(t)
  append(root, 'src/content/blog/post-one/zh-cn.md', '\n[memos](/memos/)\n')

  const disabled = check(root, { memosEnabled: false })
  assert.equal(disabled.findings.filter((item) => item.check === 'links' && item.level === 'error').length, 1)
  const enabled = check(root, { memosEnabled: true })
  assert.equal(enabled.errorCount, 0, JSON.stringify(enabled.findings, null, 2))
})

test('warns about unreferenced images in blog directories and keeps cross-referenced ones', (t) => {
  const root = createFixture(t)
  write(root, 'src/content/blog/post-one/images/unused.png', 'fake unused image')
  write(root, 'src/content/blog/post-one/images/shared.png', 'fake shared image')
  write(root, 'src/content/blog/post-two/zh-cn.md', post({ title: '另一篇', slugId: 'demo/two', body: '\n![shared](../post-one/images/shared.png)\n' }))
  write(root, 'src/content/blog/post-two/en.md', post({ title: 'Another', slugId: 'demo/two', body: '\n![shared](../post-one/images/shared.png)\n' }))

  const result = check(root)
  const warnings = result.findings.filter((item) => item.check === 'unusedImages')
  assert.equal(warnings.length, 1, JSON.stringify(result.findings, null, 2))
  assert.equal(warnings[0].level, 'warn')
  assert.equal(warnings[0].file, 'src/content/blog/post-one/images/unused.png')
})

test('readSiteConfig reads languages, base path and memos flag, and falls back cleanly', (t) => {
  const emptyRoot = mkdtempSync(join(tmpdir(), 'momo-content-config-'))
  t.after(() => rmSync(emptyRoot, { recursive: true, force: true }))
  assert.deepEqual(readSiteConfig(emptyRoot), {
    languages: ['zh-cn', 'en'],
    defaultLanguage: 'zh-cn',
    rootSiteUrl: '',
    memosEnabled: false,
  })

  write(
    emptyRoot,
    'src/config.ts',
    [
      'export const siteConfig = {',
      '  rootSiteUrl: "https://example.com/sub/",',
      '  memos: { enable: true, provider: "local" },',
      '}',
      'export const i18nConfig = {',
      '  defaultLanguage: "en",',
      '  supportedLanguages: ["en", "ja"],',
      '}',
      '',
    ].join('\n'),
  )
  assert.deepEqual(readSiteConfig(emptyRoot), {
    languages: ['en', 'ja'],
    defaultLanguage: 'en',
    rootSiteUrl: 'https://example.com/sub/',
    memosEnabled: true,
  })
})
