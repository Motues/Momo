// fonts.mjs — 博客正文字体，供预览 iframe 使用
//
// 预览文档是 srcdoc（origin 为 null），字体属于跨源资源，响应必须带 CORS 头。
// CSS 里的 url(./xxx.woff2) 会改写成 /blog-fonts/files/<id>--<文件名>，只放行白名单里的文件。
// 与博客的字体引入一一对应：
//   - Layout.astro        @fontsource/noto-serif-sc 400 / 700（正文 --momo-font-serif）
//   - Layout.astro        @chinese-fonts/lxgwwenkaibright（引用块 / 界面 --momo-font-sans）
//   - Markdown.astro      @fontsource-variable/jetbrains-mono（代码 --momo-font-mono）
import { Hono } from 'hono'
import { readFile } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

const FONTS = [
  { id: 'noto-serif-sc-400', css: '@fontsource/noto-serif-sc/400.css' },
  { id: 'noto-serif-sc-700', css: '@fontsource/noto-serif-sc/700.css' },
  { id: 'lxgw-bright', css: '@chinese-fonts/lxgwwenkaibright/dist/LXGWBright-Medium/result.css' },
  { id: 'jetbrains-mono', css: '@fontsource-variable/jetbrains-mono/index.css' },
]

const MIME = {
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
}

/** 字体文件名 → 绝对路径（只登记 CSS 里真正引用到的文件） */
const files = new Map()
/** id → 改写后的 CSS（进程内缓存，字体不会在运行期变） */
const cssCache = new Map()

async function loadCss(spec) {
  if (cssCache.has(spec.id)) return cssCache.get(spec.id)
  const cssPath = require.resolve(spec.css)
  const dir = dirname(cssPath)
  const source = await readFile(cssPath, 'utf-8')
  const css = source.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (raw, _quote, ref) => {
    if (/^(?:https?:|data:)/i.test(ref)) return raw
    const abs = join(dir, ref.replace(/^\.\//, ''))
    const name = `${spec.id}--${basename(abs)}`
    files.set(name, abs)
    return `url("/blog-fonts/files/${name}")`
  })
  cssCache.set(spec.id, css)
  return css
}

const fonts = new Hono()

// GET /blog-fonts/<id>            字体样式表（url 已改写）
// GET /blog-fonts/files/<文件名>   字体文件（白名单）
//
// ⚠️ 样式表地址不带 .css 后缀：Vite dev server 会把任何 .css 请求当成自己的样式模块处理，
// 请求根本到不了 Hono（实测 /api/foo.css 也会返回 index.html）。
fonts.get('/*', async (c) => {
  const rest = decodeURIComponent(c.req.path.slice('/blog-fonts/'.length))

  if (rest.startsWith('files/')) {
    const file = files.get(rest.slice('files/'.length))
    if (!file) return c.notFound()
    const buf = await readFile(file).catch(() => null)
    if (!buf) return c.notFound()
    return c.body(buf, 200, {
      'Content-Type': MIME[extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'public, max-age=86400',
      // 预览 iframe（srcdoc，origin 为 null）跨源加载字体需要放行
      'Access-Control-Allow-Origin': '*',
    })
  }

  const spec = FONTS.find((f) => f.id === rest || `${f.id}.css` === rest)
  if (!spec) return c.notFound()
  const css = await loadCss(spec)
  return c.body(css, 200, {
    'Content-Type': 'text/css; charset=utf-8',
    'Cache-Control': 'public, max-age=86400',
    'Access-Control-Allow-Origin': '*',
  })
})

export { fonts }
