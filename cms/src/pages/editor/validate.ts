import {
  validateArticleFields,
  type ArticleFieldError,
} from '../../../shared/article-validation'
import { t } from '../../i18n'
import type { EditorState } from './state'

// ---------------- 字段校验 ----------------

export const FIELD_ERROR_IDS: Record<string, string> = {
  title: 'err-title',
  pubDate: 'err-pubdate',
  slugId: 'err-slugid',
  image: 'err-image',
  password: 'err-password',
  description: 'err-description',
  category: 'err-category',
  pinTop: 'err-pintop',
  draft: 'err-draft',
}

export const INPUT_FIELD_MAP: Record<string, string> = {
  'f-title': 'title',
  'f-pubdate': 'pubDate',
  'f-slugid': 'slugId',
  'f-image': 'image',
  'f-password': 'password',
  'f-description': 'description',
  'f-category': 'category',
  'f-pintop': 'pinTop',
  'f-draft': 'draft',
}

export function validationText(err: ArticleFieldError) {
  return t((('editor.validation.' + err.code) as never) as Parameters<typeof t>[0], err.params)
}

export function renderEditorValidation(state: EditorState): ArticleFieldError[] {
  for (const id of Object.values(FIELD_ERROR_IDS)) {
    const node = document.getElementById(id)
    if (node) {
      node.textContent = ''
      node.hidden = true
    }
  }
  const errors = validateArticleFields(state.data as unknown as Record<string, unknown>)
  const shown = new Set<string>()
  for (const err of errors) {
    const id = FIELD_ERROR_IDS[err.field]
    if (!id) continue
    const node = document.getElementById(id)
    if (!node) continue
    node.textContent = validationText(err)
    node.hidden = false
    shown.add(err.field)
  }
  for (const [field, message] of Object.entries(state.serverErrors)) {
    if (!message || shown.has(field)) continue
    const node = document.getElementById(FIELD_ERROR_IDS[field] || '')
    if (!node) continue
    node.textContent = message
    node.hidden = false
    shown.add(field)
  }
  const info = document.getElementById('info-modal')
  if (info) info.dataset.hasErrors = errors.length || Object.values(state.serverErrors).some(Boolean) ? 'true' : 'false'
  return errors
}

export function firstEditorError(state: EditorState): { field: string; message: string } | null {
  const errors = validateArticleFields(state.data as unknown as Record<string, unknown>)
  for (const err of errors) {
    return { field: err.field, message: validationText(err) }
  }
  for (const [field, message] of Object.entries(state.serverErrors)) {
    if (message) return { field, message }
  }
  return null
}
