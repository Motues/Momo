// content-check.js — pnpm momo check 的内容检查逻辑：frontmatter、slugId、翻译、链接与发行说明
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, relative, resolve, sep } from 'node:path'
import { msg } from './i18n.js'

const BLOG_REL = 'src/content/blog'
const SPEC_REL = 'src/content/spec'
const MEMOS_REL = 'src/content/memos'

// 报告里的检查项顺序
export const CONTENT_CHECKS = [
  { id: 'frontmatter', title: ['文章 Frontmatter', 'Blog frontmatter'] },
  { id: 'slugId', title: ['slugId 唯一性', 'slugId uniqueness'] },
  { id: 'translation', title: ['翻译覆盖', 'Translation coverage'] },
  { id: 'links', title: ['图片与站内链接', 'Images and internal links'] },
  { id: 'unusedImages', title: ['未引用图片', 'Unused images'] },
  { id: 'release', title: ['发行说明一致性', 'Release notes consistency'] },
]

const RELEASE_FILES = {
  'zh-cn': {
    doc: 'doc/release_zh-cn.md',
    site: 'src/content/blog/intro/release/zh-cn.md',
  },
  en: {
    doc: 'doc/release_en.md',
    site: 'src/content/blog/intro/release/en.md',
  },
}

const NUMBER_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.svg', '.ico'])

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key)
const toPosix = (value) => String(value).split(sep).join('/')

function finding(check, level, file, message, line) {
  return line ? { check, level, file, line, message } : { check, level, file, message }
}

function isFile(target) {
  if (!target) return false
  try {
    return statSync(target).isFile()
  } catch {
    return false
  }
}

function isInside(parent, target) {
  return target === parent || target.startsWith(parent + sep)
}

/** 递归列出目录下的 Markdown 文件（忽略以 _ 开头的文件） */
function listMarkdownFiles(root, relDir) {
  const base = resolve(root, relDir)
  if (!existsSync(base)) return []
  const files = []
  const walk = (dir) => {
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      const full = resolve(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.isFile() && /\.md$/i.test(entry.name) && !entry.name.startsWith('_')) files.push(full)
    }
  }
  walk(base)
  return files
}

// ---------------- frontmatter ----------------

function splitFrontmatter(source) {
  const text = String(source ?? '').replace(/^\uFEFF/, '')
  const lines = text.split(/\r?\n/)
  if (!lines.length || lines[0].trim() !== '---') {
    return { hasFrontmatter: false, unterminated: false, body: text, bodyStartLine: 1, frontmatterLines: [] }
  }
  for (let index = 1; index < lines.length; index++) {
    if (lines[index].trim() === '---') {
      return {
        hasFrontmatter: true,
        unterminated: false,
        body: lines.slice(index + 1).join('\n'),
        bodyStartLine: index + 2,
        frontmatterLines: lines.slice(1, index),
      }
    }
  }
  return {
    hasFrontmatter: true,
    unterminated: true,
    body: '',
    bodyStartLine: lines.length + 1,
    frontmatterLines: lines.slice(1),
  }
}

function stripInlineComment(value) {
  const match = /(^|[ \t])#/.exec(value)
  return match ? value.slice(0, match.index) : value
}

function decodeYamlDoubleQuoted(inner) {
  return inner.replace(/\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|.)/g, (whole, code) => {
    if (code.length > 1) {
      const point = parseInt(code.slice(1), 16)
      try {
        return String.fromCodePoint(point)
      } catch {
        return whole
      }
    }
    const map = {
      n: '\n',
      r: '\r',
      t: '\t',
      b: '\b',
      f: '\f',
      '0': '\0',
      '"': '"',
      '\\': '\\',
      '/': '/',
      ' ': ' ',
    }
    return hasOwn(map, code) ? map[code] : code
  })
}

function parseSingleQuoted(text) {
  let index = 1
  let value = ''
  while (index < text.length) {
    if (text[index] === "'") {
      if (text[index + 1] === "'") {
        value += "'"
        index += 2
        continue
      }
      const rest = text.slice(index + 1).trim()
      if (rest && !rest.startsWith('#')) {
        return { error: msg('引号后存在无法解析的内容', 'Unexpected content after closing quote') }
      }
      return { value }
    }
    value += text[index]
    index++
  }
  return { error: msg('单引号未闭合', 'Unterminated single-quoted string') }
}

function parseDoubleQuoted(text) {
  let index = 1
  while (index < text.length) {
    if (text[index] === '\\') {
      index += 2
      continue
    }
    if (text[index] === '"') {
      const raw = text.slice(0, index + 1)
      const rest = text.slice(index + 1).trim()
      if (rest && !rest.startsWith('#')) {
        return { error: msg('引号后存在无法解析的内容', 'Unexpected content after closing quote') }
      }
      try {
        return { value: JSON.parse(raw) }
      } catch {
        return { value: decodeYamlDoubleQuoted(raw.slice(1, -1)) }
      }
    }
    index++
  }
  return { error: msg('双引号未闭合', 'Unterminated double-quoted string') }
}

