import { el } from '../../dom'
import { toast } from '../../ui'
import { t } from '../../i18n'
import type { Popover } from '../../popover'
import {
  applyCalloutType,
  applyImageLayout,
  applyLinkTargetMode,
  type ImageLayout,
} from '../../editor-markdown'
import type { EditorState } from './state'
import { icon } from './icons'
import {
  applyTextPatch,
  captureEditorSelection,
  focusEditorSelection,
  insertMarkdown,
  writeEditorText,
  type EditorSelection,
} from './editing'
import { pickMedia, pickMusic, pickOnlineVideo, pickVideo } from './insert'
import { openArticlePicker } from '../article-picker'

// ---------------- 快速插入工具栏 ----------------

export interface InsertTool {
  wrap?: [string, string]
  template?: string
  linePrefix?: string
}

export interface ToolDef extends InsertTool {
  tip: string
  hint?: string
  icon: string
  filled?: boolean
  id?: string
  kind?: 'media' | 'callout' | 'link' | 'video' | 'image' | 'music'
}

// 分组顺序即工具栏里被竖线切开的位置
export function toolGroups(): ToolDef[][] {
  return [
    [
      { tip: t('editor.toolBold'), hint: t('editor.hintBold'), icon: 'bold', wrap: ['**', '**'] },
      { tip: t('editor.toolItalic'), hint: t('editor.hintItalic'), icon: 'italic', wrap: ['*', '*'] },
      { tip: t('editor.toolUnderline'), hint: t('editor.hintUnderline'), icon: 'underline', wrap: ['++', '++'] },
      { tip: t('editor.toolHighlight'), hint: t('editor.hintHighlight'), icon: 'highlight', wrap: ['^^', '^^'] },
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
export function moreTools(): ToolDef[] {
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
export function linkHint(blank: boolean) {
  return blank ? t('editor.linkHintBlank') : t('editor.linkHintSame')
}

export function linkTemplate(blank: boolean) {
  return blank ? '[{sel}]({cur}https://){target="_blank"}' : '[{sel}]({cur}https://)'
}

export function imageLayoutLabel(layout: ImageLayout): string {
  if (layout === 'collage') return t('editor.imageLayoutCollage')
  if (layout === 'stack') return t('editor.imageLayoutStack')
  return t('editor.imageLayoutAuto')
}

export function imageLayoutHint(layout: ImageLayout): string {
  return layout === 'auto' ? t('editor.hintImage') : `:::${layout}`
}

// 色点必须和正文里的提示块图标同色：颜色取自 src/styles/markdown-special/admonition.css 的
// .note / .tip / .important / .warning / .caution 图标（data:image/svg 的 fill），改色时两处一起改
export const NOTE_TYPES = [
  { value: 'note', label: 'note', color: '#757575' },
  { value: 'tip', label: 'tip', color: '#009400' },
  { value: 'important', label: 'important', color: '#4cb3d4' },
  { value: 'caution', label: 'caution', color: '#e13238' },
  { value: 'warning', label: 'warning', color: '#e6a700' },
]

export function buildToolbar(root: HTMLElement, state: EditorState, pop: Popover): HTMLElement {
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
export function applyTool(md: HTMLTextAreaElement | null, tool: InsertTool, range?: EditorSelection) {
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

export function insertCallout(md: HTMLTextAreaElement | null, type: string, range?: EditorSelection) {
  applyTool(md, { template: t('editor.calloutTemplate', { type }) }, range)
}

// 工具栏图片主按钮：光标/选区在多张图片上时按当前样式加框或移除，否则走原来的单图插入模板
export function handleImageTool(md: HTMLTextAreaElement | null, state: EditorState) {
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

// 图片排版样式：选择后立即应用到选中的图片块并切换当前模式
export function openImageLayouts(pop: Popover, anchor: HTMLElement, main: HTMLButtonElement, state: EditorState) {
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
export function openNoteTypes(pop: Popover, anchor: HTMLElement, main: HTMLButtonElement, state: EditorState) {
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
export function openVideoModes(pop: Popover, anchor: HTMLElement, state: EditorState, root: HTMLElement) {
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
export function openLinkMode(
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
export function pickArticleLink(root: HTMLElement, state: EditorState, range?: EditorSelection) {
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

export interface ChoiceItem {
  value: string
  label: string
  // 右侧语法提示
  note?: string
  // 左边是色点（提示块类型）还是图标（链接打开方式）
  color?: string
  icon?: string
}

// 拆分按钮共用的选项菜单
export function openChoices(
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
export function setupTooltip(): () => void {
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

export function popItem(pop: Popover, label: string, syntax: string, iconNode: Node, onClick: () => void) {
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
