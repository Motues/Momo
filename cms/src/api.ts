import type {
  ArticleDetail,
  ArticleSummary,
  BatchUpdateResult,
  ConfigDoc,
  ConfigPreview,
  ConfigValues,
  FrontmatterData,
  ImageBedInput,
  ImageBedStatus,
  ImageBedUpload,
  HistoryItem,
  HistorySnapshot,
  FileVersion,
  MediaEstimate,
  MediaList,
  MediaMoveResult,
  MediaOrder,
  MediaRefs,
  MediaScope,
  MediaUnused,
  MediaUploadResult,
  MetaInfo,
  MemoList,
  MemoStatus,
  MemoUploadResult,
  OnlineVideoResult,
  PreviewResult,
  SaveConflict,
  SaveResult,
  Stats,
  TrashItem,
} from './types'
import { getLocale, t } from './i18n'

/** 携带 HTTP 状态与服务端响应体的错误，便于前端识别 409 冲突 / 422 字段校验 */
export class ApiError extends Error {
  status: number
  data: Record<string, unknown>
  constructor(message: string, status: number, data: Record<string, unknown>) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.data = data
  }
}

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers:
      init?.body instanceof FormData
        ? { 'X-CMS-Locale': getLocale() }
        : { 'Content-Type': 'application/json', 'X-CMS-Locale': getLocale() },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new ApiError(
      (data as { error?: string }).error || t('common.api.requestFailed', { status: res.status }),
      res.status,
      (data || {}) as Record<string, unknown>,
    )
  }
  return data as T
}

function encodePath(path: string) {
  return path.split('/').map(encodeURIComponent).join('/')
}

