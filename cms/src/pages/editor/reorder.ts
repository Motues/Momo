import { reorderImageTokens } from '../../image-order'
import { toast } from '../../ui'
import { t } from '../../i18n'
import type { EditorState } from './state'
import { markDirty } from './form'
import { schedulePreview } from './preview'

// ---------------- 预览里的图片拖拽排序 ----------------
// iframe 只负责手势与视觉顺序，真正的改写在这里：把新顺序写回 Markdown 源码
export function setupImageReorder(state: EditorState): () => void {
  const onMessage = (e: MessageEvent) => {
    const data = e.data as { type?: string; gid?: number; order?: number[] } | null
    if (!data || typeof data.type !== 'string') return

    if (data.type === 'cms-image-drag-start') {
      state.previewHold = true
      return
    }
    if (data.type === 'cms-image-drag-end') {
      state.previewHold = false
      if (state.previewDirty) {
        state.previewDirty = false
        schedulePreview(state, true)
      }
      return
    }
    if (data.type !== 'cms-image-reorder') return
    if (typeof data.gid !== 'number' || !Array.isArray(data.order)) return
    applyImageReorder(state, data.gid, data.order)
  }

  window.addEventListener('message', onMessage)
  return () => window.removeEventListener('message', onMessage)
}

export function applyImageReorder(state: EditorState, gid: number, order: number[]) {
  // 预览不是最新正文：区间可能已经错位，宁可放弃也不写坏源码
  if (state.body !== state.previewBody) {
    toast(t('editor.imageReorderStale'), 'error')
    return
  }
  const group = state.imageGroups.find((item) => item.gid === gid)
  if (!group) return

  const patch = reorderImageTokens(state.body, group, order)
  if (!patch) return

  const md = document.querySelector('#md-editor') as HTMLTextAreaElement | null
  if (!md) return
  const next = state.body.slice(0, patch.start) + patch.text + state.body.slice(patch.end)
  if (next === state.body) return

  writeBodyPatch(md, patch)
  state.body = md.value

  // 旧正文的渲染还没回来也一并作废（否则会用旧顺序把预览刷回去）
  state.previewSeq += 1
  // 乐观同步：元数据跟着更新，可以接着拖第二次
  state.previewBody = next
  state.imageGroups = state.imageGroups.map((item) =>
    item.gid === gid ? { ...item, images: patch.images } : item,
  )
  // 拖拽全程不动预览 DOM（避免行高反复变化），所以松手后必须重建一次，
  // 让新顺序与新行高一次性出现：交给紧跟着的 cms-image-drag-end 立刻渲染
  state.previewDirty = true
  markDirty(state)
}

/**
 * 把一组图片的新顺序写回 textarea。
 * 用 execCommand('insertText') 而不是 setRangeText：前者会进原生撤销栈，
 * 拖完之后按 Ctrl+Z 能一步撤回（setRangeText 在 Chromium 里不会入栈）。
 * execCommand 需要焦点在那个 textarea 上，所以这里会顺手把焦点交给编辑器，
 * 并原样恢复滚动位置（不跳版）。
 */
export function writeBodyPatch(md: HTMLTextAreaElement, patch: { start: number; end: number; text: string }) {
  const scrollTop = md.scrollTop
  const selStart = md.selectionStart
  const selEnd = md.selectionEnd
  let ok = false
  try {
    md.focus({ preventScroll: true })
    md.setSelectionRange(patch.start, patch.end)
    ok = document.execCommand('insertText', false, patch.text)
  } catch {
    ok = false
  }
  if (!ok) {
    // 老浏览器 / execCommand 被禁用：退化成不可撤销的写法，至少保证内容正确
    md.setRangeText(patch.text, patch.start, patch.end, 'preserve')
    md.setSelectionRange(selStart, selEnd)
  }
  md.scrollTop = scrollTop
}
