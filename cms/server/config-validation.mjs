// config-validation.mjs — 服务端对已知数值字段与语言列表做安全范围校验
const ALLOWED_LANGS = new Set(['zh-cn', 'en'])

export const NUMERIC_RULES = {
  'siteConfig.pageSize': { min: 1, max: 500, integer: true },
  'siteConfig.toc.depth': { min: 1, max: 4, integer: true },
  'siteConfig.theme.imageCollage.maxColumns': { min: 2, max: 6, integer: true },
  'siteConfig.theme.imageCollage.stack.desktopSides': { min: 0, max: 3, integer: true },
  'siteConfig.theme.imageCollage.stack.mobileSides': { min: 0, max: 2, integer: true },
  'siteConfig.theme.photoCover.mask': { min: 0, max: 1 },
  'siteConfig.theme.overlayScrollbars.size': { min: 1, max: 32, integer: true },
  'siteConfig.memos.options.pageSize': { min: 1, max: 500, integer: true },
  'profileConfig.startYear': { min: 1970, max: 9999, integer: true },
}

function getByPath(obj, path) {
  let cur = obj
  for (const key of path.split('.')) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined
    cur = cur[key]
  }
  return cur
}

/** 返回第一条错误文案，全部合法返回 null */
export function validateConfigValues(values) {
  for (const [path, rule] of Object.entries(NUMERIC_RULES)) {
    const value = getByPath(values, path)
    if (value === undefined) continue
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return `配置项 ${path} 必须是数字`
    }
    if (rule.integer && !Number.isInteger(value)) {
      return `配置项 ${path} 必须是整数`
    }
    if (value < rule.min || value > rule.max) {
      return `配置项 ${path} 必须在 ${rule.min} 到 ${rule.max} 之间`
    }
  }

  const i18n = values?.i18nConfig
  if (i18n && typeof i18n === 'object') {
    if ('defaultLanguage' in i18n) {
      const lang = i18n.defaultLanguage
      if (typeof lang !== 'string' || !ALLOWED_LANGS.has(lang)) {
        return `默认语言不受支持：${String(lang)}`
      }
    }
    if ('supportedLanguages' in i18n) {
      const list = i18n.supportedLanguages
      if (!Array.isArray(list) || !list.length) return '支持的语言列表不能为空'
      const seen = new Set()
      for (const lang of list) {
        if (typeof lang !== 'string' || !ALLOWED_LANGS.has(lang)) {
          return `支持的语言不受支持：${String(lang)}`
        }
        if (seen.has(lang)) return `支持的语言列表中存在重复项：${lang}`
        seen.add(lang)
      }
      if (typeof i18n.defaultLanguage === 'string' && !seen.has(i18n.defaultLanguage)) {
        return '默认语言必须包含在支持的语言列表中'
      }
    }
  }
  return null
}
