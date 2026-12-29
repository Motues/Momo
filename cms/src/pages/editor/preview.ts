import { api } from '../../api'
import type { PreviewResult } from '../../types'
import { el, escapeHtml } from '../../dom'
import { t, getLocale } from '../../i18n'
import { currentTheme, onThemeChange } from '../../theme'
import { icon } from './icons'
import {
  PHONE_PREVIEW_WIDTH,
  PREVIEW_MODE_KEY,
  PREVIEW_STAGE_PADDING,
  PREVIEW_VIEW_KEY,
  type EditorState,
  type PreviewMode,
  type PreviewView,
} from './state'

export function togglePreview() {
  const main = document.querySelector('#editor-main')
  if (!main) return
  const off = main.classList.toggle('no-preview')
  const btn = document.querySelector('#btn-preview') as HTMLButtonElement | null
  if (!btn) return
  const tip = off ? t('editor.showPreview') : t('editor.hidePreview')
  btn.replaceChildren(icon(off ? 'eyeOff' : 'eye'))
  btn.setAttribute('data-tip', tip)
  btn.setAttribute('aria-label', tip)
}

// ---------------- 预览模式（正文 / 完整文章） ----------------

export function readPreviewMode(): PreviewMode {
  try {
    return localStorage.getItem(PREVIEW_MODE_KEY) === 'full' ? 'full' : 'body'
  } catch {
    return 'body'
  }
}

export function previewModeButton(state: EditorState, mode: PreviewMode, label: string): HTMLButtonElement {
  const active = state.previewMode === mode
  return el('button', {
    type: 'button',
    class: 'preview-mode-btn' + (active ? ' is-active' : ''),
    'data-mode': mode,
    'aria-pressed': String(active),
    onclick: () => setPreviewMode(state, mode),
  }, [label]) as HTMLButtonElement
}

export function setPreviewMode(state: EditorState, mode: PreviewMode) {
  if (state.previewMode === mode) return
  state.previewMode = mode
  try {
    localStorage.setItem(PREVIEW_MODE_KEY, mode)
  } catch {
    // 存不了就只在本次会话生效
  }
  document.querySelectorAll<HTMLButtonElement>('.preview-mode-btn').forEach((btn) => {
    const active = btn.dataset.mode === mode
    btn.classList.toggle('is-active', active)
    btn.setAttribute('aria-pressed', String(active))
  })
  schedulePreview(state, true)
}

// ---------------- 预览视口（桌面 / 手机 390px） ----------------

export function readPreviewView(): PreviewView {
  try {
    return localStorage.getItem(PREVIEW_VIEW_KEY) === 'phone' ? 'phone' : 'desktop'
  } catch {
    return 'desktop'
  }
}

export function previewViewButton(
  state: EditorState,
  view: PreviewView,
  label: string,
  tip: string,
): HTMLButtonElement {
  const active = state.previewView === view
  return el('button', {
    type: 'button',
    class: 'preview-view-btn' + (active ? ' is-active' : ''),
    'data-view': view,
    'aria-pressed': String(active),
    title: tip,
    'aria-label': tip,
    onclick: () => setPreviewView(state, view),
  }, [label]) as HTMLButtonElement
}

export function setPreviewView(state: EditorState, view: PreviewView) {
  if (state.previewView === view) return
  state.previewView = view
  try {
    localStorage.setItem(PREVIEW_VIEW_KEY, view)
  } catch {
    // 存不了就只在本次会话生效
  }
  document.querySelectorAll<HTMLButtonElement>('.preview-view-btn').forEach((btn) => {
    const active = btn.dataset.view === view
    btn.classList.toggle('is-active', active)
    btn.setAttribute('aria-pressed', String(active))
  })
  // 只改 iframe 的显示宽度，让它按手机视口重新排版；不重新请求预览内容
  layoutPreviewViewport(state)
}

// 手机模式保留 390px 的真实 CSS 视口：窗格不够宽时整体 scale，而不是把 iframe 压得更窄。
// 这样文章里的 640 / 776 / 1024 媒体查询与真机一致，高度则随预览窗格缩放填满。
export function layoutPreviewViewport(state: EditorState) {
  const stage = document.querySelector('#preview-stage') as HTMLElement | null
  const device = document.querySelector('#preview-device') as HTMLElement | null
  if (!stage || !device) return
  const isPhone = state.previewView === 'phone'
  stage.classList.toggle('is-phone', isPhone)
  if (!isPhone) {
    for (const key of ['width', 'height', 'left', 'top', 'transform', 'transform-origin']) {
      device.style.removeProperty(key)
    }
    return
  }
  const pad = PREVIEW_STAGE_PADDING
  const availableWidth = Math.max(0, stage.clientWidth - pad * 2)
  const availableHeight = Math.max(0, stage.clientHeight - pad * 2)
  const scale = Math.min(1, availableWidth / PHONE_PREVIEW_WIDTH)
  const deviceHeight = scale > 0 ? availableHeight / scale : 0
  const left = Math.max(0, (stage.clientWidth - PHONE_PREVIEW_WIDTH * scale) / 2)
  device.style.width = `${PHONE_PREVIEW_WIDTH}px`
  device.style.height = `${deviceHeight}px`
  device.style.left = `${left}px`
  device.style.top = `${pad}px`
  device.style.transformOrigin = 'top left'
  device.style.transform = `scale(${scale})`
}

