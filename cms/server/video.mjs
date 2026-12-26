// video.mjs — 在线视频解析：有官方播放器就优先嵌入，没有官方嵌入的平台再走 AnyFetcher
import { Hono } from 'hono'
import {
  bilibiliEmbedUrl,
  buildEmbedUrl,
  detectVideoProvider,
  directVideoMime,
  isShortVideoLinkHost,
  normalizeOnlineVideoUrl,
  selectAnyFetcherVideo,
  videoMimeFromUrl,
} from '../../src/utils/content/videoEmbed.ts'

const ANYFETCHER_URL = 'https://anyfetcher.com/api/video/parse'
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36'
const ANYFETCHER_HEADERS = {
  'Content-Type': 'application/json',
  Origin: 'https://anyfetcher.com',
  Referer: 'https://anyfetcher.com/zh-cn/',
  'User-Agent': USER_AGENT,
}

const RAW_BILIBILI = /^(?:BV[0-9A-Za-z]+|av\d+)$/i
const ANYFETCHER_CACHE_MS = 5 * 60 * 1000
const anyFetcherCache = new Map()

async function followShortLink(start) {
  let current = start.toString()
  for (let i = 0; i < 5; i++) {
    let parsed
    try {
      parsed = new URL(current)
    } catch {
      return current
    }
    if (!isShortVideoLinkHost(parsed.hostname)) return current
    let res
    try {
      res = await fetch(current, {
        redirect: 'manual',
        headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/xhtml+xml' },
        signal: AbortSignal.timeout(8000),
      })
    } catch {
      // 短链解析失败时保留原链接，让 AnyFetcher 再试一次
      return current
    }
    const location = res.headers.get('location')
    try {
      await res.body?.cancel()
    } catch {
      /* 已消费的响应体 */
    }
    if (!location || res.status < 300 || res.status >= 400) return current
    try {
      current = new URL(location, current).toString()
    } catch {
      return current
    }
  }
  return current
}

async function fetchAnyFetcher(url) {
  const cached = anyFetcherCache.get(url)
  if (cached && Date.now() - cached.at < ANYFETCHER_CACHE_MS) return cached.value
  let res
  try {
    res = await fetch(ANYFETCHER_URL, {
      method: 'POST',
      headers: ANYFETCHER_HEADERS,
      body: JSON.stringify({ url }),
      signal: AbortSignal.timeout(30000),
    })
  } catch (err) {
    const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')
    throw new Error(timedOut ? 'AnyFetcher 请求超时，请稍后重试' : '无法连接 AnyFetcher，请检查网络后重试')
  }

  const payload = await res.json().catch(() => null)
  if (!res.ok) {
    const detail = payload && typeof payload.detail === 'string' ? payload.detail : ''
    if (
      res.status === 429 ||
      (payload && payload.code === 'quota_exceeded') ||
      /DAILY_LIMIT|quota/i.test(detail)
    ) {
      throw new Error('AnyFetcher 今日解析次数已达上限，请稍后再试')
    }
    if (!detail) throw new Error(`AnyFetcher 解析失败（${res.status}）`)
    throw new Error(`AnyFetcher 解析失败：${detail}`)
  }

  const picked = selectAnyFetcherVideo(payload)
  if (!picked) throw new Error('该链接没有可直接播放的视频地址')
  const value = {
    videoUrl: picked.videoUrl,
    posterUrl: picked.posterUrl,
    title: picked.title,
    mime: picked.mime || videoMimeFromUrl(picked.videoUrl),
  }
  anyFetcherCache.set(url, { at: Date.now(), value })
  return value
}

export async function resolveOnlineVideo(input) {
  const value = typeof input === 'string' ? input.trim() : ''
  if (!value) throw new Error('请输入视频链接')

  if (RAW_BILIBILI.test(value)) {
    const embedUrl = bilibiliEmbedUrl(value)
    if (!embedUrl) throw new Error('请输入有效的视频链接')
    return {
      kind: 'embed',
      provider: 'bilibili',
      sourceUrl: 'https://www.bilibili.com/video/' + value,
      embedUrl,
    }
  }

  let url = normalizeOnlineVideoUrl(value)
  if (!url) throw new Error('请输入有效的视频链接')
  if (isShortVideoLinkHost(url.hostname)) {
    const resolved = await followShortLink(url)
    try {
      url = new URL(resolved)
    } catch {
      /* 保留原链接 */
    }
  }

  const normalized = url.toString()
  const directMime = directVideoMime(normalized)
  if (directMime) {
    return {
      kind: 'file',
      provider: 'direct',
      sourceUrl: normalized,
      videoUrl: normalized,
      mime: directMime,
    }
  }

  const provider = detectVideoProvider(normalized)
  const embedUrl = buildEmbedUrl(normalized)
  // 官方播放器优先：B站 / YouTube / Vimeo / TikTok / Instagram / X 都走嵌入
  if (embedUrl) {
    return { kind: 'embed', provider, sourceUrl: normalized, embedUrl }
  }

  // 小红书 / 抖音 / 其他没有官方播放器的链接：交给 AnyFetcher 找视频直链
  const picked = await fetchAnyFetcher(normalized)
  return {
    kind: 'file',
    provider,
    sourceUrl: normalized,
    videoUrl: picked.videoUrl,
    posterUrl: picked.posterUrl,
    title: picked.title,
    mime: picked.mime,
    temporary: true,
  }
}

// 保留空字段在响应里没有意义，交给 JSON.stringify 时自动省略
function clean(value) {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined))
}

export const video = new Hono()

video.post('/resolve', async (c) => {
  let body = null
  try {
    body = await c.req.json()
  } catch {
    return c.json({ error: '无效请求体' }, 400)
  }
  const input = body && typeof body.url === 'string' ? body.url : ''
  if (!input.trim()) return c.json({ error: '请输入视频链接' }, 400)
  try {
    return c.json(clean(await resolveOnlineVideo(input)))
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : '视频解析失败' }, 422)
  }
})