export const api = {
  list(params: { q?: string; category?: string; draft?: string } = {}) {
    const sp = new URLSearchParams()
    if (params.q) sp.set('q', params.q)
    if (params.category) sp.set('category', params.category)
    if (params.draft) sp.set('draft', params.draft)
    const qs = sp.toString()
    return req<{ articles: ArticleSummary[] }>(`/api/articles${qs ? '?' + qs : ''}`)
  },

  // ---- 回收站 / 历史快照 ----
  trashList() {
    return req<{ items: TrashItem[] }>('/api/trash')
  },

  trashRestore(id: string) {
    return req<{ ok: boolean; kind: string; originalPath: string }>('/api/trash/restore', {
      method: 'POST',
      body: JSON.stringify({ id }),
    })
  },

  trashPurge(id: string) {
    return req<{ ok: boolean }>('/api/trash', {
      method: 'DELETE',
      body: JSON.stringify({ id }),
    })
  },

  historyList(kind: 'article' | 'memo' | 'config', path: string, lang = '') {
    // 末尾必须保留一个查询参数：Vite dev server 会把以 .ts 结尾的 URL（配置历史 path=src/config.ts）当成模块请求，返回 index.html
    const sp = new URLSearchParams({ kind, path, lang })
    return req<{ items: HistoryItem[] }>(`/api/history?${sp.toString()}`)
  },

  historyItem(kind: 'article' | 'memo' | 'config', path: string, lang: string, id: string) {
    const sp = new URLSearchParams({ kind, path, id })
    if (lang) sp.set('lang', lang)
    return req<{ snapshot: HistorySnapshot }>(`/api/history/item?${sp.toString()}`)
  },

  get(path: string) {
    return req<ArticleDetail>(`/api/articles/${encodePath(path)}`)
  },

  create(body: { path: string; lang: string; title?: string; category?: string }) {
    return req<{ path: string }>('/api/articles', { method: 'POST', body: JSON.stringify(body) })
  },

  save(
    path: string,
    lang: string,
    body: { data: FrontmatterData; body: string; baseVersion?: FileVersion | null },
  ) {
    return req<SaveResult>(`/api/articles/${encodePath(path)}/${lang}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    })
  },

  remove(path: string) {
    return req<{ ok: boolean }>(`/api/articles/${encodePath(path)}`, { method: 'DELETE' })
  },

  // 实时预览：返回完整文档（首次加载 / 重建 srcdoc）、正文 HTML（增量更新用）、
  // 外壳指纹（样式变了才重建）与图片分组元数据（拖拽排序回写用）
  async preview(body: {
    data: Record<string, unknown>
    body: string
    base: string
    lang?: string
    scope?: 'memos'
    mode?: 'body' | 'full'
    uiLang?: string
    /** 上次拿到的外壳指纹：相同则服务端只回增量 html，不回整份 doc */
    style?: string
  }) {
    const res = await fetch('/api/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CMS-Locale': getLocale() },
      body: JSON.stringify(body),
    })
    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      throw new Error((data as { error?: string }).error || t('common.api.previewFailed'))
    }
    return (await res.json()) as PreviewResult
  },

  upload(file: File, path: string, quality = 82) {
    const fd = new FormData()
    fd.append('file', file)
    fd.append('path', path)
    fd.append('quality', String(quality))
    return req<{ name: string; url: string; size?: number; compressed?: boolean; quality?: number; duplicate?: boolean }>('/api/upload', { method: 'POST', body: fd })
  },

  // 在线视频：服务端识别平台 / 调用 AnyFetcher，返回可直接插入的嵌入地址或视频直链
  resolveVideo(url: string) {
    return req<OnlineVideoResult>('/api/video/resolve', {
      method: 'POST',
      body: JSON.stringify({ url }),
    })
  },

  meta() {
    return req<MetaInfo>('/api/meta')
  },

  stats() {
    return req<Stats>('/api/stats')
  },

  // 站点配置（src/config.ts）
  getConfig() {
    return req<ConfigDoc>('/api/config')
  },

  // 保存前 diff 预览：只计算预计写回的源码，不改文件
  previewConfig(
    values: ConfigValues,
    removedFriendLinks: number[] = [],
    restoredFriendLinks: number[] = [],
  ) {
    return req<ConfigPreview>('/api/config/preview', {
      method: 'POST',
      body: JSON.stringify({ values, removedFriendLinks, restoredFriendLinks }),
    })
  },

  // 用配置历史快照覆盖 src/config.ts（服务端会先备份当前配置）
  restoreConfigHistory(id: string) {
    return req<ConfigDoc>('/api/config/history/restore', {
      method: 'POST',
      body: JSON.stringify({ id }),
    })
  },

  // removedFriendLinks：本次删掉的友链在原文数组里的下标，服务端据此把这些项整段注释保留在文件里
  // restoredFriendLinks：本次恢复的已注释友链下标（按 commentedFriendLinks 顺序）
  saveConfig(
    values: ConfigValues,
    removedFriendLinks: number[] = [],
    restoredFriendLinks: number[] = [],
  ) {
    return req<ConfigDoc>('/api/config', {
      method: 'PUT',
      body: JSON.stringify({ values, removedFriendLinks, restoredFriendLinks }),
    })
  },

  // 用系统默认的文件管理器打开文章文件夹
  reveal(path: string) {
    return req<{ ok: boolean; dir: string }>('/api/reveal', {
      method: 'POST',
      body: JSON.stringify({ path }),
    })
  },

  // ---- 媒体库 ----
  mediaList(params: { scope: MediaScope; q?: string; order?: MediaOrder }) {
    const sp = new URLSearchParams({ scope: params.scope })
    if (params.q) sp.set('q', params.q)
    if (params.order) sp.set('order', params.order)
    return req<MediaList>(`/api/media?${sp.toString()}`)
  },

  mediaUpload(file: File, scope: MediaScope, dir: string, quality = 82) {
    const fd = new FormData()
    fd.append('file', file)
    fd.append('scope', scope)
    fd.append('dir', dir)
    fd.append('quality', String(quality))
    return req<MediaUploadResult>('/api/media/upload', { method: 'POST', body: fd })
  },

  // 只预估压缩后大小（与上传走同一套 sharp 参数），不写盘
  mediaEstimate(file: File, quality: number) {
    const fd = new FormData()
    fd.append('file', file)
    fd.append('quality', String(quality))
    return req<MediaEstimate>('/api/media/estimate', { method: 'POST', body: fd })
  },

  mediaRemove(scope: MediaScope, path: string, removeRefs = false) {
    const sp = new URLSearchParams({ scope, path })
    if (removeRefs) sp.set('removeRefs', '1')
    return req<{ ok: boolean; path: string; trashId?: string; rewritten?: string[] }>(`/api/media?${sp.toString()}`, { method: 'DELETE' })
  },

  mediaRename(scope: MediaScope, path: string, name: string) {
    return req<MediaUploadResult>('/api/media', {
      method: 'PATCH',
      body: JSON.stringify({ scope, path, name }),
    })
  },

  // 原路径替换图片内容（保持引用不变）
  mediaReplace(scope: MediaScope, path: string, file: File) {
    const fd = new FormData()
    fd.append('file', file)
    fd.append('scope', scope)
    fd.append('path', path)
    return req<MediaUploadResult>('/api/media/replace', { method: 'POST', body: fd })
  },

  // 移动到其他博客目录 / public 目录（不会自动改写文章引用）
  mediaMove(body: { scope: MediaScope; path: string; targetScope: MediaScope; targetDir: string }) {
    return req<MediaMoveResult>('/api/media/move', {
      method: 'POST',
      body: JSON.stringify(body),
    })
  },

  mediaRefs(scope: MediaScope, path: string) {
    const sp = new URLSearchParams({ scope, path })
    return req<MediaRefs>(`/api/media/refs?${sp.toString()}`)
  },

  mediaUnused(scope: MediaScope) {
    return req<MediaUnused>(`/api/media/unused?scope=${encodeURIComponent(scope)}`)
  },

  // ---- 图床（第三方 / 自部署）----
  mediaHostGet() {
    return req<ImageBedStatus>('/api/media/host')
  },

  // 密钥字段留空表示保持原值
  mediaHostSave(body: ImageBedInput) {
    return req<ImageBedStatus>('/api/media/host', {
      method: 'PUT',
      body: JSON.stringify(body),
    })
  },

  // 与本地图片共用质量滑杆：服务端先压缩再上传
  mediaHostUpload(file: File, quality = 82) {
    const fd = new FormData()
    fd.append('file', file)
    fd.append('quality', String(quality))
    return req<ImageBedUpload>('/api/media/host/upload', { method: 'POST', body: fd })
  },

  // ---- 批量操作 ----
  batchUpdate(paths: string[], action: string, value?: string, langs?: string[]) {
    return req<BatchUpdateResult>('/api/batch/update', {
      method: 'POST',
      body: JSON.stringify({ paths, action, value, langs }),
    })
  },

  batchExportUrl(paths: string[]) {
    return `/api/batch/export?paths=${paths.map(encodeURIComponent).join(',')}`
  },

  // ---- 碎碎念 ----
  memoStatus() {
    return req<MemoStatus>('/api/memos/status')
  },

  memos() {
    return req<MemoList>('/api/memos')
  },

  createMemo(body: { date: string; content: string }) {
    return req<{ file: string }>('/api/memos', {
      method: 'POST',
      body: JSON.stringify(body),
    })
  },

  saveMemo(file: string, body: { date: string; content: string }) {
    // 文件名放在请求体里：以 .md 结尾的 URL 会被 Vite dev server 当静态模块截走
    return req<{ file: string }>('/api/memos', {
      method: 'PUT',
      body: JSON.stringify({ file, ...body }),
    })
  },

  removeMemo(file: string) {
    // 同上：文件名放在请求体里，避免 .md 出现在 URL 中被 Vite 当静态模块截走
    return req<{ ok: boolean }>('/api/memos/delete', {
      method: 'POST',
      body: JSON.stringify({ file }),
    })
  },

  uploadMemo(file: File) {
    const fd = new FormData()
    fd.append('file', file)
    return req<MemoUploadResult>('/api/memos/upload', { method: 'POST', body: fd })
  },
}
