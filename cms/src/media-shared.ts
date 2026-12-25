// media-shared.ts — 媒体库 / 编辑器选图共用的路径、格式化与弹窗工具
import type { MediaItem, MediaKind, MediaScope } from './types'
import { el } from './dom'
import { toast } from './ui'
import { t } from './i18n'

export function stripExt(name: string) {
  return name.replace(/\.[^.]+$/, '')
}

// 从 fromDir 指向 toPath 的相对路径（POSIX 风格，不含 ./ 前缀）
export function relativeAssetPath(fromDir: string, toPath: string) {
  const from = fromDir.split('/').filter(Boolean)
  const to = toPath.split('/').filter(Boolean)
  let common = 0
  while (common < from.length && common < to.length && from[common] === to[common]) common++
  const up = from.length - common
  return [...Array<string>(up).fill('..'), ...to.slice(common)].join('/')
}

// 引用写法：blog 图片相对文章目录（./images/xxx.png），public 图片相对站点根（/xxx）
// fromArticleDir 用于「从当前文章导入」：图片属于别的文章时也能算出正确的相对路径
export function mediaRef(item: MediaItem, scope: MediaScope, fromArticleDir?: string | null) {
  if (scope === 'public') return `/${item.path}`
  // 碎碎念图片统一放在 src/content/memos/images/，文章里按 ./images/xxx.png 引用
  if (scope === 'memos') return `./images/${item.path}`
  const base = fromArticleDir ?? item.articleDir
  if (!base) return `./${item.path}`
  const rel = relativeAssetPath(base, item.path)
  return rel.startsWith('..') ? rel : `./${rel}`
}

export function markdownFor(item: MediaItem, scope: MediaScope, fromArticleDir?: string | null) {
  if (item.kind === 'video') return videoEmbed(item, scope, fromArticleDir)
  const alt = item.altName || stripExt(item.name)
  return `![${alt}](${mediaRef(item, scope, fromArticleDir)})`
}

// 视频统一用 public 目录：src 用浏览器可请求的绝对路径（空格 / 中文按段编码）
// 例如 public/videos/VID_20261215_164924.mp4 → /videos/VID_20261215_164924.mp4
export function mediaSrc(item: MediaItem, scope: MediaScope, fromArticleDir?: string | null) {
  if (scope === 'public') {
    return '/' + item.path.split('/').map(encodeURIComponent).join('/')
  }
  return mediaRef(item, scope, fromArticleDir)
}

const VIDEO_MIME: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.ogv': 'video/ogg',
  '.mov': 'video/quicktime',
}

export function videoMime(name: string) {
  const match = /\.([^.]+)$/.exec(name)
  return VIDEO_MIME[`.${(match?.[1] || '').toLowerCase()}`] || 'video/mp4'
}

/** 编辑器 / 媒体库复制的 HTML5 视频片段（与用户给定的默认属性一致） */
export function videoEmbed(item: MediaItem, scope: MediaScope, fromArticleDir?: string | null) {
  const src = mediaSrc(item, scope, fromArticleDir)
  return (
    `<video muted loop playsinline controls>\n` +
    `<source src="${src}" type="${videoMime(item.name)}">\n` +
    `${t('common.videoFallback')}\n` +
    `</video>`
  )
}

// alt 建议文案：文件名（去扩展名 / 连字符）+ 宽高
export function altFor(item: MediaItem) {
  const base = item.altName || stripExt(item.name)
  return item.width && item.height ? `${base} ${item.width}×${item.height}` : base
}

export function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`
}

export function formatDate(iso: string) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export async function copyText(text: string, label?: string) {
  const done = label || t('common.copied')
  try {
    await navigator.clipboard.writeText(text)
    toast(done)
    return
  } catch {
    /* 非安全上下文时回退到 execCommand */
  }
  const ta = el('textarea', { class: 'media-copy-fallback' })
  ta.value = text
  document.body.append(ta)
  ta.select()
  try {
    document.execCommand('copy')
    toast(done)
  } catch {
    toast(t('common.copyFailed'), 'error')
  }
  ta.remove()
}

// 卡片 / 列表缩略图：图片用 img，视频用静音 video 取首帧并叠一个播放角标（不自动播放）
export function mediaThumb(item: MediaItem, className = 'media-thumb') {
  if (item.kind === 'video') {
    const video = el('video', {
      src: `${item.url}#t=0.1`,
      muted: true,
      preload: 'metadata',
      playsInline: true,
      tabIndex: -1,
      'aria-hidden': 'true',
    })
    return el('div', { class: `${className} is-video` }, [
      video,
      el('span', { class: 'media-video-badge', 'aria-hidden': 'true' }, ['▶']),
    ])
  }
  const img = el('img', {
    src: item.url,
    alt: altFor(item),
    loading: 'lazy',
    decoding: 'async',
  })
  img.addEventListener('error', () => img.classList.add('is-broken'))
  return el('div', { class: className }, [img])
}

// 旧名字保留，避免外部脚本引用失效
export const imageThumb = mediaThumb

const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|avif|svg|ico)$/i
const VIDEO_EXT_RE = /\.(mp4|m4v|webm|ogv|mov)$/i

// 拖拽回来的文件有时 type 为空，再按扩展名兜一层
export function isImageFile(file: File) {
  return file.type.startsWith('image/') || IMAGE_EXT_RE.test(file.name)
}

export function isVideoFile(file: File) {
  return file.type.startsWith('video/') || VIDEO_EXT_RE.test(file.name)
}

export function isMediaFile(file: File) {
  return isImageFile(file) || isVideoFile(file)
}

export function mediaKindOfFile(file: File): MediaKind {
  return isVideoFile(file) ? 'video' : 'image'
}

// 当前页面打开着的弹窗关闭函数：换路由时统一强制关掉，避免残留 Esc 监听与 blob URL
const activeOverlays = new Set<(force?: boolean) => void>()

// 弹窗统一入口：点遮罩关闭 + Esc 关闭；返回 close 供内部按钮复用
// guard 返回 false 时忽略关闭请求（例如上传进行中需要先确认）
export function createOverlay(className: string, onClose: () => void, guard?: () => boolean) {
  let closed = false
  const overlay = el('div', {
    class: `media-overlay ${className}`.trim(),
  })
  // 只在「按下与抬起都在遮罩上」时关闭，避免从弹窗里拖选文字拖出去误关
  let pressedOnOverlay = false
  overlay.addEventListener('pointerdown', (event) => {
    pressedOnOverlay = event.target === overlay
  })
  overlay.addEventListener('click', (event) => {
    if (pressedOnOverlay && event.target === overlay) close()
    pressedOnOverlay = false
  })
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return
    const top = [...activeOverlays].pop()
    if (top === close) close()
  }
  function close(force = false) {
    if (closed) return
    if (!force && guard && !guard()) return
    closed = true
    activeOverlays.delete(close)
    document.removeEventListener('keydown', onKey)
    overlay.remove()
    onClose()
  }
  activeOverlays.add(close)
  document.addEventListener('keydown', onKey)
  return { overlay, close }
}

export function closeActiveOverlays(force = true) {
  for (const close of [...activeOverlays]) close(force)
}
