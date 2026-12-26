import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  buildPreviewEntries,
  buildPreviewArticleModel,
  computeNeighbors,
  renderPreviewArticleExtras,
  renderPreviewArticleFooter,
} from '../server/preview-article.mjs'

function article(path, states) {
  return { path, langs: Object.keys(states), langStates: states }
}

function state(overrides = {}) {
  return {
    title: '',
    description: '',
    category: '',
    pubDate: '2026-01-01',
    draft: false,
    private: false,
    ...overrides,
  }
}

function config(overrides = {}) {
  return {
    i18nConfig: { defaultLanguage: 'zh-cn' },
    siteConfig: {
      rootSiteUrl: 'https://momo.example/',
      blogNavi: { enable: true },
      relatedPosts: { enable: true },
      comments: { enable: true, platform: 'default' },
    },
    profileConfig: { name: 'Motues' },
    licenseConfig: {
      enable: true,
      name: 'CC BY 4.0',
      url: 'https://creativecommons.org/licenses/by/4.0/',
    },
    ...overrides,
  }
}

test('当前语言文章列表遵循站点语言回退与草稿过滤规则', () => {
  const articles = [
    article('posts/zh-only', { 'zh-cn': state({ title: '仅中文', pubDate: '2026-01-02' }) }),
    article('posts/en-only', { en: state({ title: 'English only', pubDate: '2026-01-01' }) }),
    article('posts/draft-zh', { 'zh-cn': state({ title: '中文草稿', draft: true }) }),
    article('posts/en-draft', {
      en: state({ title: 'English draft', draft: true, pubDate: '2026-01-05' }),
      'zh-cn': state({ title: '中文可用', pubDate: '2026-01-01' }),
    }),
    article('posts/zh-draft-en-ok', {
      en: state({ title: 'English published', pubDate: '2026-01-04' }),
      'zh-cn': state({ title: '中文草稿', draft: true }),
    }),
  ]

  // 默认语言只收录有默认语言文件且不是草稿的文章
  const zh = buildPreviewEntries(articles, 'zh-cn', 'zh-cn')
  assert.deepEqual(
    zh.map((entry) => [entry.id, entry.title, entry.fallback]),
    [
      ['posts/zh-only', '仅中文', false],
      ['posts/en-draft', '中文可用', false],
    ],
  )

  // 非默认语言优先当前语言；当前语言草稿或无译文时回退默认语言
  const en = buildPreviewEntries(articles, 'en', 'zh-cn')
  assert.deepEqual(
    en.map((entry) => [entry.id, entry.title, entry.fallback]),
    [
      ['posts/zh-only', '仅中文', true],
      ['posts/en-only', 'English only', false],
      ['posts/en-draft', '中文可用', true],
      ['posts/zh-draft-en-ok', 'English published', false],
    ],
  )
})

test('上下篇按日期插入当前文章并使用本次编辑的元数据', () => {
  const articles = [
    article('2026/a', { 'zh-cn': state({ title: 'A', pubDate: '2026-01-05' }) }),
    article('2026/current', { 'zh-cn': state({ title: '旧标题', pubDate: '2026-01-03' }) }),
    article('2026/b', { 'zh-cn': state({ title: 'B', pubDate: '2026-01-02' }) }),
    article('2026/c', {
      'zh-cn': state({ title: '秘密文章', pubDate: '2026-01-01', private: true }),
    }),
  ]

  const model = buildPreviewArticleModel({
    data: {
      title: '新标题',
      pubDate: '2026-01-01 12:00:00',
      description: '当前文章',
      category: '测试',
    },
    base: '2026/current',
    lang: 'zh-cn',
    articles,
    config: config(),
  })

  // 当前文章被视为已发布且旧记录被本次编辑内容替换：A → B → 当前 → C
  assert.equal(model.blogNavi.next.id, '2026/b')
  assert.equal(model.blogNavi.prev.id, '2026/c')
  const html = renderPreviewArticleFooter(model)
  assert.match(html, /href="\/blog\/2026\/b\/"/)
  assert.match(html, /href="\/blog\/2026\/c\/"/)
  assert.match(html, /新标题/)
  assert.doesNotMatch(html, /旧标题/)
  // 私密文章作为上下篇时沿用站点的锁定标题
  assert.match(html, /需要密码访问/)
  assert.doesNotMatch(html, /秘密文章/)
})