/** 解析一个顶层 YAML 标量：字符串（单/双引号）、布尔、数字、null，并去掉行内注释 */
function parseYamlScalar(rawValue) {
  const text = String(rawValue ?? '').trimStart()
  if (!text) return { value: null }
  if (text[0] === "'") return parseSingleQuoted(text)
  if (text[0] === '"') return parseDoubleQuoted(text)
  const unquoted = stripInlineComment(text).trim()
  if (!unquoted) return { value: null }
  if (/^(true|false)$/i.test(unquoted)) return { value: unquoted.toLowerCase() === 'true' }
  if (/^(null|~)$/i.test(unquoted)) return { value: null }
  if (NUMBER_RE.test(unquoted)) return { value: Number(unquoted) }
  return { value: unquoted }
}

export function parseFrontmatter(source) {
  const split = splitFrontmatter(source)
  const result = {
    hasFrontmatter: split.hasFrontmatter,
    body: split.body,
    bodyStartLine: split.bodyStartLine,
    data: {},
    fieldLines: {},
    errors: [],
  }
  if (!split.hasFrontmatter) return result
  if (split.unterminated) {
    result.errors.push({
      line: 1,
      message: msg('frontmatter 未闭合（缺少结束的 ---）', 'Unterminated frontmatter (missing closing ---)'),
    })
    return result
  }
  for (let index = 0; index < split.frontmatterLines.length; index++) {
    const raw = split.frontmatterLines[index]
    const line = index + 2
    if (!raw.trim() || /^\s*#/.test(raw)) continue
    // 只解析顶层标量；嵌套对象/列表不属于文章 frontmatter 的字段集
    if (/^[ \t]/.test(raw)) continue
    const match = /^([A-Za-z_][\w-]*)\s*:\s*(.*)$/.exec(raw)
    if (!match) continue
    const key = match[1]
    const parsed = parseYamlScalar(match[2])
    if (parsed.error) {
      result.errors.push({
        line,
        message: msg(`frontmatter 字段 ${key}：${parsed.error}`, `Frontmatter field ${key}: ${parsed.error}`),
      })
      continue
    }
    result.data[key] = parsed.value
    result.fieldLines[key] = line
  }
  return result
}

// ---------------- 校验辅助 ----------------

function validYmd(year, month, day) {
  if (!Number.isInteger(year) || month < 1 || month > 12 || day < 1 || day > 31) return false
  const date = new Date(0)
  date.setUTCFullYear(year, month - 1, day)
  date.setUTCHours(0, 0, 0, 0)
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

function validTime(hour, minute, second) {
  return hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59 && second >= 0 && second <= 59
}

/** 文章日期：YYYY-MM-DD、YYYY-MM-DD HH:mm:ss 或 ISO 8601 */
export function isValidDateString(value) {
  if (typeof value !== 'string') return false
  const raw = value.trim()
  if (!raw) return false

  let match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw)
  if (match) return validYmd(Number(match[1]), Number(match[2]), Number(match[3]))

  match = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(raw)
  if (match) {
    return (
      validYmd(Number(match[1]), Number(match[2]), Number(match[3])) &&
      validTime(Number(match[4]), Number(match[5]), Number(match[6]))
    )
  }

  match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}:?\d{2})?$/i.exec(raw)
  if (!match) return false
  if (!validYmd(Number(match[1]), Number(match[2]), Number(match[3]))) return false
  if (!validTime(Number(match[4]), Number(match[5]), Number(match[6] ?? '0'))) return false
  const zone = match[8]
  if (zone && zone.toUpperCase() !== 'Z') {
    const zoneMatch = /^[+-](\d{2}):?(\d{2})$/.exec(zone)
    if (!zoneMatch || Number(zoneMatch[1]) > 23 || Number(zoneMatch[2]) > 59) return false
  }
  return Number.isFinite(Date.parse(raw))
}

/** slugId 必须是安全的相对 POSIX 路径 */
export function isSafeSlugId(value) {
  if (typeof value !== 'string' || value.trim() === '') return false
  if (value.startsWith('/') || value.endsWith('/')) return false
  if (value.includes('\\') || value.includes('\0')) return false
  return value.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..')
}

