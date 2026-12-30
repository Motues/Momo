// 与博客 src/content.config.ts 的 schema 对应
export interface FrontmatterData {
  title: string
  pubDate: string
  /** 最后修改时间（CMS 保存时自动更新，可选） */
  updatedDate?: string
  description: string
  image: string
  draft: boolean
  slugId: string
  category: string
  pinTop: number
  /** 设置后正文在构建期加密；留空表示公开 */
  password?: string
  [key: string]: unknown
}

export interface ArticleSummary {
  path: string
  langs: string[]
  title: string
  description: string
  category: string
  pubDate: string
  draft: boolean
  pinTop: number
  /** 是否设置了访问密码（只暴露布尔值，不把密码带到列表接口） */
  private?: boolean
  /** 每种语言各自的标题 / 发布日期 / 草稿 / 置顶状态 */
  langStates?: Record<string, ArticleLangState>
}

export interface ArticleLangState {
  title: string
  description: string
  category: string
  pubDate: string
  draft: boolean
  pinTop: number
  private?: boolean
}

/** 文件版本：保存时作为基线带回服务端，用于检测外部修改 */
export interface FileVersion {
  hash: string
  mtimeMs?: number
  size?: number
}

export interface ArticleDetail {
  path: string
  files: Record<string, { content: string; data: FrontmatterData; version?: FileVersion }>
}

/** 保存返回的新文件版本 */
export interface SaveResult {
  path: string
  moved?: boolean
  version?: FileVersion | null
}

export interface MetaInfo {
  total: number
  drafts: number
  categories: { name: string; count: number }[]
}

export interface Stats {
  total: number
  published: number
  drafts: number
  pinned: number
  categories: { name: string; count: number }[]
  langs: Record<string, number>
  both: number
  words: { cjk: number; latin: number; total: number }
  recent: ArticleSummary[]
  heatmap: StatsHeatmap
}

/** 写作热力图的一天（server/heatmap.mjs） */
export interface StatsHeatmapDay {
  /** YYYY-MM-DD */
  date: string
  articles: number
  words: number
  /** 综合分 = 字数 + 500 × 文章数 */
  score: number
  /** 0 为空，1-4 按相对最大综合值分档 */
  level: 0 | 1 | 2 | 3 | 4
}

/** 近 52 周（周日对齐的 52 列 × 7 天）写作热力图 */
export interface StatsHeatmap {
  weeks: number
  /** 第一列（周日）的日期 */
  start: string
  /** 最后一列（周六）的日期 */
  end: string
  /** 生成时的本地日期；之后的日期为空 */
  today: string
  /** 统计范围内单日最大综合分，用于分档 */
  maxScore: number
  days: StatsHeatmapDay[]
}

// ---- 站点配置（src/config.ts）----
// 配置是深层嵌套的自由结构，前端按路径读写，因此这里用宽松的索引类型
export type ConfigValues = Record<string, any>

export interface ConfigDoc {
  path: string
  source: string
  values: ConfigValues
  /** 被注释保留在 config.ts 里的友链（可恢复） */
  commentedFriendLinks?: CommentedFriendLink[]
  changed?: boolean
}

/** POST /api/config/preview：保存前 diff 预览（before 为当前源码，source 为预计写回源码） */
export interface ConfigPreview extends ConfigDoc {
  before: string
}

export interface CommentedFriendLink {
  value: FriendLinkItem
  /** 恢复后插回原数组的位置：前面有几个有效项 */
  position: number
}

export interface FriendLinkItem {
  name: string
  avatar: string
  url: string
  description: string
}

// ---- 媒体库（server/media.mjs）----
export type MediaScope = 'blog' | 'public' | 'memos'
/** 媒体库分组顺序：blog = 博客顺序（置顶 → 发布日期倒序），id = 文章路径字母序 */
export type MediaOrder = 'blog' | 'id'
/** 媒体类型：文章目录只放图片，视频统一放在 public（默认 public/videos） */
export type MediaKind = 'image' | 'video'

export interface MediaItem {
  kind: MediaKind
  path: string
  name: string
  /** blog：所在文章目录；public：文件所在目录（根目录为 "."） */
  dir: string
  /** 仅 blog：图片所属的文章目录；不在文章目录下时为 null */
  articleDir: string | null
  url: string
  size: number
  width: number | null
  height: number | null
  mtime: string
  /** 由文件名生成的 alt 建议（去掉扩展名、连字符） */
  altName: string
  /** 上传响应里才有：本次是否实际压缩过 */
  compressed?: boolean
}

export interface MediaGroup {
  dir: string
  items: MediaItem[]
}

/** 上传弹窗的目标：博客文章目录（图片统一落到 <dir>/images） */
export interface MediaArticleTarget {
  dir: string
  title: string
  /** 发布日期（YYYY-MM-DD）；与文章列表默认排序一致用 */
  pubDate?: string
  /** 置顶权重，越大越靠前 */
  pinTop?: number
}

export interface MediaList {
  scope: MediaScope
  /** 本次使用的分组顺序（服务端回显） */
  order: MediaOrder
  total: number
  truncated: boolean
  sharp: boolean
  /** 上传目录候选（blog 为文章目录，public 为实际目录） */
  dirs: string[]
  /** 文章目录与标题，供上传弹窗选择目标（两个 scope 都会返回） */
  articles: MediaArticleTarget[]
  groups: MediaGroup[]
}

