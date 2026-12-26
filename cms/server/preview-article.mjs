// preview-article.mjs — 完整文章预览的页脚
// 与文章页一致，按 src/config.ts 的开关依次渲染许可卡片、上下篇、相关文章与评论区外壳。
// 不依赖 Astro 运行时；数据由 CMS 的文章扫描结果与当前编辑器里的未保存内容组合而成。
import { formatFullDate, parseDateInput } from '../../src/utils/content/time.ts'
import { rankRelatedPosts } from '../../src/utils/content/relatedPostsCore.ts'

const PREVIEW_CURRENT_ID = '__cms_preview_current__'
const RELATED_LIMIT = 3

const FOOTER_LABELS = {
  zh: {
    licenseAuthor: '作者',
    licenseName: '许可协议',
    licensePublished: '发布时间',
    navLabel: '文章导航',
    prev: '上一篇',
    next: '下一篇',
    relatedTitle: '相关文章',
    uncategorized: '未分类',
    lockedTitle: '需要密码访问',
    commentsTitle: '评论区',
    commentsNote: '评论由 {platform} 提供，实际评论内容和输入表单只在博客文章页加载。',
    commentsPlatforms: { default: 'Momo 评论后端', twikoo: 'Twikoo' },
    commentsPlatformUnknown: '评论服务',
  },
  en: {
    licenseAuthor: 'Author',
    licenseName: 'License',
    licensePublished: 'Published on',
    navLabel: 'Post navigation',
    prev: 'Previous Blog',
    next: 'Next Blog',
    relatedTitle: 'Related Posts',
    uncategorized: 'Uncategorized',
    lockedTitle: 'Password required',
    commentsTitle: 'Comments',
    commentsNote:
      'Comments are provided by {platform}. The actual comments and form only load on the published post page.',
    commentsPlatforms: { default: 'Momo comments backend', twikoo: 'Twikoo' },
    commentsPlatformUnknown: 'comments service',
  },
}

// ---------- 纯数据计算 ----------

