// new.js — pnpm momo new：新建文章（frontmatter 与 src/content.config.ts 的 schema 一致）
import { writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { c, ensureDir, fail, fromRoot, log, pathExists, relPath } from '../lib.js'
import { msg } from '../i18n.js'

const LANGS = ['zh-cn', 'en']

/** YAML 标量：简单值直接输出，含特殊字符时用 JSON 字符串（YAML 兼容） */
function yaml(value) {
  const text = String(value ?? '')
  return /^[\w\u4e00-\u9fff][\w\u4e00-\u9fff .\-/]*$/.test(text) ? text : JSON.stringify(text)
}

/** 未指定路径时的默认路径：YYYY/YYYY-MM-DD（与 CMS 一致） */
function autoPath(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0')
  const y = date.getFullYear()
  const m = p(date.getMonth() + 1)
  const d = p(date.getDate())
  return `${y}/${y}-${m}-${d}`
}

export default {
  name: 'new',
  summary: msg('新建一篇文章（默认路径按日期生成）', 'Create a new post (default path is date-based)'),
  usage: msg(
    'pnpm momo new [路径] [--lang <zh-cn|en>] [--title <标题>] [--category <分类>] [--draft] [--force]',
    'pnpm momo new [path] [--lang <zh-cn|en>] [--title <title>] [--category <category>] [--draft] [--force]',
  ),
  details: [
    msg(
      '创建 src/content/blog/<路径>/<语言>.md，并写入符合 schema 的 frontmatter。',
      'Creates src/content/blog/<path>/<lang>.md with frontmatter matching the schema.',
    ),
    msg('路径省略时按日期生成，例如 2026/2026-09-10。', 'When the path is omitted, it is generated from the date, e.g. 2026/2026-09-10.'),
  ].join('\n'),
  options: {
    lang: {
      type: 'string',
      desc: msg(`语言版本，默认 zh-cn（可选 ${LANGS.join(' / ')}）`, `Content language, default zh-cn (options: ${LANGS.join(' / ')})`),
    },
    title: { type: 'string', desc: msg('文章标题，默认取路径最后一段', 'Post title (defaults to the last path segment)') },
    category: { type: 'string', desc: msg('文章分类', 'Post category') },
    draft: { type: 'boolean', desc: msg('标记为草稿（默认 false）', 'Mark as draft (default: false)') },
    force: { type: 'boolean', desc: msg('文件已存在时覆盖', 'Overwrite an existing file') },
  },

  async run({ positional, flags }) {
    const lang = flags.lang ?? 'zh-cn'
    if (!LANGS.includes(lang)) {
      fail(msg(`不支持的语言：${lang}（可选 ${LANGS.join(' / ')}）`, `Unsupported language: ${lang} (options: ${LANGS.join(' / ')})`))
    }

    let path = (positional[0] ?? '').trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
    if (!path) path = autoPath()
    if (path.split('/').some((part) => part === '..')) fail(msg('路径不能包含 ..', 'Path must not contain ..'))

    const file = join(fromRoot('src/content/blog'), ...path.split('/'), `${lang}.md`)
    if ((await pathExists(file)) && !flags.force) {
      fail(msg(`文件已存在：${relPath(file)}（用 --force 覆盖）`, `File already exists: ${relPath(file)} (use --force to overwrite)`))
    }

    const title = flags.title ?? path.split('/').pop()
    const todayDate = new Date()
    const pad = (n) => String(n).padStart(2, '0')
    const today = `${todayDate.getFullYear()}-${pad(todayDate.getMonth() + 1)}-${pad(todayDate.getDate())}`
    const frontmatter = [
      '---',
      `title: ${yaml(title)}`,
      `pubDate: ${today}`,
      'description: ""',
      'image: ""',
      `draft: ${flags.draft ? 'true' : 'false'}`,
      `slugId: ${yaml(path)}`,
      `category: ${yaml(flags.category ?? '')}`,
      'pinTop: 0',
      '---',
      '',
    ].join('\n')
    const body = lang === 'en'
      ? `## ${title}\n\nWrite something here...\n`
      : `## ${title}\n\n在这里开始写作…\n`

    await ensureDir(dirname(file))
    await writeFile(file, frontmatter + body, 'utf8')

    log.raw()
    log.ok(msg(`已创建文章：${c.bold(relPath(file))}`, `Created post: ${c.bold(relPath(file))}`))
    log.hint(msg('用 pnpm dev 预览，或用 pnpm cms 在管理后台里编辑', 'Preview with pnpm dev, or edit in the CMS with pnpm cms'))
  },
}
