import { api, ApiError } from '../api'
import type {
  ArticleDetail,
  FileVersion,
  FrontmatterData,
  PreviewImageGroup,
  PreviewResult,
  SaveConflict,
  HistorySnapshot,
} from '../types'
import { navigate } from '../router'
import { el, encodePath, escapeHtml } from '../dom'
import { toast } from '../ui'
import { closeActiveOverlays, stripExt, videoEmbed } from '../media-shared'
import { formatSize, isImageFile, mediaRef } from '../media-shared'
import { reorderImageTokens } from '../image-order'
import {
  applyCalloutType,
  applyImageLayout,
  applyLinkTargetMode,
  formatImageBlocks,
  type ImageLayout,
  type TextPatch,
} from '../editor-markdown'
import { attachLineNumbers, type LineNumbersHandle } from '../line-numbers'
import { createComboSelect, type ComboSelectControl } from '../select'
import { createDatePicker, type DatePickerControl } from '../date-picker'
import { openMediaPicker } from './media-picker'
import { openArticlePicker } from './article-picker'
import { openOnlineVideoDialog } from './video-dialog'
import { openMusicCardDialog } from './music-card-dialog'
import { onlineVideoDirective } from '../video-embed'
import { createPopover, type Popover } from '../popover'
import { createThemeButton, currentTheme, onThemeChange } from '../theme'
import { cmsSwitch } from '../switch'
import { createLanguageButton, getLocale, onBeforeLocaleChange, t } from '../i18n'
import { clearActiveLeaveGuard, confirmUnsaved, setActiveLeaveGuard, type LeaveGuard } from '../leave-guard'
import {
  localDateString,
  validateArticleFields,
  type ArticleFieldError,
} from '../../shared/article-validation'
import { openHistoryDialog } from '../history-dialog'
import { createOverlay } from '../media-shared'
import { writeTextUndoable } from '../text-write'

type PreviewMode = 'body' | 'full'
type PreviewView = 'desktop' | 'phone'
const PREVIEW_MODE_KEY = 'cms-preview-mode'
const PREVIEW_VIEW_KEY = 'cms-preview-view'
const PHONE_PREVIEW_WIDTH = 390
const PREVIEW_STAGE_PADDING = 16

