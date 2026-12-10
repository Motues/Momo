// theme.ts —— CMS 深浅色主题：跟随系统 / 浅色 / 深色，选择存 localStorage。
// 首屏由 index.html 里的内联脚本先写好 data-theme（避免先画浅色再跳成深色），这里再兜一次。
import { el } from './dom'
import { createPopover } from './popover'

export type ThemeChoice = 'auto' | 'light' | 'dark'
export type ResolvedTheme = 'light' | 'dark'

type ThemeListener = (theme: ResolvedTheme) => void

const STORE_KEY = 'cms-theme'
const DARK_QUERY = '(prefers-color-scheme: dark)'
// 主题变化的订阅者（编辑器预览 iframe 靠它同步深浅色）
const listeners = new Set<ThemeListener>()

const CHOICES: { value: ThemeChoice; label: string }[] = [
  { value: 'auto', label: '跟随系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
]

function darkMedia(): MediaQueryList | null {
  return typeof window.matchMedia === 'function' ? window.matchMedia(DARK_QUERY) : null
}

export function readThemeChoice(): ThemeChoice {
  try {
    const saved = localStorage.getItem(STORE_KEY)
    if (saved === 'auto' || saved === 'light' || saved === 'dark') return saved
  } catch {
    // 隐私模式 / 受限环境下 localStorage 可能抛错
  }
  return 'auto'
}

export function resolveTheme(choice: ThemeChoice): ResolvedTheme {
  if (choice === 'light' || choice === 'dark') return choice
  return darkMedia()?.matches ? 'dark' : 'light'
}

/** 当前真正生效的深浅色（预览 iframe 要跟着它走） */
export function currentTheme(): ResolvedTheme {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
}

function paint(theme: ResolvedTheme) {
  const root = document.documentElement
  if (root.dataset.theme === theme) return
  root.dataset.theme = theme
  // 内联样式压过样式表里的 color-scheme：切换后要一起改，原生控件与橡皮筋底色才跟着走
  root.style.colorScheme = theme
  root.style.backgroundColor = theme === 'dark' ? '#101214' : '#ffffff'
  for (const fn of listeners) fn(theme)
}

export function setThemeChoice(choice: ThemeChoice) {
  try {
    localStorage.setItem(STORE_KEY, choice)
  } catch {
    // 存不了就只在本次会话生效
  }
  paint(resolveTheme(choice))
}

export function onThemeChange(fn: ThemeListener): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

// 「跟随系统」时系统切换深浅色要立刻跟上（按钮图标只跟选择走，不用重画）
darkMedia()?.addEventListener?.('change', () => {
  if (readThemeChoice() === 'auto') paint(resolveTheme('auto'))
})

// 页面刚加载：内联脚本写过一次，这里再对齐一次（例如 localStorage 在两次之间被改过）
paint(resolveTheme(readThemeChoice()))

// ---------------- 顶栏的主题按钮 ----------------

const SVG_NS = 'http://www.w3.org/2000/svg'

// 与编辑器顶栏同一套 24 视口线性图标
const ICON_PATHS: Record<ThemeChoice, string> = {
  auto: '<circle cx="12" cy="12" r="8.4"/><path class="ic-solid" d="M12 3.6a8.4 8.4 0 0 1 0 16.8z"/>',
  light:
    '<circle cx="12" cy="12" r="4"/><path d="M12 2.6v2.2M12 19.2v2.2M4.4 4.4l1.6 1.6M18 18l1.6 1.6M2.6 12h2.2M19.2 12h2.2M4.4 19.6 6 18M18 6l1.6-1.6"/>',
  dark: '<path d="M20.4 14.6A8.6 8.6 0 0 1 9.4 3.6a8.6 8.6 0 1 0 11 11z"/>',
}

function themeIcon(choice: ThemeChoice): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('class', 'theme-ic')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  svg.innerHTML = ICON_PATHS[choice]
  return svg
}

function choiceLabel(choice: ThemeChoice): string {
  return CHOICES.find((c) => c.value === choice)?.label ?? '跟随系统'
}

/** 顶栏右侧的主题按钮：点开可选「跟随系统 / 浅色 / 深色」，图标显示当前选择 */
export function createThemeButton(): HTMLButtonElement {
  const btn = el('button', {
    type: 'button',
    class: 'icon-btn theme-btn',
    'aria-haspopup': 'menu',
  })
  const pop = createPopover()

  const sync = () => {
    const choice = readThemeChoice()
    const label = `主题：${choiceLabel(choice)}`
    btn.replaceChildren(themeIcon(choice))
    btn.title = `${label}（点击选择）`
    btn.setAttribute('aria-label', `${label}（点击选择）`)
  }

  btn.addEventListener('click', () => {
    pop.open(
      btn,
      (box) => {
        box.append(el('div', { class: 'cms-pop-head' }, ['外观主题']))
        for (const choice of CHOICES) {
          const active = readThemeChoice() === choice.value
          box.append(
            el(
              'button',
              {
                type: 'button',
                class: 'cms-pop-item',
                role: 'menuitemradio',
                'aria-checked': String(active),
                onclick: () => {
                  setThemeChoice(choice.value)
                  pop.close()
                  sync()
                  btn.focus()
                },
              },
              [
                el('span', { class: 'cms-pop-icon' }, [themeIcon(choice.value)]),
                el('span', { class: 'cms-pop-label' }, [choice.label]),
                active ? el('span', { class: 'cms-pop-current' }, ['✓']) : null,
              ],
            ),
          )
        }
      },
      'right',
    )
  })

  sync()
  return btn
}