function validateBlogFrontmatter(parsed, file, findings) {
  if (!parsed.hasFrontmatter) {
    findings.push(finding('frontmatter', 'error', file, msg('缺少 frontmatter', 'Missing frontmatter')))
    return
  }
  for (const error of parsed.errors) {
    findings.push(finding('frontmatter', 'error', file, error.message, error.line))
  }

  const { data, fieldLines } = parsed
  const lineOf = (key) => fieldLines[key]

  if (!hasOwn(data, 'title')) {
    findings.push(finding('frontmatter', 'error', file, msg('缺少必填字段 title', 'Missing required field: title')))
  } else if (typeof data.title !== 'string' || data.title.trim() === '') {
    findings.push(finding('frontmatter', 'error', file, msg('title 必须是非空字符串', 'title must be a non-empty string'), lineOf('title')))
  }

  if (!hasOwn(data, 'pubDate')) {
    findings.push(finding('frontmatter', 'error', file, msg('缺少必填字段 pubDate', 'Missing required field: pubDate')))
  } else if (!isValidDateString(data.pubDate)) {
    findings.push(
      finding(
        'frontmatter',
        'error',
        file,
        msg(
          'pubDate 不是有效日期（支持 YYYY-MM-DD、YYYY-MM-DD HH:mm:ss 或 ISO 8601）',
          'pubDate is not a valid date (use YYYY-MM-DD, YYYY-MM-DD HH:mm:ss, or ISO 8601)',
        ),
        lineOf('pubDate'),
      ),
    )
  }

  if (hasOwn(data, 'updatedDate') && !isValidDateString(data.updatedDate)) {
    findings.push(
      finding(
        'frontmatter',
        'error',
        file,
        msg(
          'updatedDate 不是有效日期（支持 YYYY-MM-DD、YYYY-MM-DD HH:mm:ss 或 ISO 8601）',
          'updatedDate is not a valid date (use YYYY-MM-DD, YYYY-MM-DD HH:mm:ss, or ISO 8601)',
        ),
        lineOf('updatedDate'),
      ),
    )
  }

  if (!hasOwn(data, 'slugId')) {
    findings.push(finding('frontmatter', 'error', file, msg('缺少必填字段 slugId', 'Missing required field: slugId')))
  } else if (!isSafeSlugId(data.slugId)) {
    findings.push(
      finding(
        'frontmatter',
        'error',
        file,
        msg(
          'slugId 必须是非空且安全的相对 POSIX 路径（不能以 / 开头或结尾，不能包含 \\、. 或 .. 段）',
          'slugId must be a non-empty safe relative POSIX path (no leading/trailing slash, no backslash, and no . or .. segments)',
        ),
        lineOf('slugId'),
      ),
    )
  }

  if (hasOwn(data, 'draft') && typeof data.draft !== 'boolean') {
    findings.push(finding('frontmatter', 'error', file, msg('draft 必须是布尔值 true / false', 'draft must be a boolean (true / false)'), lineOf('draft')))
  }

  for (const key of ['description', 'category', 'image']) {
    if (hasOwn(data, key) && typeof data[key] !== 'string') {
      findings.push(finding('frontmatter', 'error', file, msg(`${key} 必须是字符串`, `${key} must be a string`), lineOf(key)))
    }
  }

  if (hasOwn(data, 'pinTop') && !(typeof data.pinTop === 'number' && Number.isInteger(data.pinTop) && data.pinTop >= 0)) {
    findings.push(finding('frontmatter', 'error', file, msg('pinTop 必须是非负整数', 'pinTop must be a non-negative integer'), lineOf('pinTop')))
  }

  if (hasOwn(data, 'password') && data.password !== null && String(data.password).trim() === '') {
    findings.push(finding('frontmatter', 'error', file, msg('password 不能为空字符串', 'password must not be empty'), lineOf('password')))
  }
}

function checkSlugUniqueness(records, findings) {
  const bySlug = new Map()
  for (const record of records) {
    const slug = record.parsed.data.slugId
    if (typeof slug !== 'string' || slug.trim() === '') continue
    if (!bySlug.has(slug)) bySlug.set(slug, new Map())
    const folders = bySlug.get(slug)
    if (!folders.has(record.folder)) folders.set(record.folder, [])
    folders.get(record.folder).push(record)
  }

  for (const [slug, folders] of bySlug) {
    if (folders.size <= 1) continue
    for (const [folder, folderRecords] of folders) {
      const others = []
      for (const [otherFolder, otherRecords] of folders) {
        if (otherFolder === folder) continue
        for (const other of otherRecords) others.push(other.rel)
      }
      for (const record of folderRecords) {
        findings.push(
          finding(
            'slugId',
            'error',
            record.rel,
            msg(
              `slugId "${slug}" 也出现在其他文章目录：${others.join('、')}`,
              `slugId "${slug}" is also used in another post folder: ${others.join(', ')}`,
            ),
            record.parsed.fieldLines.slugId,
          ),
        )
      }
    }
  }
}

