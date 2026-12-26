// preview-pipeline.mjs — CMS 预览处理器构造
// 共享插件来自 src/plugins/pipeline.ts（与 astro.config.mjs 同一份顺序），这里只补解析阶段
// 与预览专用步骤（图片分组标注、拼图 gid、相对路径改写、可选的 Expressive Code）。
// ⚠️ cms/server 由 Node 原生加载：导入 .ts 必须带扩展名。
import { posix } from 'node:path'
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkFrontmatter from 'remark-frontmatter'
import remarkGfm from 'remark-gfm'
import remarkRehype from 'remark-rehype'
import rehypeStringify from 'rehype-stringify'
import rehypeExpressiveCode from 'rehype-expressive-code'
import { visit } from 'unist-util-visit'

import { createMarkdownPipeline } from '../../src/plugins/pipeline.ts'
import { annotatePreviewImages, tagPreviewCollage } from './preview-images.mjs'

// ---------- 图片相对路径重写：./x.png -> /blog-content/<base>/x.png ----------
// 注意：必须是 unified 插件工厂（返回 transformer），不能直接返回 transformer
// prefix：文章正文用 /blog-content/，碎碎念预览用 /memo-content/
export function rewriteImageSrcs(base, prefix = '/blog-content/') {
  return () => (tree) => {
    if (!base && prefix === '/blog-content/') return
    visit(tree, 'element', (node) => {
      if (node.tagName === 'img' && node.properties?.src) {
        node.properties.src = resolveImg(String(node.properties.src), base, prefix)
      }
    })
  }
}

export function resolveImg(src, base, prefix = '/blog-content/') {
  if (/^(https?:|data:|#|\/)/.test(src)) return src
  const resolved = posix.normalize(posix.join(base || '', src))
  return prefix + resolved
}

function useEntries(processor, entries) {
  for (const entry of entries) {
    if (Array.isArray(entry)) processor.use(...entry)
    else processor.use(entry)
  }
}

/**
 * 创建一次性预览处理器（unified 在 process 后冻结，每个请求都要新建）。
 * @param {object} [options]
 * @param {string} [options.base] 文章在 content/blog 下的相对目录（碎碎念为 ''），用于图片 URL 改写
 * @param {string | null} [options.baseDir] 相对图片的绝对基准目录（文章目录 / 碎碎念目录）
 * @param {string} [options.prefix] 图片内容路由前缀：/blog-content/ 或 /memo-content/
 * @param {string | null} [options.locale] Expressive Code / stack 轮播的界面语言
 * @param {{ enabled: boolean, options: object | null }} [options.ec] Expressive Code 运行时配置
 * @param {object} [options.collage] 图片拼图配置（与 astro.config.mjs 一致）
 * @param {{ groups: unknown[], offset: number }} [options.imageMeta] 图片拖拽分组元数据
 * @param {string | null} [options.publicDir] public 目录绝对路径
 * @param {object} [options.components] 自定义 rehype-components 组件表
 * @param {string} [options.defaultLocale] :::encrypt 默认语言
 */
export function createPreviewProcessor(options = {}) {
  const {
    base = '',
    baseDir = null,
    prefix = '/blog-content/',
    locale = null,
    ec = { enabled: false, options: null },
    collage = {},
    imageMeta = { groups: [], offset: 0 },
    publicDir = null,
    components,
    defaultLocale = 'zh-cn',
  } = options

  // Expressive Code：与博客同一插件；开关 / 主题由调用方算好，关闭时不挂插件
  const expressiveCode = ec?.enabled
    ? [rehypeExpressiveCode, { ...ec.options, getBlockLocale: () => locale }]
    : null

  const { remarkPlugins, rehypePlugins } = createMarkdownPipeline({
    mode: 'preview',
    encrypt: false,
    privateMessages: {},
    defaultLocale,
    imageCollage: collage,
    stack: collage?.stack,
    publicDir,
    components,
    preview: {
      base,
      baseDir,
      prefix,
      locale,
      imageMeta,
      annotateImages: annotatePreviewImages,
      tagCollage: tagPreviewCollage,
      rewriteImages: rewriteImageSrcs,
      expressiveCode,
    },
  })

  const processor = unified()
    .use(remarkParse)
    // 解析并丢弃 frontmatter（yaml 节点在 remark-rehype 转换时被忽略，不会显示）
    .use(remarkFrontmatter)
    .use(remarkGfm)
  useEntries(processor, remarkPlugins)
  processor.use(remarkRehype, { allowDangerousHtml: true })
  useEntries(processor, rehypePlugins)
  return processor.use(rehypeStringify, { allowDangerousHtml: true })
}
