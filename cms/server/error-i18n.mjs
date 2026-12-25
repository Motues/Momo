// error-i18n.mjs — 把服务端返回的错误文案与图床状态标签本地化（客户端通过 X-CMS-Locale 传递语言）
// 页面 DOM 文案走 cms/src/i18n；这里只处理接口响应里散落的服务端中文消息，避免改动各路由的返回结构。

const EXACT = {
  '文章不存在': 'Post not found',
  'path 不能为空': 'path is required',
  '路径格式错误，应为 /api/articles/<path>/<lang>': 'Invalid path format, expected /api/articles/<path>/<lang>',
  '无效请求体': 'Invalid request body',
  'paths 必须是数组': 'paths must be an array',
  'paths 不能为空': 'paths cannot be empty',
  '没有语言版本': 'No language versions',
  '文件数量超过 ZIP 上限': 'Too many files for a ZIP archive',
  '没有可导出的文章': 'No posts to export',
  '无效路径': 'Invalid path',
  '无效请求体，应为 { values }': 'Invalid request body, expected { values }',
  '保存失败': 'Save failed',
  '友链下标必须是数组': 'Friend link indexes must be an array',
  '配置数组的最后一项不是独占整行的写法，无法追加元素': 'The last item of the config array does not occupy its own line, cannot append',
  '配置改动区间重叠，已放弃写入': 'Config edit ranges overlap; write aborted',
  '友链注释写回校验失败（为安全起见未写入文件）': 'Friend link comment-out verification failed (file not written for safety)',
  '未启用': 'Disabled',
  'S3 兼容存储': 'S3-compatible storage',
  '兰空图床': 'Lsky Pro',
  '自定义接口': 'Custom endpoint',
  'S3 接口地址': 'S3 endpoint',
  'S3 公开访问地址': 'S3 public URL',
  '兰空图床地址': 'Lsky Pro URL',
  '自定义上传地址': 'Custom upload URL',
  '自定义请求头': 'Custom headers',
  '自定义表单字段': 'Custom form fields',
  '无效的图床配置': 'Invalid image host config',
  '未知的图床类型': 'Unknown image host type',
  '还没有启用图床：先在媒体库的「图床设置」里选择一种': 'Image host is not enabled: choose one in Media → Image host settings first',
  '接口地址': 'endpoint',
  '图床地址': 'image host URL',
  '上传地址': 'upload URL',
  '兰空图床没有返回图片地址（检查 Token 与接口地址）': 'Lsky Pro did not return an image URL (check the token and API URL)',
  'scope 只能是 blog 或 public': 'scope must be blog or public',
  '无效的媒体路径': 'Invalid media path',
  '无法解析表单': 'Unable to parse the form',
  '缺少文件字段 file': 'Missing file field: file',
  '无效的上传目录': 'Invalid upload directory',
  '视频只能上传到 public 目录（推荐 public/videos）': 'Videos can only be uploaded to the public directory (public/videos recommended)',
  '视频大小不能超过 512MB': 'Video size cannot exceed 512 MB',
  '图片大小不能超过 20MB': 'Image size cannot exceed 20 MB',
  '仅支持 png / jpg / jpeg / gif / webp / avif / svg 图片与 mp4 / m4v / webm / mov / ogv 视频': 'Only png / jpg / jpeg / gif / webp / avif / svg images and mp4 / m4v / webm / mov / ogv videos are supported',
  '仅支持 png / jpg / jpeg / gif / webp / avif / svg 图片': 'Only png / jpg / jpeg / gif / webp / avif / svg images are supported',
  '媒体文件不存在': 'Media file not found',
  '替换视频只能上传视频文件': 'Replacing a video requires a video file',
  '当前环境未加载 sharp，无法转换格式，请上传同格式图片': 'sharp is not loaded in this environment; upload an image of the same format',
  '视频只能放在 public 目录（推荐 public/videos）': 'Videos can only be placed in the public directory (public/videos recommended)',
  '无效的目标目录': 'Invalid target directory',
  '目标位置与当前位置相同': 'Target location is the same as the current one',
  '保存图床设置失败': 'Failed to save image host settings',
  '上传到图床失败': 'Upload to image host failed',
  '无效的文件名': 'Invalid file name',
  '同一天的碎碎念太多了': 'Too many memos on the same day',
  '日期格式应为 YYYY-MM-DD': 'Date format must be YYYY-MM-DD',
  '碎碎念内容不能为空': 'Memo content cannot be empty',
  '无效的碎碎念文件名': 'Invalid memo file name',
  '碎碎念不存在': 'Memo not found',
  '碎碎念未启用或数据源不是 local': 'Memos are disabled or the provider is not local',
  '文章文件夹不存在': 'Post folder not found',
  '无效的 slugId': 'Invalid slugId',
  '文章已存在': 'Post already exists',
  '仅支持图片文件': 'Only image files are supported',
  '图片大小不能超过 10MB': 'Image size cannot exceed 10 MB',
  '无效的文章路径': 'Invalid post path',
  '请输入视频链接': 'Please enter a video URL',
  '请输入有效的视频链接': 'Please enter a valid video URL',
  '该链接没有可直接播放的视频地址': 'No directly playable video URL was found for this link',
  'AnyFetcher 今日解析次数已达上限，请稍后再试': 'AnyFetcher daily quota reached; try again later',
  'AnyFetcher 请求超时，请稍后重试': 'AnyFetcher request timed out; try again later',
  '无法连接 AnyFetcher，请检查网络后重试': 'Unable to connect to AnyFetcher; check your network and try again',
  '视频解析失败': 'Video parsing failed',
}

