// imagebed.mjs — CMS 图床：S3 兼容存储（R2 / MinIO / OSS）、兰空图床（Lsky Pro）、自定义 HTTP 接口
//
// 配置只存在本地 .momo/imagebed.json（已被 .gitignore 忽略），不会写进博客仓库与构建产物；
// IMAGEBED_* 环境变量可以覆盖其中任意字段（见 ENV_FIELDS），密钥优先用环境变量。
import { createHash, createHmac } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, extname } from 'node:path'
import { fileURLToPath } from 'node:url'

const CONFIG_FILE = fileURLToPath(new URL('../../.momo/imagebed.json', import.meta.url))

const DEFAULT_CONFIG = {
  provider: 'none',
  s3: {
    endpoint: '',
    region: 'auto',
    bucket: '',
    accessKeyId: '',
    secretAccessKey: '',
    publicUrl: '',
    prefix: '',
    forcePathStyle: true,
  },
  lsky: { apiUrl: '', token: '', albumId: '', strategyId: '' },
  custom: { url: '', field: 'file', jsonPath: 'data.url', headers: '', form: '' },
}

export const PROVIDER_LABELS = {
  none: '未启用',
  s3: 'S3 兼容存储',
  lsky: '兰空图床',
  custom: '自定义接口',
}

// 环境变量 → 配置路径；值为空字符串时忽略（方便只在 shell 里临时覆盖某几项）
const ENV_FIELDS = [
  ['provider', 'IMAGEBED_PROVIDER'],
  ['s3.endpoint', 'IMAGEBED_S3_ENDPOINT'],
  ['s3.region', 'IMAGEBED_S3_REGION'],
  ['s3.bucket', 'IMAGEBED_S3_BUCKET'],
  ['s3.accessKeyId', 'IMAGEBED_S3_ACCESS_KEY_ID'],
  ['s3.secretAccessKey', 'IMAGEBED_S3_SECRET_ACCESS_KEY'],
  ['s3.publicUrl', 'IMAGEBED_S3_PUBLIC_URL'],
  ['s3.prefix', 'IMAGEBED_S3_PREFIX'],
  ['s3.forcePathStyle', 'IMAGEBED_S3_FORCE_PATH_STYLE'],
  ['lsky.apiUrl', 'IMAGEBED_LSKY_API_URL'],
  ['lsky.token', 'IMAGEBED_LSKY_TOKEN'],
  ['lsky.albumId', 'IMAGEBED_LSKY_ALBUM_ID'],
  ['lsky.strategyId', 'IMAGEBED_LSKY_STRATEGY_ID'],
  ['custom.url', 'IMAGEBED_CUSTOM_URL'],
  ['custom.field', 'IMAGEBED_CUSTOM_FIELD'],
  ['custom.jsonPath', 'IMAGEBED_CUSTOM_JSON_PATH'],
  ['custom.headers', 'IMAGEBED_CUSTOM_HEADERS'],
  ['custom.form', 'IMAGEBED_CUSTOM_FORM'],
]

const CONTENT_TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
}

// ---------- 配置读写 ----------

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function deepMerge(base, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return base
  const out = Array.isArray(base) ? [...base] : { ...base }
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue
    const current = out[key]
    out[key] =
      value && typeof value === 'object' && !Array.isArray(value)
        ? deepMerge(current && typeof current === 'object' ? current : {}, value)
        : value
  }
  return out
}

function setByPath(target, path, value) {
  const keys = path.split('.')
  let node = target
  for (const key of keys.slice(0, -1)) {
    if (!node[key] || typeof node[key] !== 'object') node[key] = {}
    node = node[key]
  }
  node[keys[keys.length - 1]] = value
}

// 磁盘上的配置（不含环境变量）：保存时以它为基础，避免把环境变量里的值写进文件
async function loadFileConfig() {
  const raw = await readFile(CONFIG_FILE, 'utf8').catch(() => null)
  let parsed = null
  if (raw) {
    try {
      parsed = JSON.parse(raw)
    } catch {
      parsed = null // 文件损坏时按默认配置处理，保存会把它覆盖成合法 JSON
    }
  }
  const merged = deepMerge(clone(DEFAULT_CONFIG), parsed || {})
  if (!PROVIDER_LABELS[merged.provider]) merged.provider = 'none'
  return merged
}

function applyEnv(values) {
  const applied = []
  for (const [path, name] of ENV_FIELDS) {
    const raw = process.env[name]
    if (raw === undefined || raw === '') continue
    const value = path === 's3.forcePathStyle'
      ? !['0', 'false', 'no', 'off'].includes(raw.toLowerCase())
      : raw
    setByPath(values, path, value)
    applied.push(name)
  }
  if (applied.includes('IMAGEBED_PROVIDER') && !PROVIDER_LABELS[values.provider]) {
    values.provider = 'none'
  }
  return applied
}

