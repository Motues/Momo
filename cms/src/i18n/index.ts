// i18n —— CMS 界面文案的中英文封装。
// 新增语言：在 messages/<locale>/ 下建同一组模块（缺键由英文文件里的 Record 类型兜底检查），
// 在 LOCALES 与 MESSAGES 里各加一项即可；页面文案统一通过 t('namespace.key', params) 获取。
import { el } from '../dom'
import zhCN, { type MessageKey } from './messages/zh-cn'
import en from './messages/en'

export const LOCALES = [
  { id: 'zh-cn', label: '中文', short: '中', intl: 'zh-CN' },
  { id: 'en', label: 'English', short: 'EN', intl: 'en-US' },
] as const

export type Locale = (typeof LOCALES)[number]['id']
export type { MessageKey }

const MESSAGES: Record<Locale, Record<MessageKey, string>> = {
  'zh-cn': zhCN,
  en,
}

const STORAGE_KEY = 'cms-locale'

function isLocale(value: unknown): value is Locale {
  return LOCALES.some((item) => item.id === value)
}

// 首次进入跟随浏览器语言（中文浏览器 → 中文，其余 → 英文），之后以 localStorage 为准
function detectLocale(): Locale {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (isLocale(saved)) return saved
  } catch {
    // 隐私模式 / 受限环境下 localStorage 可能抛错
  }
  const languages =
    typeof navigator !== 'undefined'
      ? navigator.languages && navigator.languages.length
        ? navigator.languages
        : [navigator.language]
      : []
  for (const lang of languages) {
    if (String(lang || '').toLowerCase().startsWith('zh')) return 'zh-cn'
  }
  return 'en'
}

let current: Locale = detectLocale()
const listeners = new Set<(locale: Locale) => void>()
const guards = new Set<() => boolean | Promise<boolean>>()

if (typeof document !== 'undefined') document.documentElement.lang = current

export function getLocale(): Locale {
  return current
}

/** 当前语言对应的 Intl 区域代码（日期格式化等使用） */
export function intlLocale(locale: Locale = current): string {
  return LOCALES.find((item) => item.id === locale)?.intl ?? 'zh-CN'
}

/** 取翻译文案；缺失英文时回退中文，{name} 占位符用 params 替换 */
export function t(key: MessageKey, params?: Record<string, string | number>): string {
  const table = MESSAGES[current] || MESSAGES['zh-cn']
  const raw = table[key] ?? MESSAGES['zh-cn'][key] ?? key
  if (!params) return raw
  return raw.replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = params[name]
    return value === undefined || value === null ? `{${name}}` : String(value)
  })
}

/** 切换语言：先过一遍“未保存改动”的守卫（可异步弹窗），任一返回 false 就取消切换。
 *  没有守卫或守卫同步通过时同步生效并返回 boolean，方便按钮立即刷新。 */
export function setLocale(locale: Locale): boolean | Promise<boolean> {
  if (!isLocale(locale) || locale === current) return false
  const apply = () => {
    current = locale
    try {
      localStorage.setItem(STORAGE_KEY, locale)
    } catch {
      // 存不了就只在本次会话生效
    }
    if (typeof document !== 'undefined') document.documentElement.lang = locale
    for (const fn of listeners) fn(locale)
    return true
  }
  const guardList = [...guards]
  for (let i = 0; i < guardList.length; i++) {
    const result = guardList[i]()
    if (result === false) return false
    if (result && typeof (result as Promise<boolean>).then === 'function') {
      return (async () => {
        if (!(await result)) return false
        for (let j = i + 1; j < guardList.length; j++) {
          if (!(await guardList[j]())) return false
        }
        return apply()
      })()
    }
  }
  return apply()
}

/** 语言变化时重绘页面（由 main.ts 订阅） */
export function onLocaleChange(fn: (locale: Locale) => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** 注册切换语言前的守卫（编辑器 / 配置页有未保存改动时拦下切换） */
export function onBeforeLocaleChange(fn: () => boolean | Promise<boolean>): () => void {
  guards.add(fn)
  return () => guards.delete(fn)
}

function nextLocale(): (typeof LOCALES)[number] {
  const index = LOCALES.findIndex((item) => item.id === current)
  return LOCALES[(Math.max(index, 0) + 1) % LOCALES.length]
}

/** 顶栏的语言切换按钮：显示当前语言的简称，点击按 LOCALES 顺序轮换 */
export function createLanguageButton(): HTMLButtonElement {
  const btn = el('button', { type: 'button', class: 'icon-btn lang-btn' })
  const sync = () => {
    const currentEntry = LOCALES.find((item) => item.id === current) ?? LOCALES[0]
    const next = nextLocale()
    btn.textContent = currentEntry.short
    const tip = t('common.switchLanguage', { lang: next.label })
    btn.title = tip
    btn.setAttribute('aria-label', tip)
  }
  let switching = false
  btn.addEventListener('click', () => {
    if (switching) return
    switching = true
    const result = setLocale(nextLocale().id)
    if (result instanceof Promise) {
      void result
        .then((ok) => {
          if (ok) sync()
        })
        .finally(() => {
          switching = false
        })
    } else {
      if (result) sync()
      switching = false
    }
  })
  sync()
  return btn
}