interface EditorState {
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

interface AppRoot extends HTMLElement {
  __cleanup?: () => void
}

// 自动保存间隔（毫秒）：只在有改动且没有保存在进行时写盘
const AUTOSAVE_INTERVAL = 60_000

export async function renderEditor(root: HTMLElement, path: string) {
  let detail: ArticleDetail
  try {
    detail = await api.get(path)
  } catch (e) {
    root.append(el('div', { class: 'cms-error' }, [escapeHtml((e as Error).message)]))
    return
  }

  const langs = Object.keys(detail.files)
  const initialLang = langs.includes('zh-cn') ? 'zh-cn' : langs[0] || 'zh-cn'
  const file = detail.files[initialLang] || { content: '', data: emptyData(detail.path) }

  const state: EditorState = {
    path: detail.path,
    lang: initialLang,
    detail,
    data: { ...file.data },
    body: normalizeBody(file.content),
    snapshot: '',
    dirty: false,
    saving: false,
    previewTimer: 0,
    previewSeq: 0,
    previewBody: '',
    imageGroups: [],
    previewStyle: '',
    previewReady: false,
    previewPending: false,
    previewHold: false,
    previewDirty: false,
    previewMode: readPreviewMode(),
    previewView: readPreviewView(),
    noteType: 'note',
    linkBlank: false,
    imageLayout: 'auto',
    lineNumbers: null,
    privateOn: !!file.data.password,
    versions: Object.fromEntries(langs.map((lang) => [lang, detail.files[lang]?.version ?? null])),
    conflictBlocked: false,
    seenExternalHash: null,
    uploading: 0,
    serverErrors: {},
  }
  state.snapshot = makeSnapshot(state)

  buildShell(root, state)
  syncForm(state)
  bindTabs(state)
  schedulePreview(state, true)
  checkEmergencyDraft(state)
}

// 编辑器内部统一用 LF 换行：textarea 的 value 会把 CRLF 归一成 LF，
// 而预览返回的图片区间是按提交的正文算出来的，不统一就会错位（拖拽排序依赖字符偏移）
function normalizeBody(text: string) {
  return text.replace(/\r\n?/g, '\n')
}

function emptyData(path: string): FrontmatterData {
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

function makeSnapshot(state: EditorState) {
  return JSON.stringify({ data: state.data, body: state.body })
}

// ---------------- 图标 ----------------
// 顶栏 / 工具栏是纯 icon 按钮（hover 出文字），图标统一 24 视口的线性描边，
// 只有 GitHub 是实心剪影。字形类图标（B / I / fx / ∑ / “）用文字，和参考图一致。
const SVG_NS = 'http://www.w3.org/2000/svg'

const ICONS: Record<string, string> = {
  back: '<path d="M14.5 5.5 8 12l6.5 6.5"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  info: '<path d="M14 3.5H7.5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V8z"/><path d="M14 3.5V8h4"/><path d="M9 12.5h6M9 16.5h4"/>',
  external:
    '<path d="M14 4.5h5.5V10"/><path d="M19 5 12 12"/><path d="M18.5 14v4.5a1.5 1.5 0 0 1-1.5 1.5H6a1.5 1.5 0 0 1-1.5-1.5V8A1.5 1.5 0 0 1 6 6.5h4.5"/>',
  folder:
    '<path d="M3.5 7.5A1.5 1.5 0 0 1 5 6h4l2 2.5h8A1.5 1.5 0 0 1 20.5 10v8A1.5 1.5 0 0 1 19 19.5H5A1.5 1.5 0 0 1 3.5 18z"/>',
  eye: '<path d="M3.5 12S6.8 6 12 6s8.5 6 8.5 6-3.2 6-8.5 6S3.5 12 3.5 12Z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff:
    '<path d="M3.5 12S6.8 6 12 6s8.5 6 8.5 6-3.2 6-8.5 6S3.5 12 3.5 12Z"/><circle cx="12" cy="12" r="3"/><path d="m4.5 4.5 15 15"/>',
  trash:
    '<path d="M4 7h16"/><path d="M9.5 7V4.5h5V7"/><path d="m6.5 7 .9 12.6a1.5 1.5 0 0 0 1.5 1.4h6.2a1.5 1.5 0 0 0 1.5-1.4L17.5 7"/><path d="M10.5 11v6M13.5 11v6"/>',
  save: '<path d="M5.5 4.5h10l3 3v12a1.5 1.5 0 0 1-1.5 1.5H6.5A1.5 1.5 0 0 1 5 19.5v-13.5A1.5 1.5 0 0 1 6.5 4.5z"/><path d="M9 4.5v5h5.5v-5"/><path d="M9 20v-5.5h6V20"/>',
  code: '<path d="m9 8.5-4 3.5 4 3.5"/><path d="m15 8.5 4 3.5-4 3.5"/><path d="m13.5 6.5-3 11"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  image:
    '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="8.5" cy="9.5" r="1.4"/><path d="m4 17 3.9-3.9a1.6 1.6 0 0 1 2.2 0l5.4 5.4"/><path d="m13.6 14.2 2-2a1.6 1.6 0 0 1 2.2 0l2.6 2.6"/>',
  images:
    '<rect x="3" y="7" width="12.5" height="12.5" rx="2"/><path d="M7.5 3.5h9A4 4 0 0 1 20.5 7.5v9"/><circle cx="6.8" cy="10.8" r="1.1"/><path d="m3 16 3-2.8 2.7 2.4"/>',
  stack:
    '<rect x="6.5" y="5.5" width="11" height="14" rx="2"/><path d="M4 8.5v8"/><path d="M20 8.5v8"/>',
  video:
    '<rect x="3" y="5.5" width="13" height="13" rx="2.5"/><path d="m16 10 5-3v10l-5-3"/>',
  quote: '<path d="M6.5 5.5v13"/><path d="M11 7.5h9M11 12h9M11 16.5h5.5"/>',
  codeblock: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="m9.5 10.5-2.2 2 2.2 2"/><path d="m14.5 10.5 2.2 2-2.2 2"/>',
  underline: '<path d="M7 4.5v6.5a5 5 0 0 0 10 0V4.5"/><path d="M5.5 20h13"/>',
  callout: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11.2v5.3"/><path d="M12 7.9h.01"/>',
  chevronDown: '<path d="m7 10 5 5 5-5"/>',
  article:
    '<path d="M6 4.5h8.5L18 8v11.5H6z"/><path d="M14.5 4.5V8H18"/><path d="M9 12h6M9 15.5h4.5"/>',
  // 字形类图标也画成同一套线性路径：衬线字体的 em 框会带上下留白，和其他图标对不齐
  bold: '<path d="M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8"/>',
  italic: '<path d="M19 4.5h-8.5"/><path d="M13.5 19.5H5"/><path d="M15 4.5 9 19.5"/>',
  dollar: '<path d="M12 4.5v15"/><path d="M16 7H10.2a2.7 2.7 0 0 0 0 5.4h3.6a2.7 2.7 0 0 1 0 5.4H8"/>',
  sigma: '<path d="M18.5 8.5v-3h-13l6.5 6.5-6.5 6.5h13v-3"/>',
  quoteMark:
    '<circle class="ic-solid" cx="7.9" cy="9.6" r="2.7"/><path class="ic-solid" d="M5.8 11.2 4.9 15.6 8.3 12.8z"/><circle class="ic-solid" cx="16.9" cy="9.6" r="2.7"/><path class="ic-solid" d="M14.8 11.2 13.9 15.6 17.3 12.8z"/>',
  more: '<circle class="ic-solid" cx="6" cy="12" r="1.35"/><circle class="ic-solid" cx="12" cy="12" r="1.35"/><circle class="ic-solid" cx="18" cy="12" r="1.35"/>',
  typst: '<path d="M5 5.5h14"/><path d="M12 5.5v13"/>',
  ruby: '<rect x="5" y="10.5" width="14" height="7.5" rx="2"/><path d="M8.5 6.8h7"/>',
  arrowRight: '<path d="M4.5 12h14"/><path d="m12.5 6 6 6-6 6"/>',
  github:
    '<path d="M12 .3a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2.2c-3.3.7-4-1.6-4-1.6-.6-1.4-1.4-1.8-1.4-1.8-1.1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1.1 1.8 2.8 1.3 3.5 1 .1-.8.4-1.3.8-1.6-2.7-.3-5.5-1.3-5.5-5.9 0-1.3.5-2.4 1.2-3.2-.1-.3-.5-1.5.1-3.2 0 0 1-.3 3.3 1.2a11.5 11.5 0 0 1 6 0C17.3 4.7 18.3 5 18.3 5c.6 1.7.2 2.9.1 3.2.8.8 1.2 1.9 1.2 3.2 0 4.6-2.8 5.6-5.5 5.9.4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6A12 12 0 0 0 12 .3"/>',
  music: '<path d="M9 17.5V6.5l10-2v11"/><circle cx="6.8" cy="17.8" r="2.3"/><circle cx="16.8" cy="15.8" r="2.3"/>',
  rainbow: '<path d="M3.5 17.5a8.5 8.5 0 0 1 17 0"/><path d="M7.5 17.5a4.5 4.5 0 0 1 9 0"/><path d="M10.8 17.5a1.2 1.2 0 0 1 2.4 0"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4.5V11h-6.5"/>',
  history: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
}

// 同一个 18px 盒子里，各图标自带的留白并不一致：链接画得偏大、行内代码偏小，
// 按比例收放一下（只缩放绘制内容，盒子不变）才和其他图标看起来一样重
const ICON_SCALE: Record<string, number> = {
  link: 0.87,
  code: 1.14,
  // GitHub 剪影本身画满 24 视口，比同菜单里的线性图标大一圈
  github: 0.86,
}

function icon(name: string, opts: { filled?: boolean } = {}) {
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('class', 'cms-ic' + (opts.filled ? ' cms-ic--fill' : ''))
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  const scale = ICON_SCALE[name]
  if (scale) svg.style.transform = `scale(${scale})`
  svg.innerHTML = ICONS[name] || ''
  return svg
}

// 顶栏图标按钮：提示文案同时作为 aria-label（按钮本身没有可见文字）
function iconBtn(
  id: string,
  iconName: string,
  tip: string,
  onClick: () => void,
  extra = '',
) {
  const btn = el(
    'button',
    {
      class: 'icon-btn' + (extra ? ' ' + extra : ''),
      id,
      type: 'button',
      'data-tip': tip,
      'aria-label': tip,
      onclick: onClick,
    },
    [],
  )
  btn.append(icon(iconName))
  return btn
}

// ---------------- 快速插入工具栏 ----------------

interface InsertTool {
  wrap?: [string, string]
  template?: string
  linePrefix?: string
}

interface ToolDef extends InsertTool {
  tip: string
  hint?: string
  icon: string
  filled?: boolean
  id?: string
  kind?: 'media' | 'callout' | 'link' | 'video' | 'image' | 'music'
}

// 分组顺序即工具栏里被竖线切开的位置
function toolGroups(): ToolDef[][] {
  return [
    [
      { tip: t('editor.toolBold'), hint: t('editor.hintBold'), icon: 'bold', wrap: ['**', '**'] },
      { tip: t('editor.toolItalic'), hint: t('editor.hintItalic'), icon: 'italic', wrap: ['*', '*'] },
      { tip: t('editor.toolUnderline'), hint: t('editor.hintUnderline'), icon: 'underline', wrap: ['++', '++'] },
    ],
    [
      { tip: t('editor.toolLink'), hint: linkHint(false), icon: 'link', kind: 'link' },
      { tip: t('editor.toolImage'), hint: imageLayoutHint('auto'), icon: 'image', kind: 'image' },
      { tip: t('common.nav.media'), hint: t('editor.hintMedia'), icon: 'images', id: 'tool-media', kind: 'media' },
      { tip: t('editor.toolVideo'), hint: t('editor.hintVideo'), icon: 'video', id: 'tool-video', kind: 'video' },
    ],
    [
      { tip: t('editor.toolQuote'), hint: t('editor.hintQuote'), icon: 'quote', linePrefix: '> ' },
      { tip: t('editor.toolCustomQuote'), hint: ':::quote … :::', icon: 'quoteMark', template: t('editor.quoteTemplate') },
    ],
    [
      { tip: t('editor.toolInlineCode'), hint: '`code`', icon: 'code', wrap: ['`', '`'] },
      { tip: t('editor.toolCodeBlock'), hint: '```lang', icon: 'codeblock', wrap: ['```\n', '\n```'] },
    ],
    [
      { tip: t('editor.toolInlineMath'), hint: '$…$', icon: 'dollar', wrap: ['$', '$'] },
      { tip: t('editor.toolBlockMath'), hint: '$$…$$', icon: 'sigma', wrap: ['$$\n', '\n$$'] },
    ],
    [{ tip: t('editor.toolCallout'), hint: t('editor.calloutHint', { type: 'note' }), icon: 'callout', kind: 'callout' }],
  ]
}

// 博客专属语法收进工具栏末尾的「更多」菜单，避免一行太长
function moreTools(): ToolDef[] {
  return [
    { tip: t('editor.toolTypst'), icon: 'typst', wrap: ['```typst\n', '\n```'], hint: '```typst' },
    { tip: t('editor.toolGithub'), icon: 'github', filled: true, template: '::github{repo="{cur}{sel}{ph:owner/repo}"}', hint: '::github' },
    { tip: t('editor.toolMusic'), icon: 'music', kind: 'music', hint: '::music' },
    { tip: t('editor.toolRuby'), icon: 'ruby', template: t('editor.rubyTemplate'), hint: t('editor.rubyHint') },
    { tip: t('editor.toolFold'), icon: 'eyeOff', wrap: ['!!', '!!'], hint: t('editor.hintFold') },
    { tip: t('editor.toolRainbow'), icon: 'rainbow', wrap: ['==', '=='], hint: t('editor.hintRainbow') },
  ]
}

// 链接两种写法：要不要 target="_blank"（站内文章一般不加，外链一般要加）
function linkHint(blank: boolean) {
  return blank ? t('editor.linkHintBlank') : t('editor.linkHintSame')
}

function linkTemplate(blank: boolean) {
  return blank ? '[{sel}]({cur}https://){target="_blank"}' : '[{sel}]({cur}https://)'
}

function imageLayoutLabel(layout: ImageLayout): string {
  if (layout === 'collage') return t('editor.imageLayoutCollage')
  if (layout === 'stack') return t('editor.imageLayoutStack')
  return t('editor.imageLayoutAuto')
}

function imageLayoutHint(layout: ImageLayout): string {
  return layout === 'auto' ? t('editor.hintImage') : `:::${layout}`
}

// 色点必须和正文里的提示块图标同色：颜色取自 src/styles/markdown-special/admonition.css 的
// .note / .tip / .important / .warning / .caution 图标（data:image/svg 的 fill），改色时两处一起改
const NOTE_TYPES = [
  { value: 'note', label: 'note', color: '#757575' },
  { value: 'tip', label: 'tip', color: '#009400' },
  { value: 'important', label: 'important', color: '#4cb3d4' },
  { value: 'caution', label: 'caution', color: '#e13238' },
  { value: 'warning', label: 'warning', color: '#e6a700' },
]

function buildToolbar(root: HTMLElement, state: EditorState, pop: Popover): HTMLElement {
  const bar = el('div', { class: 'editor-toolbar', id: 'editor-toolbar', role: 'toolbar', 'aria-label': t('editor.toolbarLabel') })
  const getMd = () => document.querySelector('#md-editor') as HTMLTextAreaElement | null

  const toolButton = (def: ToolDef) => {
    const btn = el(
      'button',
      {
        class: 'tool-btn',
        type: 'button',
        id: def.id,
        'data-tip': def.tip,
        'data-tip-hint': def.hint,
        'aria-label': def.tip,
      },
      [],
    )
    btn.append(icon(def.icon, { filled: def.filled }))
    btn.addEventListener('click', () => {
      if (def.kind === 'media') {
        pickMedia(root, state)
        return
      }
      if (def.kind === 'video') {
        pickVideo(root, state)
        return
      }
      if (def.kind === 'callout') {
        insertCallout(getMd(), state.noteType)
        return
      }
      if (def.kind === 'link') {
        applyTool(getMd(), { template: linkTemplate(state.linkBlank) })
        return
      }
      if (def.kind === 'image') {
        handleImageTool(getMd(), state)
        return
      }
      applyTool(getMd(), def)
    })
    return btn
  }

  // 拆分按钮：左边主按钮用「当前选项」插入，右边箭头换选项。
  // 菜单锚在整颗拆分按钮上（不是箭头），下拉面板才会和按钮左边对齐
  const splitButton = (
    def: ToolDef,
    caret: { tip: string; hint: string; aria: string },
    onCaret: (anchor: HTMLElement, main: HTMLButtonElement) => void,
  ) => {
    const main = toolButton(def)
    const caretBtn = el(
      'button',
      {
        class: 'tool-caret',
        type: 'button',
        'data-tip': caret.tip,
        'data-tip-hint': caret.hint,
        'aria-label': caret.aria,
      },
      [icon('chevronDown')],
    )
    const wrap = el('div', { class: 'tool-split' }, [main, caretBtn])
    caretBtn.addEventListener('click', () => onCaret(wrap, main))
    return wrap
  }

  toolGroups().forEach((group, i) => {
    if (i > 0) bar.append(el('span', { class: 'tool-sep' }))
    for (const def of group) {
      if (def.kind === 'callout') {
        const wrap = splitButton(
          def,
          { tip: t('editor.noteTypeTitle'), hint: 'note / tip / important / caution / warning', aria: t('editor.chooseNoteType') },
          (anchor, main) => openNoteTypes(pop, anchor, main, state),
        )
        // 主按钮的提示跟着当前类型变
        wrap.querySelector('.tool-btn')?.setAttribute('data-tip-hint', t('editor.calloutHint', { type: state.noteType }))
        bar.append(wrap)
        continue
      }
      if (def.kind === 'video') {
        const wrap = splitButton(
          def,
          {
            tip: t('editor.videoModeTitle'),
            hint: t('editor.videoModesHint'),
            aria: t('editor.chooseVideoMode'),
          },
          (anchor) => openVideoModes(pop, anchor, state, root),
        )
        bar.append(wrap)
        continue
      }
      if (def.kind === 'link') {
        bar.append(
          splitButton(
            def,
            { tip: t('editor.linkModeTitle'), hint: t('editor.linkModesHint'), aria: t('editor.chooseLinkMode') },
            (anchor, main) => openLinkMode(pop, anchor, main, state, root),
          ),
        )
        continue
      }
      if (def.kind === 'image') {
        const wrap = splitButton(
          def,
          { tip: t('editor.imageLayoutTitle'), hint: t('editor.imageLayoutModesHint'), aria: t('editor.chooseImageLayout') },
          (anchor, main) => openImageLayouts(pop, anchor, main, state),
        )
        wrap.querySelector('.tool-btn')?.setAttribute('data-tip-hint', imageLayoutHint(state.imageLayout))
        bar.append(wrap)
        continue
      }
      bar.append(toolButton(def))
    }
  })

  const more = el(
    'button',
    {
      class: 'tool-btn',
      id: 'tool-more',
      type: 'button',
      'data-tip': t('editor.moreSyntax'),
      'data-tip-hint': t('editor.moreSyntaxHint'),
      'aria-label': t('editor.moreSyntax'),
      'aria-haspopup': 'menu',
    },
    [icon('more')],
  )
  more.addEventListener('click', () => {
    pop.open(
      more,
      (box) => {
        box.append(el('div', { class: 'cms-pop-head' }, [t('editor.blogSyntax')]))
        for (const def of moreTools()) {
          box.append(
            popItem(pop, def.tip, def.hint || '', icon(def.icon, { filled: def.filled }), () => {
              if (def.kind === 'music') {
                pickMusic(root)
                return
              }
              applyTool(getMd(), def)
            }),
          )
        }
      },
    )
  })

  // 「更多」紧跟在最后一个动作后面（不贴右边缘），和左边一样只隔一条竖线
  bar.append(el('span', { class: 'tool-sep' }), more)
  return bar
}

// 在光标处插入 / 包裹选中文本，随后触发 input 事件更新状态与预览
function applyTool(md: HTMLTextAreaElement | null, tool: InsertTool, range?: EditorSelection) {
  if (!md) return
  if (!tool.wrap && !tool.template && !tool.linePrefix) return
  const start = range ? range.start : md.selectionStart
  const end = range ? range.end : md.selectionEnd
  const sel = md.value.slice(start, end)

  // 行前缀工具（引用 > ）：按行处理，不能把多行选中压成一行
  if (tool.linePrefix) {
    const prefix = tool.linePrefix
    const lineStart = md.value.lastIndexOf('\n', start - 1) + 1
    if (start === end) {
      const caret = start + prefix.length
      writeEditorText(md, { start: lineStart, end: lineStart, text: prefix }, { start: caret, end: caret })
    } else {
      const block = md.value.slice(lineStart, end)
      const prefixed = block
        .split('\n')
        .map((line) => prefix + line)
        .join('\n')
      const caret = lineStart + prefixed.length
      writeEditorText(md, { start: lineStart, end, text: prefixed }, { start: caret, end: caret })
    }
    return
  }

  let text: string
  let caret: number // 插入后光标相对插入文本的偏移
  if (tool.wrap) {
    const [before, after] = tool.wrap
    text = before + sel + after
    caret = sel.length ? text.length : before.length
  } else {
    const t = tool.template as string
    const hasSel = sel.length > 0
    // {ph:占位词} 仅在无选中时保留，避免与选中内容叠加；{cur} 用哨兵标记后定位光标
    const sentinel = '\u0000'
    const withCur = t.replace('{sel}', hasSel ? sel : '').replace('{cur}', sentinel)
    const resolved = withCur.replace(/\{ph:([^}]*)\}/g, hasSel ? '' : '$1')
    const curIdx = resolved.indexOf(sentinel)
    text = resolved.replace(sentinel, '')
    // 有 {cur} 就落在它标记的位置（链接 / 图片 / 注音等参数处），没有则落在末尾
    caret = curIdx >= 0 ? curIdx : text.length
  }

  writeEditorText(md, { start, end, text }, { start: start + caret, end: start + caret })
}

function insertCallout(md: HTMLTextAreaElement | null, type: string, range?: EditorSelection) {
  applyTool(md, { template: t('editor.calloutTemplate', { type }) }, range)
}

// 工具栏图片主按钮：光标/选区在多张图片上时按当前样式加框或移除，否则走原来的单图插入模板
function handleImageTool(md: HTMLTextAreaElement | null, state: EditorState) {
  if (!md) return
  const res = applyImageLayout(md.value, md.selectionStart, md.selectionEnd, state.imageLayout)
  if ('patch' in res) {
    if (res.changed) applyTextPatch(md, res.patch)
    return
  }
  if (res.status === 'too-few') {
    toast(t('editor.imageLayoutTooFew'), 'error')
    return
  }
  if (res.status === 'noop') return
  // not-images：保留旧行为，把选中的文字当作 alt 插入单张图片
  applyTool(md, { template: t('editor.imageTemplate') })
}

interface EditorSelection {
  start: number
  end: number
}

function captureEditorSelection(md: HTMLTextAreaElement): EditorSelection {
  return { start: md.selectionStart, end: md.selectionEnd }
}

function focusEditorSelection(md: HTMLTextAreaElement, range: EditorSelection) {
  md.focus({ preventScroll: true })
  md.setSelectionRange(range.start, range.end)
}

/**
 * 统一的程序化改写入口。用 execCommand('insertText') 而不是 setRangeText：
 * 前者进入浏览器原生撤销栈，快捷栏操作之后按 Ctrl+Z 才能撤回（拖动排序用的也是它）。
 * execCommand 需要焦点在 textarea 上；写完后恢复预期选区与滚动位置，不跳版。
 * 浏览器不支持时退回 setRangeText，并手动补 input 事件，至少保证内容正确。
 */
function writeEditorText(
  md: HTMLTextAreaElement,
  patch: { start: number; end: number; text: string },
  selection: EditorSelection,
) {
  writeTextUndoable(md, patch, selection)
}

// 统一的选区改写：替换文本、恢复选区（状态栏 / 预览 / 行号都靠 input 更新）
function applyTextPatch(md: HTMLTextAreaElement, patch: TextPatch) {
  writeEditorText(md, patch, { start: patch.selectionStart, end: patch.selectionEnd })
}

// 图片排版样式：选择后立即应用到选中的图片块并切换当前模式
function openImageLayouts(pop: Popover, anchor: HTMLElement, main: HTMLButtonElement, state: EditorState) {
  openChoices(pop, anchor, {
    head: t('editor.imageLayoutTitle'),
    current: state.imageLayout,
    items: [
      { value: 'auto', label: t('editor.imageLayoutAuto'), note: t('editor.imageLayoutAutoNote'), icon: 'image' },
      { value: 'collage', label: t('editor.imageLayoutCollage'), note: ':::collage', icon: 'images' },
      { value: 'stack', label: t('editor.imageLayoutStack'), note: ':::stack', icon: 'stack' },
    ],
    onPick: (value) => {
      const layout = value as ImageLayout
      state.imageLayout = layout
      main.setAttribute('data-tip-hint', imageLayoutHint(layout))
      const md = document.querySelector('#md-editor') as HTMLTextAreaElement | null
      const res = md ? applyImageLayout(md.value, md.selectionStart, md.selectionEnd, layout) : null
      if (res && 'patch' in res) {
        if (md && res.changed) applyTextPatch(md, res.patch)
        toast(t('editor.imageLayoutApplied', { layout: imageLayoutLabel(layout) }))
        return
      }
      if (res && res.status === 'too-few') {
        toast(t('editor.imageLayoutTooFew'), 'error')
        return
      }
      toast(t('editor.imageLayoutToast', { layout: imageLayoutLabel(layout) }))
    },
  })
}

// 提示块类型菜单：选中的类型会成为主按钮的插入类型
// 菜单锚在整颗拆分按钮上，所以面板左边和按钮左边对齐（不是跟着箭头走）
function openNoteTypes(pop: Popover, anchor: HTMLElement, main: HTMLButtonElement, state: EditorState) {
  const md = document.querySelector('#md-editor') as HTMLTextAreaElement | null
  const range = md ? captureEditorSelection(md) : null
  openChoices(pop, anchor, {
    head: t('editor.noteTypeTitle'),
    current: state.noteType,
    items: NOTE_TYPES,
    onPick: (value) => {
      state.noteType = value
      main.setAttribute('data-tip-hint', t('editor.calloutHint', { type: value }))
      if (md && range) {
        const res = applyCalloutType(md.value, range.start, range.end, value)
        if (res) {
          // 光标 / 选区内已有提示块：切换类型，不重复插入
          if (res.changed) applyTextPatch(md, res.patch)
          else focusEditorSelection(md, range)
        } else {
          // 没有既有提示块：直接在记录的选区插入所选类型，免去再点一次主按钮
          insertCallout(md, value, range)
        }
      }
      toast(t('editor.noteTypeToast', { type: value }))
    },
  })
}

// 视频来源菜单：主按钮保留本地媒体库，下拉提供在线视频入口
function openVideoModes(pop: Popover, anchor: HTMLElement, state: EditorState, root: HTMLElement) {
  pop.open(anchor, (box) => {
    box.append(el('div', { class: 'cms-pop-head' }, [t('editor.videoModeTitle')]))
    box.append(
      popItem(pop, t('editor.videoLocal'), t('editor.videoLocalNote'), icon('video'), () => {
        pickVideo(root, state)
      }),
    )
    box.append(
      popItem(pop, t('editor.videoOnline'), t('editor.videoOnlineNote'), icon('link'), () => {
        pickOnlineVideo(root)
      }),
    )
  })
}

// 链接打开方式：站内文章一般当前页，外链一般要 target="_blank"；下方可直接挑已发布文章
function openLinkMode(
  pop: Popover,
  anchor: HTMLElement,
  main: HTMLButtonElement,
  state: EditorState,
  root: HTMLElement,
) {
  const md = document.querySelector('#md-editor') as HTMLTextAreaElement | null
  const range = md ? captureEditorSelection(md) : null
  pop.open(anchor, (box) => {
    box.append(el('div', { class: 'cms-pop-head' }, [t('editor.linkModeTitle')]))
    const items: ChoiceItem[] = [
      { value: 'same', label: t('editor.linkOpenSame'), icon: 'arrowRight' },
      { value: 'blank', label: t('editor.linkOpenBlank'), note: '_blank', icon: 'external' },
    ]
    for (const item of items) {
      const row = popItem(pop, item.label, item.note || '', icon(item.icon || 'chevronDown'), () => {
        state.linkBlank = item.value === 'blank'
        main.setAttribute('data-tip-hint', linkHint(state.linkBlank))
        if (md && range) {
          const res = applyLinkTargetMode(md.value, range.start, range.end, state.linkBlank)
          if (res) {
            // 光标 / 选区已有链接：只切换打开方式
            if (res.changed) applyTextPatch(md, res.patch)
            else focusEditorSelection(md, range)
          } else {
            // 没有既有链接：直接按所选方式插入，免去再点一次主按钮
            applyTool(md, { template: linkTemplate(state.linkBlank) }, range)
          }
        }
        toast(state.linkBlank ? t('editor.linkToastBlank') : t('editor.linkToastSame'))
      })
      if (item.value === (state.linkBlank ? 'blank' : 'same')) {
        row.append(el('span', { class: 'cms-pop-current' }, [t('editor.current')]))
      }
      box.append(row)
    }
    box.append(el('div', { class: 'cms-pop-sep', role: 'separator' }))
    box.append(
      popItem(pop, t('editor.pickArticle'), '', icon('article'), () => pickArticleLink(root, state, range || undefined)),
    )
  })
}

// 从已发布文章里选择：用光标处 / 选中的正文插入站内链接
function pickArticleLink(root: HTMLElement, state: EditorState, range?: EditorSelection) {
  const md = document.querySelector('#md-editor') as HTMLTextAreaElement | null
  if (!md) return
  const start = range ? range.start : md.selectionStart
  const end = range ? range.end : md.selectionEnd
  openArticlePicker({
    root,
    currentPath: state.path,
    currentLang: state.lang,
    selected: md.value.slice(start, end),
    blank: state.linkBlank,
    onPick: (markdown) => insertMarkdown(md, markdown, start, end),
  })
}

interface ChoiceItem {
  value: string
  label: string
  // 右侧语法提示
  note?: string
  // 左边是色点（提示块类型）还是图标（链接打开方式）
  color?: string
  icon?: string
}

// 拆分按钮共用的选项菜单
function openChoices(
  pop: Popover,
  anchor: HTMLElement,
  opts: { head: string; current: string; items: ChoiceItem[]; onPick: (value: string) => void },
) {
  pop.open(anchor, (box) => {
    box.append(el('div', { class: 'cms-pop-head' }, [opts.head]))
    for (const item of opts.items) {
      let lead: Node
      if (item.color) {
        const dot = el('span', { class: 'cms-pop-dot' })
        dot.style.color = item.color
        lead = dot
      } else {
        lead = icon(item.icon || 'chevronDown')
      }
      const row = popItem(pop, item.label, item.note || '', lead, () => opts.onPick(item.value))
      if (item.value === opts.current) row.append(el('span', { class: 'cms-pop-current' }, [t('editor.current')]))
      box.append(row)
    }
  })
}

// ---------------- 工具提示 ----------------
// 原生 title 延迟长、样式不可控，这里统一画一个深色气泡（提示文案 + 语法示例）
function setupTooltip(): () => void {
  const tip = el('div', { class: 'cms-tip', role: 'tooltip' })
  document.body.append(tip)
  let owner: HTMLElement | null = null
  let timer = 0

  const place = (target: HTMLElement) => {
    const r = target.getBoundingClientRect()
    const t = tip.getBoundingClientRect()
    let left = r.left + r.width / 2 - t.width / 2
    left = Math.max(8, Math.min(left, window.innerWidth - t.width - 8))
    let top = r.bottom + 8
    if (top + t.height > window.innerHeight - 8) top = Math.max(8, r.top - t.height - 8)
    tip.style.left = `${Math.round(left)}px`
    tip.style.top = `${Math.round(top)}px`
  }

  const show = (target: HTMLElement) => {
    const text = target.getAttribute('data-tip')
    if (!text) return
    tip.replaceChildren(el('span', { class: 'cms-tip-text' }, [text]))
    const hint = target.getAttribute('data-tip-hint')
    if (hint) tip.append(el('span', { class: 'cms-tip-hint' }, [hint]))
    owner = target
    tip.classList.add('show')
    place(target)
  }

  const hide = () => {
    clearTimeout(timer)
    owner = null
    tip.classList.remove('show')
  }

  const onOver = (e: MouseEvent) => {
    const target = (e.target as Element | null)?.closest?.('[data-tip]') as HTMLElement | null
    if (!target || target === owner) return
    clearTimeout(timer)
    timer = window.setTimeout(() => show(target), 240)
  }
  const onOut = (e: MouseEvent) => {
    const target = (e.target as Element | null)?.closest?.('[data-tip]') as HTMLElement | null
    if (!target) return
    const next = e.relatedTarget as Node | null
    if (next instanceof Node && target.contains(next)) return
    hide()
  }
  const onFocusIn = (e: FocusEvent) => {
    const target = (e.target as Element | null)?.closest?.('[data-tip]') as HTMLElement | null
    if (target) show(target)
  }

  document.addEventListener('mouseover', onOver)
  document.addEventListener('mouseout', onOut)
  document.addEventListener('focusin', onFocusIn)
  document.addEventListener('focusout', hide)
  document.addEventListener('wheel', hide, { passive: true })
  document.addEventListener('scroll', hide, true)

  return () => {
    clearTimeout(timer)
    document.removeEventListener('mouseover', onOver)
    document.removeEventListener('mouseout', onOut)
    document.removeEventListener('focusin', onFocusIn)
    document.removeEventListener('focusout', hide)
    document.removeEventListener('wheel', hide)
    document.removeEventListener('scroll', hide, true)
    tip.remove()
  }
}

// ---------------- 弹出菜单（更多语法 / 提示块类型） ----------------
// 浮层本体在 src/popover.ts（顶栏的主题菜单也用它），这里只放菜单项

function popItem(pop: Popover, label: string, syntax: string, iconNode: Node, onClick: () => void) {
  const btn = el('button', { class: 'cms-pop-item', type: 'button', role: 'menuitem' }, [
    el('span', { class: 'cms-pop-icon' }, [iconNode]),
    el('span', { class: 'cms-pop-label' }, [label]),
  ])
  if (syntax) btn.append(el('span', { class: 'cms-pop-syntax' }, [syntax]))
  btn.addEventListener('click', () => {
    // 先收起菜单再插入：菜单项本身会随菜单被移除，焦点需要还给编辑器
    pop.close()
    onClick()
  })
  return btn
}

// ---------------- 界面骨架 ----------------

function buildShell(root: HTMLElement, state: EditorState) {
  const pop = createPopover()
  const stopTips = setupTooltip()

  const shell = el('div', { class: 'editor-shell' }, [
    el('header', { class: 'editor-header-bar' }, [
      el('div', { class: 'editor-header' }, [
        el('div', { class: 'eh-left' }, [
          iconBtn('btn-back', 'back', t('editor.backToList'), () => navigate('#/list')),
          el('div', { class: 'eh-doc' }, [
            el('div', { class: 'eh-doc-line' }, [
              el('span', { class: 'eh-title', id: 'doc-title' }, [t('editor.untitled')]),
              el('span', { class: 'eh-chip is-draft', id: 'chip-status' }, [t('editor.draft')]),
              el('span', { class: 'eh-chip is-pin', id: 'chip-pin', hidden: true }, [t('editor.pinned')]),
            ]),
            el('div', { class: 'eh-path', id: 'doc-path' }, [state.path]),
          ]),
        ]),
        el('div', { class: 'eh-center' }, [
          el('div', { class: 'editor-tabs', id: 'lang-tabs' }),
        ]),
        el('div', { class: 'eh-right' }, [
          el('span', { class: 'dirty-badge editor-dirty', id: 'dirty-badge', hidden: true }, [t('editor.unsaved')]),
          el('span', { class: 'autosave-hint', id: 'autosave-hint', hidden: true }, ['']),
          iconBtn('btn-info', 'info', t('editor.articleInfo'), () => openInfo(state)),
          iconBtn('btn-history', 'history', t('editor.history'), () => openEditorHistory(state)),
          iconBtn('btn-reload', 'refresh', t('editor.reload'), () => void reloadFromDisk(state)),
          el('span', { class: 'eh-sep' }),
          iconBtn('btn-open-blog', 'external', t('editor.openInBlog'), () => void openInBlog(state)),
          iconBtn('btn-open-folder', 'folder', t('editor.openFolder'), () => openFolder(state)),
          iconBtn('btn-preview', 'eye', t('editor.hidePreview'), () => togglePreview()),
          el('span', { class: 'eh-sep' }),
          iconBtn('btn-delete', 'trash', t('editor.deleteArticle'), () => doDelete(state), 'danger'),
          iconBtn('btn-save', 'save', t('common.save'), () => doSave(state), 'primary'),
          el('span', { class: 'eh-sep' }),
          createThemeButton(),
          createLanguageButton(),
        ]),
      ]),
    ]),
    el('main', { class: 'editor-main', id: 'editor-main' }, [
      el('section', { class: 'editor-left' }, [
        buildToolbar(root, state, pop),
        el('textarea', {
          class: 'md-editor',
          id: 'md-editor',
          spellcheck: false,
          placeholder:
            t('editor.placeholder'),
        }),
        el('div', { class: 'editor-drop-hint', id: 'editor-drop-hint', hidden: true }, [t('editor.dropHint')]),
        el('div', { class: 'editor-status' }, [
          el('span', { class: 'st-count', id: 'stat-count' }, [t('editor.charCount', { count: 0 })]),
          el('span', { class: 'st-lines', id: 'stat-lines' }, [t('editor.lineCount', { count: 0 })]),
        ]),
      ]),
      el('section', { class: 'editor-right', id: 'editor-right' }, [
        el('div', { class: 'preview-bar' }, [
          el('span', { class: 'preview-title' }, [t('editor.livePreview')]),
          el('div', { class: 'preview-bar-right' }, [
            el('span', { class: 'preview-status', id: 'preview-status' }),
            el('div', {
              class: 'preview-modes',
              role: 'group',
              'aria-label': t('editor.previewModeLabel'),
            }, [
              previewModeButton(state, 'body', t('editor.previewModeBody')),
              previewModeButton(state, 'full', t('editor.previewModeFull')),
            ]),
            el('div', {
              class: 'preview-views',
              role: 'group',
              'aria-label': t('editor.previewViewLabel'),
            }, [
              previewViewButton(
                state,
                'desktop',
                t('editor.previewViewDesktop'),
                t('editor.previewViewDesktopTip'),
              ),
              previewViewButton(
                state,
                'phone',
                t('editor.previewViewPhone'),
                t('editor.previewViewPhoneTip'),
              ),
            ]),
          ]),
        ]),
        el('div', { class: 'preview-stage', id: 'preview-stage' }, [
          el('div', { class: 'preview-device', id: 'preview-device' }, [
            el('iframe', {
              class: 'preview-frame',
              id: 'preview-frame',
              sandbox: 'allow-scripts',
              title: t('editor.previewTitle'),
            }),
          ]),
        ]),
      ]),
    ]),
  ])
  root.append(shell)
  root.append(buildInfoModal(root, state))

  const mdEditor = document.querySelector('#md-editor') as HTMLTextAreaElement | null
  if (mdEditor) state.lineNumbers = attachLineNumbers(mdEditor)

  bindForm(state)

  const offScrollSync = setupScrollSync(state)
  const offPreviewTheme = setupPreviewTheme()
  const offPreviewViewport = setupPreviewViewport(state)
  const offPreviewLinks = setupPreviewLinks()
  const offImageReorder = setupImageReorder(state)
  const offTrap = setupInfoFocusTrap()
  const offPasteDrop = setupImagePasteDrop(state, root)
  const leaveGuard: LeaveGuard = {
    isDirty: () => state.dirty,
    save: () => doSave(state, { navigate: false }),
    discard: () => discardEdits(state),
  }
  setActiveLeaveGuard(leaveGuard)
  const offLocaleGuard = onBeforeLocaleChange(() =>
    state.dirty ? confirmUnsaved(leaveGuard) : true,
  )

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      // 媒体库 / 选图弹窗盖在文章信息弹窗之上：Esc 只关它（由 createOverlay 处理）
      if (document.querySelector('.media-overlay')) return
      if (pop.isOpen) {
        pop.close()
        return
      }
      if (isInfoOpen()) closeInfo()
      return
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault()
      doSave(state)
    }
  }
  const onBeforeUnload = (e: BeforeUnloadEvent) => {
    if (state.dirty) {
      e.preventDefault()
      e.returnValue = ''
    }
  }
  document.addEventListener('keydown', onKey)
  window.addEventListener('beforeunload', onBeforeUnload)

  // 页面隐藏 / 关闭时写入本地应急草稿（visibilitychange / pagehide）
  const onVisibility = () => {
    if (document.hidden) writeEmergencyDraft(state)
  }
  const onPageHide = () => writeEmergencyDraft(state)
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('pagehide', onPageHide)

  // 窗口重新聚焦时检查磁盘上的文件是否被外部修改
  let focusTimer = 0
  const onWindowFocus = () => {
    clearTimeout(focusTimer)
    focusTimer = window.setTimeout(() => void checkExternalChange(state), 250)
  }
  window.addEventListener('focus', onWindowFocus)

  // 自动保存：定时器跟着编辑器界面走，换路由时在 __cleanup 里清掉
  const autosaveTimer = window.setInterval(() => {
    void autoSave(state)
  }, AUTOSAVE_INTERVAL)

  ;(root as AppRoot).__cleanup = () => {
    document.removeEventListener('keydown', onKey)
    window.removeEventListener('beforeunload', onBeforeUnload)
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('pagehide', onPageHide)
    window.removeEventListener('focus', onWindowFocus)
    clearTimeout(focusTimer)
    clearTimeout(state.previewTimer)
    clearInterval(autosaveTimer)
    pop.close()
    stopTips()
    infoCategory?.closePanel()
    infoCategory = null
    infoDate?.closePanel()
    infoDate = null
    offScrollSync()
    offPreviewTheme()
    offPreviewViewport()
    offPreviewLinks()
    offImageReorder()
    offTrap()
    offLocaleGuard()
    offPasteDrop()
    clearActiveLeaveGuard(leaveGuard)
    state.lineNumbers?.destroy()
    state.lineNumbers = null
    closeActiveOverlays()
  }
}

