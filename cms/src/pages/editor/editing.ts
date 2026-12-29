import type { TextPatch } from '../../editor-markdown'
import { writeTextUndoable } from '../../text-write'

export interface EditorSelection {
  start: number
  end: number
}

export function captureEditorSelection(md: HTMLTextAreaElement): EditorSelection {
  return { start: md.selectionStart, end: md.selectionEnd }
}

export function focusEditorSelection(md: HTMLTextAreaElement, range: EditorSelection) {
  md.focus({ preventScroll: true })
  md.setSelectionRange(range.start, range.end)
}

/**
 * 统一的程序化改写入口。用 execCommand('insertText') 而不是 setRangeText：
 * 前者进入浏览器原生撤销栈，快捷栏操作之后按 Ctrl+Z 才能撤回（拖动排序用的也是它）。
 * execCommand 需要焦点在 textarea 上；写完后恢复预期选区与滚动位置，不跳版。
 * 浏览器不支持时退回 setRangeText，并手动补 input 事件，至少保证内容正确。
 */
export function writeEditorText(
  md: HTMLTextAreaElement,
  patch: { start: number; end: number; text: string },
  selection: EditorSelection,
) {
  writeTextUndoable(md, patch, selection)
}

// 统一的选区改写：替换文本、恢复选区（状态栏 / 预览 / 行号都靠 input 更新）
export function applyTextPatch(md: HTMLTextAreaElement, patch: TextPatch) {
  writeEditorText(md, patch, { start: patch.selectionStart, end: patch.selectionEnd })
}

export function insertMarkdown(
  md: HTMLTextAreaElement,
  text: string,
  start = md.selectionStart,
  end = md.selectionEnd,
) {
  const caret = start + text.length
  writeEditorText(md, { start, end, text }, { start: caret, end: caret })
}
