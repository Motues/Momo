// 在线视频地址识别与片段生成：CMS 前端与服务端共用（Node 原生加载，不使用 enum）。
// B站 / YouTube / Vimeo / TikTok / Instagram / X 优先走官方嵌入；
// 小红书 / 抖音等没有官方播放器的平台由服务端交给 AnyFetcher 解析直链。

export type OnlineVideoProvider =
  | 'bilibili'
  | 'youtube'
  | 'vimeo'
  | 'tiktok'
  | 'instagram'
  | 'twitter'
  | 'xiaohongshu'
  | 'douyin'
  | 'direct'
  | 'other'

/** 在线视频解析结果（CMS 解析接口与 Markdown 指令共用） */
export interface OnlineVideoResult {
  /** embed：官方嵌入代码（iframe 或平台脚本）；file：浏览器可直接播放的视频文件 */
  kind: 'embed' | 'file'
  provider: OnlineVideoProvider
  /** 用户原始链接解析后的地址（B站短链等会先展开） */
  sourceUrl: string
  embedUrl?: string
  videoUrl?: string
  posterUrl?: string
  title?: string
  mime?: string
  /** AnyFetcher 返回的直链可能有时效性 */
  temporary?: boolean
}

const VIDEO_MIME: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.ogv': 'video/ogg',
  '.mov': 'video/quicktime',
}

// 需要先展开的分享短链（展开后仍由 detectVideoProvider 判断平台）
const SHORT_VIDEO_HOSTS = new Set([
  'b23.tv',
  'bili2233.cn',
  'vm.tiktok.com',
  'vt.tiktok.com',
  'instagr.am',
  'xhslink.com',
  'v.douyin.com',
])

function hostMatches(host: string, domain: string) {
  return host === domain || host.endsWith('.' + domain)
}

function extOf(pathname: string) {
  const match = /\.([^./]+)$/.exec(pathname)
  return match ? '.' + match[1].toLowerCase() : ''
}

function mimeFromExt(ext: string) {
  const normalized = ext.startsWith('.') ? ext.toLowerCase() : '.' + ext.toLowerCase()
  return VIDEO_MIME[normalized] || ''
}

/** 把用户输入补成 http(s) 地址；不是合法链接时返回 null */
export function normalizeOnlineVideoUrl(input: string): URL | null {
  const value = input.trim()
  if (!value) return null
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : 'https://' + value
  try {
    const url = new URL(withScheme)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    return url
  } catch {
    return null
  }
}

export function isShortVideoLinkHost(hostname: string) {
  return SHORT_VIDEO_HOSTS.has(hostname.toLowerCase())
}

/** 常见视频直链的 MIME；不是直链时返回 null */
export function directVideoMime(url: string): string | null {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  return mimeFromExt(extOf(parsed.pathname)) || null
}

export function videoMimeFromUrl(url: string, ext?: string): string {
  if (ext && mimeFromExt(ext)) return mimeFromExt(ext)
  return directVideoMime(url) || 'video/mp4'
}

export function detectVideoProvider(url: string): OnlineVideoProvider {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return 'other'
  }
  if (directVideoMime(parsed.toString())) return 'direct'
  const host = parsed.hostname.toLowerCase()
  if (
    hostMatches(host, 'bilibili.com') ||
    hostMatches(host, 'bilibili.tv') ||
    hostMatches(host, 'b23.tv')
  ) {
    return 'bilibili'
  }
  if (
    hostMatches(host, 'youtube.com') ||
    hostMatches(host, 'youtu.be') ||
    hostMatches(host, 'youtube-nocookie.com')
  ) {
    return 'youtube'
  }
  if (hostMatches(host, 'vimeo.com')) return 'vimeo'
  if (hostMatches(host, 'tiktok.com')) return 'tiktok'
  if (hostMatches(host, 'instagram.com') || hostMatches(host, 'instagr.am')) return 'instagram'
  if (
    hostMatches(host, 'twitter.com') ||
    hostMatches(host, 'x.com') ||
    hostMatches(host, 'platform.twitter.com')
  ) {
    return 'twitter'
  }
  if (hostMatches(host, 'xiaohongshu.com') || hostMatches(host, 'xhslink.com')) return 'xiaohongshu'
  if (hostMatches(host, 'douyin.com') || hostMatches(host, 'iesdouyin.com')) return 'douyin'
  return 'other'
}

interface BilibiliParts {
  bvid?: string
  aid?: string
  page?: number
}