function checkTranslations(records, languages, findings) {
  const byFolder = new Map()
  for (const record of records) {
    if (!byFolder.has(record.folder)) byFolder.set(record.folder, [])
    byFolder.get(record.folder).push(record)
  }
  const folders = [...byFolder.entries()].sort(([a], [b]) => a.localeCompare(b))
  for (const [folder, folderRecords] of folders) {
    const present = new Set(folderRecords.map((record) => record.lang))
    const file = folder ? `${BLOG_REL}/${folder}` : BLOG_REL
    for (const language of languages) {
      if (present.has(language)) continue
      findings.push(
        finding('translation', 'warn', file, msg(`缺少语言版本：${language}`, `Missing translation: ${language}`)),
      )
    }
  }
}

// ---------------- Markdown 链接 / 图片 ----------------

function maskInlineCode(text) {
  const chars = text.split('')
  let index = 0
  while (index < text.length) {
    if (text[index] !== '`') {
      index++
      continue
    }
    let backslashes = 0
    for (let cursor = index - 1; cursor >= 0 && text[cursor] === '\\'; cursor--) backslashes++
    const start = index
    let end = index
    while (end < text.length && text[end] === '`') end++
    const length = end - start
    if (backslashes % 2 === 1) {
      index = end
      continue
    }
    let cursor = end
    let close = -1
    while (cursor < text.length) {
      if (text[cursor] !== '`') {
        cursor++
        continue
      }
      const runStart = cursor
      while (cursor < text.length && text[cursor] === '`') cursor++
      if (cursor - runStart === length) {
        close = runStart
        break
      }
    }
    if (close === -1) {
      index = end
      continue
    }
    for (let cursor2 = start; cursor2 < close + length; cursor2++) {
      if (text[cursor2] !== '\n') chars[cursor2] = ' '
    }
    index = close + length
  }
  return chars.join('')
}

function maskHtmlComments(text) {
  return text.replace(/<!--[\s\S]*?(?:-->|$)/g, (block) => block.replace(/[^\n]/g, ' '))
}

