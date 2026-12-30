// config-file.mjs — 博客站点配置（src/config.ts）的读取与写回。
// 保存时只替换真正改动的值 / 键，注释、排版与字段顺序原样保留（做法：内置极简扫描器读对象
// 字面量，零依赖；写回后重新解析校验，任何不一致都放弃写入）。
// 友链删除是特例：不删原文，而是把那一项整段注释掉（见 commentOutArrayItems）。
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { recordHistory } from './history-store.mjs'

// cms/server/ -> 仓库根 -> src/config.ts
export const CONFIG_PATH = fileURLToPath(new URL('../../src/config.ts', import.meta.url))
export const CONFIG_REL = 'src/config.ts'

// config.ts 里导出的全部配置对象（顺序即文件中的顺序）
export const CONFIG_EXPORTS = [
  'siteConfig',
  'profileConfig',
  'licenseConfig',
  'i18nConfig',
  'friendLinkConfig',
]

// ---------------- 词法：跳过字符串 / 注释 / 空白 ----------------

// 从 src[i]（引号）开始跳过一个字符串字面量，返回结束后的下标
function skipString(src, i) {
  const quote = src[i]
  i++
  while (i < src.length) {
    const ch = src[i]
    if (ch === '\\') {
      i += 2
      continue
    }
    // 模板字符串里的 ${...} 允许嵌套大括号
    if (quote === '`' && ch === '$' && src[i + 1] === '{') {
      const end = matchDelim(src, i + 1)
      i = end < 0 ? src.length : end + 1
      continue
    }
    if (ch === quote) return i + 1
    i++
  }
  return i
}

// 跳过注释，返回结束后的下标（不在注释处时原样返回）
function skipComment(src, i) {
  if (src[i] === '/' && src[i + 1] === '/') {
    const nl = src.indexOf('\n', i)
    return nl < 0 ? src.length : nl
  }
  if (src[i] === '/' && src[i + 1] === '*') {
    const end = src.indexOf('*/', i + 2)
    return end < 0 ? src.length : end + 2
  }
  return i
}

function skipTrivia(src, i) {
  for (;;) {
    const ch = src[i]
    if (ch === undefined) return i
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i++
      continue
    }
    const next = skipComment(src, i)
    if (next !== i) {
      i = next
      continue
    }
    return i
  }
}

// src[start] 为 { [ ( 之一，返回与之匹配的闭合字符下标（含），失败返回 -1
function matchDelim(src, start) {
  const open = src[start]
  const close = { '{': '}', '[': ']', '(': ')' }[open]
  if (!close) return -1
  let depth = 0
  let i = start
  while (i < src.length) {
    const ch = src[i]
    if (ch === '"' || ch === "'" || ch === '`') {
      i = skipString(src, i)
      continue
    }
    const next = skipComment(src, i)
    if (next !== i) {
      i = next
      continue
    }
    if (ch === open) depth++
    else if (ch === close) {
      depth--
      if (depth === 0) return i
    }
    i++
  }
  return -1
}

// ---------------- 定位：导出 / 成员 / 值区间 ----------------

// 找到 `export const <name>` 的初始化值起始下标
function findExportValue(src, name) {
  const re = new RegExp(`export\\s+const\\s+${name}\\b`)
  const m = re.exec(src)
  if (!m) return null
  let i = m.index + m[0].length
  i = skipTrivia(src, i)
  // 跳过类型注解（`: SiteConfig`、`: FriendLink[]` 等）
  if (src[i] === ':') {
    i++
    while (i < src.length && src[i] !== '=') {
      const ch = src[i]
      if (ch === '{' || ch === '[' || ch === '(') {
        const end = matchDelim(src, i)
        i = end < 0 ? i + 1 : end + 1
        continue
      }
      if (ch === '"' || ch === "'" || ch === '`') {
        i = skipString(src, i)
        continue
      }
      i++
    }
  }
  i = skipTrivia(src, i)
  if (src[i] !== '=') return null
  return skipTrivia(src, i + 1)
}

