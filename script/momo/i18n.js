// i18n.js — 终端脚本的中英文界面文案与语言设置（零依赖）
// 语言优先级：MOMO_LANG 环境变量 > .momo/preferences.json 里的用户设置 > 系统语言 > 英文
// 文案采用 msg(中文, English) 的就地双语写法：不存在缺 key 的问题，改一处就能同时看到两种语言。
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = fileURLToPath(new URL('../../', import.meta.url))
export const PREFERENCES_FILE = join(ROOT, '.momo', 'preferences.json')

const SUPPORTED = new Set(['zh-cn', 'en'])
const LOCALE_TAGS = { 'zh-cn': 'zh-CN', en: 'en-US' }
const SYSTEM_ENV_KEYS = ['LC_ALL', 'LC_MESSAGES', 'LANG']

let state = null

/** 把 zh / zh_CN.UTF-8 / zh-Hans / en-US 之类的值统一成受支持的语言代码；不认识返回 null */
export function normalizeLocale(value) {
  const raw = String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/_/g, '-')
    .replace(/\..*$/, '')
    .replace(/@.*$/, '')
  if (!raw || raw === 'c' || raw === 'posix') return null
  if (raw === 'zh' || raw.startsWith('zh-')) return 'zh-cn'
  if (raw === 'en' || raw.startsWith('en-')) return 'en'
  return null
}

function readPreferences() {
  if (!existsSync(PREFERENCES_FILE)) return {}
  try {
    const data = JSON.parse(readFileSync(PREFERENCES_FILE, 'utf8').replace(/^\uFEFF/, ''))
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {}
  } catch {
    return {}
  }
}

function writePreferences(preferences) {
  if (!Object.keys(preferences).length) {
    try {
      unlinkSync(PREFERENCES_FILE)
    } catch {
      /* 文件本来就不存在 */
    }
    return
  }
  mkdirSync(dirname(PREFERENCES_FILE), { recursive: true })
  writeFileSync(PREFERENCES_FILE, `${JSON.stringify(preferences, null, 2)}\n`, 'utf8')
}

function detectSystemLocale() {
  for (const key of SYSTEM_ENV_KEYS) {
    const detected = normalizeLocale(process.env[key])
    if (detected) return detected
  }
  try {
    return normalizeLocale(Intl.DateTimeFormat().resolvedOptions().locale)
  } catch {
    return null
  }
}

function detectLocale() {
  const fromEnv = normalizeLocale(process.env.MOMO_LANG)
  if (fromEnv) return { locale: fromEnv, source: 'env' }

  const fromSetting = normalizeLocale(readPreferences().language)
  if (fromSetting) return { locale: fromSetting, source: 'setting' }

  const fromSystem = detectSystemLocale()
  if (fromSystem) return { locale: fromSystem, source: 'system' }

  return { locale: 'en', source: 'fallback' }
}

/** 初始化 / 重新读取语言；msg 会在第一次调用时自动初始化 */
export function initLocale({ refresh = false } = {}) {
  if (!state || refresh) state = detectLocale()
  return state
}

export function getLocaleState() {
  return state ?? initLocale()
}

export function locale() {
  return getLocaleState().locale
}

export function localeTag() {
  return LOCALE_TAGS[locale()] ?? 'en-US'
}

/**
 * 保存用户语言偏好：zh-cn / en / auto（auto 表示删除设置，恢复跟随系统）
 * @returns {{ok: true, locale: string, active: string, auto: boolean} | {ok: false, value: string}}
 */
export function setLocalePreference(value) {
  const raw = String(value ?? '').trim()
  const preferences = readPreferences()
  if (raw.toLowerCase() === 'auto') {
    delete preferences.language
    writePreferences(preferences)
    initLocale({ refresh: true })
    return { ok: true, locale: '', active: locale(), auto: true }
  }
  const code = normalizeLocale(raw)
  if (!code || !SUPPORTED.has(code)) return { ok: false, value: raw }
  preferences.language = code
  writePreferences(preferences)
  initLocale({ refresh: true })
  return { ok: true, locale: code, active: locale(), auto: false }
}

/** 按当前语言选择文案，并替换 {name} 形式的参数 */
export function msg(zh, en, vars) {
  const template = locale() === 'zh-cn' ? zh : en
  if (!vars) return template
  return template.replace(/\{(\w+)\}/g, (whole, key) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : whole,
  )
}

/** 按当前语言格式化日期时间（默认 24 小时制） */
export function formatDateTime(value, options = { hour12: false }) {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString(localeTag(), options)
}

/** 按当前语言格式化日期 */
export function formatDate(value, options) {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString(localeTag(), options)
}