async function readConfig() {
  const values = await loadFileConfig()
  const env = applyEnv(values)
  return { values, env }
}

async function writeConfig(values) {
  await mkdir(dirname(CONFIG_FILE), { recursive: true })
  const tmp = `${CONFIG_FILE}.tmp`
  await writeFile(tmp, `${JSON.stringify(values, null, 2)}\n`, { mode: 0o600 })
  await rename(tmp, CONFIG_FILE)
}

function isConfigured(values) {
  if (values.provider === 's3') {
    const s3 = values.s3 || {}
    return !!(s3.endpoint && s3.bucket && s3.accessKeyId && s3.secretAccessKey)
  }
  if (values.provider === 'lsky') {
    return !!(values.lsky?.apiUrl && values.lsky?.token)
  }
  if (values.provider === 'custom') {
    return !!values.custom?.url
  }
  return false
}

// 给前端的状态：密钥只返回「是否已设置」，避免明文出现在设置弹窗里
export async function getImageBedStatus() {
  const { values, env } = await readConfig()
  const s3 = values.s3 || {}
  const lsky = values.lsky || {}
  const custom = values.custom || {}
  return {
    provider: values.provider,
    label: PROVIDER_LABELS[values.provider] || values.provider,
    configured: isConfigured(values),
    env,
    s3: {
      endpoint: s3.endpoint || '',
      region: s3.region || '',
      bucket: s3.bucket || '',
      accessKeyId: s3.accessKeyId || '',
      publicUrl: s3.publicUrl || '',
      prefix: s3.prefix || '',
      forcePathStyle: s3.forcePathStyle !== false,
      hasSecret: !!s3.secretAccessKey,
    },
    lsky: {
      apiUrl: lsky.apiUrl || '',
      albumId: lsky.albumId || '',
      strategyId: lsky.strategyId || '',
      hasToken: !!lsky.token,
    },
    custom: {
      url: custom.url || '',
      field: custom.field || 'file',
      jsonPath: custom.jsonPath || 'data.url',
      headers: typeof custom.headers === 'string' ? custom.headers : JSON.stringify(custom.headers || {}, null, 0),
      form: typeof custom.form === 'string' ? custom.form : JSON.stringify(custom.form || {}, null, 0),
    },
  }
}

function assertHttpUrl(value, label) {
  if (!value) return
  try {
    const url = new URL(String(value))
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error()
  } catch {
    throw new Error(`${label} 必须是 http(s) 地址`)
  }
}

function parseJsonObject(raw, label) {
  if (raw === undefined || raw === null || raw === '') return {}
  if (typeof raw === 'object') {
    if (Array.isArray(raw)) throw new Error(`${label} 必须是 JSON 对象`)
    return raw
  }
  try {
    const parsed = JSON.parse(String(raw))
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error()
    }
    return parsed
  } catch {
    throw new Error(`${label} 必须是合法的 JSON 对象，例如 {"Authorization": "Bearer xxx"}`)
  }
}

// 保存设置：只接受已知字段；密钥传空字符串表示「保持原值」
export async function saveImageBedConfig(input) {
  if (!input || typeof input !== 'object') throw new Error('无效的图床配置')
  const provider = String(input.provider || 'none')
  if (!PROVIDER_LABELS[provider]) throw new Error('未知的图床类型')

  const current = await loadFileConfig()
  const next = {
    provider,
    s3: { ...current.s3 },
    lsky: { ...current.lsky },
    custom: { ...current.custom },
  }

  if (input.s3 && typeof input.s3 === 'object') {
    for (const key of Object.keys(next.s3)) {
      if (input.s3[key] === undefined) continue
      next.s3[key] = typeof input.s3[key] === 'boolean' ? input.s3[key] : String(input.s3[key])
    }
    if (!String(input.s3.secretAccessKey || '').trim()) next.s3.secretAccessKey = current.s3.secretAccessKey || ''
  }
  if (input.lsky && typeof input.lsky === 'object') {
    for (const key of Object.keys(next.lsky)) {
      if (input.lsky[key] === undefined) continue
      next.lsky[key] = String(input.lsky[key])
    }
    if (!String(input.lsky.token || '').trim()) next.lsky.token = current.lsky.token || ''
  }
  if (input.custom && typeof input.custom === 'object') {
    for (const key of Object.keys(next.custom)) {
      if (input.custom[key] === undefined) continue
      next.custom[key] = String(input.custom[key])
    }
  }

  assertHttpUrl(next.s3.endpoint, 'S3 接口地址')
  assertHttpUrl(next.s3.publicUrl, 'S3 公开访问地址')
  assertHttpUrl(next.lsky.apiUrl, '兰空图床地址')
  if (next.custom.url) assertHttpUrl(next.custom.url, '自定义上传地址')
  parseJsonObject(next.custom.headers, '自定义请求头')
  parseJsonObject(next.custom.form, '自定义表单字段')

  await writeConfig(next)
  return getImageBedStatus()
}

