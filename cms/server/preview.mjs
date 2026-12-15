// preview.mjs — 实时预览管线
// 完整复用博客 src/plugins 下的自定义语法插件，输出与博客一致的 HTML
import { Hono } from 'hono'
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import remarkDirective from 'remark-directive'
import remarkFrontmatter from 'remark-frontmatter'
import remarkRehype from 'remark-rehype'
import rehypeKatex from 'rehype-katex'
import rehypeStringify from 'rehype-stringify'
import rehypeComponents from 'rehype-components'
import { visit } from 'unist-util-visit'
import rehypeExpressiveCode, { createRenderer } from 'rehype-expressive-code'
import { readFile, stat } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { dirname, join, posix } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import matter from 'gray-matter'

import { remarkTypst } from '../../src/plugins/remark-typst.ts'
import { parseDirectiveNode } from '../../src/plugins/remark-directive-rehype.ts'
import { remarkCombined } from '../../src/plugins/remark-combined.ts'
import { customFigurePlugin } from '../../src/plugins/rehype-figure-plugin.ts'
import { rehypeLinkTarget } from '../../src/plugins/rehype-link-target.ts'
import { rehypeImageCollage } from '../../src/plugins/rehype-image-collage.ts'
import { annotatePreviewImages, tagPreviewCollage } from './preview-images.mjs'
import { admonition } from '../../src/plugins/rehype-component-admonition.ts'
import { GithubCardComponent } from '../../src/plugins/rehype-component-github-card.ts'
import { MusicCardComponent } from '../../src/plugins/rehype-component-music-card.ts'
import { QuoteComponent } from '../../src/plugins/rehype-component-quote.ts'
import { rehypeSearchAnchor } from '../../src/plugins/rehype-search-anchor.ts'
import { rehypePageFeatures } from '../../src/plugins/rehype-page-features.ts'
import { rehypePrivateEncrypt } from '../../src/plugins/rehype-private-encrypt.ts'
import { rehypeMermaid } from '../../src/plugins/rehype-mermaid.ts'
import ecConfig, { ecThemeOptions } from '../../ec.config.mjs'
import { normalizeData, BLOG_DIR } from './store.mjs'
import { CONFIG_PATH, readConfig } from './config-file.mjs'
import { MEMO_DIR } from './memos.mjs'

// ---------- 代码高亮：Expressive Code（官方实现，与博客共用根目录 ec.config.mjs） ----------
// 开关类配置（EC 开关与主题、图片拼图）取自 src/config.ts 的 siteConfig，按文件 mtime 缓存
let runtime
async function getRuntime() {
  const info = await stat(CONFIG_PATH).catch(() => null)
  const key = info ? `${info.mtimeMs}:${info.size}` : 'missing'
  if (runtime?.key === key) return runtime

  const parsed = await readConfig().catch(() => null)
  const site = parsed?.values?.siteConfig ?? {}

  // Expressive Code：关闭时预览退化为纯文本代码块
  const ecSettings = site.expressiveCode ?? {}
  const options = { ...ecConfig, ...ecThemeOptions(ecSettings) }
  const enabled = ecSettings.enable !== false
  // 单例渲染器：shiki 主题解析与基础样式生成只做一次
  const renderer = enabled ? createRenderer(options) : null

  // 图片拼图：默认值与博客 astro.config.mjs 中保持一致
  const collageSettings = site.theme?.imageCollage ?? {}

  runtime = {
    key,
    ec: {
      enabled,
      options: renderer ? { ...options, customCreateRenderer: () => renderer } : null,
    },
    collage: {
      enable: collageSettings.enable !== false,
      maxColumns: collageSettings.maxColumns ?? 4,
    },
  }
  return runtime
}

// ---------- 图片相对路径重写：./x.png -> /blog-content/<base>/x.png ----------
// 注意：必须是 unified 插件工厂（返回 transformer），不能直接返回 transformer
// prefix：文章正文用 /blog-content/，碎碎念预览用 /memo-content/
function rewriteImageSrcs(base, prefix = '/blog-content/') {
  return () => (tree) => {
    if (!base && prefix === '/blog-content/') return
    visit(tree, 'element', (node) => {
      if (node.tagName === 'img' && node.properties?.src) {
        node.properties.src = resolveImg(String(node.properties.src), base, prefix)
      }
    })
  }
}

