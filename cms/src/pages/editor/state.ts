import type {
  ArticleDetail,
  FileVersion,
  FrontmatterData,
  PreviewImageGroup,
} from '../../types'
import type { ImageLayout } from '../../editor-markdown'
import type { LineNumbersHandle } from '../../line-numbers'
import type { ComboSelectControl } from '../../select'
import type { DatePickerControl } from '../../date-picker'
import { localDateString } from '../../../shared/article-validation'
import { t } from '../../i18n'

export const infoControls: {
  category: ComboSelectControl | null
  date: DatePickerControl | null
  returnFocus: HTMLElement | null
} = { category: null, date: null, returnFocus: null }

export type PreviewMode = 'body' | 'full'
export type PreviewView = 'desktop' | 'phone'
export const PREVIEW_MODE_KEY = 'cms-preview-mode'
export const PREVIEW_VIEW_KEY = 'cms-preview-view'
export const PHONE_PREVIEW_WIDTH = 390
export const PREVIEW_STAGE_PADDING = 16

export interface EditorState {
  path: string
  lang: string
  detail: ArticleDetail
  data: FrontmatterData
  body: string
  snapshot: string
  dirty: boolean
  saving: boolean
  previewTimer: number
  previewSeq: number
  // 最近一次预览渲染时用的正文，以及它返回的图片分组元数据（拖拽排序回写用）
  previewBody: string
  imageGroups: PreviewImageGroup[]
  // 预览文档外壳（样式 / 字体）的指纹：变了才重写 srcdoc，没变就把 html 打补丁进现有文档
  previewStyle: string
  // iframe 里的文档已就绪、可以接收增量更新
  previewReady: boolean
  // 刚写过 srcdoc、文档还在加载（这期间的新渲染只能再写一次 srcdoc）
  previewPending: boolean
  // 预览里正在拖拽：暂停重建 iframe，拖完再补一次
  previewHold: boolean
  previewDirty: boolean
  // 实时预览模式：正文 / 完整文章（标题、日期、封面等），选择记在 localStorage
  previewMode: PreviewMode
  // 预览视口：桌面 / 手机（固定 390px CSS 视口，窗格放不下时整块缩放），只影响显示，不重新渲染正文
  previewView: PreviewView
  // 编辑区字号（px），只影响 Markdown 编辑框，记忆在 localStorage
  fontSize: number
  // 提示块当前类型（工具栏「提示块」按钮用它插入，拆分的箭头换类型）
  noteType: string
  // 链接是否带 target="_blank"（拆分的箭头切换）
  linkBlank: boolean
  // 图片工具栏当前排版样式（拆分的箭头切换；插入/选中图片时用）
  imageLayout: ImageLayout
  // 编辑区行号槽控制器（随界面创建/销毁）
  lineNumbers: LineNumbersHandle | null
  // 文章信息弹窗：是否开启「私密文章」；只有开启时 password 字段才会写进 frontmatter
  privateOn: boolean
  // 每个语言版本当前基线文件版本（保存时带回服务端检测外部修改）
  versions: Record<string, FileVersion | null>
  // 外部修改冲突未解决时暂停自动保存，避免反复弹窗覆盖
  conflictBlocked: boolean
  // 已经提示过的磁盘版本哈希，避免窗口聚焦时重复弹窗
  seenExternalHash: string | null
  // 本次保存是否来自离开前的「保存并继续」（不再主动 navigate）
  uploading: number
  // 服务端返回的字段错误（如 slugId 与别的文章冲突、封面文件不存在）
  serverErrors: Record<string, string>
}

// 自动保存间隔（毫秒）：只在有改动且没有保存在进行时写盘
export const AUTOSAVE_INTERVAL = 60_000

// 编辑器内部统一用 LF 换行：textarea 的 value 会把 CRLF 归一成 LF，
// 而预览返回的图片区间是按提交的正文算出来的，不统一就会错位（拖拽排序依赖字符偏移）
export function normalizeBody(text: string) {
  return text.replace(/\r\n?/g, '\n')
}

export function emptyData(path: string): FrontmatterData {
  const today = localDateString()
  return {
    title: path.split('/').pop() || t('editor.untitled'),
    pubDate: today,
    description: '',
    image: '',
    draft: true,
    slugId: path,
    category: '',
    pinTop: 0,
  }
}

export function makeSnapshot(state: EditorState) {
  return JSON.stringify({ data: state.data, body: state.body })
}