export interface MediaUploadResult extends MediaItem {
  duplicate?: MediaItem
  /** 本次使用的压缩质量（10-100） */
  quality?: number
  /** 移动 / 重命名时同步改写的文章文件 */
  rewritten?: string[]
}

/** 上传前的压缩预估（/api/media/estimate，不写盘） */
export interface MediaEstimate {
  kind?: MediaKind
  name: string
  ext: string
  quality: number
  /** 压缩后的预估字节数 */
  size: number
  originalSize: number
  width: number | null
  height: number | null
  compressed: boolean
  /** GIF / SVG / ICO 或没有 sharp 时为 false */
  compressible: boolean
}

/** 图片被哪些 markdown 引用（路径相对 src/content） */
export interface MediaRefs {
  path: string
  refs: string[]
}

export interface MediaUnused {
  scope: MediaScope
  total: number
  unused: MediaItem[]
}

export interface MediaMoveResult extends MediaItem {
  movedFrom: { scope: MediaScope; path: string }
  /** 本次同步改写的文章文件（相对 src/content） */
  rewritten?: string[]
}

// ---- 在线视频（server/video.mjs）----
// 在线视频类型与站点 / 根目录共享模块保持一致
export type { OnlineVideoProvider, OnlineVideoResult } from '../../src/utils/content/videoEmbed'

// ---- 图床（server/imagebed.mjs）----
export type ImageBedProvider = 'none' | 's3' | 'lsky' | 'custom'

/** GET /api/media/host：密钥类字段只给 hasToken / hasSecret，不回传明文 */
export interface ImageBedStatus {
  provider: ImageBedProvider
  label: string
  configured: boolean
  /** 被 IMAGEBED_* 环境变量覆盖的字段名 */
  env: string[]
  s3: {
    endpoint: string
    region: string
    bucket: string
    accessKeyId: string
    publicUrl: string
    prefix: string
    forcePathStyle: boolean
    hasSecret: boolean
  }
  lsky: {
    apiUrl: string
    albumId: string
    strategyId: string
    hasToken: boolean
  }
  custom: {
    url: string
    field: string
    jsonPath: string
    headers: string
    form: string
  }
}

/** PUT /api/media/host：密钥传空字符串表示保持原值 */
export interface ImageBedInput {
  provider: ImageBedProvider
  s3: {
    endpoint?: string
    region?: string
    bucket?: string
    accessKeyId?: string
    secretAccessKey?: string
    publicUrl?: string
    prefix?: string
    forcePathStyle?: boolean
  }
  lsky: {
    apiUrl?: string
    token?: string
    albumId?: string
    strategyId?: string
  }
  custom: {
    url?: string
    field?: string
    jsonPath?: string
    headers?: string
    form?: string
  }
}

/** POST /api/media/host/upload */
export interface ImageBedUpload {
  provider: Exclude<ImageBedProvider, 'none'>
  name: string
  url: string
  key?: string
  size: number
  compressed: boolean
  quality: number
}

export interface BatchUpdateResult {
  ok: number
  failed: { path: string; error: string }[]
}

// 预览里的图片组（拖拽排序用）：start / end 是该图片在正文 Markdown 里的字符区间
export interface PreviewImage {
  idx: number
  start: number
  end: number
  src: string
  alt: string
}

export interface PreviewImageGroup {
  gid: number
  images: PreviewImage[]
}

export interface PreviewResult {
  // 完整文档：首次加载与「文档外壳变了」时写进 iframe 的 srcdoc
  // 增量请求（携带相同 style 指纹）时服务端不再回传
  doc?: string
  // 正文 HTML：外壳没变时打补丁进现有文档（不重建、不闪）
  html: string
  // 文档外壳（样式 / 字体 / 主题脚本）的指纹，变了才需要重建
  style: string
  imageGroups: PreviewImageGroup[]
}

// ---- 碎碎念（server/memos.mjs）----
/** 只有 enable 打开且 provider 为 local 时 editable 才为 true */
export interface MemoStatus {
  enabled: boolean
  provider: string
  editable: boolean
}

export interface MemoSummary {
  /** 文件名（含 .md），编辑 / 删除的标识 */
  file: string
  /** YYYY-MM-DD */
  date: string
  /** 同一天多条的序号（文件名 -2 后缀），列表排序用 */
  seq: number
  content: string
  words: number
  mtime: string
}

export interface MemoList extends MemoStatus {
  memos: MemoSummary[]
}

export interface MemoUploadResult {
  name: string
  /** 相对碎碎念目录的引用路径，如 ./images/a.png */
  url: string
  /** 可直接插入正文的 Markdown */
  markdown: string
  size?: number
  compressed?: boolean
}

// ---- 回收站与历史快照 ----
export interface TrashItem {
  id: string
  kind: 'article' | 'media' | 'memo' | string
  scope: string
  originalPath: string
  name: string
  isDirectory: boolean
  deletedAt: string
  size: number | null
}

export interface HistoryItem {
  id: string
  savedAt: string
  size: number
}

export interface HistorySnapshot {
  id: string
  savedAt: string
  kind: string
  path: string
  lang: string
  content: string
  /** 文章快照解析出的 frontmatter 与正文 */
  data?: FrontmatterData
  body?: string
  /** 碎碎念快照解析出的日期与正文 */
  date?: string
}

/** 保存时发现磁盘文件已被外部修改（HTTP 409） */
export interface SaveConflict {
  conflict: true
  error: string
  path: string
  lang: string
  current: { content: string; data: FrontmatterData; version: FileVersion } | null
}
