// 编辑器工具栏的纯文本改写：图片排版样式 / 链接打开方式 / 提示块类型。
// 只处理选区或光标所在的 Markdown 块，返回可撤销的替换区间；判断不了就返回 null / 状态码，不写坏正文。

export type ImageLayout = 'auto' | 'collage' | 'stack'

export interface TextPatch {
  /** 替换区间（相对整篇正文） */
  start: number
  end: number
  /** 替换后的文本 */
  text: string
  /** 替换后应选中的区间（相对整篇正文） */
  selectionStart: number
  selectionEnd: number
}

export interface RewriteResult {
  patch: TextPatch
  /** false 表示选中的内容已经是目标状态，无需触发 input */
  changed: boolean
}

export type ImageLayoutResult =
  | RewriteResult
  | { status: 'noop' }
  | { status: 'not-images' }
  | { status: 'too-few' }

const IMAGE_LINE = /^!\[[^\]\n]*\]\([^)\n]+\)(?:\{[^{}\n]*\})?$/
const STACK_BLOCK = /^[ \t]*:::(collage|stack)[ \t]*\r?\n([\s\S]*?)^[ \t]*:::[ \t]*$/gm
const LINK_TOKEN = /!?\[[^\]\n]*\]\([^)\n]*\)(?:\{[^{}\n]*\})?/g
const LINK_TOKEN_SHAPE = /^(!?\[[^\]\n]*\]\([^)\n]*\))(\{[^{}\n]*\})?$/
const CALLOUT_BLOCK =
  /^([ \t]*:::)(note|tip|important|caution|warning)(?=[ \t\[{]|[ \t]*$)([^\n]*)\r?\n([\s\S]*?)^[ \t]*:::[ \t]*$/gm

function overlaps(start: number, end: number, tokenStart: number, tokenEnd: number): boolean {
  if (start === end) return start >= tokenStart && start <= tokenEnd
  return start < tokenEnd && end > tokenStart
}

function imageLines(text: string): string[] | null {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  if (!lines.length || !lines.every((line) => IMAGE_LINE.test(line))) return null
  return lines
}

/** 给多张图片套上 / 更换 / 移除 :::collage / :::stack 样式框 */
export function applyImageLayout(
  value: string,
  start: number,
  end: number,
  layout: ImageLayout,
): ImageLayoutResult {
  if (start > end) [start, end] = [end, start]

  // 先找选区 / 光标所在的显式样式框：落在框内任意位置都整框处理，避免嵌套
  STACK_BLOCK.lastIndex = 0
  let wrapper: RegExpExecArray | null = null
  let match: RegExpExecArray | null
  while ((match = STACK_BLOCK.exec(value)) !== null) {
    const blockStart = match.index
    const blockEnd = blockStart + match[0].length
    if (overlaps(start, end, blockStart, blockEnd)) {
      wrapper = match
      break
    }
  }

  if (wrapper) {
    const blockStart = wrapper.index
    const blockEnd = blockStart + wrapper[0].length
    const existing = wrapper[1] as ImageLayout
    const inner = wrapper[2].trim()
    const lines = imageLines(inner)
    if (!lines) return { status: 'not-images' }
    if (layout === 'auto') {
      return {
        patch: {
          start: blockStart,
          end: blockEnd,
          text: inner,
          selectionStart: blockStart,
          selectionEnd: blockStart + inner.length,
        },
        changed: inner !== wrapper[0],
      }
    }
    if (lines.length < 2) return { status: 'too-few' }
    if (existing === layout) return { status: 'noop' }
    const text = ':::' + layout + '\n' + inner + '\n:::'
    return {
      patch: {
        start: blockStart,
        end: blockEnd,
        text,
        selectionStart: blockStart,
        selectionEnd: blockStart + text.length,
      },
      changed: text !== wrapper[0],
    }
  }

  // 没有样式框：把选区所在整行作为图片块
  const lineStart = start === 0 ? 0 : value.lastIndexOf('\n', start - 1) + 1
  const from = end > start && value[end - 1] === '\n' ? end - 1 : end
  const nextNewline = value.indexOf('\n', from)
  const lineEnd = nextNewline === -1 ? value.length : nextNewline
  const inner = value.slice(lineStart, lineEnd).trim()
  const lines = imageLines(inner)
  if (!lines) return { status: 'not-images' }
  if (layout === 'auto') return { status: 'noop' }
  if (lines.length < 2) return { status: 'too-few' }

  const text = ':::' + layout + '\n' + inner + '\n:::'
  return {
    patch: {
      start: lineStart,
      end: lineEnd,
      text,
      selectionStart: lineStart,
      selectionEnd: lineStart + text.length,
    },
    changed: value.slice(lineStart, lineEnd) !== text,
  }
}

/** 从媒体库一次插入多张图片时的 Markdown：自动就裸放，显式样式则整组加框 */
export function formatImageBlocks(blocks: string[], layout: ImageLayout): string {
  const body = blocks.join('\n\n')
  return layout === 'auto' || blocks.length < 2 ? body : ':::' + layout + '\n' + body + '\n:::'
}

function setTargetAttr(attrs: string | undefined, blank: boolean): string {
  let body = (attrs || '').trim()
  body = body
    .replace(/(^|\s+)target\s*=\s*(?:"[^"]*"|'[^']*'|[^\s}]+)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (blank) body = body ? body + ' target="_blank"' : 'target="_blank"'
  return body ? '{' + body + '}' : ''
}

/** 给选中的链接（或光标所在的链接）统一设置当前页 / 新标签页打开 */
export function applyLinkTargetMode(
  value: string,
  start: number,
  end: number,
  blank: boolean,
): RewriteResult | null {
  if (start > end) [start, end] = [end, start]
  const targets: { start: number; end: number; text: string }[] = []
  LINK_TOKEN.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = LINK_TOKEN.exec(value)) !== null) {
    if (match[0].startsWith('!')) continue
    const tokenStart = match.index
    const tokenEnd = tokenStart + match[0].length
    if (!overlaps(start, end, tokenStart, tokenEnd)) continue
    const shape = LINK_TOKEN_SHAPE.exec(match[0])
    if (!shape) continue
    const attrs = shape[2] ? shape[2].slice(1, -1) : undefined
    const next = shape[1] + setTargetAttr(attrs, blank)
    if (next !== match[0]) targets.push({ start: tokenStart, end: tokenEnd, text: next })
  }
  if (!targets.length) return null

  const first = targets[0]
  const last = targets[targets.length - 1]
  let text = ''
  let cursor = first.start
  for (const target of targets) {
    text += value.slice(cursor, target.start) + target.text
    cursor = target.end
  }
  text += value.slice(cursor, last.end)
  return {
    patch: {
      start: first.start,
      end: last.end,
      text,
      selectionStart: first.start,
      selectionEnd: first.start + text.length,
    },
    changed: text !== value.slice(first.start, last.end),
  }
}

/** 把选区 / 光标所在的提示块改成指定类型，保留标题属性与内容 */
export function applyCalloutType(
  value: string,
  start: number,
  end: number,
  type: string,
): RewriteResult | null {
  if (start > end) [start, end] = [end, start]
  const targets: { start: number; end: number; blockStart: number; blockEnd: number }[] = []
  CALLOUT_BLOCK.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = CALLOUT_BLOCK.exec(value)) !== null) {
    const blockStart = match.index
    const blockEnd = blockStart + match[0].length
    if (!overlaps(start, end, blockStart, blockEnd)) continue
    const typeStart = blockStart + match[1].length
    const typeEnd = typeStart + match[2].length
    if (match[2] !== type) targets.push({ start: typeStart, end: typeEnd, blockStart, blockEnd })
  }
  if (!targets.length) return null

  const first = targets[0]
  const last = targets[targets.length - 1]
  let text = ''
  let cursor = first.blockStart
  for (const target of targets) {
    text += value.slice(cursor, target.start) + type
    cursor = target.end
  }
  text += value.slice(cursor, last.blockEnd)
  return {
    patch: {
      start: first.blockStart,
      end: last.blockEnd,
      text,
      selectionStart: first.blockStart,
      selectionEnd: first.blockStart + text.length,
    },
    changed: true,
  }
}
