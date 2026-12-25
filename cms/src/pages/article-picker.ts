// article-picker.ts — 编辑器「插入已发布文章」：搜索并插入站内文章链接
import { api } from '../api'
import type { ArticleSummary } from '../types'
import { el } from '../dom'
import { t } from '../i18n'
import { createOverlay } from '../media-shared'
import { toast } from '../ui'

export interface ArticlePickerOptions {
  root: HTMLElement
  currentPath: string
  currentLang: string
  /** 打开选择器时编辑器里的选中文字；有选中时作为链接文字 */
  selected: string
  /** 当前链接打开方式：新标签页时追加 target="_blank" */
  blank: boolean
  onPick: (markdown: string) => void
}

/** 链接优先用当前编辑语言版本，没有则回退到文章已有语言（zh-cn 优先） */
export function articleTargetLang(article: Pick<ArticleSummary, 'langs'>, currentLang: string): string {
  if (article.langs.includes(currentLang)) return currentLang
  if (article.langs.includes('zh-cn')) return 'zh-cn'
  return article.langs[0] || currentLang
}

/** 与博客的 blogPostUrl 保持一致：默认语言无前缀，其余语言加 /<lang>/，统一带尾斜杠 */
export function articleLinkUrl(path: string, lang: string, defaultLang: string): string {
  const encoded = path.split('/').map(encodeURIComponent).join('/')
  const prefix = lang && lang === defaultLang ? '' : `${encodeURIComponent(lang)}/`
  return `/${prefix}blog/${encoded}/`
}

function escapeLinkLabel(text: string): string {
  return text.replace(/\s*\r?\n\s*/g, ' ').trim().replace(/([\\\[\]])/g, '\\$1')
}

function buildMarkdown(article: ArticleSummary, label: string, targetLang: string, defaultLang: string, blank: boolean): string {
  const url = articleLinkUrl(article.path, targetLang, defaultLang)
  const suffix = blank ? '{target="_blank"}' : ''
  return `[${label}](${url})${suffix}`
}

export function openArticlePicker(opts: ArticlePickerOptions) {
  const editor = opts.root.querySelector<HTMLTextAreaElement>('#md-editor')
  let closed = false
  const { overlay, close } = createOverlay('article-picker', () => {
    closed = true
    if (editor?.isConnected) editor.focus({ preventScroll: true })
  })
  let articles: ArticleSummary[] = []
  let defaultLang = 'zh-cn'
  let q = ''
  let loading = true
  let error = ''
  let loadSeq = 0
  let choosing = false

  const search = el('input', {
    class: 'input input-search',
    type: 'search',
    placeholder: t('editor.pickArticleSearch'),
    'aria-label': t('editor.pickArticleSearch'),
    oninput: (event: Event) => {
      q = (event.target as HTMLInputElement).value
      render()
    },
  })
  const countEl = el('span', { class: 'cms-count' })
  const listEl = el('div', { class: 'article-picker-list' })
  const dialog = el(
    'div',
    {
      class: 'media-dialog article-picker-dialog',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'article-picker-title',
    },
    [
      el(
        'button',
        {
          class: 'media-lightbox-close',
          type: 'button',
          'aria-label': t('common.close'),
          onclick: () => close(),
        },
        ['×'],
      ),
      el('h2', { class: 'modal-title', id: 'article-picker-title' }, [t('editor.pickArticleTitle')]),
      el('div', { class: 'picker-toolbar' }, [search, countEl]),
      el('div', { class: 'picker-scroll' }, [listEl]),
      el('p', { class: 'picker-hint' }, [t('editor.pickArticleHint')]),
    ],
  )
  overlay.append(dialog)
  opts.root.append(overlay)
  search.focus()
  void load()

  function render() {
    listEl.textContent = ''
    if (loading) {
      countEl.textContent = ''
      listEl.append(el('div', { class: 'picker-empty' }, [t('common.loading')]))
      return
    }
    if (error) {
      countEl.textContent = ''
      listEl.append(
        el('div', { class: 'picker-empty' }, [
          el('div', {}, [error]),
          el('button', {
            class: 'btn btn-sm',
            type: 'button',
            onclick: () => void load(),
          }, [t('common.retry')]),
        ]),
      )
      return
    }
    const needle = q.trim().toLowerCase()
    const visible = needle
      ? articles.filter((item) =>
          `${item.title} ${item.path} ${item.category}`.toLowerCase().includes(needle),
        )
      : articles
    countEl.textContent = t('editor.pickArticleCount', { count: visible.length })
    if (!visible.length) {
      listEl.append(
        el('div', { class: 'picker-empty' }, [
          articles.length ? t('editor.pickArticleEmptySearch') : t('editor.pickArticleEmpty'),
        ]),
      )
      return
    }
    for (const article of visible) {
      const targetLang = articleTargetLang(article, opts.currentLang)
      const langs = el('span', { class: 'article-picker-langs' }, [
        ...article.langs.map((lang) =>
          el('span', { class: `badge article-picker-lang${lang === targetLang ? ' is-target' : ''}` }, [lang]),
        ),
      ])
      const title = article.title || t('editor.untitled')
      const meta = [`/${article.path}/`, article.category, article.pubDate].filter(Boolean).join(' · ')
      const item = el(
        'button',
        {
          type: 'button',
          class: 'article-picker-item',
          title: t('editor.pickArticleTarget', { lang: targetLang }),
          onclick: () => void choose(article, targetLang, title),
        },
        [
          el('span', { class: 'article-picker-main' }, [
            el('span', { class: 'article-picker-title' }, [title]),
            el('span', { class: 'article-picker-meta' }, [meta]),
          ]),
          langs,
        ],
      )
      listEl.append(item)
    }
  }

  async function load() {
    const seq = ++loadSeq
    loading = true
    error = ''
    render()
    try {
      const [res, config] = await Promise.all([
        api.list({ draft: 'published' }),
        api.getConfig().catch(() => null),
      ])
      if (seq !== loadSeq || closed) return
      const configured = config?.values?.i18nConfig?.defaultLanguage
      defaultLang = typeof configured === 'string' && configured ? configured : 'zh-cn'
      articles = res.articles.filter((article) => !article.draft && article.path !== opts.currentPath)
      loading = false
      render()
    } catch (e) {
      if (seq !== loadSeq || closed) return
      loading = false
      error = (e as Error).message
      render()
    }
  }

  async function choose(article: ArticleSummary, targetLang: string, fallbackTitle: string) {
    if (choosing) return
    choosing = true
    let title = fallbackTitle
    try {
      const detail = await api.get(article.path)
      const localized = detail.files[targetLang]?.data?.title
      if (localized) title = localized
    } catch {
      // 读取失败时退回列表里的标题，仍然可以插入链接
    }
    if (closed) return
    const label = opts.selected.trim()
      ? escapeLinkLabel(opts.selected)
      : escapeLinkLabel(title)
    const markdown = buildMarkdown(article, label, targetLang, defaultLang, opts.blank)
    close()
    opts.onPick(markdown)
    toast(t('editor.pickArticleToast', { title }))
  }
}
