import { t } from '../../i18n'
import { toast } from '../../ui'
import type { FrontmatterData } from '../../types'
import { makeSnapshot, normalizeBody, type EditorState } from './state'
import { markDirty, syncForm } from './form'
import { schedulePreview } from './preview'

// ---------------- 离开 / 应急草稿 ----------------
// ---------------- 离开 / 应急草稿 ----------------

export const EMERGENCY_PREFIX = 'cms-emergency-draft:'

export function emergencyKey(path: string, lang: string) {
  return `${EMERGENCY_PREFIX}${path}:${lang}`
}

export function writeEmergencyDraft(state: EditorState) {
  if (!state.dirty || state.saving) return
  try {
    localStorage.setItem(
      emergencyKey(state.path, state.lang),
      JSON.stringify({
        path: state.path,
        lang: state.lang,
        data: state.data,
        body: state.body,
        savedAt: Date.now(),
      }),
    )
  } catch {
    /* localStorage 不可用时放弃应急草稿 */
  }
}

export function clearEmergencyDraft(path: string, lang: string) {
  try {
    localStorage.removeItem(emergencyKey(path, lang))
  } catch {
    /* ignore */
  }
}

export function readEmergencyDraft(path: string, lang: string): { data: FrontmatterData; body: string } | null {
  try {
    const raw = localStorage.getItem(emergencyKey(path, lang))
    if (!raw) return null
    const parsed = JSON.parse(raw) as { data?: FrontmatterData; body?: string }
    if (!parsed || typeof parsed !== 'object' || !parsed.data || typeof parsed.body !== 'string') return null
    return { data: parsed.data, body: parsed.body }
  } catch {
    return null
  }
}

export function checkEmergencyDraft(state: EditorState) {
  const draft = readEmergencyDraft(state.path, state.lang)
  if (!draft) return
  const same =
    JSON.stringify({ data: draft.data, body: normalizeBody(draft.body) }) === makeSnapshot(state)
  if (same) {
    clearEmergencyDraft(state.path, state.lang)
    return
  }
  // 用 setTimeout 让首屏先渲染完成再弹确认
  window.setTimeout(() => {
    if (!window.confirm(t('editor.emergencyFound'))) {
      clearEmergencyDraft(state.path, state.lang)
      return
    }
    state.data = { ...draft.data }
    state.body = normalizeBody(draft.body)
    state.privateOn = !!state.data.password
    state.serverErrors = {}
    syncForm(state)
    markDirty(state)
    schedulePreview(state, true)
    toast(t('editor.emergencyRestored'))
  }, 0)
}

export function discardEdits(state: EditorState) {
  clearEmergencyDraft(state.path, state.lang)
  state.serverErrors = {}
  state.conflictBlocked = false
  state.snapshot = makeSnapshot(state)
  state.dirty = false
  const badge = document.querySelector('#dirty-badge') as HTMLElement | null
  if (badge) badge.hidden = true
  const hint = document.querySelector('#autosave-hint') as HTMLElement | null
  if (hint) hint.hidden = true
}