function normalizePath(value) {
  return String(value || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
}

function dateValue(value) {
  const date = parseDateInput(value)
  return Number.isNaN(date.valueOf()) ? 0 : date.valueOf()
}

function normalizeCurrent(data, base, lang) {
  const d = data || {}
  const pubDate = d.pubDate == null ? '' : String(d.pubDate)
  return {
    id: normalizePath(base) || PREVIEW_CURRENT_ID,
    lang,
    title: d.title == null ? '' : String(d.title),
    description: d.description == null ? '' : String(d.description),
    category: d.category == null ? '' : String(d.category),
    pubDate,
    dateMs: dateValue(pubDate),
    draft: false,
    private: !!d.password,
    fallback: false,
    isCurrent: true,
  }
}

/**
 * 按站点 getBlogEntrySort 的语言回退规则，从 CMS scanArticles() 的结果里取当前语言的文章。
 * 只保留生产构建会展示的文章（草稿不参与），并记录是否回退到了默认语言。
 */
export function buildPreviewEntries(articles, lang, defaultLang) {
  const out = []
  const list = Array.isArray(articles) ? articles : []
  const fallbackLang = defaultLang || 'zh-cn'

  for (const article of list) {
    const states = article?.langStates || {}
    const defaultState = states[fallbackLang]
    const localized = states[lang]
    let selected = null
    let fallback = false

    if (lang === fallbackLang) {
      if (defaultState && !defaultState.draft) selected = defaultState
    } else if (localized && !localized.draft) {
      selected = localized
    } else if (defaultState && !defaultState.draft) {
      selected = defaultState
      fallback = true
    }
    if (!selected || !article?.path) continue

    const pubDate = selected.pubDate == null ? '' : String(selected.pubDate)
    out.push({
      id: article.path,
      lang,
      title: selected.title || '',
      description: selected.description || '',
      category: selected.category || '',
      pubDate,
      dateMs: dateValue(pubDate),
      draft: false,
      private: !!selected.private,
      fallback,
    })
  }
  return out
}

/**
 * 上下篇：把当前文章按正在编辑的元数据视为已发布，插入到实际已发布文章（当前语言）中。
 * 返回的 prev 是更早的文章，next 是更新的文章，与文章页 BlogNavi 的方向一致。
 */
export function computeNeighbors(current, entries) {
  const list = entries.filter((entry) => entry.id !== current.id).concat([current])
  list.sort((a, b) => b.dateMs - a.dateMs || a.id.localeCompare(b.id))
  const index = list.findIndex((entry) => entry.id === current.id)
  return {
    prev: index >= 0 ? list[index + 1] || null : null,
    next: index > 0 ? list[index - 1] || null : null,
  }
}

/**
 * 相关文章：只从当前语言真实存在的公开文章里选，复用站点的 rankRelatedPosts。
 * 回退到其它语言的文章、草稿和私密文章不做候选；当前文章自身会被排序函数排除。
 */
export function computeRelatedPosts(current, entries) {
  const candidates = entries
    .filter((entry) => !entry.fallback && !entry.private)
    .map((entry) => ({
      id: entry.id,
      lang: entry.lang,
      title: entry.title,
      description: entry.description,
      category: entry.category,
      pubDate: new Date(entry.dateMs || 0),
      draft: false,
      password: '',
    }))
  const ranked = rankRelatedPosts(
    {
      id: current.id,
      lang: current.lang,
      title: current.title,
      description: current.description,
      category: current.category,
      pubDate: new Date(current.dateMs || 0),
      draft: false,
      password: '',
    },
    candidates,
    RELATED_LIMIT,
  )
  return ranked
}

function previewBlogPostUrl(lang, id, defaultLang) {
  const clean = normalizePath(id)
  const prefix = lang && lang !== defaultLang ? '/' + lang : ''
  return prefix + '/blog/' + clean + '/'
}

function absoluteSiteUrl(root, path) {
  const base = String(root || '').trim().replace(/\/+$/, '')
  const normalized = path.startsWith('/') ? path : '/' + path
  return base ? base + normalized : normalized
}

function labelFor(lang) {
  return String(lang || '').toLowerCase().startsWith('zh') ? FOOTER_LABELS.zh : FOOTER_LABELS.en
}

function formatDate(value, lang) {
  if (!value) return ''
  try {
    return formatFullDate(value, lang)
  } catch {
    return String(value)
  }
}

function toNavItem(entry, lang, defaultLang) {
  if (!entry) return null
  return {
    id: entry.id,
    title: entry.title,
    private: entry.private,
    url: previewBlogPostUrl(lang, entry.id, defaultLang),
  }
}

/**
 * 生成完整文章页脚所需的数据模型。config 可以是 readConfig().values（也便于测试传最小配置）。
 */
export function buildPreviewArticleModel({ data, base, lang, articles, config }) {
  const values = config && typeof config === 'object' ? config : {}
  const defaultLang = values.i18nConfig?.defaultLanguage || 'zh-cn'
  const articleLang = lang || defaultLang
  const labels = labelFor(articleLang)
  const site = values.siteConfig || {}
  const profile = values.profileConfig || {}
  const licenseConfig = values.licenseConfig || {}
  const current = normalizeCurrent(data, base, articleLang)
  const entries = buildPreviewEntries(articles, articleLang, defaultLang)
  const currentPath = normalizePath(base)

  const blogNaviConfig = site.blogNavi || {}
  let blogNavi = null
  if (blogNaviConfig.enable === true) {
    const { prev, next } = computeNeighbors(current, entries)
    if (prev || next) {
      blogNavi = {
        prev: toNavItem(prev, articleLang, defaultLang),
        next: toNavItem(next, articleLang, defaultLang),
      }
    }
  }

  const relatedConfig = site.relatedPosts || {}
  let relatedPosts = null
  if (relatedConfig.enable === true) {
    const ranked = computeRelatedPosts(current, entries)
    if (ranked.length) {
      relatedPosts = ranked.map((entry) => ({
        id: entry.id,
        title: entry.title,
        category: entry.category,
        url: previewBlogPostUrl(articleLang, entry.id, defaultLang),
      }))
    }
  }

  let license = null
  if (licenseConfig.enable === true) {
    const postPath = currentPath
      ? previewBlogPostUrl(articleLang, currentPath, defaultLang)
      : '/'
    license = {
      title: current.title,
      postUrl: absoluteSiteUrl(site.rootSiteUrl, postPath),
      author: profile.name || '',
      dateText: formatDate(current.pubDate, articleLang),
      name: licenseConfig.name || '',
      url: licenseConfig.url || '',
    }
  }

  const commentSettings = site.comments || {}
  const platform = commentSettings.platform || 'default'
  let comments = null
  if (commentSettings.enable === true && (platform === 'default' || platform === 'twikoo')) {
    comments = {
      platform,
      platformLabel:
        labels.commentsPlatforms[platform] || labels.commentsPlatformUnknown,
    }
  }

  return {
    lang: articleLang,
    defaultLang,
    current,
    labels,
    license,
    blogNavi,
    relatedPosts,
    comments,
  }
}

// ---------- 渲染 ----------

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function escapeAttr(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

const LICENSE_MARK =
  '<svg class="cms-license-mark" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M15.2 8.6a4.9 4.9 0 1 0 0 6.8"/></svg>'
const ARROW_LEFT =
  '<svg class="cms-blog-navi-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="m11 18-6-6 6-6"/></svg>'
const ARROW_RIGHT =
  '<svg class="cms-blog-navi-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></svg>'
const HASH_ICON =
  '<svg class="cms-related-hash" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="9" x2="20" y2="9"/><line x1="4" y1="15" x2="20" y2="15"/><line x1="10" y1="3" x2="8" y2="21"/><line x1="16" y1="3" x2="14" y2="21"/></svg>'
const COMMENT_ICON =
  '<svg class="cms-comments-note-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-8 8H6l-3 2V12a9 9 0 0 1 9-9h1a8 8 0 0 1 8 8Z"/><path d="M8 11h8M8 15h5"/></svg>'

function renderLicenseCard(model) {
  const { license, labels } = model
  if (!license) return ''
  const licenseValue = license.url
    ? `<a href="${escapeAttr(license.url)}" target="_blank" rel="noopener noreferrer" data-cms-preview-link>${escapeHtml(license.name)}</a>`
    : `<span>${escapeHtml(license.name)}</span>`
  return (
    '<section class="momo-card cms-license-card cms-footer-block" data-cms-footer="license">' +
    LICENSE_MARK +
    `<div class="cms-license-title">${escapeHtml(license.title)}</div>` +
    `<a class="cms-license-url" href="${escapeAttr(license.postUrl)}" target="_blank" rel="noopener noreferrer" data-cms-preview-link>${escapeHtml(license.postUrl)}</a>` +
    '<div class="cms-license-meta">' +
    `<div class="cms-license-field"><div class="cms-license-label">${escapeHtml(labels.licenseAuthor)}</div><div class="cms-license-value">${escapeHtml(license.author)}</div></div>` +
    `<div class="cms-license-field"><div class="cms-license-label">${escapeHtml(labels.licensePublished)}</div><div class="cms-license-value">${escapeHtml(license.dateText)}</div></div>` +
    `<div class="cms-license-field"><div class="cms-license-label">${escapeHtml(labels.licenseName)}</div><div class="cms-license-value cms-license-value-link">${licenseValue}</div></div>` +
    '</div>' +
    '</section>'
  )
}

function renderNavItem(item, direction, labels) {
  if (!item) return ''
  const isNext = direction === 'next'
  const title = item.private ? labels.lockedTitle : item.title
  return (
    `<div class="cms-blog-navi-cell">` +
    `<a class="cms-blog-navi-link cms-blog-navi-${direction}" href="${escapeAttr(item.url)}" data-cms-preview-link>` +
    `<span class="cms-blog-navi-label">${isNext ? '' : ARROW_LEFT}<span>${escapeHtml(isNext ? labels.next : labels.prev)}</span>${isNext ? ARROW_RIGHT : ''}</span>` +
    `<span class="cms-blog-navi-title">${escapeHtml(title)}</span>` +
    '</a></div>'
  )
}

function renderBlogNavi(model) {
  const { blogNavi, labels } = model
  if (!blogNavi) return ''
  return (
    `<nav class="cms-blog-navi cms-footer-block" data-cms-footer="blogNavi" aria-label="${escapeAttr(labels.navLabel)}">` +
    '<div class="cms-blog-navi-row">' +
    renderNavItem(blogNavi.prev, 'prev', labels) +
    renderNavItem(blogNavi.next, 'next', labels) +
    '</div></nav>'
  )
}

function renderRelatedPosts(model) {
  const { relatedPosts, labels } = model
  if (!relatedPosts?.length) return ''
  const items = relatedPosts
    .map(
      (post) =>
        '<li>' +
        `<a class="momo-row cms-related-link" href="${escapeAttr(post.url)}" data-cms-preview-link>` +
        `<span class="cms-related-name">${escapeHtml(post.title)}</span>` +
        `<span class="cms-related-category">${HASH_ICON}<span>${escapeHtml(post.category || labels.uncategorized)}</span></span>` +
        '</a></li>',
    )
    .join('')
  return (
    '<section class="cms-related cms-footer-block" data-cms-footer="relatedPosts" aria-labelledby="cms-related-title">' +
    `<h2 class="cms-footer-title" id="cms-related-title">${escapeHtml(labels.relatedTitle)}</h2>` +
    `<ul class="cms-related-list">${items}</ul>` +
    '</section>'
  )
}

function renderComments(model) {
  const { comments, labels } = model
  if (!comments) return ''
  const note = labels.commentsNote.replace('{platform}', comments.platformLabel)
  const skeletonRow =
    '<div class="cms-comment-skeleton-row">' +
    '<span class="cms-comment-skeleton-avatar"></span>' +
    '<span class="cms-comment-skeleton-lines"><span></span><span></span></span>' +
    '</div>'
  return (
    `<section class="cms-comments cms-footer-block" id="comments" data-cms-footer="comments" data-comment-platform="${escapeAttr(comments.platform)}" aria-labelledby="cms-comments-title">` +
    '<div class="cms-comments-head">' +
    `<h2 class="cms-footer-title" id="cms-comments-title">${escapeHtml(labels.commentsTitle)}</h2>` +
    `<span class="cms-comments-platform">${escapeHtml(comments.platformLabel)}</span>` +
    '</div>' +
    '<div class="momo-card cms-comments-shell">' +
    `<p class="cms-comments-note" role="note">${COMMENT_ICON}<span>${escapeHtml(note)}</span></p>` +
    `<div class="cms-comments-skeleton" aria-hidden="true">${skeletonRow}${skeletonRow}</div>` +
    '</div>' +
    '</section>'
  )
}

export function renderPreviewArticleFooter(model) {
  return [
    renderLicenseCard(model),
    renderBlogNavi(model),
    renderRelatedPosts(model),
    renderComments(model),
  ].join('')
}

/** preview.mjs 的入口：按当前元数据、语言、文章列表和 config.ts 解析结果生成页脚 HTML */
export function renderPreviewArticleExtras(options) {
  return renderPreviewArticleFooter(buildPreviewArticleModel(options))
}