function parseBilibiliRawId(input: string): BilibiliParts | null {
  const value = input.trim()
  const bv = /^BV([0-9A-Za-z]+)$/i.exec(value)
  if (bv) return { bvid: 'BV' + bv[1] }
  const av = /^av(\d+)$/i.exec(value)
  if (av) return { aid: av[1] }
  return null
}

function bilibiliPartsFromUrl(url: URL): BilibiliParts {
  const path = url.pathname
  let bvid = /\/video\/(BV[0-9A-Za-z]+)/i.exec(path)?.[1] || ''
  let aid = /\/video\/av(\d+)/i.exec(path)?.[1] || ''
  if (!bvid) bvid = url.searchParams.get('bvid') || ''
  if (!aid) {
    const queryAid = url.searchParams.get('aid') || ''
    if (/^\d+$/.test(queryAid)) aid = queryAid
  }
  const rawPage = url.searchParams.get('p') || url.searchParams.get('page') || ''
  const pageNumber = Number.parseInt(rawPage, 10)
  return {
    bvid: bvid || undefined,
    aid: aid || undefined,
    page: Number.isFinite(pageNumber) && pageNumber > 0 ? pageNumber : 1,
  }
}

function bilibiliEmbedFromParts(parts: BilibiliParts): string | null {
  if (!parts.bvid && !parts.aid) return null
  const params = new URLSearchParams()
  params.set('isOutside', 'true')
  if (parts.bvid) params.set('bvid', parts.bvid)
  if (parts.aid) params.set('aid', parts.aid)
  params.set('page', String(parts.page || 1))
  return 'https://player.bilibili.com/player.html?' + params.toString()
}

export function bilibiliEmbedUrl(input: string): string | null {
  const raw = parseBilibiliRawId(input)
  if (raw) return bilibiliEmbedFromParts(raw)
  const url = normalizeOnlineVideoUrl(input)
  if (!url) return null
  const host = url.hostname.toLowerCase()
  if (!hostMatches(host, 'bilibili.com') && !hostMatches(host, 'bilibili.tv')) return null
  return bilibiliEmbedFromParts(bilibiliPartsFromUrl(url))
}

function youtubeEmbedUrl(url: URL): string | null {
  const host = url.hostname.toLowerCase()
  let id = ''
  if (hostMatches(host, 'youtu.be')) {
    id = url.pathname.split('/').filter(Boolean)[0] || ''
  } else if (url.pathname === '/watch' || url.pathname === '/watch/') {
    id = url.searchParams.get('v') || ''
  } else {
    const match = /^\/(shorts|embed|live)\/([A-Za-z0-9_-]+)/.exec(url.pathname)
    if (match) id = match[2]
  }
  if (!/^[A-Za-z0-9_-]{6,}$/.test(id)) return null
  return 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(id)
}

function vimeoEmbedUrl(url: URL): string | null {
  const match = /\/(\d+)(?:\/|$)/.exec(url.pathname)
  if (!match) return null
  return 'https://player.vimeo.com/video/' + match[1]
}

function tiktokEmbedUrl(url: URL): string | null {
  const match = /\/video\/(\d+)/.exec(url.pathname)
  if (!match) return null
  return 'https://www.tiktok.com/embed/v2/' + match[1]
}

function instagramEmbedUrl(url: URL): string | null {
  const match = /^\/(p|reel|reels|tv)\/([^/]+)/.exec(url.pathname)
  if (!match) return null
  const kind = match[1] === 'reels' ? 'reel' : match[1]
  return 'https://www.instagram.com/' + kind + '/' + encodeURIComponent(match[2]) + '/embed/'
}

function twitterEmbedUrl(url: URL): string | null {
  const match = /\/status\/(\d+)/.exec(url.pathname)
  if (!match) return null
  return 'https://platform.twitter.com/embed/Tweet.html?dnt=true&id=' + match[1]
}

const EMBED_BUILDERS: Partial<Record<OnlineVideoProvider, (url: URL) => string | null>> = {
  bilibili: (url) => bilibiliEmbedFromParts(bilibiliPartsFromUrl(url)),
  youtube: youtubeEmbedUrl,
  vimeo: vimeoEmbedUrl,
  tiktok: tiktokEmbedUrl,
  instagram: instagramEmbedUrl,
  twitter: twitterEmbedUrl,
}

