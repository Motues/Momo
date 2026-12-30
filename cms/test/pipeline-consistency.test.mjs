import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkFrontmatter from 'remark-frontmatter'
import remarkGfm from 'remark-gfm'
import remarkRehype from 'remark-rehype'
import rehypeStringify from 'rehype-stringify'
import rehypeExpressiveCode from 'rehype-expressive-code'

import { createMarkdownPipeline } from '../../src/plugins/pipeline.ts'
import { createPreviewProcessor } from '../server/preview-pipeline.mjs'
import { annotatePreviewImages, tagPreviewCollage } from '../server/preview-images.mjs'
import { MARKDOWN_SPECIAL_FEATURES } from '../../src/utils/content/markdownFeatures.ts'

const PUBLIC_DIR = fileURLToPath(new URL('../../public/', import.meta.url))
const FIXTURE = readFileSync(new URL('./fixtures/pipeline.md', import.meta.url), 'utf8')

const PRIVATE_MESSAGES = {
  'zh-cn': {
    label: '加密内容',
    placeholder: '输入密码',
    unlock: '解锁',
    unlocking: '解锁中',
    wrongAttempts: '密码错误',
    locked: '已锁定',
    lockedMinutes: '稍后重试',
    missing: '缺少密码',
    unsupported: '不支持',
    noJs: '需要脚本',
  },
}

test('每个特殊样式功能键都有对应的样式文件', () => {
  for (const feature of MARKDOWN_SPECIAL_FEATURES) {
    const file = new URL(`../../src/styles/markdown-special/${feature}.css`, import.meta.url)
    assert.ok(existsSync(file), 'missing stylesheet: ' + feature)
  }
  for (const name of ['mermaid-viewer.css']) {
    const file = new URL(`../../src/styles/markdown-special/${name}`, import.meta.url)
    assert.ok(existsSync(file), 'missing stylesheet: ' + name)
  }
  assert.ok(
    existsSync(new URL('../../src/styles/photo-cover.css', import.meta.url)),
    'missing stylesheet: photo-cover.css',
  )
})

// 预览专用钩子用有名字的函数占位，便于通过函数名断言插件顺序
function rewriteImagesStub() {}

function pluginName(entry) {
  const plugin = Array.isArray(entry) ? entry[0] : entry
  return plugin?.name || '<anonymous>'
}

function pluginNames(entries) {
  return entries.map(pluginName)
}

function entryOptions(entries, name) {
  const entry = entries.find((item) => pluginName(item) === name)
  assert.ok(entry, 'missing plugin ' + name)
  return Array.isArray(entry) ? entry[1] : undefined
}

function useEntries(processor, entries) {
  for (const entry of entries) {
    if (Array.isArray(entry)) processor.use(...entry)
    else processor.use(entry)
  }
}

function createSiteLikeProcessor(pipeline) {
  const processor = unified()
    .use(remarkParse)
    .use(remarkFrontmatter)
    .use(remarkGfm)
  useEntries(processor, pipeline.remarkPlugins)
  processor.use(remarkRehype, { allowDangerousHtml: true })
  useEntries(processor, pipeline.rehypePlugins)
  return processor.use(rehypeStringify, { allowDangerousHtml: true })
}