/** 去掉围栏代码块、行内代码与 HTML 注释（保留换行，行号不变） */
function maskMarkdown(source) {
  const lines = String(source ?? '').split('\n')
  const masked = []
  let fence = null
  for (const line of lines) {
    if (!fence) {
      const open = /^ {0,3}(`{3,}|~{3,})/.exec(line)
      if (open) {
        fence = { char: open[1][0], length: open[1].length }
        masked.push('')
        continue
      }
      masked.push(line)
      continue
    }
    const close = new RegExp(`^ {0,3}${fence.char === '`' ? '`' : '~'}{${fence.length},}\\s*$`)
    if (close.test(line)) fence = null
    masked.push('')
  }
  return maskHtmlComments(maskInlineCode(masked.join('\n')))
}

function isEscaped(text, index) {
  let backslashes = 0
  for (let cursor = index - 1; cursor >= 0 && text[cursor] === '\\'; cursor--) backslashes++
  return backslashes % 2 === 1
}

function findBracketEnd(text, openIndex) {
  let depth = 0
  for (let index = openIndex; index < text.length; index++) {
    const char = text[index]
    if (char === '\\') {
      index++
      continue
    }
    if (char === '[') depth++
    else if (char === ']') {
      depth--
      if (depth === 0) return index
    }
  }
  return -1
}

function findClosingParenthesis(text, index) {
  let cursor = index
  while (cursor < text.length) {
    while (cursor < text.length && /\s/.test(text[cursor])) cursor++
    if (text[cursor] === ')') return cursor
    const char = text[cursor]
    if (char === '"' || char === "'") {
      cursor++
      while (cursor < text.length) {
        if (text[cursor] === '\\') {
          cursor += 2
          continue
        }
        if (text[cursor] === char) {
          cursor++
          break
        }
        cursor++
      }
      continue
    }
    if (char === '(') {
      let depth = 0
      while (cursor < text.length) {
        if (text[cursor] === '\\') {
          cursor += 2
          continue
        }
        if (text[cursor] === '(') depth++
        else if (text[cursor] === ')') {
          depth--
          if (depth === 0) {
            cursor++
            break
          }
        }
        cursor++
      }
      continue
    }
    cursor++
  }
  return -1
}

function parseLinkDestination(text, openIndex) {
  let cursor = openIndex + 1
  while (cursor < text.length && /\s/.test(text[cursor])) cursor++
  if (text[cursor] === '<') {
    const start = cursor + 1
    cursor++
    while (cursor < text.length) {
      if (text[cursor] === '\\') {
        cursor += 2
        continue
      }
      if (text[cursor] === '>') break
      cursor++
    }
    if (text[cursor] !== '>') return null
    const dest = text.slice(start, cursor)
    cursor++
    const close = findClosingParenthesis(text, cursor)
    if (close === -1) return null
    return { dest, end: close + 1 }
  }
  const start = cursor
  let depth = 0
  while (cursor < text.length) {
    const char = text[cursor]
    if (char === '\\') {
      cursor += 2
      continue
    }
    if (char === '(') {
      depth++
      cursor++
      continue
    }
    if (char === ')') {
      if (depth === 0) {
        const dest = text.slice(start, cursor).trim()
        return dest ? { dest, end: cursor + 1 } : null
      }
      depth--
      cursor++
      continue
    }
    if (/\s/.test(char)) {
      const dest = text.slice(start, cursor).trim()
      if (!dest) return null
      const close = findClosingParenthesis(text, cursor)
      if (close === -1) return null
      return { dest, end: close + 1 }
    }
    cursor++
  }
  return null
}

function extractMarkdownReferences(text) {
  const references = []
  for (let index = 0; index < text.length; index++) {
    const char = text[index]
    if (char === '!') {
      if (text[index + 1] !== '[' || isEscaped(text, index)) continue
      const labelEnd = findBracketEnd(text, index + 1)
      if (labelEnd === -1 || text[labelEnd + 1] !== '(') continue
      const destination = parseLinkDestination(text, labelEnd + 1)
      if (!destination) continue
      references.push({ type: 'image', dest: destination.dest, index })
      continue
    }
    if (char === '[') {
      if (isEscaped(text, index)) continue
      if (index > 0 && text[index - 1] === '!' && !isEscaped(text, index - 1)) continue
      const labelEnd = findBracketEnd(text, index)
      if (labelEnd === -1 || text[labelEnd + 1] !== '(') continue
      const destination = parseLinkDestination(text, labelEnd + 1)
      if (!destination) continue
      references.push({ type: 'link', dest: destination.dest, index })
    }
  }
  return references
}

function extractHtmlImages(text) {
  const references = []
  const tagRe = /<img\b[^>]*>/gi
  for (const match of text.matchAll(tagRe)) {
    const srcMatch = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(match[0])
    if (!srcMatch) continue
    const dest = srcMatch[1] ?? srcMatch[2] ?? srcMatch[3] ?? ''
    references.push({ type: 'image', dest, index: match.index })
  }
  return references
}

function lineNumberAt(text, index) {
  let line = 1
  const limit = Math.min(index, text.length)
  for (let cursor = 0; cursor < limit; cursor++) {
    if (text[cursor] === '\n') line++
  }
  return line
}

function isSkippedReference(raw) {
  const value = String(raw ?? '').trim()
  if (!value) return true
  if (value.startsWith('#')) return true
  if (value.startsWith('//')) return true
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(value)) return true
  return false
}

function cleanReference(raw) {
  let value = String(raw ?? '').trim()
  if (!value) return ''
  if (value.startsWith('<') && value.endsWith('>')) value = value.slice(1, -1).trim()
  const cut = value.search(/[?#]/)
  if (cut >= 0) value = value.slice(0, cut)
  if (!value) return ''
  try {
    value = decodeURIComponent(value)
  } catch {
    // 百分号编码不合法时按原文检查，避免因为解码失败而误报
  }
  return value
}

function normalizeRoute(route) {
  let value = String(route ?? '').trim()
  if (!value.startsWith('/')) value = `/${value}`
  value = value.replace(/\/+$/, '')
  return value || '/'
}

function getBasePath(rootSiteUrl) {
  if (!rootSiteUrl) return ''
  try {
    const pathname = new URL(rootSiteUrl).pathname.replace(/\/+$/, '')
    return pathname === '/' ? '' : pathname
  } catch {
    return ''
  }
}

function stripBasePath(pathname, basePath) {
  if (!basePath) return pathname
  if (pathname === basePath) return '/'
  if (pathname.startsWith(`${basePath}/`)) return pathname.slice(basePath.length) || '/'
  return pathname
}

function buildRouteSet({ records, languages, defaultLanguage, memosEnabled }) {
  const routes = new Set()
  const add = (route) => routes.add(normalizeRoute(route))
  const prefixes = ['', ...new Set(languages.map((language) => `/${language}`))]

  add('/')
  for (const prefix of prefixes) {
    add(`${prefix}/`)
    for (const page of ['archives', 'about', 'friends', 'design']) add(`${prefix}/${page}/`)
    if (memosEnabled) add(`${prefix}/memos/`)
    for (const feed of ['rss.xml', 'atom.xml', 'feed.json']) add(`${prefix}/${feed}`)
  }
  add('/sitemap.xml')
  add('/robots.txt')

  for (const record of records) {
    if (!record.folder || !languages.includes(record.lang)) continue
    const prefix = record.lang === defaultLanguage ? '' : `/${record.lang}`
    add(`${prefix}/blog/${record.folder}/`)
  }
  return routes
}

function publicFileExists(root, urlPath) {
  if (!urlPath.startsWith('/')) return false
  const publicDir = resolve(root, 'public')
  const target = resolve(publicDir, urlPath.replace(/^\/+/, ''))
  return isInside(publicDir, target) && isFile(target)
}

function resolveImageTarget(root, fileAbs, dest) {
  if (dest.startsWith('/')) {
    if (dest === '/_astro' || dest.startsWith('/_astro/')) return ''
    const publicDir = resolve(root, 'public')
    const target = resolve(publicDir, dest.replace(/^\/+/, ''))
    return isInside(publicDir, target) ? target : ''
  }
  return resolve(dirname(fileAbs), dest)
}

function isKnownLink(root, fileAbs, dest, routes, basePath) {
  if (dest.startsWith('/')) {
    if (dest === '/_astro' || dest.startsWith('/_astro/')) return true
    if (publicFileExists(root, dest)) return true
    const stripped = stripBasePath(dest, basePath)
    if (publicFileExists(root, stripped)) return true
    return routes.has(normalizeRoute(stripped))
  }
  return existsSync(resolve(dirname(fileAbs), dest))
}

function checkLinks({ root, blogRecords, findings, languages, defaultLanguage, memosEnabled, rootSiteUrl }) {
  const routes = buildRouteSet({ records: blogRecords, languages, defaultLanguage, memosEnabled })
  const basePath = getBasePath(rootSiteUrl)
  const blogByAbs = new Map(blogRecords.map((record) => [record.abs, record]))
  const referencedTargets = new Set()

  for (const relDir of [BLOG_REL, SPEC_REL, MEMOS_REL]) {
    for (const abs of listMarkdownFiles(root, relDir)) {
      const rel = toPosix(relative(root, abs))
      let parsed = blogByAbs.get(abs)?.parsed
      if (!parsed) {
        let source = ''
        try {
          source = readFileSync(abs, 'utf8')
        } catch {
          continue
        }
        parsed = parseFrontmatter(source)
      }

      const references = []
      if (hasOwn(parsed.data, 'image') && typeof parsed.data.image === 'string' && parsed.data.image.trim() !== '') {
        references.push({ type: 'image', dest: parsed.data.image, line: parsed.fieldLines.image ?? 1 })
      }

      const masked = maskMarkdown(parsed.body)
      const bodyReferences = [...extractMarkdownReferences(masked), ...extractHtmlImages(masked)]

      for (const reference of bodyReferences) {
        references.push({
          type: reference.type,
          dest: reference.dest,
          line: parsed.bodyStartLine + lineNumberAt(masked, reference.index) - 1,
        })
      }

      for (const reference of references) {
        if (isSkippedReference(reference.dest)) continue
        const dest = cleanReference(reference.dest)
        if (!dest) continue

        if (reference.type === 'image') {
          // 构建期生成的 _astro 资源不在源码的 public/ 里，跳过检查
          if (dest === '/_astro' || dest.startsWith('/_astro/')) continue
          const target = resolveImageTarget(root, abs, dest)
          if (target) referencedTargets.add(resolve(target))
          if (!target || !isFile(target)) {
            findings.push(
              finding('links', 'error', rel, msg(`图片不存在：${dest}`, `Image not found: ${dest}`), reference.line),
            )
          }
          continue
        }

        if (!isKnownLink(root, abs, dest, routes, basePath)) {
          findings.push(
            finding('links', 'error', rel, msg(`站内链接不存在：${dest}`, `Internal link not found: ${dest}`), reference.line),
          )
        }
      }
    }
  }

  return referencedTargets
}

// ---------------- 未引用图片 ----------------

function listBlogImages(root) {
  const base = resolve(root, BLOG_REL)
  if (!existsSync(base)) return []
  const files = []
  const walk = (dir) => {
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      const full = resolve(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.isFile() && IMAGE_EXTS.has(entry.name.slice(entry.name.lastIndexOf('.')).toLowerCase())) {
        files.push(full)
      }
    }
  }
  walk(base)
  return files
}

function checkUnusedImages({ root, referencedTargets, findings }) {
  for (const abs of listBlogImages(root)) {
    if (referencedTargets.has(resolve(abs))) continue
    const rel = toPosix(relative(root, abs))
    findings.push(
      finding(
        'unusedImages',
        'warn',
        rel,
        msg('图片未被任何 Markdown / frontmatter 引用', 'Image is not referenced by any Markdown or frontmatter'),
      ),
    )
  }
}

// ---------------- 发行说明一致性 ----------------

function normalizeReleaseText(text) {
  return String(text)
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/\n+$/, '')
}

/** 解析 `### <version>` 章节（到下一个 # / ## / ### 标题为止），忽略第一个版本标题前的内容 */
export function parseReleaseSections(text) {
  const lines = String(text)
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
  const sections = new Map()
  let current = null
  const flush = () => {
    if (!current) return
    sections.set(current.version, normalizeReleaseText(current.lines.join('\n')))
    current = null
  }

  for (const line of lines) {
    const heading = /^###\s+(.+?)\s*$/.exec(line)
    if (heading) {
      flush()
      current = { version: heading[1].trim(), lines: [line] }
      continue
    }
    if (current && /^#{1,3}\s/.test(line)) {
      flush()
      continue
    }
    if (current) current.lines.push(line)
  }
  flush()
  return sections
}

function checkReleaseNotes(root, findings) {
  const sources = []
  for (const [language, paths] of Object.entries(RELEASE_FILES)) {
    sources.push({ language, kind: 'doc', rel: paths.doc })
    sources.push({ language, kind: 'site', rel: paths.site })
  }
  const present = sources.filter((source) => existsSync(resolve(root, source.rel)))
  // 临时目录或裁剪过的内容目录可能完全没有发行说明：此时跳过，不当成错误
  if (!present.length) return

  const loaded = new Map()
  for (const source of sources) {
    const abs = resolve(root, source.rel)
    if (!existsSync(abs)) {
      findings.push(
        finding(
          'release',
          'error',
          source.rel,
          msg(`发行说明文件不存在：${source.rel}`, `Release notes file not found: ${source.rel}`),
        ),
      )
      continue
    }
    let text = ''
    try {
      text = readFileSync(abs, 'utf8')
    } catch {
      findings.push(finding('release', 'error', source.rel, msg('无法读取发行说明文件', 'Cannot read the release notes file')))
      continue
    }
    loaded.set(`${source.language}:${source.kind}`, parseReleaseSections(text))
  }

  for (const [language, paths] of Object.entries(RELEASE_FILES)) {
    const doc = loaded.get(`${language}:doc`)
    const site = loaded.get(`${language}:site`)
    if (!doc || !site) continue

    for (const version of doc.keys()) {
      if (!site.has(version)) {
        findings.push(
          finding(
            'release',
            'error',
            paths.site,
            msg(`缺少版本 ${version}（文档中存在）`, `Missing version ${version} (present in the doc)`),
          ),
        )
        continue
      }
      if (doc.get(version) !== site.get(version)) {
        findings.push(
          finding(
            'release',
            'error',
            paths.doc,
            msg(`版本 ${version} 的章节文本与站点文章不一致`, `Version ${version} section differs from the site post`),
          ),
        )
      }
    }
    for (const version of site.keys()) {
      if (!doc.has(version)) {
        findings.push(
          finding(
            'release',
            'error',
            paths.doc,
            msg(`缺少版本 ${version}（站点文章中存在）`, `Missing version ${version} (present in the site post)`),
          ),
        )
      }
    }
  }

  const zhSite = loaded.get('zh-cn:site')
  const enSite = loaded.get('en:site')
  if (zhSite && enSite) {
    for (const version of zhSite.keys()) {
      if (!enSite.has(version)) {
        findings.push(
          finding(
            'release',
            'error',
            RELEASE_FILES.en.site,
            msg(`缺少版本 ${version}（中文站点文章中有）`, `Missing version ${version} (present in the Chinese site post)`),
          ),
        )
      }
    }
    for (const version of enSite.keys()) {
      if (!zhSite.has(version)) {
        findings.push(
          finding(
            'release',
            'error',
            RELEASE_FILES['zh-cn'].site,
            msg(`缺少版本 ${version}（英文站点文章中有）`, `Missing version ${version} (present in the English site post)`),
          ),
        )
      }
    }
  }
}

// ---------------- 站点配置 ----------------

function findBraceBlock(text, key) {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = new RegExp(`\\b${escaped}\\s*:\\s*\\{`).exec(text)
  if (!match) return null
  let index = match.index + match[0].length - 1
  let depth = 0
  let quote = null
  for (; index < text.length; index++) {
    const char = text[index]
    if (quote) {
      if (char === '\\') {
        index++
        continue
      }
      if (char === quote) quote = null
      continue
    }
    if (char === '"' || char === "'" || char === '`') {
      quote = char
      continue
    }
    if (char === '/' && text[index + 1] === '/') {
      while (index < text.length && text[index] !== '\n') index++
      continue
    }
    if (char === '/' && text[index + 1] === '*') {
      index += 2
      while (index < text.length && !(text[index] === '*' && text[index + 1] === '/')) index++
      index++
      continue
    }
    if (char === '{') depth++
    else if (char === '}') {
      depth--
      if (depth === 0) return text.slice(match.index, index + 1)
    }
  }
  return null
}

function parseSiteConfigText(text) {
  const result = {}
  const languagesMatch = /supportedLanguages\s*:\s*\[([\s\S]*?)\]/.exec(text)
  if (languagesMatch) {
    const languages = [...languagesMatch[1].matchAll(/['"]([^'"]+)['"]/g)].map((match) => match[1])
    if (languages.length) result.languages = languages
  }
  const defaultMatch = /defaultLanguage\s*:\s*['"]([^'"]+)['"]/.exec(text)
  if (defaultMatch) result.defaultLanguage = defaultMatch[1]
  const urlMatch = /rootSiteUrl\s*:\s*['"]([^'"]+)['"]/.exec(text)
  if (urlMatch) result.rootSiteUrl = urlMatch[1]
  const memosBlock = findBraceBlock(text, 'memos')
  if (memosBlock) {
    const enableMatch = /\benable\s*:\s*(true|false)\b/.exec(memosBlock)
    if (enableMatch) result.memosEnabled = enableMatch[1] === 'true'
  }
  return result
}

/** 从 src/config.ts 读取检查需要的最少配置；文件缺失时退回默认值 */
export function readSiteConfig(root) {
  const fallback = {
    languages: ['zh-cn', 'en'],
    defaultLanguage: 'zh-cn',
    rootSiteUrl: '',
    memosEnabled: false,
  }
  let text = ''
  try {
    text = readFileSync(resolve(root, 'src/config.ts'), 'utf8')
  } catch {
    return fallback
  }
  const parsed = parseSiteConfigText(text)
  const languages = parsed.languages?.length ? parsed.languages : fallback.languages
  return {
    languages,
    defaultLanguage: parsed.defaultLanguage || languages[0] || fallback.defaultLanguage,
    rootSiteUrl: parsed.rootSiteUrl ?? fallback.rootSiteUrl,
    memosEnabled: parsed.memosEnabled ?? fallback.memosEnabled,
  }
}

/** --strict 时只在存在 error 时返回非零退出码；单独的 warning 不算失败 */
export function shouldFail(result, strict) {
  return Boolean(strict) && Number(result?.errorCount ?? 0) > 0
}

/**
 * 运行全部内容检查
 * @param {{root?: string, languages?: string[], defaultLanguage?: string, rootSiteUrl?: string, memosEnabled?: boolean}} options
 * @returns {{findings: Array<{check: string, level: 'error'|'warn', file: string, line?: number, message: string}>, errorCount: number, warningCount: number}}
 */
export function runContentCheck(options = {}) {
  const root = resolve(options.root ?? process.cwd())
  const config = readSiteConfig(root)
  const inputLanguages = Array.isArray(options.languages) ? options.languages : config.languages
  const languages = [...new Set(inputLanguages.map((value) => String(value).trim()).filter(Boolean))]
  const finalLanguages = languages.length ? languages : config.languages
  const defaultLanguage = options.defaultLanguage ||
    (finalLanguages.includes(config.defaultLanguage) ? config.defaultLanguage : finalLanguages[0]) ||
    'zh-cn'
  const rootSiteUrl = options.rootSiteUrl !== undefined ? options.rootSiteUrl : config.rootSiteUrl
  const memosEnabled = options.memosEnabled !== undefined ? Boolean(options.memosEnabled) : config.memosEnabled
  const findings = []

  const blogFiles = listMarkdownFiles(root, BLOG_REL)
  const blogBase = resolve(root, BLOG_REL)
  const blogRecords = []
  for (const abs of blogFiles) {
    let source = ''
    try {
      source = readFileSync(abs, 'utf8')
    } catch {
      continue
    }
    const relFromBlog = toPosix(relative(blogBase, abs))
    const slash = relFromBlog.lastIndexOf('/')
    const folder = slash >= 0 ? relFromBlog.slice(0, slash) : ''
    const basename = slash >= 0 ? relFromBlog.slice(slash + 1) : relFromBlog
    const lang = basename.replace(/\.md$/i, '')
    const rel = toPosix(relative(root, abs))
    const parsed = parseFrontmatter(source)
    blogRecords.push({ abs, rel, folder, lang, source, parsed })
    validateBlogFrontmatter(parsed, rel, findings)
  }

  checkSlugUniqueness(blogRecords, findings)
  checkTranslations(blogRecords, finalLanguages, findings)
  const referencedTargets = checkLinks({
    root,
    blogRecords,
    findings,
    languages: finalLanguages,
    defaultLanguage,
    memosEnabled,
    rootSiteUrl,
  })
  checkUnusedImages({ root, referencedTargets, findings })
  checkReleaseNotes(root, findings)

  const order = new Map(CONTENT_CHECKS.map((check, index) => [check.id, index]))
  findings.sort((a, b) => {
    const checkDelta = (order.get(a.check) ?? 99) - (order.get(b.check) ?? 99)
    if (checkDelta !== 0) return checkDelta
    const fileDelta = a.file.localeCompare(b.file)
    if (fileDelta !== 0) return fileDelta
    const lineDelta = (a.line ?? 0) - (b.line ?? 0)
    if (lineDelta !== 0) return lineDelta
    return a.message.localeCompare(b.message)
  })

  const errorCount = findings.filter((item) => item.level === 'error').length
  return { findings, errorCount, warningCount: findings.length - errorCount }
}