// ---------- 上传 ----------

// 把内容按 provider 发到图床，返回 { provider, name, url }
export async function uploadToImageBed({ data, name, mime }) {
  const { values } = await readConfig()
  const provider = values.provider
  if (provider === 'none') throw new Error('还没有启用图床：先在媒体库的「图床设置」里选择一种')
  if (provider === 's3') {
    requireFields(values.s3, { endpoint: '接口地址', bucket: 'Bucket', accessKeyId: 'AccessKey ID', secretAccessKey: 'Secret Access Key' })
    return uploadS3(values.s3, data, name, mime)
  }
  if (provider === 'lsky') {
    requireFields(values.lsky, { apiUrl: '图床地址', token: 'Token' })
    return uploadLsky(values.lsky, data, name, mime)
  }
  if (provider === 'custom') {
    requireFields(values.custom, { url: '上传地址' })
    return uploadCustom(values.custom, data, name, mime)
  }
  throw new Error('未知的图床类型')
}

function requireFields(config, fields) {
  for (const [key, label] of Object.entries(fields)) {
    if (!String(config?.[key] || '').trim()) throw new Error(`图床缺少配置：${label}`)
  }
}

function sha256Hex(data) {
  return createHash('sha256').update(data).digest('hex')
}

function hmac(key, data) {
  return createHmac('sha256', key).update(data).digest()
}

function formatAmzDate(date) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
}

function trimSlashes(value) {
  return String(value || '').replace(/^\/+|\/+$/g, '')
}

function encodeKey(key) {
  return key.split('/').map(encodeURIComponent).join('/')
}

function joinUrl(base, key) {
  return `${String(base).replace(/\/+$/, '')}/${encodeKey(key)}`
}

// S3 对象地址：publicUrl 优先（R2 / 自定义域名），否则回退到存储端点（MinIO 公开桶可直接访问）
function s3ObjectUrl(s3, key) {
  if (String(s3.publicUrl || '').trim()) return joinUrl(s3.publicUrl, key)
  return joinUrl(s3EndpointUrl(s3), key)
}

function s3EndpointUrl(s3) {
  const raw = String(s3.endpoint || '').trim().replace(/\/+$/, '')
  const url = new URL(raw)
  if (s3.forcePathStyle !== false) {
    return `${url.origin}${url.pathname.replace(/\/+$/, '')}/${encodeURIComponent(s3.bucket)}`
  }
  return `${url.protocol}//${s3.bucket}.${url.host}${url.pathname.replace(/\/+$/, '')}`
}

// AWS Signature V4（PUT 对象）。导出签名函数便于用 AWS 官方示例向量自测。
export function signS3Request({
  method,
  url,
  headers = {},
  payloadHash,
  accessKeyId,
  secretAccessKey,
  region = 'us-east-1',
  service = 's3',
  now = new Date(),
}) {
  const target = new URL(url)
  const amzDate = formatAmzDate(now)
  const dateStamp = amzDate.slice(0, 8)
  const headerMap = {
    host: target.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  }
  for (const [key, value] of Object.entries(headers)) {
    if (value === undefined || value === null) continue
    headerMap[String(key).toLowerCase()] = String(value)
  }
  const names = Object.keys(headerMap).sort()
  const canonicalHeaders = names
    .map((name) => `${name}:${String(headerMap[name]).trim().replace(/\s+/g, ' ')}\n`)
    .join('')
  const signedHeaders = names.join(';')
  const canonicalUri = target.pathname || '/'
  const canonicalQuery = [...target.searchParams.entries()]
    .map(([k, v]) => [encodeURIComponent(k), encodeURIComponent(v)])
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('&')
  const canonicalRequest = [
    String(method).toUpperCase(),
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n')
  const scope = `${dateStamp}/${region}/${service}/aws4_request`
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest)].join('\n')
  const kDate = hmac(`AWS4${secretAccessKey}`, dateStamp)
  const kRegion = hmac(kDate, region)
  const kService = hmac(kRegion, service)
  const kSigning = hmac(kService, 'aws4_request')
  const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex')
  const authorization =
    `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`
  return {
    ...headers,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    authorization,
  }
}