test('站点与预览的共享插件顺序固定，且各自只带本模式专用步骤', () => {
  const site = createMarkdownPipeline({
    mode: 'site',
    lqip: { enable: false },
    encrypt: true,
    privateMessages: PRIVATE_MESSAGES,
    defaultLocale: 'zh-cn',
    imageCollage: { enable: true, style: 'stack', maxColumns: 3 },
    stack: { ratio: '1 / 1' },
    publicDir: PUBLIC_DIR,
    searchAnchor: { excludeDirs: ['/tmp/memos'] },
  })

  const imageMeta = { groups: [], offset: 0 }
  const preview = createMarkdownPipeline({
    mode: 'preview',
    encrypt: false,
    privateMessages: {},
    defaultLocale: 'zh-cn',
    imageCollage: { enable: true, style: 'stack', maxColumns: 3 },
    stack: { ratio: '1 / 1' },
    publicDir: PUBLIC_DIR,
    preview: {
      base: '2026/sample',
      baseDir: '/tmp/post',
      prefix: '/memo-content/',
      locale: 'zh-CN',
      imageMeta,
      annotateImages: annotatePreviewImages,
      tagCollage: tagPreviewCollage,
      rewriteImages: () => rewriteImagesStub,
      expressiveCode: [rehypeExpressiveCode, { getBlockLocale: () => 'zh-CN' }],
    },
  })

  // 任何插件只加进一条链或改动顺序，这两组断言都会失败
  assert.deepEqual(pluginNames(site.remarkPlugins), [
    'remarkMath',
    'remarkHasMath',
    'remarkReadingTime',
    'remarkDirective',
    'remarkTypst',
    'parseDirectiveNode',
    'remarkCombined',
    'remarkLqip',
  ])
  assert.deepEqual(pluginNames(preview.remarkPlugins), [
    'remarkMath',
    'remarkDirective',
    'remarkTypst',
    'parseDirectiveNode',
    'remarkCombined',
    'annotatePreviewImages',
  ])
  assert.deepEqual(pluginNames(site.rehypePlugins), [
    'rehypeKatex',
    'customFigurePlugin',
    'rehypeMermaid',
    'rehypeLinkTarget',
    'rehypeVideoEmbed',
    'rehypeStackGallery',
    'rehypeImageCollage',
    'rehypePrivateEncrypt',
    'rehypeComponents',
    'rehypeSearchAnchor',
    'rehypePageFeatures',
  ])
  assert.deepEqual(pluginNames(preview.rehypePlugins), [
    'rehypeKatex',
    'customFigurePlugin',
    'rehypeMermaid',
    'rehypeLinkTarget',
    'rehypeVideoEmbed',
    'rehypeStackGallery',
    'rehypeImageCollage',
    'tagPreviewCollage',
    'rehypePrivateEncrypt',
    'rehypeComponents',
    'rewriteImagesStub',
    'rehypeExpressiveCode',
    'rehypeSearchAnchor',
    'rehypePageFeatures',
  ])

  // 配置相关选项由调用方传入并原样落到对应插件
  assert.deepEqual(entryOptions(site.remarkPlugins, 'remarkLqip'), { enable: false })
  assert.deepEqual(entryOptions(site.rehypePlugins, 'rehypeStackGallery'), {
    ratio: '1 / 1',
  })
  assert.deepEqual(entryOptions(site.rehypePlugins, 'rehypeImageCollage'), {
    enable: true,
    style: 'stack',
    maxColumns: 3,
    stack: { ratio: '1 / 1' },
    publicDir: PUBLIC_DIR,
  })
  assert.deepEqual(entryOptions(site.rehypePlugins, 'rehypePrivateEncrypt'), {
    encrypt: true,
    defaultLocale: 'zh-cn',
    messages: PRIVATE_MESSAGES,
  })
  assert.deepEqual(entryOptions(site.rehypePlugins, 'rehypeSearchAnchor'), {
    excludeDirs: ['/tmp/memos'],
  })
  assert.deepEqual(
    Object.keys(entryOptions(site.rehypePlugins, 'rehypeComponents').components),
    ['github', 'music', 'quote', 'note', 'tip', 'important', 'caution', 'warning'],
  )

  assert.deepEqual(
    entryOptions(preview.remarkPlugins, 'annotatePreviewImages'),
    imageMeta,
  )
  assert.deepEqual(entryOptions(preview.rehypePlugins, 'rehypeStackGallery'), {
    ratio: '1 / 1',
    locale: 'zh-CN',
  })
  assert.deepEqual(entryOptions(preview.rehypePlugins, 'rehypeImageCollage'), {
    enable: true,
    style: 'stack',
    maxColumns: 3,
    stack: { ratio: '1 / 1' },
    locale: 'zh-CN',
    baseDir: '/tmp/post',
    publicDir: PUBLIC_DIR,
  })
  assert.deepEqual(entryOptions(preview.rehypePlugins, 'rehypePrivateEncrypt'), {
    encrypt: false,
    defaultLocale: 'zh-cn',
    messages: {},
  })
  assert.equal(entryOptions(preview.rehypePlugins, 'rehypeSearchAnchor'), undefined)

  // Expressive Code 关闭时只少了这一个可选插件，其余顺序不变
  const previewNoEc = createMarkdownPipeline({
    mode: 'preview',
    encrypt: false,
    preview: {
      annotateImages: annotatePreviewImages,
      tagCollage: tagPreviewCollage,
      rewriteImages: () => rewriteImagesStub,
      expressiveCode: null,
    },
  })
  assert.deepEqual(
    pluginNames(previewNoEc.rehypePlugins),
    pluginNames(preview.rehypePlugins).filter((name) => name !== 'rehypeExpressiveCode'),
  )
})