// 值区间的结束下标：遇到同层的 , } ] 即结束；行尾注释不属于值，必须原地保留
function findValueEnd(src, start) {
  let i = start
  let end = start
  while (i < src.length) {
    const ch = src[i]
    if (ch === '"' || ch === "'" || ch === '`') {
      i = skipString(src, i)
      end = i
      continue
    }
    const next = skipComment(src, i)
    if (next !== i) {
      i = next
      continue
    }
    if (ch === '{' || ch === '[' || ch === '(') {
      const close = matchDelim(src, i)
      i = close < 0 ? src.length : close + 1
      end = i
      continue
    }
    if (ch === ',' || ch === '}' || ch === ']') return end
    if (!/\s/.test(ch)) end = i + 1
    i++
  }
  return end
}

// 读「键」（标识符或字符串），失败返回 null
function readKey(src, i, limit) {
  const ch = src[i]
  if (ch === '"' || ch === "'") {
    const end = skipString(src, i)
    return { key: unquote(src.slice(i, end)), after: end }
  }
  if (!/[A-Za-z_$]/.test(ch)) return null
  let j = i
  while (j < limit && /[A-Za-z0-9_$]/.test(src[j])) j++
  return { key: src.slice(i, j), after: j }
}

// 遍历对象 / 数组字面量的顶层成员，返回 [{ key, start, end }]；数组元素的 key 为 null
function iterateMembers(src, start) {
  const close = matchDelim(src, start)
  if (close < 0) return []
  const members = []
  let i = start + 1
  while (i < close) {
    i = skipTrivia(src, i)
    if (i >= close) break
    if (src[i] === ',') {
      i++
      continue
    }
    const info = readKey(src, i, close)
    if (info) {
      const colon = skipTrivia(src, info.after)
      if (src[colon] === ':') {
        const valueStart = skipTrivia(src, colon + 1)
        const valueEnd = findValueEnd(src, valueStart)
        members.push({ key: info.key, start: valueStart, end: valueEnd })
        i = valueEnd
        continue
      }
    }
    // 数组元素 / 简写属性
    const valueEnd = findValueEnd(src, i)
    members.push({ key: null, start: i, end: valueEnd })
    i = valueEnd > i ? valueEnd : i + 1
  }
  return members
}

// 按路径定位值区间：[siteConfig, toc, depth] / [friendLinkConfig, 0, name]
function locatePath(src, path) {
  if (!path || !path.length) return null
  const rootStart = findExportValue(src, String(path[0]))
  if (rootStart === null) return null
  if (path.length === 1) return { start: rootStart, end: findValueEnd(src, rootStart) }

  let current = rootStart
  for (let i = 1; i < path.length; i++) {
    const members = iterateMembers(src, current)
    const key = String(path[i])
    const member =
      src[current] === '[' && /^\d+$/.test(key)
        ? members[Number(key)]
        : members.find((m) => m.key !== null && m.key === key)
    if (!member) return null
    current = member.start
  }
  return { start: current, end: findValueEnd(src, current) }
}

// ---------------- 解析：把字面量读成 JS 值 ----------------

function unquote(lit) {
  const quote = lit[0]
  const inner = lit.slice(1, -1)
  return inner
    .replace(new RegExp(`\\\\${quote}`, 'g'), quote)
    .replace(/\\\\/g, '\\')
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
}

function parsePrimitive(raw) {
  if (raw === 'true') return true
  if (raw === 'false') return false
  if (raw === 'null') return null
  if (raw === 'undefined') return undefined
  if (raw !== '' && !Number.isNaN(Number(raw))) return Number(raw)
  return raw
}

// 从 src[i] 读取一个字面量，返回 [value, 结束下标]
function parseLiteral(src, i) {
  i = skipTrivia(src, i)
  const ch = src[i]
  if (ch === '{' || ch === '[') {
    const close = matchDelim(src, i)
    if (close < 0) return [null, src.length]
    const value = ch === '{' ? {} : []
    for (const m of iterateMembers(src, i)) {
      const [v] = parseLiteral(src, m.start)
      if (ch === '{') {
        if (m.key !== null) value[m.key] = v
      } else {
        value.push(v)
      }
    }
    return [value, close + 1]
  }
  if (ch === '"' || ch === "'" || ch === '`') {
    const end = skipString(src, i)
    return [unquote(src.slice(i, end)), end]
  }
  // 原始值：读到 , } ]、行尾或注释为止
  let j = i
  while (j < src.length) {
    const c = src[j]
    if (c === ',' || c === '}' || c === ']' || c === '\n') break
    if (c === '/' && (src[j + 1] === '/' || src[j + 1] === '*')) break
    j++
  }
  return [parsePrimitive(src.slice(i, j).trim()), j]
}

