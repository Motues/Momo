// 音乐卡片平台定义：插件生成卡片、CMS 编辑器插入指令共用（Node 原生加载，不使用 enum）

export type MusicServer = 'netease' | 'tencent' | 'kugou' | 'kuwo' | 'baidu'

export interface MusicPlatformInfo {
  server: MusicServer
  zh: string
  en: string
  songUrl: (id: string) => string
}

export const MUSIC_PLATFORMS: MusicPlatformInfo[] = [
  {
    server: 'netease',
    zh: '网易云音乐',
    en: 'NetEase Cloud Music',
    songUrl: (id) => `https://music.163.com/#/song?id=${id}`,
  },
  {
    server: 'tencent',
    zh: 'QQ 音乐',
    en: 'QQ Music',
    songUrl: (id) => `https://y.qq.com/n/ryqq/songDetail/${id}`,
  },
  {
    server: 'kugou',
    zh: '酷狗音乐',
    en: 'Kugou Music',
    songUrl: (id) => `https://www.kugou.com/song/#hash=${id}`,
  },
  {
    server: 'kuwo',
    zh: '酷我音乐',
    en: 'Kuwo Music',
    songUrl: (id) => `https://www.kuwo.cn/play_detail/${id}`,
  },
  {
    server: 'baidu',
    zh: '千千音乐（百度音乐）',
    en: 'Qianqian Music (Baidu Music)',
    songUrl: (id) => `https://music.taihe.com/song/${id}`,
  },
]

/** 指令里的 platform 可写全称或常见别名 */
const MUSIC_SERVER_ALIASES: Record<string, MusicServer> = {
  qq: 'tencent',
}

export function normalizeMusicServer(value: unknown): MusicServer | null {
  if (typeof value !== 'string') return null
  const key = value.trim().toLowerCase()
  if (!key) return null
  if (MUSIC_SERVER_ALIASES[key]) return MUSIC_SERVER_ALIASES[key]
  const hit = MUSIC_PLATFORMS.find((item) => item.server === key)
  return hit ? hit.server : null
}

export function getMusicPlatform(server: MusicServer): MusicPlatformInfo {
  const hit = MUSIC_PLATFORMS.find((item) => item.server === server)
  return hit ?? MUSIC_PLATFORMS[0]
}

export function musicSongUrl(server: MusicServer, id: string): string {
  return getMusicPlatform(server).songUrl(encodeURIComponent(id))
}

export type MusicApiType = 'details' | 'cover' | 'url'

export function musicApiUrl(server: MusicServer, type: MusicApiType, id: string): string {
  const params = new URLSearchParams({ server, type, id })
  if (type === 'url') params.set('br', '320')
  return `https://open.motues.top/music?${params.toString()}`
}

export type MusicLinkResult =
  | { kind: 'none' }
  | { kind: 'recognized'; server: MusicServer; id: string; url: string }
  | { kind: 'unsupported'; url: string }
  | { kind: 'unrecognized'; url: string; server: MusicServer | null }