test('同一份 fixture 在站点与预览管线下都渲染出共享语法，并保留各自专用行为', async () => {
  const sitePipeline = createMarkdownPipeline({
    mode: 'site',
    lqip: { enable: false },
    encrypt: true,
    privateMessages: PRIVATE_MESSAGES,
    defaultLocale: 'zh-cn',
    imageCollage: { enable: true, style: 'collage', maxColumns: 4 },
    stack: {},
    publicDir: PUBLIC_DIR,
    searchAnchor: { excludeDirs: [] },
  })
  const siteProcessor = createSiteLikeProcessor(sitePipeline)
  const siteResult = await siteProcessor.process({
    value: FIXTURE,
    path: 'fixture/zh-cn.md',
    data: { astro: { frontmatter: {} } },
  })
  const siteHtml = String(siteResult)

  const previewGroups = []
  const previewProcessor = createPreviewProcessor({
    base: '2026/sample',
    baseDir: null,
    prefix: '/blog-content/',
    locale: 'zh-CN',
    ec: { enabled: false, options: null },
    collage: { enable: true, style: 'collage', maxColumns: 4, stack: {} },
    imageMeta: { groups: previewGroups, offset: 0 },
    publicDir: PUBLIC_DIR,
  })
  const previewHtml = String(
    await previewProcessor.process(
      { value: FIXTURE, path: 'fixture/zh-cn.md' },
    ),
  )

  const sharedMarkers = [
    ['提示块', 'class="note"'],
    ['提示块标题', 'admonition-title'],
    ['提示块标题文字', '提示标题'],
    ['提示块正文', '提示块正文'],
    ['GitHub 卡片', 'data-repo="Motues/Momo"'],
    ['GitHub 链接', 'href="https://github.com/Motues/Momo"'],
    ['音乐卡片', 'data-song-id="123456"'],
    ['音乐链接', 'href="https://music.163.com/#/song?id=123456"'],
    ['音乐卡片平台', 'data-music-server="netease"'],
    ['音乐卡片平台别名', 'data-music-server="tencent"'],
    ['音乐卡片播放按钮', 'data-music-play'],
    ['QQ 音乐链接', 'href="https://y.qq.com/n/ryqq/songDetail/0039MnYb0qxYhV"'],
    ['视频嵌入', 'video-embed is-file'],
    ['视频地址', 'https://example.com/demo.mp4'],
    ['居中引用', 'class="quote"'],
    ['居中引用文字', '>居中引用<'],
    ['注音', '<ruby>汉字<rt>han zi</rt></ruby>'],
    ['折叠', '<span class="spoiler">折叠文字</span>'],
    ['彩虹文字', '<span class="rainbow-text">彩虹文字</span>'],
    ['下划线', '<span class="underline-text">下划线文字</span>'],
    ['高亮', '<span class="highlight-text">高亮文字</span>'],
    ['行内公式', 'class="katex"'],
    ['块级公式', 'katex-display'],
    ['代码块语言', 'language-js'],
    ['代码块内容', 'const answer = 42'],
    ['拼图容器', 'class="image-collage"'],
    ['堆叠轮播', 'class="stack-gallery"'],
    ['堆叠轮播标记', 'data-stack-gallery'],
    ['Mermaid 容器', 'class="mermaid-diagram"'],
    ['Mermaid 源码', 'graph TD'],
    ['搜索锚点', 'data-search-anchor'],
    ['标题锚点', 'data-search-heading'],
    ['新标签页链接', 'target="_blank"'],
    ['新标签页图标', 'newtab-icon'],
    ['图注', 'figcaption'],
  ]

  for (const [label, marker] of sharedMarkers) {
    assert.ok(siteHtml.includes(marker), label + ' 在站点输出里缺失：' + marker)
    assert.ok(previewHtml.includes(marker), label + ' 在预览输出里缺失：' + marker)
  }

  // 站点：构建期加密块 + frontmatter 特性标记 + 没有预览专用标注 / 改写
  assert.ok(siteHtml.includes('<momo-encrypt'))
  assert.ok(siteHtml.includes('data-private-block-key'))
  assert.ok(siteHtml.includes('data-private-block-body'))
  assert.ok(!siteHtml.includes('private-block-plain'))
  assert.ok(!siteHtml.includes('data-cms-gid'))
  assert.ok(siteHtml.includes('src="./photo.jpg"'))
  const siteFrontmatter = siteResult.data.astro.frontmatter
  assert.equal(siteFrontmatter.hasMath, true)
  assert.equal(siteFrontmatter.hasQuote, true)
  assert.equal(siteFrontmatter.hasImage, true)
  assert.equal(siteFrontmatter.hasEncrypt, true)
  assert.deepEqual(siteFrontmatter.specialFeatures, [
    'admonition',
    'collage',
    'encrypt',
    'github',
    'inline',
    'mermaid',
    'quote',
    'stack',
    'video',
  ])
  assert.ok(siteFrontmatter.words > 0)
  assert.ok(siteFrontmatter.minutes >= 1)

  // 预览：加密块展开明文、相对图片改写、拖拽分组元数据与 gid 标注
  assert.ok(previewHtml.includes('class="private-block-plain"'))
  assert.ok(previewHtml.includes('data-private-block-plain'))
  assert.ok(previewHtml.includes('加密块明文内容'))
  assert.ok(!previewHtml.includes('<momo-encrypt'))
  assert.ok(previewHtml.includes('src="/blog-content/2026/sample/photo.jpg"'))
  assert.ok(!previewHtml.includes('src="./photo.jpg"'))
  assert.ok(previewHtml.includes('data-cms-gid="1"'))
  assert.ok(previewHtml.includes('data-cms-idx="2"'))

  assert.equal(previewGroups.length, 1)
  const group = previewGroups[0]
  assert.equal(group.gid, 1)
  assert.deepEqual(
    group.images.map((image) => image.alt),
    ['自动一', '自动二', '自动三'],
  )
  assert.deepEqual(
    group.images.map((image) => image.src),
    ['/cover.jpg', '/cover.jpg', '/cover.jpg'],
  )
  for (const [index, image] of group.images.entries()) {
    assert.equal(image.idx, index)
    assert.equal(FIXTURE.slice(image.start, image.end), '![' + image.alt + '](/cover.jpg)')
  }
})