// 解析 config.ts，返回 { siteConfig, profileConfig, ... }
export function parseConfig(source) {
  const values = {}
  for (const name of CONFIG_EXPORTS) {
    const start = findExportValue(source, name)
    if (start === null) continue
    values[name] = parseLiteral(source, start)[0]
  }
  return values
}

// ---------------- 序列化 ----------------

function quoteString(value, prefer) {
  if (prefer === "'" && !value.includes("'") && !value.includes('\n')) {
    return `'${value.replace(/\\/g, '\\\\')}'`
  }
  return JSON.stringify(value)
}

// 键：能当标识符就直接写，否则用双引号（如 "zh-cn"）
function serializeKey(key) {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key) ? key : JSON.stringify(key)
}

// 把 JS 值写成 config.ts 风格的字面量（缩进单位跟随原文件里的偏好）
export function serializeValue(value, indent = '', unit = '    ', prefer) {
  if (typeof value === 'string') return quoteString(value, prefer)
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (value === null || value === undefined) return 'null'
  if (Array.isArray(value)) {
    if (!value.length) return '[]'
    // 短数组保持单行（与 config.ts 里 supportedLanguages 的写法一致）
    const inline = `[${value.map((v) => serializeValue(v, '', unit, prefer)).join(', ')}]`
    if (inline.length <= 72 && !inline.includes('\n')) return inline
    const inner = indent + unit
    const body = value
      .map((v) => inner + serializeValue(v, inner, unit, prefer))
      .join(',\n')
    return `[\n${body}\n${indent}]`
  }
  if (typeof value === 'object') {
    const keys = Object.keys(value)
    if (!keys.length) return '{}'
    const inner = indent + unit
    const body = keys
      .map((k) => `${inner}${serializeKey(k)}: ${serializeValue(value[k], inner, unit, prefer)}`)
      .join(',\n')
    return `{\n${body}\n${indent}}`
  }
  return 'null'
}

function lineIndent(src, index) {
  const lineStart = src.lastIndexOf('\n', index) + 1
  return /^[ \t]*/.exec(src.slice(lineStart, index))[0]
}

// 在对象字面量末尾插入新成员（用于「文件里还没有这个字段」的情况），
// 返回一组插入编辑：可能两条（逗号 + 新成员），以便行尾注释留在原处
function insertMember(src, objStart, key, value) {
  const close = matchDelim(src, objStart)
  if (close < 0) return null
  const members = iterateMembers(src, objStart)
  if (!members.length) {
    const base = lineIndent(src, objStart)
    const text = `\n${base}    ${serializeKey(key)}: ${serializeValue(value, base + '    ')}\n${base}`
    return [{ start: objStart + 1, end: objStart + 1, text }]
  }
  const last = members[members.length - 1]
  const nl = src.indexOf('\n', last.end)
  const lineEnd = nl < 0 ? src.length : nl
  const tail = src.slice(last.end, lineEnd)
  const hasComment = /^[ \t]*\/\//.test(tail)
  const hasComma = /^[ \t]*,/.test(tail)
  const at = hasComment ? lineEnd : last.end
  const indent = lineIndent(src, last.start) || lineIndent(src, objStart) + '    '
  const memberText = `\n${indent}${serializeKey(key)}: ${serializeValue(value, indent)}`

  if (at === last.end) {
    // 已有逗号时必须插在逗号之后：插在值后面会得到 `"local"\n options: {...},`，
    // 两个成员之间少了分隔符（配置写回校验会拒绝，但这里应该直接写对）
    if (hasComma) {
      const comma = last.end + tail.indexOf(',') + 1
      return [{ start: comma, end: comma, text: memberText }]
    }
    return [{ start: at, end: at, text: ',' + memberText }]
  }
  const edits = [{ start: at, end: at, text: memberText }]
  if (!hasComma) edits.push({ start: last.end, end: last.end, text: ',' })
  return edits
}