const MUSIC_URL_TOKEN = /(?:https?:\/\/|www\.)[^\s"'<>，。；、（）【】《》\]]+/i
const BARE_MUSIC_URL_TOKEN = /(?:[a-z0-9-]+\.)+[a-z]{2,}\/[^\s"'<>，。；、（）【】《》\]]*/i
const LOOKS_LIKE_LINK = /(?:https?:\/\/|www\.|(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/|$))/i

const MUSIC_ID_PATTERN: Record<MusicServer, RegExp> = {
  netease: /^\d+$/,
  tencent: /^[A-Za-z0-9]+$/,
  kugou: /^[A-Za-z0-9]+$/,
  kuwo: /^\d+$/,
  baidu: /^[A-Za-z0-9]+$/,
}

function musicServerFromHost(hostname: string): MusicServer | null {
  const host = hostname.toLowerCase()
  if (host === 'music.163.com' || host.endsWith('.music.163.com')) return 'netease'
  if (host === 'y.qq.com' || host.endsWith('.y.qq.com') || host === 'music.qq.com' || host.endsWith('.music.qq.com')) {
    return 'tencent'
  }
  if (host === 'kugou.com' || host.endsWith('.kugou.com')) return 'kugou'
  if (host === 'kuwo.cn' || host.endsWith('.kuwo.cn')) return 'kuwo'
  if (
    host === 'music.taihe.com' ||
    host.endsWith('.music.taihe.com') ||
    host === 'music.baidu.com' ||
    host.endsWith('.music.baidu.com')
  ) {
    return 'baidu'
  }
  return null
}

function extractUrlToken(input: string): string | null {
  const text = input.trim()
  const match = text.match(MUSIC_URL_TOKEN) ?? text.match(BARE_MUSIC_URL_TOKEN)
  if (!match) return null
  const raw = match[0].replace(/[),.;!?]+$/, '')
  if (!raw) return null
  return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`
}

function readMusicUrl(url: URL): { route: string; params: Map<string, string> } {
  const params = new Map<string, string>()
  const add = (search: URLSearchParams) => {
    for (const [key, value] of search) {
      const name = key.toLowerCase()
      const trimmed = value.trim()
      if (trimmed && !params.has(name)) params.set(name, trimmed)
    }
  }
  add(url.searchParams)
  const hash = url.hash.replace(/^#/, '')
  const queryIndex = hash.indexOf('?')
  const hashRoute = queryIndex >= 0 ? hash.slice(0, queryIndex) : hash
  if (queryIndex >= 0) {
    add(new URLSearchParams(hash.slice(queryIndex + 1)))
  } else if (hash.includes('=')) {
    add(new URLSearchParams(hash))
  }
  const route = hashRoute ? `${url.pathname}#${hashRoute}` : url.pathname
  return { route, params }
}

function cleanMusicId(server: MusicServer, value: string | null | undefined): string | null {
  if (!value) return null
  const id = value.trim()
  if (!id || !MUSIC_ID_PATTERN[server].test(id)) return null
  return id
}

function readMusicId(server: MusicServer, route: string, params: Map<string, string>): string | null {
  const lowerRoute = route.toLowerCase()
  if (server === 'netease') {
    const direct = route.match(/\/song\/(\d+)/i)
    if (direct) return cleanMusicId(server, direct[1])
    if (/(?:^|\/)song(?:\/|$)/.test(lowerRoute) || lowerRoute.includes('type=song')) {
      return cleanMusicId(server, params.get('id'))
    }
    return null
  }
  if (server === 'tencent') {
    const direct = route.match(/\/song(?:detail)?\/([a-z0-9]+)(?:\.html)?/i)
    if (direct) return cleanMusicId(server, direct[1])
    const fromQuery = params.get('songmid')
    if (fromQuery) return cleanMusicId(server, fromQuery)
    if (/(?:^|\/)song(?:\/|$)|songdetail|playsong|type=song/.test(lowerRoute)) {
      return cleanMusicId(server, params.get('mid'))
    }
    return null
  }
  if (server === 'kugou') {
    const fromHash = params.get('hash')
    if (fromHash) return cleanMusicId(server, fromHash)
    const direct = route.match(/\/song\/([a-z0-9]+)(?:\.html)?/i)
    return direct ? cleanMusicId(server, direct[1]) : null
  }
  if (server === 'kuwo') {
    const fromMusicId = params.get('musicid')
    if (fromMusicId) return cleanMusicId(server, fromMusicId)
    const direct = route.match(/\/(?:play_detail|song_detail|song|h5play|play)\/(\d+)/i)
    if (direct) return cleanMusicId(server, direct[1])
    if (/\/(?:song|play)/.test(lowerRoute) || lowerRoute.includes('songinfo')) {
      return cleanMusicId(server, params.get('id') ?? params.get('rid'))
    }
    return null
  }
  const direct = route.match(/\/song\/([a-z0-9]+)(?:\.html)?/i)
  if (direct) return cleanMusicId(server, direct[1])
  if (/(?:^|\/)song(?:\/|$)|type=song/.test(lowerRoute)) {
    return cleanMusicId(server, params.get('id'))
  }
  return null
}

/**
 * 从粘贴文本中识别音乐分享链接：普通歌曲 ID 返回 none，
 * 支持的平台返回 server + id，其他链接返回 unsupported / unrecognized。
 */
export function parseMusicLink(input: string): MusicLinkResult {
  const text = input.trim()
  if (!text) return { kind: 'none' }
  const token = extractUrlToken(text)
  if (!token) {
    return LOOKS_LIKE_LINK.test(text) ? { kind: 'unrecognized', url: text, server: null } : { kind: 'none' }
  }
  let url: URL
  try {
    url = new URL(token)
  } catch {
    return { kind: 'unrecognized', url: token, server: null }
  }
  const server = musicServerFromHost(url.hostname)
  if (!server) return { kind: 'unsupported', url: token }
  const { route, params } = readMusicUrl(url)
  const id = readMusicId(server, route, params)
  if (!id) return { kind: 'unrecognized', url: token, server }
  return { kind: 'recognized', server, id, url: token }
}
