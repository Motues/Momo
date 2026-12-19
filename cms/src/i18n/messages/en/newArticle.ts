import type zh from '../zh-cn/newArticle'

const en: Record<keyof typeof zh, string> = {
  'newArticle.titlePlaceholder': 'Post title (required)',
  'newArticle.pathPlaceholder': 'e.g. my-post or category/my-post',
  'newArticle.pathAutoHintPrefix': 'Leave blank to auto-generate a path from the date, e.g. ',
  'newArticle.categoryPlaceholder': 'Select or type a category (optional)',
  'newArticle.create': 'Create',
  'newArticle.title': 'New post',
  'newArticle.fieldTitle': 'Title',
  'newArticle.fieldPath': 'Path (slugId, may include nested folders)',
  'newArticle.fieldLanguage': 'Language',
  'newArticle.fieldCategory': 'Category',
  'newArticle.categoryHint': 'Click the arrow to pick an existing category, or type a new one',
  'newArticle.titleRequired': 'Please enter a post title',
  'newArticle.created': 'Created {path}',
}

export default en