// 把嵌套的剩余路径展开成对象字面量值：[['Cover','title','home'], v] -> { Cover: { title: { home: v } } }
function nestValue(rest, value) {
  let out = value
  for (let i = rest.length - 1; i >= 0; i--) out = { [rest[i]]: out }
  return out
}

// ---------------- 友链删除：注释保留 ----------------

// 判断一个数组元素能不能整行注释：它得独占若干整行——行首只有缩进，
// 行尾只有逗号 / 行尾注释。满足时返回「行首 -> 行尾换行」的整块注释编辑，否则返回 null。
function commentOutSpan(src, start, end) {
  const lineStart = src.lastIndexOf('\n', start) + 1
  if (/[^ \t]/.test(src.slice(lineStart, start))) return null
  const nl = src.indexOf('\n', end)
  const lineEnd = nl < 0 ? src.length : nl
  if (!/^[ \t]*,?[ \t]*(\/\/.*)?$/.test(src.slice(end, lineEnd))) return null

  const blockEnd = nl < 0 ? src.length : nl + 1
  // 逐行在「第一个非空白字符」前加 `// `（相对缩进原样保留）：
  // 编辑器里对这几行按一次「切换行注释」就能一字不差地恢复。
  const text = src
    .slice(lineStart, blockEnd)
    .split('\n')
    .map((line) => (/^[ \t]*$/.test(line) ? line : line.replace(/^([ \t]*)/, '$1// ')))
    .join('\n')
  return { start: lineStart, end: blockEnd, text }
}

// 下标规范化：只接受非负整数（数字或数字字符串），重复的只留一份，非法值直接报错
function normalizeIndices(indices) {
  if (indices === undefined || indices === null) return []
  if (!Array.isArray(indices)) throw new Error('友链下标必须是数组')
  const out = []
  for (const raw of indices) {
    const index = Number(raw)
    if (!Number.isInteger(index) || index < 0) throw new Error(`无效的友链下标：${raw}`)
    if (!out.includes(index)) out.push(index)
  }
  return out.sort((a, b) => a - b)
}

// 把数组里的若干元素整段注释掉（而不是删除），indices 是「按原文解析出来的下标」。
// 全部下标都在原文坐标上定位后再从后往前替换，一次删多项也不会错位。
export function commentOutArrayItems(source, arrayPath, indices) {
  const parent = locatePath(source, arrayPath)
  if (!parent || source[parent.start] !== '[') {
    throw new Error(`无法定位配置数组: ${arrayPath.join('.')}`)
  }
  const members = iterateMembers(source, parent.start)
  const label = arrayPath.join('.')
  const edits = []
  for (const index of normalizeIndices(indices)) {
    const member = members[index]
    if (!member) throw new Error(`无法定位数组元素: ${label}[${index}]`)
    const edit = commentOutSpan(source, member.start, member.end)
    if (!edit) {
      throw new Error(`数组元素 ${label}[${index}] 不是独占整行的写法，无法整行注释（请手工删除）`)
    }
    edits.push(edit)
  }
  let out = source
  for (const edit of [...edits].sort((a, b) => b.start - a.start)) {
    out = out.slice(0, edit.start) + edit.text + out.slice(edit.end)
  }
  return out
}

