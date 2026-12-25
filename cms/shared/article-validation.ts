// 文章字段校验（CMS 前端与 Node 服务端共用；不要引入浏览器 / Node 专属依赖）
export const ARTICLE_LANGS = ['zh-cn', 'en'] as const

export interface ArticleFieldError {
  field: string
  code: string
  params?: Record<string, string | number>
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2}):(\d{2}))?$/

function pad(n: number) {
  return String(n).padStart(2, '0')
}

/** 本地日期 YYYY-MM-DD（不要用 toISOString，它按 UTC 取日期，跨时区会差一天） */
export function localDateString(date: Date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** 本地日期时间 YYYY-MM-DD HH:mm:ss */
export function localDateTimeString(date: Date = new Date()) {
  return `${localDateString(date)} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

/** 严格的本地日期时间格式校验（YYYY-MM-DD 或 YYYY-MM-DD HH:mm:ss） */
export function isValidArticleDate(value: unknown): boolean {
  if (typeof value !== 'string') return false
  const match = DATE_RE.exec(value.trim())
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (month < 1 || month > 12 || day < 1 || day > 31) return false
  // 用 UTC 构造只做日历合法性检查，避开本地夏令时
  const date = new Date(Date.UTC(year, month - 1, day))
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return false
  }
  if (match[4] !== undefined) {
    const hh = Number(match[4])
    const mm = Number(match[5])
    const ss = Number(match[6])
    if (hh > 23 || mm > 59 || ss > 59) return false
  }
  return true
}

/** slugId / 文章路径的安全校验：POSIX 相对路径，禁止空段、.、.. 与 NUL */
export function isSafeSlugId(raw: unknown): boolean {
  if (typeof raw !== 'string') return false
  const value = raw.trim()
  if (!value) return false
  if (value.includes('\\') || value.includes('\0')) return false
  if (value.startsWith('/') || value.endsWith('/')) return false
  return value.split('/').every((part) => part !== '' && part !== '.' && part !== '..')
}

export interface ValidateArticleOptions {
  /** 全局已有 slugId -> 所属文章路径（同一篇文章的多个语言版本可传数组） */
  existingSlugIds?: Record<string, string | string[]>
  /** 当前文章路径（查重时排除自己） */
  currentPath?: string
}

export function validateArticleFields(
  data: Record<string, unknown>,
  opts: ValidateArticleOptions = {},
): ArticleFieldError[] {
  const errors: ArticleFieldError[] = []
  const add = (field: string, code: string, params?: Record<string, string | number>) => {
    errors.push({ field, code, params })
  }

  if (typeof data.title !== 'string' || !data.title.trim()) add('title', 'titleRequired')
  else if (/[\r\n]/.test(data.title)) add('title', 'titleInvalid')

  if (typeof data.pubDate !== 'string' || !data.pubDate.trim()) add('pubDate', 'pubDateRequired')
  else if (!isValidArticleDate(data.pubDate)) add('pubDate', 'pubDateInvalid')

  const slugRaw = data.slugId
  if (typeof slugRaw !== 'string' || !slugRaw.trim()) add('slugId', 'slugIdRequired')
  else if (!isSafeSlugId(slugRaw)) add('slugId', 'slugIdInvalid')
  else if (opts.existingSlugIds) {
    const owners = opts.existingSlugIds[slugRaw.trim()]
    const list = Array.isArray(owners) ? owners : owners ? [owners] : []
    const other = list.find((owner) => owner !== opts.currentPath)
    if (other) add('slugId', 'slugIdDuplicate', { path: other })
  }

  const pin = data.pinTop
  if (payloadHas(data, 'pinTop') && (typeof pin !== 'number' || !Number.isFinite(pin) || pin < 0 || !Number.isInteger(pin))) {
    add('pinTop', 'pinTopInvalid')
  }

  if (payloadHas(data, 'password')) {
    if (typeof data.password !== 'string' || !data.password.trim()) add('password', 'passwordRequired')
  }

  if (payloadHas(data, 'image')) {
    if (typeof data.image !== 'string') add('image', 'imageInvalid')
    else {
      const image = data.image.trim()
      if (/[\r\n]/.test(image)) add('image', 'imageInvalid')
      else if (image && /^[a-z][a-z0-9+.-]*:/i.test(image) && !/^(https?:|data:image\/)/i.test(image)) {
        add('image', 'imageInvalid')
      }
    }
  }

  for (const field of ['description', 'category'] as const) {
    if (payloadHas(data, field) && typeof data[field] !== 'string') add(field, `${field}Invalid`)
  }
  if (payloadHas(data, 'draft') && typeof data.draft !== 'boolean') add('draft', 'draftInvalid')

  return errors
}

function payloadHas(data: Record<string, unknown>, key: string) {
  return Object.prototype.hasOwnProperty.call(data, key) && data[key] !== undefined
}

/** 服务端错误文案（前端用 i18n 映射同 code，保持一致） */
export function articleErrorText(err: ArticleFieldError): string {
  const params = err.params || {}
  switch (err.code) {
    case 'titleRequired': return '标题不能为空'
    case 'titleInvalid': return '标题不能包含换行'
    case 'pubDateRequired': return '发布日期不能为空'
    case 'pubDateInvalid': return '发布日期格式应为 YYYY-MM-DD 或 YYYY-MM-DD HH:mm:ss'
    case 'slugIdRequired': return 'slugId 不能为空'
    case 'slugIdInvalid': return 'slugId 应为安全的相对路径'
    case 'slugIdDuplicate': return `slugId 已被文章 ${params.path} 使用`
    case 'pinTopInvalid': return '置顶权重应为非负整数'
    case 'passwordRequired': return '私密文章必须填写密码'
    case 'imageInvalid': return '封面路径无效'
    case 'imageNotFound': return '封面文件不存在'
    case 'descriptionInvalid': return '描述必须是文本'
    case 'categoryInvalid': return '分类必须是文本'
    case 'draftInvalid': return '草稿状态必须是布尔值'
    default: return '文章字段校验失败'
  }
}
