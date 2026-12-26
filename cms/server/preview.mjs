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
import getReadingTime from 'reading-time'
import { toString as mdastToString } from 'mdast-util-to-string'
import ts from 'typescript'

import { remarkTypst } from '../../src/plugins/remark-typst.ts'
import { parseDirectiveNode } from '../../src/plugins/remark-directive-rehype.ts'
import { remarkCombined } from '../../src/plugins/remark-combined.ts'
import { customFigurePlugin } from '../../src/plugins/rehype-figure-plugin.ts'
import { rehypeLinkTarget } from '../../src/plugins/rehype-link-target.ts'
import { rehypeVideoEmbed } from '../../src/plugins/rehype-video-embed.ts'
import { rehypeImageCollage } from '../../src/plugins/rehype-image-collage.ts'
import { rehypeStackGallery } from '../../src/plugins/rehype-stack-gallery.ts'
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
import { formatFullDate } from '../../src/utils/content/time.ts'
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
  const stackSettings = collageSettings.stack ?? {}

  runtime = {
    key,
    ec: {
      enabled,
      options: renderer ? { ...options, customCreateRenderer: () => renderer } : null,
    },
    collage: {
      enable: collageSettings.enable !== false,
      style: collageSettings.style === 'stack' ? 'stack' : 'collage',
      maxColumns: collageSettings.maxColumns ?? 4,
      stack: stackSettings,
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

// ---------- 完整文章模式（full）：文章页头部 ----------
// 与 src/pages/[...locale]/blog/[...id].astro 的正文页头部一致：标题 / 日期 / 元信息 / 封面 / 草稿提示。
const ARTICLE_LABELS = {
  zh: { words: '字', minutes: '分钟', uncategorized: '未分类' },
  en: { words: 'words', minutes: 'min read', uncategorized: 'Uncategorized' },
}

const DRAFT_TEXT = {
  zh: {
    warning: '草稿警告：',
    description: '此文章为草稿，只出现在测试环境，生产环境将不会显示。',
  },
  en: {
    warning: 'Draft Warning: ',
    description:
      'This article is a draft and only appears in the testing environment. It will not be displayed in the production environment.',
  },
}

// 预览里没有图标字体，用内联 SVG 代替文章页的 Icon（不引入外部资源）
const ARTICLE_ICONS = {
  date:
    '<svg class="cms-article-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>',
  words:
    '<svg class="cms-article-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"></path><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"></path></svg>',
  minutes:
    '<svg class="cms-article-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>',
  category:
    '<svg class="cms-article-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="9" x2="20" y2="9"></line><line x1="4" y1="15" x2="20" y2="15"></line><line x1="10" y1="3" x2="8" y2="21"></line><line x1="16" y1="3" x2="14" y2="21"></line></svg>',
  warning:
    '<svg class="cms-draft-icon" xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>',
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

// 双引号属性值：单引号不用转义（拖拽提示的 CSS 字符串会用单引号包住）
function escapeAttr(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function escapeCssString(value) {
  return String(value)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\r?\n/g, '\\a ')
}

function encodePathSegments(path) {
  return path.split('/').map(encodeURIComponent).join('/')
}

// 封面路径：相对路径按文章目录解析到 /blog-content/，/ 开头按 public 文件，http(s) / data 原样
function resolveCoverUrl(image, base) {
  const src = typeof image === 'string' ? image.trim() : image ? String(image).trim() : ''
  if (!src) return ''
  if (/^(https?:|data:)/i.test(src)) return src
  if (src.startsWith('/')) {
    return '/api/media/file?scope=public&path=' + encodePathSegments(src.replace(/^\/+/, ''))
  }
  const resolved = posix.normalize(posix.join(base || '', src.replace(/^\.\//, '')))
  return '/blog-content/' + encodePathSegments(resolved)
}

function formatArticleDate(pubDate, lang) {
  if (!pubDate) return ''
  try {
    return formatFullDate(pubDate, lang)
  } catch {
    return String(pubDate)
  }
}

// 字数 / 阅读时长与 src/plugins/remark-reading-time.ts 同一算法（reading-time + mdast-util-to-string）。
// 预览管线跳过 remark-reading-time，所以单独解析正文 mdast（不含 frontmatter）再算。
// remark-directive 会在解析阶段改变指令写法的 AST；博客的 remark-reading-time 在解析后、
// 转换前拿到的是带指令节点的树，这里保持同样的解析扩展。
const readingTimeParser = unified().use(remarkParse).use(remarkGfm).use(remarkMath).use(remarkDirective)

function readingStats(content) {
  let text = content
  try {
    text = mdastToString(readingTimeParser.parse(content))
  } catch {
    /* 解析失败时退回源码统计 */
  }
  const stats = getReadingTime(text)
  return {
    words: Number.isFinite(stats.words) ? stats.words : 0,
    minutes: Math.max(1, Math.round(stats.minutes)),
  }
}

function renderFullArticle({ data, base, lang, content, bodyHtml, articleStyle }) {
  const isZh = lang.startsWith('zh')
  const labels = isZh ? ARTICLE_LABELS.zh : ARTICLE_LABELS.en
  const draftText = isZh ? DRAFT_TEXT.zh : DRAFT_TEXT.en
  const title = data.title == null ? '' : String(data.title)
  const category = data.category == null ? '' : String(data.category)
  const categoryText = category.trim() ? category : labels.uncategorized
  const dateText = formatArticleDate(data.pubDate, isZh ? lang || 'zh-cn' : 'en')
  const coverUrl = resolveCoverUrl(data.image, base)
  const stats = readingStats(content)

  const coverHtml = coverUrl
    ? `<div class="cms-article-cover"><img src="${escapeAttr(coverUrl)}" alt="${escapeAttr(title)}" loading="eager" decoding="async"></div>`
    : ''
  const draftHtml = data.draft
    ? `<div class="cms-draft-banner" role="note">${ARTICLE_ICONS.warning}<div><p><span class="cms-draft-banner-title">${escapeHtml(draftText.warning)}</span>${escapeHtml(draftText.description)}</p></div></div>`
    : ''

  return (
    '<div class="cms-article">' +
    '<div class="cms-article-header">' +
    `<h1 class="cms-article-title">${escapeHtml(title)}</h1>` +
    `<p class="cms-article-date">${ARTICLE_ICONS.date}<span>${escapeHtml(dateText)}</span></p>` +
    '<div class="cms-article-meta">' +
    `<p class="cms-article-meta-item">${ARTICLE_ICONS.words}<span><span class="cms-article-meta-value">${escapeHtml(stats.words)}</span> ${escapeHtml(labels.words)}</span></p>` +
    `<p class="cms-article-meta-item">${ARTICLE_ICONS.minutes}<span><span class="cms-article-meta-value">${escapeHtml(stats.minutes)}</span> ${escapeHtml(labels.minutes)}</span></p>` +
    `<p class="cms-article-meta-item">${ARTICLE_ICONS.category}<span class="category-tag">${escapeHtml(categoryText)}</span></p>` +
    '</div>' +
    '</div>' +
    coverHtml +
    draftHtml +
    `<article class="markdown-content" style="${articleStyle}">${bodyHtml}</article>` +
    '</div>'
  )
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

// 正文 :::stack 堆叠轮播的交互（与站点共用同一个 TypeScript 脚本；去掉类型后内联，
// 由 preview-sync 在增量更新后重新扫描）
const stackGalleryScript = ts.transpileModule(
  await readFile(new URL('../../src/utils/client/stackGalleryCore.ts', import.meta.url), 'utf-8'),
  {
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.ESNext,
    },
  },
).outputText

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
    // ::video{url="..."}：在线视频嵌入（与博客同一插件）
    .use(rehypeVideoEmbed)
    // :::stack 指定语法堆叠轮播：必须在拼图之前收走图片（与博客同一插件；显式语法始终生效）
    .use(rehypeStackGallery, { ...(collage.stack ?? {}), locale })
    // 连续放置的多张图片自动拼图（与博客同一插件与配置）；预览没有真实文件路径，
    // baseDir 由 base（文章目录）推出，/xxx.png 按 public 目录定位
    .use(rehypeImageCollage, {
      ...collage,
      locale,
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
  // 预览模式：body 只给正文（默认，兼容旧前端）；full 额外渲染文章页头部
  const mode = body.mode === 'full' ? 'full' : 'body'
  // CMS 界面语言（用于预览里的本地化文案，例如图片拖拽提示）
  const uiLang = typeof body.uiLang === 'string' ? body.uiLang.toLowerCase() : ''

  let bodyHtml
  const imageGroups = []
  try {
    const { ec, collage } = await getRuntime()
    // 图片区间按「正文」计：frontmatter 是 matter.stringify 补在前面的，先求出正文的起始偏移
    const bodyOffset = content ? markdown.indexOf(content) : 0
    const imageMeta = { groups: imageGroups, offset: bodyOffset >= 0 ? bodyOffset : -1 }
    const file = await createProcessor(base, locale, ec, collage, imageMeta, layout).process(markdown)
    bodyHtml = String(file)
  } catch (e) {
    console.error('[preview] render failed:', e?.stack || e)
    return c.json({ error: e?.message || String(e) }, 400)
  }

  // 拖拽提示文案由文章元素上的 CSS 自定义属性和 prose.css 的 var() 一起决定
  const dragLabel = uiLang === 'zh-cn' ? '拖动排序' : 'Drag to reorder'
  const articleStyle = escapeAttr(`--cms-drag-label: '${escapeCssString(dragLabel)}'`)
  const html =
    mode === 'full'
      ? renderFullArticle({ data, base, lang, content, bodyHtml, articleStyle })
      : `<article class="markdown-content" style="${articleStyle}">${bodyHtml}</article>`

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
    .update(stackGalleryScript)
    .update(previewMermaidScript)
    .update(mode)
    .digest('hex')
    .slice(0, 12)

  // 前端带上来上次的外壳指纹：一致时只回增量 html，不再重复传输整份 doc（约 176 KB）
  const reuseDoc = typeof body.style === 'string' && body.style === style
  const payload = { html, style, imageGroups }
  if (!reuseDoc) {
    payload.doc =
      '<!doctype html><html><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width, initial-scale=1.0">' +
      PREVIEW_THEME_SCRIPT +
      PREVIEW_FONT_LINKS +
      `<style>${katexCss}</style>` +
      `<style data-cms-scrollbar>${tokensCss}\n${markdownCss}\n${viewerCss}\n${proseCss}\n${scrollbarCss}</style></head>` +
      `<body><div data-cms-preview-root>${html}</div>` +
      // 拖拽脚本常驻：增量更新时预览文档不会重建，没在初始文档里的脚本加不进来
      `<script>${previewDragScript}</script>` +
      `<script>${stackGalleryScript}</script>` +
      `<script>${previewMermaidScript}</script>` +
      `<script>${previewSyncScript}</script>` +
      '</body></html>'
  }

  // 返回 JSON（不是 text/html），避免 dev server 向预览文档注入 HMR 脚本；
  // doc 仅首次加载 / 外壳变化时返回，html 是正文（增量更新用），
  // imageGroups 供拖拽排序后精确改写 Markdown
  return c.json(payload)
})

export { preview, katexFonts }