// 解析数组区域里「整行被注释」的条目（CMS 删除友链时写下的格式），返回可恢复的块。
// 每个块带原文行范围、解析出的对象值与它是原数组第几个有效元素之前（position）；
// 无法解析成对象的注释块（例如说明文字）直接忽略，不会被当成可恢复的友链。
export function parseCommentedArrayItems(source, arrayPath) {
  const parent = locatePath(source, arrayPath)
  if (!parent || source[parent.start] !== '[') return []
  const close = matchDelim(source, parent.start)
  if (close < 0) return []
  const members = iterateMembers(source, parent.start)
  const activeRanges = members.map((m) => {
    const start = source.lastIndexOf('\n', m.start) + 1
    const nl = source.indexOf('\n', m.end)
    return { start, end: nl < 0 ? source.length : nl }
  })
  const inActive = (lineStart, lineEnd) =>
    activeRanges.some((r) => lineStart <= r.end && lineEnd >= r.start)

  const blocks = []
  // run = 当前连续的整行注释块：start / end 是原文行范围（end 含换行）
  let run = null

  const isFriendLinkObject = (value) => {
    if (!isPlainObject(value)) return false
    const keys = ['name', 'avatar', 'url', 'description']
    return keys.some((key) => typeof value[key] === 'string')
  }

  const countNewlines = (text, index) => {
    let count = 0
    for (let i = 0; i < index && i < text.length; i++) if (text[i] === '\n') count++
    return count
  }

  const flush = () => {
    if (!run) return
    const { start, end } = run
    run = null
    // 还原成一行行去掉了行注释前缀的文本，并保留每行对应原文的起止位置
    const lines = []
    let cursor = start
    while (cursor < end) {
      const nl = source.indexOf('\n', cursor)
      const lineEnd = nl < 0 || nl >= end ? end : nl
      const next = nl < 0 || nl >= end ? end : nl + 1
      lines.push({
        start: cursor,
        end: next,
        text: source.slice(cursor, lineEnd).replace(/^([ \t]*)\/\/ ?/, '$1'),
      })
      cursor = next
    }
    const joined = lines.map((line) => line.text).join('\n')
    let pos = 0
    while (pos < joined.length) {
      while (pos < joined.length && /[\s,;]/.test(joined[pos])) pos++
      if (pos >= joined.length) break
      // 注释块里残留的普通说明注释：跳过整行，不当作友链
      if (joined.slice(pos, pos + 2) === '//') {
        const nl = joined.indexOf('\n', pos)
        pos = nl < 0 ? joined.length : nl + 1
        continue
      }
      const [value, consumed] = parseLiteral(joined, pos)
      if (!isFriendLinkObject(value)) break
      let lineEndPos = joined.indexOf('\n', consumed)
      if (lineEndPos < 0) lineEndPos = joined.length
      const tail = joined.slice(consumed, lineEndPos)
      if (!/^[ \t]*,?[ \t]*(\/\/.*)?$/.test(tail)) break
      const startLine = countNewlines(joined, pos)
      const endLine = countNewlines(joined, consumed - 1)
      const startOffset = lines[startLine].start
      const endOffset = lines[endLine].end
      blocks.push({
        start: startOffset,
        end: endOffset,
        value,
        position: members.filter((m) => m.start < startOffset).length,
      })
      pos = lineEndPos + 1
    }
  }

  let pos = parent.start
  while (pos < close) {
    const nl = source.indexOf('\n', pos)
    const lineEndFull = nl < 0 ? source.length : nl
    const lineEnd = Math.min(lineEndFull, close)
    const rawLine = source.slice(pos, lineEnd)
    const next = nl < 0 ? source.length : nl + 1
    const active = inActive(pos, lineEnd)
    const commented = !active && /^[ \t]*\/\//.test(rawLine)
    const blank = !active && /^[ \t]*$/.test(rawLine)

    if (commented) {
      // 块内空行在遇到下一行注释时会被一并包含（end 直接延伸到当前行末尾）
      if (run) run.end = Math.min(next, close)
      else run = { start: pos, end: Math.min(next, close) }
    } else if (blank && run) {
      // 注释块内部空行：先不结束，下一行若仍是注释就包含进来
    } else {
      flush()
    }
    pos = next
    if (nl < 0) break
  }
  flush()
  return blocks
}

/** 供 API 返回的已注释友链：值 + 恢复后在原数组中的插入位置 */
export function commentedFriendLinks(source) {
  return parseCommentedArrayItems(source, ['friendLinkConfig']).map((block) => ({
    value: block.value,
    position: block.position,
  }))
}

// ---------------- diff 与写回 ----------------

function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}

function deepEqual(a, b) {
  if (a === b) return true
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    // NaN 之类的极端情况直接判不等即可
    return false
  }
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a)) {
    return a.length === b.length && a.every((v, i) => deepEqual(v, b[i]))
  }
  const ka = Object.keys(a)
  const kb = Object.keys(b)
  if (ka.length !== kb.length) return false
  return ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && deepEqual(a[k], b[k]))
}