export function setupPreviewViewport(state: EditorState): () => void {
  const stage = document.querySelector('#preview-stage')
  if (!stage) return () => {}
  let rafId = 0
  const schedule = () => {
    if (rafId) return
    rafId = requestAnimationFrame(() => {
      rafId = 0
      layoutPreviewViewport(state)
    })
  }
  const observer =
    typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule)
  observer?.observe(stage)
  window.addEventListener('resize', schedule)
  layoutPreviewViewport(state)
  return () => {
    if (rafId) cancelAnimationFrame(rafId)
    observer?.disconnect()
    window.removeEventListener('resize', schedule)
  }
}

// 预览页脚里的 http(s) 链接（如许可卡片）由父窗口在新标签打开；沙箱 iframe 自身不弹窗。
export function setupPreviewLinks(): () => void {
  const frame = document.querySelector('#preview-frame') as HTMLIFrameElement | null
  if (!frame) return () => {}
  const onMessage = (e: MessageEvent) => {
    if (e.source !== frame.contentWindow) return
    const d = e.data as { type?: string; url?: string } | null
    if (!d || d.type !== 'cms-open-link' || typeof d.url !== 'string') return
    if (!/^https?:\/\//i.test(d.url)) return
    window.open(d.url, '_blank', 'noopener,noreferrer')
  }
  window.addEventListener('message', onMessage)
  return () => window.removeEventListener('message', onMessage)
}

// 预览文档的深浅色：srcdoc 里预置 <html data-theme>（首帧就是对的颜色，不会先白一下），
// 切换主题时直接 postMessage 给 iframe（打补丁，不重建文档、不重新加载字体与图片）
export function setupPreviewTheme(): () => void {
  const frame = document.querySelector('#preview-frame') as HTMLIFrameElement | null
  if (!frame) return () => {}
  return onThemeChange((theme) => {
    frame.contentWindow?.postMessage({ type: 'cms-theme', theme }, '*')
  })
}

// 把当前主题写进预览文档的 <html>
export function withTheme(doc: string): string {
  return doc.replace('<html>', `<html data-theme="${currentTheme()}">`)
}

// 编辑区（textarea）与预览（iframe）按滚动比例双向同步
// 跨源 iframe 只能通过 postMessage 通信：iframe 内部脚本见 server/preview-sync.js
export function setupScrollSync(state: EditorState): () => void {
  const textarea = document.querySelector('#md-editor') as HTMLTextAreaElement | null
  const frame = document.querySelector('#preview-frame') as HTMLIFrameElement | null
  if (!textarea || !frame) return () => {}

  const textareaMax = () => textarea.scrollHeight - textarea.clientHeight
  // 两侧各自「最近一次主动滚动」的时间戳：用来识别回声，避免一边滚动时把位置再写回去
  let editorScrolledAt = 0
  let previewScrolledAt = 0
  // 预览最近一次的滚动比例：文档重建（不是增量更新）完成后按它恢复位置
  let previewRatio = 0
  let rafId = 0
  let pendingRatio = -1

  const flush = () => {
    rafId = 0
    if (pendingRatio < 0) return
    frame.contentWindow?.postMessage({ type: 'cms-scroll-to', ratio: pendingRatio }, '*')
    pendingRatio = -1
  }
  // 每帧最多发一条：滚动事件比屏幕刷新更密，逐条 postMessage 会让预览慢半拍
  const sendToPreview = (ratio: number) => {
    pendingRatio = ratio
    if (!rafId) rafId = requestAnimationFrame(flush)
  }

  const onTextareaScroll = () => {
    const now = performance.now()
    // 这次滚动是预览回写触发的：不再回传，否则两边互相回写会打架
    if (now - previewScrolledAt < 150) return
    editorScrolledAt = now
    const max = textareaMax()
    if (max <= 0) return
    previewRatio = textarea.scrollTop / max
    sendToPreview(previewRatio)
  }

  // iframe 的 load 是「这份 srcdoc 真的加载完了」的可靠信号（比 iframe 里发消息更稳）：
  // 文档就绪后才能把 html 打补丁进去，也才谈得上恢复滚动位置
  const onFrameLoad = () => {
    if (!state.previewPending) return
    state.previewPending = false
    state.previewReady = true
    if (previewRatio > 0) sendToPreview(previewRatio)
  }

  const onMessage = (e: MessageEvent) => {
    const d = e.data
    if (!d) return
    // 预览文档解析完就发这条：先恢复一次滚动位置，图片 / 字体晚到还会再对齐一次（load）
    if (d.type === 'cms-preview-ready') {
      if (previewRatio > 0) sendToPreview(previewRatio)
      return
    }
    if (d.type !== 'cms-preview-scroll' || typeof d.ratio !== 'number') return
    previewRatio = d.ratio
    const now = performance.now()
    // 编辑器正在驱动预览：忽略回传，不把位置再写回 textarea
    if (now - editorScrolledAt < 150) return
    const max = textareaMax()
    if (max <= 0) return
    const top = Math.round(d.ratio * max)
    if (Math.abs(textarea.scrollTop - top) <= 1) return
    previewScrolledAt = now
    textarea.scrollTop = top
  }

  frame.addEventListener('load', onFrameLoad)
  textarea.addEventListener('scroll', onTextareaScroll, { passive: true })
  window.addEventListener('message', onMessage)

  return () => {
    if (rafId) cancelAnimationFrame(rafId)
    frame.removeEventListener('load', onFrameLoad)
    textarea.removeEventListener('scroll', onTextareaScroll)
    window.removeEventListener('message', onMessage)
  }
}

export function schedulePreview(state: EditorState, immediate = false) {
  clearTimeout(state.previewTimer)
  state.previewTimer = window.setTimeout(() => renderPreview(state), immediate ? 0 : 500)
}

export async function renderPreview(state: EditorState) {
  const frame = document.querySelector('#preview-frame') as HTMLIFrameElement | null
  const status = document.querySelector('#preview-status') as HTMLElement | null
  if (!frame) return
  // 预览里正在拖图：重建文档会把拖动打断，拖完再补
  if (state.previewHold) {
    state.previewDirty = true
    return
  }
  const seq = ++state.previewSeq
  if (status) status.textContent = t('editor.previewRendering')
  // 固化本次渲染用的正文：拖拽排序的字符区间就是相对它算的
  const body = state.body
  try {
    const res = await api.preview({
      data: state.data,
      body,
      base: state.path,
      lang: state.lang,
      mode: state.previewMode,
      uiLang: getLocale(),
      style: state.previewStyle || undefined,
    })
    if (seq !== state.previewSeq) return
    if (state.previewHold) {
      state.previewDirty = true
      return
    }
    state.imageGroups = res.imageGroups
    state.previewBody = body
    paintPreview(state, frame, res)
    if (status) status.textContent = t('editor.previewUpdated')
  } catch (e) {
    if (seq !== state.previewSeq) return
    if (status) status.textContent = t('editor.previewFailed')
    // 错误页是临时文档：下一次渲染必须重建，不能在它上面打补丁
    state.previewStyle = ''
    state.previewReady = false
    state.previewPending = true
    frame.srcdoc =
      `<html data-theme="${currentTheme()}"><body style="font-family:system-ui;padding:24px;color:#dc2626;background:${
        currentTheme() === 'dark' ? '#101214' : '#ffffff'
      }">` +
      escapeHtml((e as Error).message) +
      '</body></html>'
  }
}

/**
 * 把渲染结果交给预览。
 * - 文档外壳（样式 / 字体）没变、iframe 也准备好了 → 只把正文 HTML postMessage 进去，
 *   由预览脚本打补丁（不重建文档：不闪、字体与图片不重新加载、滚动位置不动）；
 * - 首次加载 / 博客 CSS 改过 / 上一次是错误页 → 重写 srcdoc 重建整篇文档。
 */
export function paintPreview(state: EditorState, frame: HTMLIFrameElement, res: PreviewResult) {
  if (state.previewReady && state.previewStyle === res.style) {
    frame.contentWindow?.postMessage({ type: 'cms-render', html: res.html }, '*')
    return
  }
  // 服务端认为外壳指纹一致所以没回 doc，但本地 iframe 需要重建：清空指纹再请求一次完整文档
  if (!res.doc) {
    state.previewStyle = ''
    state.previewReady = false
    state.previewPending = true
    schedulePreview(state, true)
    return
  }
  state.previewStyle = res.style
  state.previewReady = false
  state.previewPending = true
  frame.srcdoc = withTheme(res.doc)
}