/** 为支持官方播放器的平台生成 iframe 地址；其他平台返回 null */
export function buildEmbedUrl(input: string): string | null {
  const raw = parseBilibiliRawId(input)
  if (raw) return bilibiliEmbedFromParts(raw)
  const url = normalizeOnlineVideoUrl(input)
  if (!url) return null
  const provider = detectVideoProvider(url.toString())
  const builder = EMBED_BUILDERS[provider]
  return builder ? builder(url) : null
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function textOf(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

function httpMediaUrl(value: unknown): string | null {
  const text = textOf(value)
  if (!text) return null
  try {
    const url = new URL(text.startsWith('//') ? 'https:' + text : text)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    // 博客正式站点通常是 HTTPS，避免 http 直链被浏览器当作混合内容拦截
    if (url.protocol === 'http:') url.protocol = 'https:'
    return url.toString()
  } catch {
    return null
  }
}

export interface AnyFetcherVideo {
  videoUrl: string
  posterUrl?: string
  title?: string
  mime?: string
}

/** 从 AnyFetcher /api/video/parse 的返回里挑一个可直接播放的视频地址 */
export function selectAnyFetcherVideo(payload: unknown): AnyFetcherVideo | null {
  const data = asRecord(payload)
  if (!data || !Array.isArray(data.medias)) return null
  const title = textOf(data.title) || undefined
  const poster = httpMediaUrl(data.preview_url) || undefined
  const medias = data.medias.map(asRecord).filter((item): item is Record<string, unknown> => !!item)
  const videos = medias.filter((item) => item.media_type === 'video')

  for (const media of videos) {
    const direct = httpMediaUrl(media.resource_url) || httpMediaUrl(media.url)
    const mediaPoster = httpMediaUrl(media.preview_url) || poster
    if (direct) {
      return { videoUrl: direct, posterUrl: mediaPoster, title, mime: videoMimeFromUrl(direct) }
    }

    const formats = Array.isArray(media.formats)
      ? media.formats
          .map(asRecord)
          .filter((item): item is Record<string, unknown> => !!item)
      : []
    formats.sort((a, b) => {
      const aq = Number(a.quality)
      const bq = Number(b.quality)
      return (Number.isFinite(bq) ? bq : 0) - (Number.isFinite(aq) ? aq : 0)
    })
    for (const format of formats) {
      // separate=1 是 DASH / 分离音轨，单独塞进 <video> 会没声音，不能当成完整视频
      const separate = format.separate === 1 || format.separate === true || format.separate === '1'
      if (separate || httpMediaUrl(format.audio_url)) continue
      const candidate = httpMediaUrl(format.video_url) || httpMediaUrl(format.url)
      if (!candidate) continue
      const ext = textOf(format.video_ext) || textOf(format.ext)
      return {
        videoUrl: candidate,
        posterUrl: httpMediaUrl(format.preview_url) || mediaPoster,
        title,
        mime: videoMimeFromUrl(candidate, ext || undefined),
      }
    }
  }
  return null
}

function escapeAttr(value: string) {
  return value.replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&':
        return '&amp;'
      case '<':
        return '&lt;'
      case '>':
        return '&gt;'
      case '"':
        return '&quot;'
      default:
        return '&#39;'
    }
  })
}

function tiktokVideoId(sourceUrl: string, embedUrl?: string) {
  const direct = /\/video\/(\d+)/.exec(sourceUrl)
  if (direct) return direct[1]
  const embedded = /\/embed\/v2\/(\d+)/.exec(embedUrl || '')
  return embedded ? embedded[1] : ''
}

// X / Twitter 官方嵌入代码：blockquote + widgets.js；裸 iframe 在部分环境会被拒绝
function twitterScriptEmbed(video: OnlineVideoResult) {
  const url = escapeAttr(video.sourceUrl)
  return [
    '<div class="video-embed is-twitter">',
    `<blockquote class="twitter-tweet"><a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a></blockquote>`,
    '<script async src="https://platform.twitter.com/widgets.js" charset="utf-8"></script>',
    '</div>',
  ].join('\n')
}

// TikTok 官方嵌入代码：blockquote + embed.js；找不到视频 ID 时退回 iframe
function tiktokScriptEmbed(video: OnlineVideoResult) {
  const id = tiktokVideoId(video.sourceUrl, video.embedUrl)
  if (!id) return ''
  const url = escapeAttr(video.sourceUrl)
  return [
    '<div class="video-embed is-tiktok">',
    `<blockquote class="tiktok-embed" cite="${url}" data-video-id="${escapeAttr(id)}" style="max-width: 605px; min-width: 325px;">`,
    `<section><a target="_blank" rel="noopener noreferrer" href="${url}">${url}</a></section>`,
    '</blockquote>',
    '<script async src="https://www.tiktok.com/embed.js"></script>',
    '</div>',
  ].join('\n')
}