// 只保留真正变化的叶子；未涉及的字节不会被改写。
// 数组只在末尾追加 / 删除元素，避免整段重写把元素里的注释冲掉。
function diffValues(prev, next, path, ops) {
  if (Array.isArray(prev) && Array.isArray(next)) {
    const common = Math.min(prev.length, next.length)
    for (let i = 0; i < common; i++) diffValues(prev[i], next[i], [...path, i], ops)
    if (next.length > prev.length) {
      ops.push({ path, append: next.slice(prev.length) })
    } else if (next.length < prev.length) {
      if (!next.length) {
        // 清空数组：直接整体替换
        ops.push({ path, value: [] })
      } else {
        // 从后往前删，删除区间彼此相邻且互不重叠
        for (let i = prev.length - 1; i >= next.length; i--) {
          ops.push({ path: [...path, i], remove: true })
        }
      }
    }
    return
  }
  if (isPlainObject(prev) && isPlainObject(next)) {
    for (const key of Object.keys(next)) {
      diffValues(prev[key], next[key], [...path, key], ops)
    }
    return
  }
  if (!deepEqual(prev, next)) ops.push({ path, value: next })
}

export function getPath(obj, path) {
  let cur = obj
  for (const key of path) {
    if (cur === null || cur === undefined) return undefined
    cur = cur[key]
  }
  return cur
}

// 在数组末尾追加若干元素（整批一次插入，顺序稳定）
function appendItems(src, arrStart, items) {
  const members = iterateMembers(src, arrStart)
  const base = lineIndent(src, arrStart)
  const primitives = items.every((v) => v === null || typeof v !== 'object')
  const inline = items.map((v) => serializeValue(v, '', '    ')).join(', ')
  const shortInline = primitives && inline.length <= 72 && !inline.includes('\n')

  if (!members.length) {
    if (shortInline) return [{ start: arrStart + 1, end: arrStart + 1, text: inline }]
    const indent = base + '    '
    const text = `\n${indent}${items.map((v) => serializeValue(v, indent)).join(`,\n${indent}`)}\n${base}`
    return [{ start: arrStart + 1, end: arrStart + 1, text }]
  }
  const last = members[members.length - 1]
  const nl = src.indexOf('\n', last.end)
  const lineEnd = nl < 0 ? src.length : nl
  const tail = src.slice(last.end, lineEnd)
  const indent = lineIndent(src, last.start) || base + '    '

  // 追加的都是原始值（如 supportedLanguages 的新语种）时保持单行
  if (shortInline) {
    // 单行数组：值后面紧跟 `]`（可能还有个逗号），补在逗号之后 / 值之后
    const comma = /^[ \t]*,/.exec(tail)
    const at = comma ? last.end + comma[0].length : last.end
    return [{ start: at, end: at, text: (comma ? '' : ',') + ` ${inline}` }]
  }

  // 最后一项之后只允许「逗号 / 行尾注释」；同一行还有别的元素时不支持（宁可报错也不插错位置）
  // ⚠️ 有逗号时必须插在逗号之后，插在值后面会得到 `},` 紧跟着下一个 `{`（少一个分隔符）
  const shape = /^([ \t]*,)?([ \t]*\/\/[^\n]*)?[ \t]*$/.exec(tail)
  if (!shape) throw new Error('配置数组的最后一项不是独占整行的写法，无法追加元素')
  const hasComma = Boolean(shape[1])
  const hasLineComment = Boolean(shape[2])

  const memberText = items
    .map((v) => `\n${indent}${serializeValue(v, indent)}`)
    .join(',')

  // 行尾注释跟着上一项：新元素统一插在这一行之后；没有逗号时单独补一个（不能补在注释里）
  if (hasLineComment) {
    const edits = [{ start: lineEnd, end: lineEnd, text: memberText }]
    if (!hasComma) edits.push({ start: last.end, end: last.end, text: ',' })
    return edits
  }
  if (hasComma) return [{ start: lineEnd, end: lineEnd, text: memberText }]
  return [{ start: last.end, end: last.end, text: ',' + memberText }]
}