const PATTERNS = [
  [/^不支持的语言: (.+)$/, 'Unsupported language: $1'],
  [/^不支持的操作: (.+)$/, 'Unsupported action: $1'],
  [/^无效的友链下标：(.+)$/, 'Invalid friend link index: $1'],
  [/^无法定位配置数组: (.+)$/, 'Unable to locate config array: $1'],
  [/^无法定位数组元素: (.+)$/, 'Unable to locate array element: $1'],
  [/^数组元素 (.+) 不是独占整行的写法，无法整行注释（请手工删除）$/, 'Array element $1 does not occupy its own line and cannot be commented out (delete it manually)'],
  [/^无法定位配置字段: (.+)$/, 'Unable to locate config field: $1'],
  [/^配置写回校验失败: (.+?)（为安全起见未写入文件）$/, 'Config write-back verification failed: $1 (file not written for safety)'],
  [/^(.+) 必须是 http\(s\) 地址$/, '$1 must be an http(s) URL'],
  [/^(.+) 必须是 JSON 对象$/, '$1 must be a JSON object'],
  [/^(.+) 必须是合法的 JSON 对象，例如 (.+)$/, '$1 must be a valid JSON object, e.g. $2'],
  [/^图床缺少配置：(.+)$/, 'Image host is missing config: $1'],
  [/^无法连接 S3：(.+)$/, 'Unable to connect to S3: $1'],
  [/^S3 上传失败（(.+)）：(.*)$/, 'S3 upload failed ($1): $2'],
  [/^无法连接兰空图床：(.+)$/, 'Unable to connect to Lsky Pro: $1'],
  [/^兰空图床返回错误：(.+)$/, 'Lsky Pro returned an error: $1'],
  [/^无法连接自定义图床：(.+)$/, 'Unable to connect to the custom image host: $1'],
  [/^自定义图床返回错误（(.+)）：(.*)$/, 'Custom image host returned an error ($1): $2'],
  [/^自定义图床没有返回图片地址：检查返回 JSON 路径（当前 (.+)）$/, 'Custom image host did not return an image URL: check the JSON path (currently $1)'],
  [/^替换视频需要相同格式的视频（(.+)）$/, 'Replacing a video requires the same format ($1)'],
  [/^替换需要相同格式的图片（(.+)）$/, 'Replacement requires the same image format ($1)'],
  [/^视频重命名请保留原扩展名 (.+)$/, 'Keep the original extension when renaming a video ($1)'],
  [/^无法打开文件管理器: (.+)$/, 'Unable to open the file manager: $1'],
  [/^目标路径已存在: (.+)$/, 'Target path already exists: $1'],
  [/^AnyFetcher 解析失败（(\d+)）$/, 'AnyFetcher failed to parse the link ($1)'],
  [/^AnyFetcher 解析失败：(.+)$/, 'AnyFetcher failed to parse the link: $1'],
]

// 图床状态里的服务端标签（GET / PUT /api/media/host 的 label 字段）
const HOST_LABELS = {
  '未启用': 'Disabled',
  'S3 兼容存储': 'S3-compatible storage',
  '兰空图床': 'Lsky Pro',
  '自定义接口': 'Custom endpoint',
}

export function translateServerMessage(message) {
  if (typeof message !== 'string' || !message) return message
  if (EXACT[message]) return EXACT[message]
  for (const [pattern, replacement] of PATTERNS) {
    if (pattern.test(message)) return message.replace(pattern, replacement)
  }
  return message
}

export function isEnglishLocale(value) {
  const locale = String(value || '').toLowerCase()
  if (!locale) return false
  if (locale.startsWith('zh')) return false
  return true
}

/** 递归翻译响应 JSON 里名为 error 的字段；host 接口额外翻译 label */
export function localizePayload(payload, { locale, path }) {
  if (!isEnglishLocale(locale)) return payload
  const translateHostLabel = /^\/api\/media\/host\/?$/.test(path || '')
  let changed = false
  const walk = (value) => {
    if (Array.isArray(value)) {
      const next = value.map(walk)
      if (next.some((item, i) => item !== value[i])) changed = true
      return next
    }
    if (!value || typeof value !== 'object') return value
    const out = {}
    for (const [key, item] of Object.entries(value)) {
      let next = item
      if (key === 'error' && typeof item === 'string') {
        next = translateServerMessage(item)
      } else if (key === 'label' && typeof item === 'string' && translateHostLabel && HOST_LABELS[item]) {
        next = HOST_LABELS[item]
      } else if (item && typeof item === 'object') {
        next = walk(item)
      }
      if (next !== item) changed = true
      out[key] = next
    }
    return changed ? out : value
  }
  return walk(payload)
}