test('相关文章只取当前语言真实存在且公开的文章，并复用站点排序规则', () => {
  const articles = [
    article('2026/current', {
      en: state({ title: 'Old', category: 'Astro', pubDate: '2026-01-04' }),
    }),
    article('2026/actual', {
      en: state({
        title: 'Astro content collections',
        description: 'Astro guide',
        category: 'Astro',
        pubDate: '2026-01-03',
      }),
    }),
    article('2026/other', {
      en: state({ title: 'Cooking notes', category: 'Life', pubDate: '2026-01-02' }),
    }),
    article('2026/private', {
      en: state({ title: 'Astro secret', category: 'Astro', pubDate: '2026-01-01', private: true }),
    }),
    article('2026/fallback', {
      'zh-cn': state({ title: 'Astro 中文', category: 'Astro', pubDate: '2026-01-06' }),
    }),
  ]

  const model = buildPreviewArticleModel({
    data: {
      title: 'Astro guide',
      description: 'Astro guide',
      category: 'Astro',
      pubDate: '2026-01-07',
    },
    base: '2026/current',
    lang: 'en',
    articles,
    config: config(),
  })

  assert.deepEqual(
    model.relatedPosts.map((post) => post.id),
    ['2026/actual', '2026/other'],
  )
  assert.deepEqual(
    model.relatedPosts.map((post) => post.url),
    ['/en/blog/2026/actual/', '/en/blog/2026/other/'],
  )
  assert.equal(model.relatedPosts[0].category, 'Astro')
  assert.ok(!model.relatedPosts.some((post) => post.id === '2026/fallback'))

  const html = renderPreviewArticleExtras({
    data: {
      title: 'Astro guide',
      description: 'Astro guide',
      category: 'Astro',
      pubDate: '2026-01-07',
    },
    base: '2026/current',
    lang: 'en',
    articles,
    config: config(),
  })
  assert.match(html, /Related Posts/)
  assert.match(html, /href="\/en\/blog\/2026\/actual\/"/)
  // 回退语言的文章可以出现在上下篇，但不能进入相关文章
  const relatedHtml = html.slice(
    html.indexOf('data-cms-footer="relatedPosts"'),
    html.indexOf('data-cms-footer="comments"'),
  )
  assert.doesNotMatch(relatedHtml, /Astro secret/)
  assert.doesNotMatch(relatedHtml, /Astro 中文/)
})

test('相关文章与上下篇为空时不输出对应组件，且禁用开关时不渲染任何页脚', () => {
  const onlyCurrent = [
    article('2026/current', { 'zh-cn': state({ title: '当前', pubDate: '2026-01-01' }) }),
  ]
  const model = buildPreviewArticleModel({
    data: { title: '当前', pubDate: '2026-01-01', category: '测试' },
    base: '2026/current',
    lang: 'zh-cn',
    articles: onlyCurrent,
    config: config(),
  })
  assert.equal(model.blogNavi, null)
  assert.equal(model.relatedPosts, null)
  const html = renderPreviewArticleFooter(model)
  assert.match(html, /data-cms-footer="license"/)
  assert.match(html, /data-cms-footer="comments"/)
  assert.doesNotMatch(html, /data-cms-footer="blogNavi"/)
  assert.doesNotMatch(html, /data-cms-footer="relatedPosts"/)

  const disabled = config({
    siteConfig: {
      rootSiteUrl: 'https://momo.example/',
      blogNavi: { enable: false },
      relatedPosts: { enable: false },
      comments: { enable: false, platform: 'default' },
    },
    licenseConfig: { enable: false, name: 'CC BY 4.0', url: '' },
  })
  const disabledModel = buildPreviewArticleModel({
    data: { title: '当前', pubDate: '2026-01-01' },
    base: '2026/current',
    lang: 'zh-cn',
    articles: onlyCurrent,
    config: disabled,
  })
  assert.equal(renderPreviewArticleFooter(disabledModel), '')
})

test('许可与评论外壳按配置渲染、转义更新内容并使用对应平台文案', () => {
  const articles = [
    article('2026/current', { 'zh-cn': state({ title: '当前', pubDate: '2026-01-01' }) }),
  ]
  const html = renderPreviewArticleExtras({
    data: {
      title: '标题 <img src=x onerror=alert(1)>',
      pubDate: '2026-02-03',
      category: '测试',
    },
    base: '2026/current',
    lang: 'zh-cn',
    articles,
    config: config({
      siteConfig: {
        rootSiteUrl: 'https://momo.example/',
        blogNavi: { enable: true },
        relatedPosts: { enable: true },
        comments: { enable: true, platform: 'twikoo' },
      },
    }),
  })
  assert.match(html, /https:\/\/momo\.example\/blog\/2026\/current\//)
  assert.match(html, /2026 年 2 月 3 日/)
  assert.match(html, /Motues/)
  assert.match(html, /Twikoo/)
  assert.match(html, /评论由 Twikoo 提供/)
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/)
  assert.doesNotMatch(html, /<img src=x onerror/)
  assert.match(html, /data-comment-platform="twikoo"/)
})