// 删除数组元素：连同它前面的分隔符一起删掉，不会碰到相邻元素的注释
function removeItem(src, path) {
  const span = locatePath(src, path)
  const parent = locatePath(src, path.slice(0, -1))
  if (!span || !parent || src[parent.start] !== '[') return null
  const members = iterateMembers(src, parent.start)
  const index = Number(path[path.length - 1])
  const prev = members[index - 1]
  if (!prev) return null // 首元素整体清空由 diff 侧转换为整体替换
  let prevEnd = prev.end
  const nl = src.indexOf('\n', prevEnd)
  const lineEnd = nl < 0 ? src.length : nl
  if (/^[ \t]*\/\//.test(src.slice(prevEnd, lineEnd))) prevEnd = lineEnd
  return { start: prevEnd, end: span.end, text: '' }
}

// 生成写回后的源码（不落盘）；定位或校验失败时抛错
export function applyOps(source, ops) {
  const edits = []
  const changedPaths = []
  for (const op of ops) {
    if (op.remove) {
      const edit = removeItem(source, op.path)
      if (!edit) throw new Error(`无法定位数组元素: ${op.path.join('.')}`)
      edits.push(edit)
      changedPaths.push(op.path.slice(0, -1))
      continue
    }
    if (op.append) {
      const parent = locatePath(source, op.path)
      if (!parent || source[parent.start] !== '[') {
        throw new Error(`无法定位配置数组: ${op.path.join('.')}`)
      }
      edits.push(...appendItems(source, parent.start, op.append))
      changedPaths.push(op.path)
      continue
    }
    const span = locatePath(source, op.path)
    if (span) {
      const prefer = source[span.start] === "'" ? "'" : '"'
      const indent = lineIndent(source, span.start)
      edits.push({
        start: span.start,
        end: span.end,
        text: serializeValue(op.value, indent, '    ', prefer),
      })
      changedPaths.push(op.path)
      continue
    }
    // 值不存在 -> 逐级回退，找到最深的已存在对象后插入
    let placed = null
    for (let i = op.path.length - 1; i >= 1 && !placed; i--) {
      const parent = locatePath(source, op.path.slice(0, i))
      if (!parent || source[parent.start] !== '{') continue
      placed = insertMember(source, parent.start, op.path[i], nestValue(op.path.slice(i + 1), op.value))
    }
    if (!placed) throw new Error(`无法定位配置字段: ${op.path.join('.')}`)
    edits.push(...placed)
    changedPaths.push(op.path)
  }

  // 从后往前替换，避免前面的改动导致后面的下标位移；
  // 出现重叠说明定位异常，直接放弃写入
  edits.sort((a, b) => a.start - b.start || a.end - b.end)
  for (let i = 1; i < edits.length; i++) {
    if (edits[i].start < edits[i - 1].end) throw new Error('配置改动区间重叠，已放弃写入')
  }
  edits.sort((a, b) => b.start - a.start)
  let out = source
  for (const edit of edits) out = out.slice(0, edit.start) + edit.text + out.slice(edit.end)
  return { source: out, changedPaths }
}

// 读取 config.ts 原文与解析结果
export async function readConfig() {
  const source = await readFile(CONFIG_PATH, 'utf-8')
  return {
    path: CONFIG_REL,
    source,
    values: parseConfig(source),
    commentedFriendLinks: commentedFriendLinks(source),
  }
}

// 在原文上一次完成「删除友链 -> 整段注释」与「恢复友链 -> 取消注释」；两边用同一份原文坐标定位，
// 同时操作也不会因为行号位移而错位。返回修改后的源码。
function applyFriendLinkCommentEdits(source, liveCount, removals, restorations) {
  const blocks = parseCommentedArrayItems(source, ['friendLinkConfig'])
  for (const index of removals) {
    if (index >= liveCount) throw new Error(`无法定位友链: friendLinkConfig[${index}]`)
  }
  for (const index of restorations) {
    if (!blocks[index]) throw new Error(`无法定位已注释的友链: ${index}`)
  }
  const parent = locatePath(source, ['friendLinkConfig'])
  if (!parent || source[parent.start] !== '[') {
    throw new Error('无法定位配置数组: friendLinkConfig')
  }
  const members = iterateMembers(source, parent.start)
  const edits = []
  for (const index of removals) {
    const member = members[index]
    if (!member) throw new Error(`无法定位友链: friendLinkConfig[${index}]`)
    const edit = commentOutSpan(source, member.start, member.end)
    if (!edit) {
      throw new Error(`友链 friendLinkConfig[${index}] 不是独占整行的写法，无法整行注释（请手工删除）`)
    }
    edits.push(edit)
  }
  for (const index of restorations) {
    const block = blocks[index]
    const text = source.slice(block.start, block.end).replace(/^([ \t]*)\/\/ ?/gm, '$1')
    edits.push({ start: block.start, end: block.end, text })
  }
  edits.sort((a, b) => a.start - b.start || a.end - b.end)
  for (let i = 1; i < edits.length; i++) {
    if (edits[i].start < edits[i - 1].end) throw new Error('友链注释 / 恢复区间重叠，已放弃写入')
  }
  let out = source
  for (const edit of [...edits].sort((a, b) => b.start - a.start)) {
    out = out.slice(0, edit.start) + edit.text + out.slice(edit.end)
  }
  return out
}

// 根据当前源码与提交值生成写回结果（纯计算，不落盘）；任何异常都不会产生副作用。
// options.removedFriendLinks：本次删掉的友链在**原文数组里的下标**，这些项不删除而是整段注释掉
// （保留内容，取消注释即可恢复）；options.restoredFriendLinks：要取消注释的已注释友链下标（按读取时顺序）。
// 完成注释 / 恢复后，再按剩下的值走常规 diff。
function buildConfigUpdate(before, nextValues, options = {}) {
  const removals = normalizeIndices(options.removedFriendLinks)
  const restorations = normalizeIndices(options.restoredFriendLinks)

  let base = before.source
  let baseValues = before.values
  if (removals.length || restorations.length) {
    const live = Array.isArray(before.values.friendLinkConfig) ? before.values.friendLinkConfig.length : 0
    base = applyFriendLinkCommentEdits(before.source, live, removals, restorations)
    baseValues = parseConfig(base)
    const kept = Array.isArray(baseValues.friendLinkConfig) ? baseValues.friendLinkConfig.length : 0
    // 注释 / 恢复后的有效项数必须正好对得上，否则说明文件结构与预期不符，直接放弃写入
    if (kept !== live - removals.length + restorations.length) {
      throw new Error('友链注释 / 恢复写回校验失败（为安全起见未写入文件）')
    }
  }

  const ops = []
  diffValues(baseValues, nextValues, [], ops)
  if (!ops.length && base === before.source) {
    return {
      path: CONFIG_REL,
      source: before.source,
      values: before.values,
      commentedFriendLinks: before.commentedFriendLinks,
      changed: false,
    }
  }

  const { source, changedPaths } = applyOps(base, ops)
  if (removals.length || restorations.length) changedPaths.push(['friendLinkConfig'])
  const values = parseConfig(source)
  // 写回前校验：改动过的路径必须与期望值一致，否则整体放弃
  for (const path of changedPaths) {
    if (!deepEqual(getPath(values, path), getPath(nextValues, path))) {
      throw new Error(`配置写回校验失败: ${path.join('.')}（为安全起见未写入文件）`)
    }
  }
  return { path: CONFIG_REL, source, values, commentedFriendLinks: commentedFriendLinks(source), changed: true }
}

// 保存前预览：返回当前源码与预计写回的源码，不修改文件
export async function previewConfig(nextValues, options = {}) {
  const before = await readConfig()
  return { before: before.source, ...buildConfigUpdate(before, nextValues, options) }
}

// 用客户端提交的完整配置值写回 config.ts，返回 { path, source, values, commentedFriendLinks, changed }；
// 写入前把旧内容记录到历史；任何异常都不会留下半成品文件。
export async function writeConfig(nextValues, options = {}) {
  const before = await readConfig()
  const result = buildConfigUpdate(before, nextValues, options)
  if (!result.changed) return result
  await recordHistory({ kind: 'config', path: CONFIG_REL, content: before.source }).catch(() => null)
  await writeFile(CONFIG_PATH, result.source, 'utf-8')
  return result
}

// 从历史快照恢复完整源码：先验证能解析，写回前记录当前版本
export async function restoreConfig(source) {
  const values = parseConfig(source)
  const before = await readConfig()
  const changed = before.source !== source
  if (changed) {
    await recordHistory({ kind: 'config', path: CONFIG_REL, content: before.source }).catch(() => null)
    await writeFile(CONFIG_PATH, source, 'utf-8')
  }
  return {
    path: CONFIG_REL,
    source,
    values,
    commentedFriendLinks: commentedFriendLinks(source),
    changed,
  }
}