function resolveImg(src, base, prefix = '/blog-content/') {
  if (/^(https?:|data:|#|\/)/.test(src)) return src
  const resolved = posix.normalize(posix.join(base || '', src))
  return prefix + resolved
}

// ---------- KaTeX CSS（内联 + 字体路径改写） ----------
const require = createRequire(import.meta.url)
const katexDir = dirname(require.resolve('katex/package.json'))
const katexCss = await readFile(join(katexDir, 'dist', 'katex.min.css'), 'utf-8')
  .then((css) => css.replace(/url\(fonts\//g, 'url(/katex-fonts/'))

// KaTeX 字体静态服务（加 CORS 头：预览 iframe 的 srcdoc origin 为 null，跨源加载字体需要放行）
const katexFonts = new Hono()
katexFonts.get('/*', async (c) => {
  const name = decodeURIComponent(c.req.path.slice('/katex-fonts/'.length))
  if (!name || name.includes('..')) return c.notFound()
  const file = join(katexDir, 'dist', 'fonts', name)
  const buf = await readFile(file).catch(() => null)
  if (!buf) return c.notFound()
  const ext = name.split('.').pop() || ''
  const mime =
    ext === 'woff2' ? 'font/woff2' :
    ext === 'woff' ? 'font/woff' :
    ext === 'ttf' ? 'font/ttf' : 'application/octet-stream'
  return c.body(buf, 200, {
    'Content-Type': mime,
    'Cache-Control': 'public, max-age=86400',
    'Access-Control-Allow-Origin': '*',
  })
})

// ---------- 正文样式（博客是唯一来源） ----------
// 设计 token（variables.css）与正文样式（markdown.css）直接读博客的 CSS 内联进预览，
// 博客改了样式预览立刻跟着变，不需要在 cms/server/prose.css 里再维护一份副本。
// 按 mtime 缓存：改完博客 CSS 不用重启 CMS。
const STYLES_DIR = fileURLToPath(new URL('../../src/styles/', import.meta.url))
const styleCache = new Map()

async function readBlogStyle(name) {
  const file = join(STYLES_DIR, name)
  const info = await stat(file).catch(() => null)
  const key = info ? `${info.mtimeMs}:${info.size}` : 'missing'
  const hit = styleCache.get(name)
  if (hit?.key === key) return hit.css
  const css = await readFile(file, 'utf-8').catch(() => '')
  styleCache.set(name, { key, css })
  return css
}

// 预览文档自己的排版与 CMS 拖拽样式（见 prose.css 顶部说明）
const proseCss = await readFile(join(dirname(fileURLToPath(import.meta.url)), 'prose.css'), 'utf-8')
// 预览文档自己的滚动条：与后台共用 src/scrollbar.css（实时预览同样显示细长圆角手柄）
const scrollbarCss = await readFile(new URL('../src/scrollbar.css', import.meta.url), 'utf-8')

// 主题：CMS 把当前主题预置在 srcdoc 的 <html data-theme> 上（见 EditorPage 的 withTheme），
// 博客的 [data-theme="dark"] 规则（variables.css / markdown.css）才会生效；切换主题时父页面
// 发一条 cms-theme 消息原地改属性。只有文档里没预置主题时才退回跟随系统。
const PREVIEW_THEME_SCRIPT = `<script>(function(){var r=document.documentElement;function apply(t){if(t==='light'||t==='dark')r.dataset.theme=t}if(!r.dataset.theme){var m=matchMedia('(prefers-color-scheme: dark)');apply(m.matches?'dark':'light')}addEventListener('message',function(e){var d=e.data;if(d&&d.type==='cms-theme')apply(d.theme)})})()</script>`

// 博客正文字体（Noto Serif SC / LXGW Bright / JetBrains Mono），样式表由 server/fonts.mjs 提供。
// 地址不带 .css：Vite dev server 会截走所有 .css 请求（见 fonts.mjs）。
const PREVIEW_FONT_LINKS = ['noto-serif-sc-400', 'noto-serif-sc-700', 'lxgw-bright', 'jetbrains-mono']
  .map((id) => `<link rel="stylesheet" href="/blog-fonts/${id}">`)
  .join('')

// 预览里的图片拖拽排序脚本（原样内联进预览文档）
const previewDragScript = await readFile(
  join(dirname(fileURLToPath(import.meta.url)), 'preview-drag.js'),
  'utf-8',
)

// 预览内的滚动同步 + 增量更新脚本（见文件头注释）
const previewSyncScript = await readFile(
  join(dirname(fileURLToPath(import.meta.url)), 'preview-sync.js'),
  'utf-8',
)

// Mermaid 图表渲染（mermaid 的 ESM 由 /mermaid-dist/* 提供，见 cms/vite.config.ts）
const previewMermaidScript = await readFile(
  join(dirname(fileURLToPath(import.meta.url)), 'preview-mermaid.js'),
  'utf-8',
)

// 博客的 public 目录：`/xxx.png` 这类绝对路径按它定位（与 astro.config.mjs 一致）
const PUBLIC_DIR = fileURLToPath(new URL('../../public/', import.meta.url))

// ---------- 主管线：remark 阶段（与 astro.config.mjs 顺序一致） ----------
// processor 一旦 process 就会被冻结，因此每个请求都新建
// imageMeta：{ offset, groups } —— 标注图片组，供编辑器在预览里拖拽排序后写回源码
function createProcessor(base, locale, ec, collage, imageMeta, layout = {}) {
  const prefix = layout.prefix || '/blog-content/'
  // 文章图片按文章目录定位，碎碎念图片统一在 src/content/memos/ 下
  const baseDir = layout.baseDir || (base ? join(BLOG_DIR, ...base.split('/')) : BLOG_DIR)
  const processor = unified()
    .use(remarkParse)
    // 解析并丢弃 frontmatter（yaml 节点在 remark-rehype 转换时被忽略，不会显示）
    .use(remarkFrontmatter)
    .use(remarkGfm)
    .use(remarkMath)
    .use(remarkDirective)
    .use(remarkTypst)
    .use(parseDirectiveNode)
    .use(remarkCombined)
    // 图片分组标注：必须在 remark-rehype 之前（需要 mdast 的 position）
    .use(annotatePreviewImages, imageMeta)
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypeKatex)
    .use(customFigurePlugin)
    .use(rehypeMermaid)
    // [文字](url){target="_blank"}：新标签页打开 + 右上箭头图标（与博客同一插件）
    .use(rehypeLinkTarget)
    // 连续放置的多张图片自动拼图（与博客同一插件与配置）；预览没有真实文件路径，
    // baseDir 由 base（文章目录）推出，/xxx.png 按 public 目录定位
    .use(rehypeImageCollage, {
      ...collage,
      baseDir,
      publicDir: PUBLIC_DIR,
    })
    // 把 gid 复制到拼图容器上：预览脚本靠它找到可以拖拽排序的组
    .use(tagPreviewCollage)
    // 正文内加密块：预览直接展开明文（与 pnpm dev 一致），必须在 rehypeComponents 之前
    .use(rehypePrivateEncrypt, { encrypt: false, defaultLocale: 'zh-cn', messages: {} })
    .use(rehypeComponents, {
      components: {
        github: GithubCardComponent,
        music: MusicCardComponent,
        quote: QuoteComponent,
        note: admonition('note'),
        tip: admonition('tip'),
        important: admonition('important'),
        caution: admonition('caution'),
        warning: admonition('warning'),
      },
    })
    .use(rewriteImageSrcs(base, prefix))
  // Expressive Code：与博客同一个渲染器与配置；getBlockLocale 让代码块文案跟随文章语言
  if (ec.enabled) {
    processor.use(rehypeExpressiveCode, { ...ec.options, getBlockLocale: () => locale })
  }
  // 与博客一致的搜索锚点，只为保持插件链与最终 HTML 结构一致
  processor.use(rehypeSearchAnchor)
  // 按页特性标记：预览里没有 file.data.astro，属于空操作，只为两条链路保持一致
  processor.use(rehypePageFeatures)
  return processor.use(rehypeStringify, { allowDangerousHtml: true })
}

const preview = new Hono()

// POST /api/preview  { data, body, base? }
preview.post('/', async (c) => {
  const body = await c.req.json().catch(() => null)
  if (!body || typeof body !== 'object') return c.json({ error: '无效请求体' }, 400)

  const data = normalizeData(body.data || {})
  const content = typeof body.body === 'string' ? body.body : ''
  const markdown = matter.stringify(content, data)
  // scope=memos：碎碎念预览，图片走 /memo-content/ 且相对 src/content/memos/ 解析
  const isMemo = body.scope === 'memos'
  const base = isMemo
    ? ''
    : typeof body.base === 'string'
      ? body.base.replace(/^\/+/, '').replace(/\/+$/, '')
      : ''
  const layout = isMemo
    ? { prefix: '/memo-content/', baseDir: MEMO_DIR }
    : { prefix: '/blog-content/' }
  // 文章语言（编辑器传入），用于 Expressive Code 的界面文案
  const lang = typeof body.lang === 'string' ? body.lang.toLowerCase() : ''
  const locale = lang === 'zh-cn' ? 'zh-CN' : lang || undefined

  let html
  const imageGroups = []
  try {
    const { ec, collage } = await getRuntime()
    // 图片区间按「正文」计：frontmatter 是 matter.stringify 补在前面的，先求出正文的起始偏移
    const bodyOffset = content ? markdown.indexOf(content) : 0
    const imageMeta = { groups: imageGroups, offset: bodyOffset >= 0 ? bodyOffset : -1 }
    const file = await createProcessor(base, locale, ec, collage, imageMeta, layout).process(markdown)
    html = String(file)
  } catch (e) {
    console.error('[preview] render failed:', e?.stack || e)
    return c.json({ error: e?.message || String(e) }, 400)
  }

  const [tokensCss, markdownCss, viewerCss] = await Promise.all([
    readBlogStyle('variables.css'),
    readBlogStyle('markdown.css'),
    readBlogStyle('mermaid-viewer.css'),
  ])

  // 文档外壳的指纹：样式 / 字体 / 主题脚本变了，前端才需要重写 srcdoc 重建文档；
  // 没变就把 html 打补丁进现有文档（不闪、不重新加载字体与图片、滚动位置不跳）
  const style = createHash('sha1')
    .update(PREVIEW_THEME_SCRIPT)
    .update(PREVIEW_FONT_LINKS)
    .update(katexCss)
    .update(tokensCss)
    .update(markdownCss)
    .update(viewerCss)
    .update(proseCss)
    .update(scrollbarCss)
    .update(previewMermaidScript)
    .digest('hex')
    .slice(0, 12)

  const doc =
    '<!doctype html><html><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1.0">' +
    PREVIEW_THEME_SCRIPT +
    PREVIEW_FONT_LINKS +
    `<style>${katexCss}</style>` +
    `<style data-cms-scrollbar>${tokensCss}\n${markdownCss}\n${viewerCss}\n${proseCss}\n${scrollbarCss}</style></head>` +
    `<body><article class="markdown-content">${html}</article>` +
    // 拖拽脚本常驻：增量更新时预览文档不会重建，没在初始文档里的脚本加不进来
    `<script>${previewDragScript}</script>` +
    `<script>${previewMermaidScript}</script>` +
    `<script>${previewSyncScript}</script>` +
    '</body></html>'

  // 返回 JSON（不是 text/html），避免 dev server 向预览文档注入 HMR 脚本；
  // doc 是首次加载 / 重建用的完整文档，html 是正文（增量更新用），
  // imageGroups 供拖拽排序后精确改写 Markdown
  return c.json({ doc, html, style, imageGroups })
})

export { preview, katexFonts }
