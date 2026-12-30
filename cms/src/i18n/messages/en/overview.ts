import type zh from '../zh-cn/overview'

const en: Record<keyof typeof zh, string> = {
  'overview.loading': 'Loading stats…',
  'overview.newPost': '＋ New post',
  'overview.totalPosts': 'Total posts',
  'overview.published': 'Published',
  'overview.publishedPct': '{pct}% of total',
  'overview.drafts': 'Drafts',
  'overview.pinned': 'Pinned',
  'overview.categories': 'Categories',
  'overview.words': 'Total words',
  'overview.wordsBreakdown': 'Chinese {cjk} · English {latin}',
  'overview.noCategories': 'No categories yet',
  'overview.categoryDistribution': 'Category distribution',
  'overview.languages': 'Language versions',
  'overview.langZhOnlyTitle': 'Chinese only: {count}',
  'overview.langBothTitle': 'Bilingual: {count}',
  'overview.langEnOnlyTitle': 'English only: {count}',
  'overview.langZh': 'Chinese: {count}',
  'overview.langBoth': 'Bilingual: {count}',
  'overview.langEn': 'English: {count}',
  'overview.noPosts': 'No posts yet. Click "New post" in the top right to get started.',
  'overview.recentPosts': 'Recent posts',
  'overview.viewAll': 'View all posts →',
  'overview.badgeDraft': 'Draft',
  'overview.badgePinned': 'Pinned',
  'overview.heatmapTitle': 'Writing heatmap',
  'overview.heatmapCell': '{date} · {articles} posts · {words} words',
  'overview.heatmapLess': 'Less',
  'overview.heatmapMore': 'More',
}

export default en
