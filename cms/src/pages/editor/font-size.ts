import { el } from '../../dom'
import { t } from '../../i18n'
import type { EditorState } from './state'

// 编辑区字号：步进 / 直接输入 / 重置，选择记在 localStorage。
// 只影响 Markdown textarea（预览仍按博客自己的排版）；字号变化后行号镜像要重新测量。
export const EDITOR_FONT_SIZE_KEY = 'cms-editor-font-size'
export const EDITOR_FONT_SIZE = {
  min: 11,
  max: 24,
  step: 0.5,
  defaultValue: 13.5,
} as const

export function clampEditorFontSize(value: number): number {
  if (!Number.isFinite(value)) return EDITOR_FONT_SIZE.defaultValue
  const { min, max, step } = EDITOR_FONT_SIZE
  const clamped = Math.min(max, Math.max(min, value))
  const snapped = min + Math.round((clamped - min) / step) * step
  return Number(Math.min(max, Math.max(min, snapped)).toFixed(1))
}

export function parseEditorFontSize(raw: string | null | undefined): number {
  if (raw === null || raw === undefined || raw.trim() === '') return EDITOR_FONT_SIZE.defaultValue
  const value = Number(raw)
  return Number.isFinite(value) ? clampEditorFontSize(value) : EDITOR_FONT_SIZE.defaultValue
}

export function stepEditorFontSize(current: number, direction: 1 | -1): number {
  return clampEditorFontSize(clampEditorFontSize(current) + direction * EDITOR_FONT_SIZE.step)
}

export function formatEditorFontSize(size: number): string {
  return String(clampEditorFontSize(size))
}

export function readEditorFontSize(): number {
  try {
    return parseEditorFontSize(window.localStorage.getItem(EDITOR_FONT_SIZE_KEY))
  } catch {
    return EDITOR_FONT_SIZE.defaultValue
  }
}

export function saveEditorFontSize(size: number): void {
  try {
    window.localStorage.setItem(EDITOR_FONT_SIZE_KEY, formatEditorFontSize(size))
  } catch {
    // 隐私模式 / 配额不足：只在当前页面生效
  }
}

export function applyEditorFontSize(state: EditorState) {
  const md = document.querySelector('#md-editor') as HTMLTextAreaElement | null
  if (md) md.style.fontSize = formatEditorFontSize(state.fontSize) + 'px'
  state.lineNumbers?.refresh()
}

// 底栏里的字号控件。鼠标点按钮不抢编辑区焦点，键盘仍可 Tab 聚焦。
export function createFontSizeControl(state: EditorState): HTMLElement {
  const keepFocus = (node: HTMLElement) => {
    node.addEventListener('mousedown', (e) => e.preventDefault())
    return node
  }

  const apply = (value: number) => {
    state.fontSize = clampEditorFontSize(value)
    saveEditorFontSize(state.fontSize)
    applyEditorFontSize(state)
    input.value = formatEditorFontSize(state.fontSize)
    decrease.disabled = state.fontSize <= EDITOR_FONT_SIZE.min
    increase.disabled = state.fontSize >= EDITOR_FONT_SIZE.max
  }

  const stepButton = (id: string, label: string, tip: string, direction: 1 | -1) =>
    keepFocus(
      el('button', {
        id,
        class: 'font-size-btn',
        type: 'button',
        'data-tip': tip,
        'aria-label': tip,
        onclick: () => apply(stepEditorFontSize(state.fontSize, direction)),
      }, [label]),
    ) as HTMLButtonElement

  const decrease = stepButton('font-size-decrease', 'A−', t('editor.fontSizeDecrease'), -1)
  const increase = stepButton('font-size-increase', 'A+', t('editor.fontSizeIncrease'), 1)

  const input = el('input', {
    id: 'font-size-input',
    class: 'font-size-input',
    type: 'number',
    min: String(EDITOR_FONT_SIZE.min),
    max: String(EDITOR_FONT_SIZE.max),
    step: String(EDITOR_FONT_SIZE.step),
    inputmode: 'decimal',
    autocomplete: 'off',
    'aria-label': t('editor.fontSizeLabel'),
    value: formatEditorFontSize(state.fontSize),
  }) as HTMLInputElement

  const commit = () => {
    const raw = input.value.trim()
    if (raw === '' || !Number.isFinite(Number(raw))) {
      input.value = formatEditorFontSize(state.fontSize)
      return
    }
    apply(Number(raw))
  }
  input.addEventListener('change', commit)
  input.addEventListener('focus', () => input.select())
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      commit()
      input.blur()
    } else if (e.key === 'Escape') {
      input.value = formatEditorFontSize(state.fontSize)
      input.blur()
    }
  })

  const resetTip = t('editor.fontSizeResetTip', { size: formatEditorFontSize(EDITOR_FONT_SIZE.defaultValue) })
  const reset = keepFocus(
    el('button', {
      id: 'font-size-reset',
      class: 'font-size-btn is-text',
      type: 'button',
      'data-tip': resetTip,
      'aria-label': resetTip,
      onclick: () => apply(EDITOR_FONT_SIZE.defaultValue),
    }, [t('editor.fontSizeReset')]),
  )

  decrease.disabled = state.fontSize <= EDITOR_FONT_SIZE.min
  increase.disabled = state.fontSize >= EDITOR_FONT_SIZE.max

  return el('div', {
    class: 'editor-font-size',
    role: 'group',
    'aria-label': t('editor.fontSizeLabel'),
  }, [
    decrease,
    el('span', { class: 'font-size-value' }, [
      input,
      el('span', { class: 'font-size-unit', 'aria-hidden': 'true' }, ['px']),
    ]),
    increase,
    reset,
  ])
}