async function uploadS3(s3, data, name, mime) {
  const ext = extname(name).toLowerCase()
  const now = new Date()
  const key = [
    trimSlashes(s3.prefix),
    String(now.getUTCFullYear()),
    String(now.getUTCMonth() + 1).padStart(2, '0'),
    `${sha256Hex(data).slice(0, 16)}${ext}`,
  ]
    .filter(Boolean)
    .join('/')
  // 上传走存储端点，返回的外链走 publicUrl：两者不能混用（R2 的 S3 端点不是公开域名）
  const uploadUrl = joinUrl(s3EndpointUrl(s3), key)
  const publicUrl = s3ObjectUrl(s3, key)
  const payloadHash = sha256Hex(data)
  const headers = signS3Request({
    method: 'PUT',
    url: uploadUrl,
    headers: { 'content-type': mime || CONTENT_TYPES[ext] || 'application/octet-stream' },
    payloadHash,
    accessKeyId: s3.accessKeyId,
    secretAccessKey: s3.secretAccessKey,
    region: s3.region || 'us-east-1',
  })
  const res = await fetch(uploadUrl, {
    method: 'PUT',
    headers,
    body: data,
    signal: AbortSignal.timeout(60000),
  }).catch((error) => {
    throw new Error(`无法连接 S3：${error.cause?.message || error.message}`)
  })
  if (!res.ok) {
    const detail = (await res.text().catch(() => '')).slice(0, 200)
    throw new Error(`S3 上传失败（${res.status}）：${detail || res.statusText}`)
  }
  return { provider: 's3', name, url: publicUrl, key }
}

function lskyEndpoint(apiUrl) {
  const base = String(apiUrl || '').trim().replace(/\/+$/, '')
  return /\/api\/v\d+$/.test(base) ? `${base}/upload` : `${base}/api/v1/upload`
}

function absoluteUrl(value, base) {
  if (!value || typeof value !== 'string') return ''
  try {
    return new URL(value, base).href
  } catch {
    return ''
  }
}

function pickPath(object, paths) {
  for (const path of paths) {
    let node = object
    for (const key of path.split('.')) {
      if (!node || typeof node !== 'object') {
        node = undefined
        break
      }
      node = node[key]
    }
    if (typeof node === 'string' && node.trim()) return node.trim()
  }
  return ''
}

async function uploadLsky(lsky, data, name, mime) {
  const endpoint = lskyEndpoint(lsky.apiUrl)
  const form = new FormData()
  form.append('file', new Blob([data], { type: mime || 'application/octet-stream' }), name)
  if (lsky.albumId) form.append('album_id', String(lsky.albumId))
  if (lsky.strategyId) form.append('strategy_id', String(lsky.strategyId))
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { Authorization: `Bearer ${lsky.token}`, Accept: 'application/json' },
    body: form,
    signal: AbortSignal.timeout(60000),
  }).catch((error) => {
    throw new Error(`无法连接兰空图床：${error.message}`)
  })
  const json = await res.json().catch(() => null)
  if (!res.ok || !json || json.status === false) {
    throw new Error(`兰空图床返回错误：${json?.message || res.status}`)
  }
  const url = absoluteUrl(pickPath(json, ['data.links.url', 'data.url', 'data.link']), endpoint)
  if (!url) throw new Error('兰空图床没有返回图片地址（检查 Token 与接口地址）')
  return { provider: 'lsky', name, url }
}

async function uploadCustom(custom, data, name, mime) {
  const target = String(custom.url || '').trim()
  const form = new FormData()
  form.append(custom.field || 'file', new Blob([data], { type: mime || 'application/octet-stream' }), name)
  for (const [key, value] of Object.entries(parseJsonObject(custom.form, '自定义表单字段'))) {
    form.append(key, String(value))
  }
  const headers = parseJsonObject(custom.headers, '自定义请求头')
  const res = await fetch(target, {
    method: 'POST',
    headers,
    body: form,
    signal: AbortSignal.timeout(60000),
  }).catch((error) => {
    throw new Error(`无法连接自定义图床：${error.message}`)
  })
  const json = await res.json().catch(() => null)
  if (!res.ok) {
    throw new Error(`自定义图床返回错误（${res.status}）：${json?.message || res.statusText}`)
  }
  const url = absoluteUrl(pickPath(json, [custom.jsonPath || 'data.url', 'url', 'data.url']), target)
  if (!url) throw new Error(`自定义图床没有返回图片地址：检查返回 JSON 路径（当前 ${custom.jsonPath || 'data.url'}）`)
  return { provider: 'custom', name, url }
}