test('普通正文不标记特殊样式，用到哪些特殊语法才标记哪些功能', async () => {
  const processor = createSiteLikeProcessor(
    createMarkdownPipeline({
      mode: 'site',
      lqip: { enable: false },
      encrypt: false,
      imageCollage: { enable: false },
      publicDir: PUBLIC_DIR,
    }),
  )
  const process = (value, path) =>
    processor.process({
      value,
      path,
      data: { astro: { frontmatter: {} } },
    })

  const plain = await process('# 标题\n\n普通段落。\n\n> 普通引用\n', 'plain/zh-cn.md')
  assert.deepEqual(plain.data.astro.frontmatter.specialFeatures, [])

  const cases = [
    ['提示块', ':::note\n提示\n:::\n', ['admonition']],
    ['行内语法', '==彩虹==\n', ['inline']],
    ['行内高亮', '^^高亮^^\n', ['inline']],
    ['脚注', '正文[^1]\n\n[^1]: 脚注\n', ['footnotes']],
    ['Mermaid', '```mermaid\ngraph TD\n  A --> B\n```\n', ['mermaid']],
    ['GitHub 卡片', '::github{repo="Motues/Momo"}\n', ['github']],
    ['拼图', ':::collage\n![一](/cover.jpg)\n![二](/cover.jpg)\n:::\n', ['collage']],
    ['堆叠轮播', ':::stack\n![一](/cover.jpg)\n![二](/cover.jpg)\n:::\n', ['stack']],
    ['视频', '::video{url="https://example.com/demo.mp4"}\n', ['video']],
    ['居中引用', '::quote[引用]\n', ['quote']],
    ['加密块', ':::encrypt{password="x"}\n内容\n:::\n', ['encrypt']],
    ['Typst', '<div class="typst-render"></div>\n', ['typst']],
    ['音乐卡片', '::music{id="123456"}\n', []],
  ]
  for (const [label, value, expected] of cases) {
    const result = await process(value, label + '/zh-cn.md')
    assert.deepEqual(result.data.astro.frontmatter.specialFeatures, expected, label)
  }
})

test('行内高亮按现有递归逻辑支持嵌套，且与其他行内语法并存', async () => {
  const processor = createSiteLikeProcessor(
    createMarkdownPipeline({
      mode: 'site',
      lqip: { enable: false },
      encrypt: false,
      imageCollage: { enable: false },
      publicDir: PUBLIC_DIR,
    }),
  )
  const result = await processor.process({
    value: '^^高亮==彩虹==与++下划线++^^\n',
    path: 'nested/zh-cn.md',
    data: { astro: { frontmatter: {} } },
  })
  const html = String(result)
  assert.ok(
    html.includes(
      '<span class="highlight-text">高亮<span class="rainbow-text">彩虹</span>与<span class="underline-text">下划线</span></span>',
    ),
  )
  assert.ok(result.data.astro.frontmatter.specialFeatures.includes('inline'))
})