function togglePreview() {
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

function readPreviewMode(): PreviewMode {
  try {
    return localStorage.getItem(PREVIEW_MODE_KEY) === 'full' ? 'full' : 'body'
  } catch {
    return 'body'
  }
}

function previewModeButton(state: EditorState, mode: PreviewMode, label: string): HTMLButtonElement {
  const active = state.previewMode === mode
  return el('button', {
    type: 'button',
    class: 'preview-mode-btn' + (active ? ' is-active' : ''),
    'data-mode': mode,
    'aria-pressed': String(active),
    onclick: () => setPreviewMode(state, mode),
  }, [label]) as HTMLButtonElement
}

function setPreviewMode(state: EditorState, mode: PreviewMode) {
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

function readPreviewView(): PreviewView {
  try {
    return localStorage.getItem(PREVIEW_VIEW_KEY) === 'phone' ? 'phone' : 'desktop'
  } catch {
    return 'desktop'
  }
}

function previewViewButton(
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

function setPreviewView(state: EditorState, view: PreviewView) {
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
function layoutPreviewViewport(state: EditorState) {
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

function setupPreviewViewport(state: EditorState): () => void {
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
function setupPreviewLinks(): () => void {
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

// ---------------- 文章信息弹窗 ----------------

// 分类下拉挂在文章信息弹窗里；syncForm / 切换语言要直接写它的值，所以记在模块级
let infoCategory: ComboSelectControl | null = null
// 发布日期用的是自研日历（src/date-picker.ts）：关闭弹窗 / 换页时要收起面板
let infoDate: DatePickerControl | null = null

function buildInfoModal(root: HTMLElement, state: EditorState) {
  // 分类：自研可输入下拉——点箭头选已有分类，也能直接输入新分类（不再用原生 datalist）
  const category = createComboSelect({
    id: 'f-category',
    placeholder: t('editor.categoryPlaceholder'),
    options: [],
    onChange: (value) => {
      state.data.category = value
      markDirty(state)
    },
  })
  // 输入时就同步：继续打字不会失焦，只等 onChange 的话 Ctrl+S 会漏掉刚输入的分类
  category.input.addEventListener('input', () => {
    delete state.serverErrors.category
    state.data.category = category.value
    markDirty(state)
  })
  infoCategory = category
  // 已有分类作为候选项；拉取失败也不影响手动输入
  api.meta()
    .then((m) => category.setOptions(m.categories.map((c) => ({ value: c.name, label: c.name }))))
    .catch(() => {})

  // 发布日期：自研日历（原生 input[type=date] 的日期面板跟站点风格不搭，深色模式下尤其突兀）
  const pubDate = createDatePicker({ id: 'f-pubdate', value: state.data.pubDate, time: true })
  infoDate = pubDate

  const overlay = el('div', { class: 'cms-modal-overlay info-modal-overlay', id: 'info-modal', hidden: true })
  const panel = el(
    'div',
    { class: 'cms-modal info-modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'info-title' },
    [
      el('div', { class: 'info-head' }, [
        el('div', { class: 'info-head-text' }, [
          el('h2', { class: 'info-title', id: 'info-title' }, [t('editor.articleInfo')]),
          el('p', { class: 'info-sub', id: 'info-sub' }, [`${state.path} · ${state.lang}`]),
        ]),
        iconBtn('info-close', 'close', t('common.close'), () => closeInfo()),
      ]),
      el('div', { class: 'info-body' }, [
        el('div', { class: 'info-grid' }, [
          el('label', { class: 'info-field wide' }, [
            el('span', {}, [t('editor.labelTitle')]),
            el('input', { class: 'input', id: 'f-title' }),
            el('span', { class: 'info-error', id: 'err-title', hidden: true }),
          ]),
          el('label', { class: 'info-field' }, [
            el('span', {}, [t('editor.labelPubDate')]),
            pubDate,
            el('span', { class: 'info-error', id: 'err-pubdate', hidden: true }),
          ]),
          el('div', { class: 'info-field' }, [
            el('span', {}, [t('editor.categoryLabel')]),
            category,
            el('span', { class: 'info-error', id: 'err-category', hidden: true }),
          ]),
          el('label', { class: 'info-field wide' }, [
            el('span', {}, ['slugId']),
            el('input', {
              class: 'input mono',
              id: 'f-slugid',
              placeholder: t('editor.slugPlaceholder'),
            }),
            el('span', { class: 'info-error', id: 'err-slugid', hidden: true }),
          ]),
          el('div', { class: 'info-field wide' }, [
            el('span', {}, [t('editor.labelCover')]),
            el('div', { class: 'cover-row' }, [
              el(
                'button',
                {
                  class: 'cover-thumb',
                  id: 'cover-thumb',
                  type: 'button',
                  title: t('editor.coverPickTitle'),
                  'aria-label': t('editor.coverAria'),
                  onclick: () => pickCover(root, state),
                },
                [
                  el('img', { id: 'cover-img', alt: '', hidden: true }),
                  el('span', { class: 'cover-empty', id: 'cover-empty' }, [t('editor.noCover')]),
                ],
              ),
              el('div', { class: 'cover-side' }, [
                el('input', { class: 'input', id: 'f-image', placeholder: './cover.jpg' }),
                el('div', { class: 'cover-actions' }, [
                  el('button', { class: 'btn btn-sm', id: 'btn-upload', type: 'button', onclick: () => pickFile(state) }, [t('common.upload')]),
                  el('button', { class: 'btn btn-sm', id: 'btn-cover-media', type: 'button', onclick: () => pickCover(root, state) }, [t('common.nav.media')]),
                ]),
                el('span', { class: 'info-error', id: 'err-image', hidden: true }),
              ]),
            ]),
          ]),
          el('label', { class: 'info-field wide' }, [
            el('span', {}, [t('editor.labelDescription')]),
            el('input', { class: 'input', id: 'f-description' }),
            el('span', { class: 'info-error', id: 'err-description', hidden: true }),
          ]),
          el('div', { class: 'info-field wide' }, [
            el('div', { class: 'info-field-head' }, [
              el('span', {}, [t('editor.labelPassword')]),
              // 私密文章是显式选项：不勾选时不会写入 password 字段
              el('label', { class: 'info-toggle-inline' }, [
                cmsSwitch(el('input', { type: 'checkbox', id: 'f-private' })),
                el('span', {}, [t('editor.labelPrivate')]),
              ]),
            ]),
            el('input', {
              class: 'input',
              id: 'f-password',
              autocomplete: 'off',
            }),
            el('span', { class: 'info-error', id: 'err-password', hidden: true }),
          ]),
          el('div', { class: 'info-toggles' }, [
            el('label', { class: 'info-toggle' }, [
              cmsSwitch(el('input', { type: 'checkbox', id: 'f-draft' })),
              el('span', {}, [t('editor.draft')]),
              el('span', { class: 'info-toggle-sub' }, [t('editor.toggleOffline')]),
            ]),
            el('label', { class: 'info-toggle' }, [
              cmsSwitch(el('input', { type: 'checkbox', id: 'f-pintop' })),
              el('span', {}, [t('editor.pinned')]),
              el('span', { class: 'info-toggle-sub' }, [t('editor.toggleListTop')]),
            ]),
          ]),
        ]),
      ]),
      el('div', { class: 'info-foot' }, [
        el('span', { class: 'info-note' }, [t('editor.infoNote')]),
        el('button', { class: 'btn', id: 'info-done', type: 'button', onclick: () => closeInfo() }, [t('common.done')]),
        el('button', { class: 'btn btn-primary', id: 'info-save', type: 'button', onclick: () => void saveInfo(state) }, [t('common.save')]),
      ]),
    ],
  )
  overlay.append(panel)
  overlay.addEventListener('mousedown', (e) => {
    if (e.target === overlay) closeInfo()
  })
  return overlay
}

let infoReturnFocus: HTMLElement | null = null

function isInfoOpen() {
  const overlay = document.querySelector('#info-modal') as HTMLElement | null
  return !!overlay && !overlay.hidden
}

function openInfo(state: EditorState) {
  const overlay = document.querySelector('#info-modal') as HTMLElement | null
  if (!overlay) return
  const sub = overlay.querySelector('#info-sub')
  if (sub) sub.textContent = t('editor.infoModified', { path: state.path, lang: state.lang })
  infoReturnFocus = document.activeElement as HTMLElement | null
  overlay.hidden = false
  const input = overlay.querySelector('#f-title') as HTMLInputElement | null
  if (input) {
    input.focus()
    input.setSelectionRange(input.value.length, input.value.length)
  }
}

function closeInfo() {
  const overlay = document.querySelector('#info-modal') as HTMLElement | null
  if (!overlay || overlay.hidden) return
  overlay.hidden = true
  infoDate?.closePanel()
  if (infoReturnFocus?.isConnected) infoReturnFocus.focus()
  infoReturnFocus = null
}

// 元信息弹窗里的「保存」：把弹窗内已同步到 state 的元信息和当前正文一起写盘，成功后再收起弹窗
async function saveInfo(state: EditorState) {
  const btn = document.querySelector('#info-save') as HTMLButtonElement | null
  if (btn) btn.disabled = true
  try {
    const ok = await doSave(state)
    if (ok) closeInfo()
  } finally {
    if (btn?.isConnected) btn.disabled = false
  }
}

// Tab 在弹窗内首尾循环：弹窗是模态的，焦点不该跑到背后的编辑器里
function trapInfoFocus(e: KeyboardEvent) {
  const overlay = document.querySelector('#info-modal') as HTMLElement | null
  if (!overlay || overlay.hidden || e.key !== 'Tab') return
  // 媒体库 / 选图弹窗盖在信息弹窗之上：焦点交给它，不要在背后的弹窗里循环
  if (document.querySelector('.media-overlay')) return
  const focusables = [...overlay.querySelectorAll<HTMLElement>('button, input, [tabindex]:not([tabindex="-1"])')]
    .filter((n) => !n.hasAttribute('hidden') && n.offsetParent !== null)
  if (!focusables.length) return
  const first = focusables[0]
  const last = focusables[focusables.length - 1]
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault()
    last.focus()
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault()
    first.focus()
  }
}

function setupInfoFocusTrap() {
  document.addEventListener('keydown', trapInfoFocus)
  return () => document.removeEventListener('keydown', trapInfoFocus)
}

// 文章文件夹里的图片走 /blog-content/<文章路径>/<文件>；
// 以 / 开头的是 public 资源，原样引用（CMS 不托管 public，加载失败时缩略图会提示）
function coverUrl(state: EditorState) {
  const raw = (state.data.image || '').trim()
  if (!raw) return ''
  if (/^(?:https?:)?\/\//i.test(raw) || raw.startsWith('data:')) return raw
  if (raw.startsWith('/')) return raw
  const rel = raw.replace(/^\.\//, '')
  const base = state.path.split('/').map(encodeURIComponent).join('/')
  return '/blog-content/' + base + '/' + rel.split('/').map(encodeURIComponent).join('/')
}

function syncCover(state: EditorState) {
  const img = document.querySelector('#cover-img') as HTMLImageElement | null
  const empty = document.querySelector('#cover-empty') as HTMLElement | null
  if (!img || !empty) return
  const src = coverUrl(state)
  if (!src) {
    img.hidden = true
    img.removeAttribute('src')
    empty.hidden = false
    empty.textContent = t('editor.noCover')
    return
  }
  img.hidden = false
  empty.hidden = true
  img.src = src
  img.onload = () => {
    img.hidden = false
    empty.hidden = true
  }
  img.onerror = () => {
    img.hidden = true
    empty.hidden = false
    empty.textContent = t('editor.coverPreviewFailed')
  }
}

// 预览文档的深浅色：srcdoc 里预置 <html data-theme>（首帧就是对的颜色，不会先白一下），
// 切换主题时直接 postMessage 给 iframe（打补丁，不重建文档、不重新加载字体与图片）
function setupPreviewTheme(): () => void {
  const frame = document.querySelector('#preview-frame') as HTMLIFrameElement | null
  if (!frame) return () => {}
  return onThemeChange((theme) => {
    frame.contentWindow?.postMessage({ type: 'cms-theme', theme }, '*')
  })
}

// 把当前主题写进预览文档的 <html>
function withTheme(doc: string): string {
  return doc.replace('<html>', `<html data-theme="${currentTheme()}">`)
}

// 编辑区（textarea）与预览（iframe）按滚动比例双向同步
// 跨源 iframe 只能通过 postMessage 通信：iframe 内部脚本见 server/preview-sync.js
function setupScrollSync(state: EditorState): () => void {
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

// ---------------- 预览里的图片拖拽排序 ----------------
// iframe 只负责手势与视觉顺序，真正的改写在这里：把新顺序写回 Markdown 源码
function setupImageReorder(state: EditorState): () => void {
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

function applyImageReorder(state: EditorState, gid: number, order: number[]) {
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
function writeBodyPatch(md: HTMLTextAreaElement, patch: { start: number; end: number; text: string }) {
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

// ---------------- 事件绑定 ----------------


// ---------------- 字段校验 ----------------

const FIELD_ERROR_IDS: Record<string, string> = {
  title: 'err-title',
  pubDate: 'err-pubdate',
  slugId: 'err-slugid',
  image: 'err-image',
  password: 'err-password',
  description: 'err-description',
  category: 'err-category',
  pinTop: 'err-pintop',
  draft: 'err-draft',
}

const INPUT_FIELD_MAP: Record<string, string> = {
  'f-title': 'title',
  'f-pubdate': 'pubDate',
  'f-slugid': 'slugId',
  'f-image': 'image',
  'f-password': 'password',
  'f-description': 'description',
  'f-category': 'category',
  'f-pintop': 'pinTop',
  'f-draft': 'draft',
}

function validationText(err: ArticleFieldError) {
  return t((('editor.validation.' + err.code) as never) as Parameters<typeof t>[0], err.params)
}

function renderEditorValidation(state: EditorState): ArticleFieldError[] {
  for (const id of Object.values(FIELD_ERROR_IDS)) {
    const node = document.getElementById(id)
    if (node) {
      node.textContent = ''
      node.hidden = true
    }
  }
  const errors = validateArticleFields(state.data as unknown as Record<string, unknown>)
  const shown = new Set<string>()
  for (const err of errors) {
    const id = FIELD_ERROR_IDS[err.field]
    if (!id) continue
    const node = document.getElementById(id)
    if (!node) continue
    node.textContent = validationText(err)
    node.hidden = false
    shown.add(err.field)
  }
  for (const [field, message] of Object.entries(state.serverErrors)) {
    if (!message || shown.has(field)) continue
    const node = document.getElementById(FIELD_ERROR_IDS[field] || '')
    if (!node) continue
    node.textContent = message
    node.hidden = false
    shown.add(field)
  }
  const info = document.getElementById('info-modal')
  if (info) info.dataset.hasErrors = errors.length || Object.values(state.serverErrors).some(Boolean) ? 'true' : 'false'
  return errors
}

function focusEditorField(field: string) {
  if (field === 'category') {
    infoCategory?.input.focus()
    return
  }
  const inputId = Object.entries(INPUT_FIELD_MAP).find(([, value]) => value === field)?.[0]
  if (!inputId) return
  const node = document.getElementById(inputId) as HTMLElement | null
  node?.focus()
  if (node instanceof HTMLInputElement) node.select?.()
}

function firstEditorError(state: EditorState): { field: string; message: string } | null {
  const errors = validateArticleFields(state.data as unknown as Record<string, unknown>)
  for (const err of errors) {
    return { field: err.field, message: validationText(err) }
  }
  for (const [field, message] of Object.entries(state.serverErrors)) {
    if (message) return { field, message }
  }
  return null
}


function bindForm(state: EditorState) {
  const on = (id: string, evt: string, fn: (e: Event) => void) => {
    document.querySelector(`#${id}`)?.addEventListener(evt, fn)
  }
  const textInputs: [string, (v: string) => void][] = [
    ['f-title', (v) => { state.data.title = v; markDirty(state); syncHeader(state) }],
    ['f-pubdate', (v) => { state.data.pubDate = v; markDirty(state) }],
    ['f-slugid', (v) => { state.data.slugId = v; markDirty(state) }],
    ['f-image', (v) => { state.data.image = v; markDirty(state); syncCover(state) }],
    ['f-description', (v) => { state.data.description = v; markDirty(state) }],
    ['f-password', (v) => { state.data.password = v; markDirty(state) }],
  ]
  for (const [id, fn] of textInputs) {
    on(id, 'input', (e) => {
      const field = INPUT_FIELD_MAP[id]
      if (field) delete state.serverErrors[field]
      fn((e.target as HTMLInputElement).value)
    })
  }
  on('f-private', 'change', (e) => {
    setPrivateMode(state, (e.target as HTMLInputElement).checked)
  })
  on('f-draft', 'change', (e) => {
    state.data.draft = (e.target as HTMLInputElement).checked
    markDirty(state)
    syncHeader(state)
  })
  on('f-pintop', 'change', (e) => {
    state.data.pinTop = (e.target as HTMLInputElement).checked ? 1 : 0
    markDirty(state)
    syncHeader(state)
  })
  const md = document.querySelector('#md-editor') as HTMLTextAreaElement
  md.addEventListener('input', () => {
    state.body = md.value
    markDirty(state)
    updateStats(state)
  })
}

function syncForm(state: EditorState) {
  const set = (id: string, v: string | number | boolean) => {
    const node = document.querySelector(`#${id}`) as HTMLInputElement | null
    if (!node) return
    if (node.type === 'checkbox') node.checked = !!v
    else node.value = String(v ?? '')
  }
  set('f-title', state.data.title)
  set('f-pubdate', state.data.pubDate)
  set('f-slugid', state.data.slugId)
  set('f-image', state.data.image)
  set('f-description', state.data.description)
  set('f-password', state.data.password || '')
  set('f-draft', state.data.draft)
  set('f-pintop', !!state.data.pinTop)
  // 分类是自研下拉：走 .value 才会同步它内部的「已采用」值
  if (infoCategory) infoCategory.value = state.data.category || ''
  else set('f-category', state.data.category)
  syncPrivateField(state)
  const md = document.querySelector('#md-editor') as HTMLTextAreaElement | null
  if (md) {
    md.value = state.body
    state.lineNumbers?.refresh()
  }
  syncHeader(state)
  syncCover(state)
  updateStats(state)
  renderEditorValidation(state)
}

// 私密文章开关：关掉时密码框灰显不可输入，password 字段也从 frontmatter 里移除
function syncPrivateField(state: EditorState) {
  const box = document.querySelector('#f-private') as HTMLInputElement | null
  const input = document.querySelector('#f-password') as HTMLInputElement | null
  if (box) box.checked = state.privateOn
  if (!input) return
  if (!state.privateOn) input.value = ''
  input.disabled = !state.privateOn
  input.placeholder = state.privateOn
    ? t('editor.privatePlaceholderOn')
    : t('editor.privatePlaceholderOff')
}

function setPrivateMode(state: EditorState, on: boolean) {
  if (state.privateOn === on) return
  state.privateOn = on
  if (on) {
    // 只有开启私密才创建 password 字段，先放一个空值，保存前必须填上
    state.data.password = ''
  } else {
    delete state.data.password
  }
  syncPrivateField(state)
  markDirty(state)
  if (on) (document.querySelector('#f-password') as HTMLInputElement | null)?.focus()
}

// 顶栏左侧：标题、草稿 / 置顶状态、文章路径（配置栏收进弹窗后，这些信息靠顶栏外显）
function syncHeader(state: EditorState) {
  const title = document.querySelector('#doc-title')
  if (title) title.textContent = state.data.title || state.path.split('/').pop() || t('editor.untitled')
  const chip = document.querySelector('#chip-status') as HTMLElement | null
  if (chip) {
    chip.textContent = state.data.draft ? t('editor.draft') : t('editor.published')
    chip.classList.toggle('is-draft', !!state.data.draft)
    chip.classList.toggle('is-live', !state.data.draft)
  }
  const pin = document.querySelector('#chip-pin') as HTMLElement | null
  if (pin) pin.hidden = !state.data.pinTop
  const path = document.querySelector('#doc-path')
  if (path) path.textContent = state.path
}

function updateStats(state: EditorState) {
  const count = document.querySelector('#stat-count')
  if (count) count.textContent = t('editor.charCount', { count: state.body.length })
  const lines = document.querySelector('#stat-lines')
  if (lines) lines.textContent = t('editor.lineCount', { count: state.body ? state.body.split('\n').length : 0 })
}

// ---------------- 语言版本切换 ----------------

function bindTabs(state: EditorState) {
  const tabs = document.querySelector('#lang-tabs')
  if (!tabs) return
  tabs.innerHTML = ''
  for (const lang of ['zh-cn', 'en']) {
    const exists = !!state.detail.files[lang]
    tabs.append(
      el('button', {
        class: 'tab' + (lang === state.lang ? ' active' : '') + (exists ? '' : ' tab-new'),
        onclick: () => switchLang(state, lang),
      }, [`${lang}${exists ? '' : ' ＋'}`]),
    )
  }
}

function switchLang(state: EditorState, lang: string) {
  if (lang === state.lang) return
  const prevLang = state.lang
  const guard: LeaveGuard = {
    isDirty: () => state.dirty,
    save: () => doSave(state, { navigate: false }),
    discard: () => {
      clearEmergencyDraft(state.path, prevLang)
      state.serverErrors = {}
      state.snapshot = makeSnapshot(state)
      state.dirty = false
    },
  }
  void confirmUnsaved(guard).then((ok) => {
    if (!ok) return
    state.lang = lang
    const file = state.detail.files[lang]
    state.data = file ? { ...file.data } : emptyData(state.path)
    state.body = file ? normalizeBody(file.content) : ''
    // 私密开关跟着语言版本的 frontmatter 走
    state.privateOn = !!state.data.password
    state.serverErrors = {}
    state.conflictBlocked = false
    state.seenExternalHash = null
    state.snapshot = makeSnapshot(state)
    state.dirty = false
    const badge = document.querySelector('#dirty-badge') as HTMLElement | null
    if (badge) badge.hidden = true
    // 自动保存时间属于上一个语言版本，切换后不再展示
    const hint = document.querySelector('#autosave-hint') as HTMLElement | null
    if (hint) hint.hidden = true
    syncForm(state)
    bindTabs(state)
    schedulePreview(state, true)
    checkEmergencyDraft(state)
  })
}

// ---------------- 实时预览 ----------------

function markDirty(state: EditorState) {
  state.dirty = makeSnapshot(state) !== state.snapshot
  const badge = document.querySelector('#dirty-badge') as HTMLElement | null
  if (badge) badge.hidden = !state.dirty
  renderEditorValidation(state)
  schedulePreview(state)
}

function schedulePreview(state: EditorState, immediate = false) {
  clearTimeout(state.previewTimer)
  state.previewTimer = window.setTimeout(() => renderPreview(state), immediate ? 0 : 500)
}

async function renderPreview(state: EditorState) {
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
function paintPreview(state: EditorState, frame: HTMLIFrameElement, res: PreviewResult) {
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

// ---------------- 离开 / 应急草稿 ----------------
// ---------------- 离开 / 应急草稿 ----------------

const EMERGENCY_PREFIX = 'cms-emergency-draft:'

function emergencyKey(path: string, lang: string) {
  return `${EMERGENCY_PREFIX}${path}:${lang}`
}

function writeEmergencyDraft(state: EditorState) {
  if (!state.dirty || state.saving) return
  try {
    localStorage.setItem(
      emergencyKey(state.path, state.lang),
      JSON.stringify({
        path: state.path,
        lang: state.lang,
        data: state.data,
        body: state.body,
        savedAt: Date.now(),
      }),
    )
  } catch {
    /* localStorage 不可用时放弃应急草稿 */
  }
}

function clearEmergencyDraft(path: string, lang: string) {
  try {
    localStorage.removeItem(emergencyKey(path, lang))
  } catch {
    /* ignore */
  }
}

function readEmergencyDraft(path: string, lang: string): { data: FrontmatterData; body: string } | null {
  try {
    const raw = localStorage.getItem(emergencyKey(path, lang))
    if (!raw) return null
    const parsed = JSON.parse(raw) as { data?: FrontmatterData; body?: string }
    if (!parsed || typeof parsed !== 'object' || !parsed.data || typeof parsed.body !== 'string') return null
    return { data: parsed.data, body: parsed.body }
  } catch {
    return null
  }
}

function checkEmergencyDraft(state: EditorState) {
  const draft = readEmergencyDraft(state.path, state.lang)
  if (!draft) return
  const same =
    JSON.stringify({ data: draft.data, body: normalizeBody(draft.body) }) === makeSnapshot(state)
  if (same) {
    clearEmergencyDraft(state.path, state.lang)
    return
  }
  // 用 setTimeout 让首屏先渲染完成再弹确认
  window.setTimeout(() => {
    if (!window.confirm(t('editor.emergencyFound'))) {
      clearEmergencyDraft(state.path, state.lang)
      return
    }
    state.data = { ...draft.data }
    state.body = normalizeBody(draft.body)
    state.privateOn = !!state.data.password
    state.serverErrors = {}
    syncForm(state)
    markDirty(state)
    schedulePreview(state, true)
    toast(t('editor.emergencyRestored'))
  }, 0)
}

function discardEdits(state: EditorState) {
  clearEmergencyDraft(state.path, state.lang)
  state.serverErrors = {}
  state.conflictBlocked = false
  state.snapshot = makeSnapshot(state)
  state.dirty = false
  const badge = document.querySelector('#dirty-badge') as HTMLElement | null
  if (badge) badge.hidden = true
  const hint = document.querySelector('#autosave-hint') as HTMLElement | null
  if (hint) hint.hidden = true
}

// 文件夹因 slugId 改名挪走后，地址栏与 main.ts 的当前路由记录一起对齐（不重建编辑器）
function syncUrlAfterMove(newPath: string) {
  history.replaceState(null, '', `#/edit/${encodePath(newPath)}`)
  window.dispatchEvent(new Event('cms:hash-synced'))
}

// ---------------- 冲突检测与处理 ----------------

type ConflictChoice = 'local' | 'disk' | 'cancel'

function openConflictDialog(conflict: SaveConflict): Promise<ConflictChoice> {
  return new Promise((resolve) => {
    const returnFocus = document.activeElement as HTMLElement | null
    const overlay = el('div', { class: 'cms-modal-overlay conflict-overlay' })
    let settled = false

    const finish = (choice: ConflictChoice) => {
      if (settled) return
      settled = true
      document.removeEventListener('keydown', onKey, true)
      overlay.remove()
      if (returnFocus?.isConnected) returnFocus.focus()
      resolve(choice)
    }

    const cancelBtn = el('button', {
      class: 'btn',
      id: 'conflict-cancel',
      type: 'button',
      onclick: () => finish('cancel'),
    }, [t('conflict.cancel')])

    const diskBtn = conflict.current
      ? el('button', {
          class: 'btn',
          id: 'conflict-disk',
          type: 'button',
          onclick: () => finish('disk'),
        }, [t('conflict.loadDisk')])
      : null

    const keepBtn = el('button', {
      class: 'btn btn-primary',
      id: 'conflict-keep',
      type: 'button',
      onclick: () => finish('local'),
    }, [t('conflict.keepLocal')])

    const preview = el('pre', { class: 'conflict-preview' })
    if (conflict.current) {
      const d = conflict.current.data
      preview.textContent =
        `${d?.title || ''}${d?.pubDate ? ' · ' + d.pubDate : ''}\n\n` +
        conflict.current.content.slice(0, 1600)
      preview.hidden = false
    } else {
      preview.hidden = true
    }

    const panel = el('div', {
      class: 'cms-modal conflict-modal',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'conflict-title',
    }, [
      el('div', { class: 'leave-head' }, [
        el('h2', { class: 'leave-title', id: 'conflict-title' }, [t('conflict.title')]),
        el('p', { class: 'leave-message' }, [
          conflict.current
            ? t('conflict.message', { path: conflict.path, lang: conflict.lang })
            : t('conflict.deleted'),
        ]),
      ]),
      el('div', { class: 'conflict-body' }, [preview]),
      el('div', { class: 'leave-actions' }, [cancelBtn, diskBtn, keepBtn]),
    ])
    overlay.append(panel)
    overlay.addEventListener('mousedown', (e) => {
      if (e.target === overlay) finish('cancel')
    })

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        finish('cancel')
        return
      }
      if (e.key !== 'Tab') return
      const focusables = [...panel.querySelectorAll<HTMLElement>('button')]
      if (!focusables.length) return
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey, true)
    document.body.append(overlay)
    cancelBtn.focus()
  })
}

function applyDiskFile(
  state: EditorState,
  data: FrontmatterData,
  content: string,
  version?: FileVersion | null,
  detail?: ArticleDetail,
) {
  if (detail) {
    for (const [lang, info] of Object.entries(detail.files)) {
      state.detail.files[lang] = { ...info }
      state.versions[lang] = info.version ?? null
    }
    state.detail.path = detail.path
  }
  state.data = { ...data }
  state.body = normalizeBody(content)
  state.privateOn = !!state.data.password
  state.versions[state.lang] = version ?? null
  state.detail.files[state.lang] = {
    content,
    data: { ...state.data },
    version: version ?? undefined,
  }
  state.snapshot = makeSnapshot(state)
  state.dirty = false
  state.conflictBlocked = false
  state.seenExternalHash = null
  state.serverErrors = {}
  clearEmergencyDraft(state.path, state.lang)
  const badge = document.querySelector('#dirty-badge') as HTMLElement | null
  if (badge) badge.hidden = true
  const hint = document.querySelector('#autosave-hint') as HTMLElement | null
  if (hint) hint.hidden = true
  syncForm(state)
  bindTabs(state)
  schedulePreview(state, true)
}

async function reloadFromDisk(state: EditorState) {
  if (state.dirty && !window.confirm(t('conflict.reloadConfirm'))) return
  try {
    const detail = await api.get(state.path)
    const file = detail.files[state.lang]
    if (!file) {
      toast(t('editor.historyLoadFailed'), 'error')
      return
    }
    applyDiskFile(state, file.data, file.content, file.version ?? null, detail)
    toast(t('conflict.reloaded'))
  } catch (e) {
    toast((e as Error).message, 'error')
  }
}

async function resolveSaveConflict(
  state: EditorState,
  conflict: SaveConflict,
  opts: { auto?: boolean; navigate?: boolean },
): Promise<boolean> {
  state.conflictBlocked = true
  const choice = await openConflictDialog(conflict)
  if (choice === 'local') {
    state.conflictBlocked = false
    return doSave(state, {
      auto: opts.auto,
      navigate: opts.navigate,
      baseVersion: conflict.current?.version ?? null,
    })
  }
  if (choice === 'disk' && conflict.current) {
    applyDiskFile(state, conflict.current.data, conflict.current.content, conflict.current.version)
    toast(t('conflict.loadedDisk'))
    return true
  }
  return false
}

// 窗口聚焦时检查外部修改：没改动就直接同步磁盘内容，有改动就弹冲突选择
async function checkExternalChange(state: EditorState) {
  if (state.saving || state.conflictBlocked || document.querySelector('.conflict-overlay')) return
  const pathAtStart = state.path
  const lang = state.lang
  let detail: ArticleDetail
  try {
    detail = await api.get(pathAtStart)
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) {
      if (!state.dirty || state.seenExternalHash === 'missing') return
      state.seenExternalHash = 'missing'
      const choice = await openConflictDialog({
        conflict: true,
        error: '',
        path: pathAtStart,
        lang,
        current: null,
      })
      if (choice === 'local') {
        state.conflictBlocked = false
        await doSave(state, { auto: false, baseVersion: null })
      } else if (choice === 'cancel') {
        state.conflictBlocked = true
      }
    }
    return
  }
  if (state.path !== pathAtStart || state.lang !== lang || state.saving) return
  const file = detail.files[lang]
  const diskVersion = file?.version ?? null
  const localVersion = state.versions[lang] ?? null
  if ((diskVersion?.hash ?? null) === (localVersion?.hash ?? null)) return
  if (!state.dirty) {
    if (file) {
      applyDiskFile(state, file.data, file.content, diskVersion, detail)
      toast(t('conflict.loadedDisk'))
    }
    return
  }
  const seenKey = diskVersion?.hash ?? 'missing'
  if (state.seenExternalHash === seenKey) return
  state.seenExternalHash = seenKey
  toast(t('conflict.externalChanged'), 'error')
  const choice = await openConflictDialog({
    conflict: true,
    error: '',
    path: pathAtStart,
    lang,
    current: file ? { content: file.content, data: file.data, version: diskVersion as FileVersion } : null,
  })
  if (choice === 'local') {
    state.conflictBlocked = false
    await doSave(state, { auto: false, baseVersion: diskVersion })
  } else if (choice === 'disk' && file) {
    applyDiskFile(state, file.data, file.content, diskVersion, detail)
    toast(t('conflict.loadedDisk'))
  } else {
    state.conflictBlocked = true
  }
}

function openEditorHistory(state: EditorState) {
  openHistoryDialog({
    root: document.body,
    kind: 'article',
    path: state.path,
    lang: state.lang,
    title: t('editor.historyTitle', { path: state.path, lang: state.lang }),
    onRestore: (snapshot: HistorySnapshot) => {
      const data = (snapshot.data || {}) as FrontmatterData
      state.data = { ...data }
      state.body = normalizeBody(snapshot.body ?? snapshot.content ?? '')
      state.privateOn = !!state.data.password
      state.serverErrors = {}
      syncForm(state)
      markDirty(state)
      bindTabs(state)
      schedulePreview(state, true)
    },
  })
}

// ---------------- 保存 / 自动保存 / 删除 / 上传 ----------------

// 自动保存：只在「有改动」且「没有保存在进行」时写盘
async function autoSave(state: EditorState) {
  if (!state.dirty || state.saving || state.conflictBlocked) return
  await doSave(state, { auto: true })
}

// 自动保存的提示：顶栏显示最近一次保存时间，不弹 toast
function showAutosaveHint() {
  const hint = document.querySelector('#autosave-hint') as HTMLElement | null
  if (!hint) return
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  hint.textContent = t('editor.autosaved', { time: `${pad(now.getHours())}:${pad(now.getMinutes())}` })
  hint.hidden = false
}

async function doSave(
  state: EditorState,
  opts: { auto?: boolean; navigate?: boolean; baseVersion?: FileVersion | null } = {},
): Promise<boolean> {
  if (state.saving) return false
  // 私密文章必须有密码：没有 password 时构建期不会加密，私密开关会静默失效
  if (state.privateOn && !String(state.data.password || '').trim()) {
    if (!opts.auto) {
      toast(t('editor.privateNeedsPassword'), 'error')
      openInfo(state)
      ;(document.querySelector('#f-password') as HTMLInputElement | null)?.focus()
    }
    return false
  }
  // 每次保存都让服务端重新校验字段（例如封面文件可能已在外部补齐）
  state.serverErrors = {}
  renderEditorValidation(state)
  const invalid = firstEditorError(state)
  if (invalid) {
    if (!opts.auto) {
      toast(invalid.message, 'error')
      openInfo(state)
      focusEditorField(invalid.field)
    }
    return false
  }
  state.saving = true
  const btn = document.querySelector('#btn-save') as HTMLButtonElement | null
  if (btn) btn.disabled = true
  // 先固化本次要写盘的内容：快照按已发出的那一份算，请求期间的新输入才不会被误标成已保存
  const payload = { data: { ...state.data }, body: state.body }
  const sent = JSON.stringify(payload)
  const before = state.path
  const baseVersion =
    opts.baseVersion !== undefined ? opts.baseVersion : state.versions[state.lang] ?? null
  try {
    const res = await api.save(before, state.lang, { ...payload, baseVersion })
    const savedData = { ...state.data }
    state.path = res.path
    state.versions[state.lang] = res.version ?? null
    // 更新本语言版本的本地副本：切走再切回来才会读到刚保存的内容
    state.detail.files[state.lang] = {
      content: payload.body,
      data: savedData,
      version: res.version ?? undefined,
    }
    state.snapshot = sent
    state.dirty = makeSnapshot(state) !== state.snapshot
    state.conflictBlocked = false
    state.seenExternalHash = null
    state.serverErrors = {}
    clearEmergencyDraft(before, state.lang)
    if (res.path !== before) clearEmergencyDraft(res.path, state.lang)
    const badge = document.querySelector('#dirty-badge') as HTMLElement | null
    if (badge) badge.hidden = !state.dirty
    // slugId 改名会把文件夹挪走：顶栏的路径跟着更新
    if (res.path !== before) syncHeader(state)
    if (opts.auto) {
      // 自动保存不重建界面（navigate 会重建编辑器、丢掉光标与撤销栈），仅在真的移动过文件夹时静默对齐地址栏
      if (res.path !== before) syncUrlAfterMove(res.path)
      showAutosaveHint()
      return true
    }
    toast(t('editor.saved'))
    if (opts.navigate !== false) {
      const current = decodeURIComponent(location.hash.replace(/^#\/edit\//, ''))
      if (res.path !== current) {
        navigate(`#/edit/${encodePath(res.path)}`)
      }
    } else if (res.path !== before) {
      syncUrlAfterMove(res.path)
    }
    return true
  } catch (e) {
    if (e instanceof ApiError && e.status === 409 && (e.data as { conflict?: boolean }).conflict) {
      state.saving = false
      if (btn) btn.disabled = false
      return resolveSaveConflict(state, e.data as unknown as SaveConflict, opts)
    }
    if (e instanceof ApiError && e.status === 422 && typeof e.data.field === 'string') {
      state.serverErrors[e.data.field] = (e.data as { error?: string }).error || (e as Error).message
      renderEditorValidation(state)
      if (!opts.auto) {
        openInfo(state)
        focusEditorField(e.data.field)
      }
    }
    toast((e as Error).message, 'error')
    return false
  } finally {
    state.saving = false
    if (btn) btn.disabled = false
  }
}

async function doDelete(state: EditorState) {
  if (!window.confirm(t('editor.deleteConfirm', { title: state.data.title || state.path }))) {
    return
  }
  try {
    await api.remove(state.path)
    clearEmergencyDraft(state.path, state.lang)
    state.dirty = false
    state.snapshot = makeSnapshot(state)
    toast(t('editor.deleted'))
    navigate('#/list')
  } catch (e) {
    toast((e as Error).message, 'error')
  }
}


// 打开博客中当前文章（新标签页）；博客地址可用 localStorage 键 cms-blog-base 覆盖
function blogOrigin(): string {
  try {
    return localStorage.getItem('cms-blog-base') || 'http://localhost:4321'
  } catch {
    return 'http://localhost:4321'
  }
}

// 博客 dev 没起来时点「在博客中打开」只会得到空白页，所以先探一下：跨源读不到响应，
// no-cors 下请求能完成就说明服务在跑。探 `/@vite/client`（Vite 自己的模块，不经过 Astro
// 路由，不会触发 catch-all 路由的警告与内容集合渲染；换成别的服务器也只是 404，同样算通）。
async function blogReachable(origin: string): Promise<boolean> {
  try {
    await fetch(`${origin}/@vite/client`, {
      mode: 'no-cors',
      cache: 'no-store',
      signal: AbortSignal.timeout(1200),
    })
    return true
  } catch {
    return false
  }
}

async function openInBlog(state: EditorState) {
  const origin = blogOrigin()
  if (!(await blogReachable(origin))) {
    toast(t('editor.blogNotReady'), 'error')
    return
  }
  window.open(`${origin}/blog/${encodePath(state.path)}`, '_blank', 'noopener')
}

// 用系统默认的文件管理器打开当前文章所在文件夹（服务端调用 explorer / open / xdg-open）
async function openFolder(state: EditorState) {
  try {
    const res = await api.reveal(state.path)
    toast(t('editor.folderOpened', { dir: res.dir }))
  } catch (e) {
    toast((e as Error).message, 'error')
  }
}

// ---------------- 粘贴 / 拖入图片 ----------------

function setupImagePasteDrop(state: EditorState, root: HTMLElement): () => void {
  const md = document.querySelector('#md-editor') as HTMLTextAreaElement | null
  const pane = root.querySelector('#editor-main') as HTMLElement | null
  const hint = root.querySelector('#editor-drop-hint') as HTMLElement | null
  if (!md) return () => {}
  const editor = md

  function fileList(data: DataTransfer | null): File[] {
    return Array.from(data?.files || []).filter(isImageFile)
  }

  async function uploadAndInsert(files: File[], start: number, end: number) {
    if (!files.length) return
    state.uploading += 1
    toast(t('editor.pasteUploadHint'))
    const blocks: string[] = []
    const names: string[] = []
    try {
      for (const file of files) {
        try {
          const item = await api.mediaUpload(file, 'blog', `${state.path}/images`, 82)
          const ref = item.path ? mediaRef(item, 'blog', state.path) : `./images/${item.name}`
          const alt = item.altName || stripExt(item.name)
          blocks.push(`![${alt}](${ref})`)
          names.push(item.name)
        } catch (e) {
          toast(`${t('editor.uploadFailed')}: ${(e as Error).message}`, 'error')
        }
      }
      if (blocks.length) {
        insertMarkdown(editor, blocks.join('\n\n'), start, end)
        state.body = editor.value
        markDirty(state)
        toast(t('editor.insertedImage', { name: names.join(', ') }))
      }
    } finally {
      state.uploading -= 1
    }
  }

  const onPaste = (e: ClipboardEvent) => {
    const files = fileList(e.clipboardData)
    if (!files.length) return
    e.preventDefault()
    const start = md.selectionStart
    const end = md.selectionEnd
    void uploadAndInsert(files, start, end)
  }

  const hasFileDrag = (e: DragEvent) => Array.from(e.dataTransfer?.types || []).includes('Files')
  const onDragOver = (e: DragEvent) => {
    if (!hasFileDrag(e)) return
    e.preventDefault()
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
    if (hint) hint.hidden = false
  }
  const onDragLeave = (e: DragEvent) => {
    if (!pane) return
    const next = e.relatedTarget as Node | null
    if (next && pane.contains(next)) return
    if (hint) hint.hidden = true
  }
  const onDrop = (e: DragEvent) => {
    if (hint) hint.hidden = true
    const files = fileList(e.dataTransfer)
    if (!files.length) return
    e.preventDefault()
    const start = md.selectionStart
    const end = md.selectionEnd
    void uploadAndInsert(files, start, end)
  }

  md.addEventListener('paste', onPaste)
  pane?.addEventListener('dragenter', onDragOver)
  pane?.addEventListener('dragover', onDragOver)
  pane?.addEventListener('dragleave', onDragLeave)
  pane?.addEventListener('drop', onDrop)
  return () => {
    md.removeEventListener('paste', onPaste)
    pane?.removeEventListener('dragenter', onDragOver)
    pane?.removeEventListener('dragover', onDragOver)
    pane?.removeEventListener('dragleave', onDragLeave)
    pane?.removeEventListener('drop', onDrop)
    if (hint) hint.hidden = true
  }
}

// ---------------- 封面上传（质量滑杆 + 体积预估） ----------------

function pickFile(state: EditorState) {
  const input = el('input', { type: 'file', accept: 'image/*' })
  input.addEventListener('change', () => {
    const file = input.files?.[0]
    if (!file) return
    openCoverUploadDialog(state, file)
  })
  input.click()
}

function openCoverUploadDialog(state: EditorState, file: File) {
  let quality = 82
  let estimateTimer = 0
  let estimateSeq = 0
  const { overlay, close } = createOverlay('media-cover-upload', () => {
    window.clearTimeout(estimateTimer)
    estimateSeq++
  })
  const estimateEl = el('div', { class: 'modal-hint' }, [t('common.loading')])
  const qualityLabel = el('span', { class: 'cover-upload-quality-value' }, [String(quality)])
  const slider = el('input', {
    type: 'range',
    min: '40',
    max: '100',
    step: '1',
    value: String(quality),
    class: 'cover-upload-range',
    oninput: (e: Event) => {
      quality = Number((e.target as HTMLInputElement).value)
      qualityLabel.textContent = String(quality)
      scheduleEstimate()
    },
  })
  const submitBtn = el('button', {
    class: 'btn btn-primary',
    type: 'button',
    id: 'cover-upload-submit',
    onclick: () => void submit(),
  }, [t('editor.coverUploadSubmit')])

  function scheduleEstimate() {
    window.clearTimeout(estimateTimer)
    estimateTimer = window.setTimeout(() => void estimate(), 180)
  }

  async function estimate() {
    const seq = ++estimateSeq
    try {
      const res = await api.mediaEstimate(file, quality)
      if (seq !== estimateSeq) return
      estimateEl.textContent = t('editor.coverUploadEstimate', {
        size: formatSize(res.size),
        original: formatSize(res.originalSize),
      })
    } catch {
      if (seq !== estimateSeq) return
      estimateEl.textContent = ''
    }
  }

  async function submit() {
    submitBtn.disabled = true
    submitBtn.textContent = t('editor.uploading')
    try {
      const res = await api.upload(file, state.path, quality)
      state.data.image = res.url
      syncForm(state)
      markDirty(state)
      toast(t('editor.uploadedCover', { name: res.name }))
      close(true)
    } catch (e) {
      toast(`${t('editor.uploadFailed')}: ${(e as Error).message}`, 'error')
      submitBtn.disabled = false
      submitBtn.textContent = t('editor.coverUploadSubmit')
    }
  }

  const dialog = el('div', { class: 'media-dialog media-dialog-sm cover-upload-dialog' }, [
    el('h2', { class: 'modal-title' }, [t('editor.coverUploadTitle')]),
    el('div', { class: 'media-dialog-path' }, [file.name]),
    el('p', { class: 'modal-hint imagebed-note' }, [t('editor.coverUploadHint')]),
    el('label', { class: 'modal-field cover-upload-quality' }, [
      el('span', { class: 'cover-upload-quality-head' }, [
        el('span', {}, [t('editor.coverUploadQuality')]),
        qualityLabel,
      ]),
      slider,
      estimateEl,
    ]),
    el('div', { class: 'modal-actions' }, [
      el('button', { class: 'btn', type: 'button', onclick: () => close() }, [t('common.cancel')]),
      submitBtn,
    ]),
  ])
  overlay.append(dialog)
  document.body.append(overlay)
  scheduleEstimate()
}

// 从媒体库插入正文图片：可一次选多张，按点选顺序写入；选中了文字且只选一张时当作 alt
function pickMedia(root: HTMLElement, state: EditorState) {
  const md = document.querySelector('#md-editor') as HTMLTextAreaElement | null
  if (!md) return
  const selected = md.value.slice(md.selectionStart, md.selectionEnd).trim()
  openMediaPicker({
    root,
    articleDir: state.path,
    title: t('editor.mediaPickerImages'),
    multiple: true,
    onPick: (picked, layout = 'auto') => {
      const blocks = picked.map(({ item, ref }) => {
        const alt = picked.length === 1 && selected
          ? selected
          : item.altName || stripExt(item.name)
        return `![${alt}](${ref})`
      })
      // 多张之间空一行：源码更好读，博客的拼图插件仍会把连续的图片块合并
      insertMarkdown(md, formatImageBlocks(blocks, layout))
    },
  })
}

// 从 media 库插入视频：只列 public 下的视频，片段默认 muted loop playsinline controls
function pickVideo(root: HTMLElement, state: EditorState) {
  const md = document.querySelector('#md-editor') as HTMLTextAreaElement | null
  if (!md) return
  const start = md.selectionStart
  const end = md.selectionEnd
  openMediaPicker({
    root,
    articleDir: state.path,
    title: t('editor.mediaPickerVideos'),
    multiple: true,
    scopes: ['public'],
    kinds: ['video'],
    onPick: (picked) => {
      const blocks = picked.map(({ item, scope }) => videoEmbed(item, scope, state.path))
      insertMarkdown(md, blocks.join('\n\n'), start, end)
    },
  })
}

// 在线视频：先记录弹窗打开前的光标位置，解析成功后插回原处；直链来源会提示时效性
function pickOnlineVideo(root: HTMLElement) {
  const md = document.querySelector('#md-editor') as HTMLTextAreaElement | null
  if (!md) return
  const start = md.selectionStart
  const end = md.selectionEnd
  openOnlineVideoDialog({
    root,
    onPick: (video) => {
      const directive = onlineVideoDirective(video)
      if (!directive) {
        throw new Error(t('editor.onlineVideoFailed'))
      }
      insertMarkdown(md, directive, start, end)
      toast(video.temporary ? t('editor.onlineVideoInsertedTemp') : t('editor.onlineVideoInserted'))
    },
  })
}

// 音乐卡片：记录打开弹窗前的选区，选好平台并填写 ID 后插入；网易云保持最短写法
function pickMusic(root: HTMLElement) {
  const md = document.querySelector('#md-editor') as HTMLTextAreaElement | null
  if (!md) return
  const start = md.selectionStart
  const end = md.selectionEnd
  openMusicCardDialog({
    root,
    onPick: (server, id) => {
      const directive =
        server === 'netease'
          ? `::music{id="${id}"}`
          : `::music{server="${server}" id="${id}"}`
      insertMarkdown(md, directive, start, end)
      toast(t('editor.musicInserted'))
    },
  })
}

// 从媒体库选择封面：只回填 frontmatter 的 image 字段
function pickCover(root: HTMLElement, state: EditorState) {
  openMediaPicker({
    root,
    articleDir: state.path,
    title: t('editor.coverPickerTitle'),
    multiple: false,
    onPick: (picked) => {
      const first = picked[0]
      if (!first) return
      state.data.image = first.ref
      syncForm(state)
      markDirty(state)
      toast(t('editor.coverPicked', { name: first.item.name }))
    },
  })
}

function insertMarkdown(
  md: HTMLTextAreaElement,
  text: string,
  start = md.selectionStart,
  end = md.selectionEnd,
) {
  const caret = start + text.length
  writeEditorText(md, { start, end, text }, { start: caret, end: caret })
}