// Instagram 官方嵌入代码：blockquote + embed.js
function instagramScriptEmbed(video: OnlineVideoResult) {
  const url = escapeAttr(video.sourceUrl)
  return [
    '<div class="video-embed is-instagram">',
    `<blockquote class="instagram-media" data-instgrm-permalink="${url}" data-instgrm-version="14">`,
    `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`,
    '</blockquote>',
    '<script async src="https://www.instagram.com/embed.js"></script>',
    '</div>',
  ].join('\n')
}

/** 生成插入正文的 HTML：视频平台 iframe、社交平台官方脚本嵌入、直链视频原生控件 */
export function onlineVideoSnippet(
  video: OnlineVideoResult,
  opts: { fallback: string; title: string },
): string {
  if (video.kind === 'embed' && video.embedUrl) {
    if (video.provider === 'twitter') return twitterScriptEmbed(video)
    if (video.provider === 'tiktok') {
      const scriptEmbed = tiktokScriptEmbed(video)
      if (scriptEmbed) return scriptEmbed
    }
    if (video.provider === 'instagram') return instagramScriptEmbed(video)
    return [
      '<div class="video-embed">',
      `<iframe src="${escapeAttr(video.embedUrl)}" title="${escapeAttr(opts.title)}" loading="lazy" allowfullscreen></iframe>`,
      '</div>',
    ].join('\n')
  }
  if (video.kind === 'file' && video.videoUrl) {
    const title = video.title || opts.title
    const attrs = ['controls', 'playsinline', 'preload="metadata"', `title="${escapeAttr(title)}"`]
    if (video.posterUrl) attrs.push(`poster="${escapeAttr(video.posterUrl)}"`)
    const mime = video.mime || videoMimeFromUrl(video.videoUrl)
    return [
      '<div class="video-embed is-file">',
      `<video ${attrs.join(' ')}>`,
      `<source src="${escapeAttr(video.videoUrl)}" type="${escapeAttr(mime)}">`,
      escapeAttr(opts.fallback),
      '</video>',
      '</div>',
    ].join('\n')
  }
  return ''
}

/**
 * 把 Markdown / 作者给出的链接静态解析成视频嵌入结果；不需要网络。
 * 支持官方嵌入平台、B站原始 ID 和常见视频直链；需要展开短链或无官方播放器的平台返回 null，
 * 由调用方（CMS 的在线解析 / 站点插件的外链兜底）自行处理。
 */
export function resolveStaticVideo(input: string): OnlineVideoResult | null {
  const value = typeof input === 'string' ? input.trim() : '';
  if (!value) return null;

  const raw = parseBilibiliRawId(value);
  if (raw) {
    const embedUrl = bilibiliEmbedFromParts(raw);
    if (!embedUrl) return null;
    return {
      kind: 'embed',
      provider: 'bilibili',
      sourceUrl: 'https://www.bilibili.com/video/' + value,
      embedUrl,
    };
  }

  const url = normalizeOnlineVideoUrl(value);
  if (!url) return null;
  const normalized = url.toString();
  const directMime = directVideoMime(normalized);
  if (directMime) {
    return {
      kind: 'file',
      provider: 'direct',
      sourceUrl: normalized,
      videoUrl: normalized,
      mime: directMime,
    };
  }

  const provider = detectVideoProvider(normalized);
  const embedUrl = buildEmbedUrl(normalized);
  if (!embedUrl) return null;
  return { kind: 'embed', provider, sourceUrl: normalized, embedUrl };
}

function directiveValue(value: string): string {
  return String(value).replace(/"/g, "'").replace(/\s+/g, ' ').trim();
}

/** 生成 Markdown 视频指令源码，供 CMS 在线视频弹窗插入正文 */
export function onlineVideoDirective(
  video: OnlineVideoResult,
  opts: { title?: string; ratio?: string } = {},
): string {
  const url =
    video.kind === 'file' && video.provider !== 'direct'
      ? video.videoUrl || video.sourceUrl
      : video.sourceUrl;
  const title = opts.title || video.title || '';
  const ratio = opts.ratio || '';
  const attrs = [`url="${directiveValue(url)}"`];
  if (title) attrs.push(`title="${directiveValue(title)}"`);
  if (ratio) attrs.push(`ratio="${directiveValue(ratio)}"`);
  return `::video{${attrs.join(' ')}}`;
}
