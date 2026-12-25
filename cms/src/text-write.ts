// text-write.ts — 可撤销的 textarea 程序化写入（execCommand('insertText') 进入浏览器原生撤销栈）
export interface TextSelection {
  start: number
  end: number
}

export interface TextPatch {
  start: number
  end: number
  text: string
}

/**
 * 统一的程序化改写入口。用 execCommand('insertText') 而不是 setRangeText：
 * 前者进入浏览器原生撤销栈，快捷栏操作之后按 Ctrl+Z 才能撤回。
 * execCommand 需要焦点在 textarea 上；写完后恢复预期选区与滚动位置，不跳版。
 * 浏览器不支持时退回 setRangeText，并手动补 input 事件，至少保证内容正确。
 */
export function writeTextUndoable(
  md: HTMLTextAreaElement,
  patch: TextPatch,
  selection: TextSelection,
) {
  const scrollTop = md.scrollTop
  const scrollLeft = md.scrollLeft
  let ok = false
  try {
    md.focus({ preventScroll: true })
    md.setSelectionRange(patch.start, patch.end)
    ok = document.execCommand('insertText', false, patch.text)
  } catch {
    ok = false
  }
  if (!ok) md.setRangeText(patch.text, patch.start, patch.end, 'preserve')
  md.setSelectionRange(selection.start, selection.end)
  md.scrollTop = scrollTop
  md.scrollLeft = scrollLeft
  // execCommand 成功时浏览器会自己触发 input；只有退化写法需要手动补
  if (!ok) md.dispatchEvent(new Event('input', { bubbles: true }))
}
