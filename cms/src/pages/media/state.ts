import type {
  ImageBedStatus,
  MediaItem,
  MediaList,
  MediaOrder,
  MediaScope,
} from '../../types'

export interface MediaState {
  scope: MediaScope
  q: string
  /** 分组顺序：博客顺序（置顶 → 日期）/ ID 顺序（文章路径） */
  order: MediaOrder
  list: MediaList | null
  /** 图床设置（GET /api/media/host）：上传弹窗与设置弹窗共用 */
  host: ImageBedStatus | null
  /** 批量选择：默认关闭，关闭时卡片上没有多选框 */
  batchMode: boolean
  selected: Set<string>
}

export interface MediaContext {
  root: HTMLElement
  state: MediaState
  load: () => Promise<void>
  setScope: (scope: MediaScope) => void
  showDuplicate: (item: MediaItem) => void
  syncHostButton: () => void
  loadHost: () => Promise<void>
}
