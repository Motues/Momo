import { api } from '../../api'
import type {
  ArticleDetail,
  FileVersion,
  FrontmatterData,
  SaveConflict,
} from '../../types'
import { el } from '../../dom'
import { toast } from '../../ui'
import { t } from '../../i18n'
import { makeSnapshot, normalizeBody, type EditorState } from './state'
import { bindTabs, syncForm } from './form'
import { schedulePreview } from './preview'
import { clearEmergencyDraft } from './draft'

// ---------------- 冲突检测与处理 ----------------

export type ConflictChoice = 'local' | 'disk' | 'cancel'

export function openConflictDialog(conflict: SaveConflict): Promise<ConflictChoice> {
  return new Promise((resolve) => {
    const returnFocus = document.activeElement as HTMLElement | null
    const overlay = el('div', { class: 'cms-modal-overlay conflict-overlay' })
    let settled = false

    const finish = (choice: ConflictChoice) => {
      if (settled) return
      settled = true
      document.removeEventListener('keydown', onKey, true)
      overlay.remove()
      if (returnFocus?.isConnected) returnFocus.focus()
      resolve(choice)
    }

    const cancelBtn = el('button', {
      class: 'btn',
      id: 'conflict-cancel',
      type: 'button',
      onclick: () => finish('cancel'),
    }, [t('conflict.cancel')])

    const diskBtn = conflict.current
      ? el('button', {
          class: 'btn',
          id: 'conflict-disk',
          type: 'button',
          onclick: () => finish('disk'),
        }, [t('conflict.loadDisk')])
      : null

    const keepBtn = el('button', {
      class: 'btn btn-primary',
      id: 'conflict-keep',
      type: 'button',
      onclick: () => finish('local'),
    }, [t('conflict.keepLocal')])

    const preview = el('pre', { class: 'conflict-preview' })
    if (conflict.current) {
      const d = conflict.current.data
      preview.textContent =
        `${d?.title || ''}${d?.pubDate ? ' · ' + d.pubDate : ''}\n\n` +
        conflict.current.content.slice(0, 1600)
      preview.hidden = false
    } else {
      preview.hidden = true
    }

    const panel = el('div', {
      class: 'cms-modal conflict-modal',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'conflict-title',
    }, [
      el('div', { class: 'leave-head' }, [
        el('h2', { class: 'leave-title', id: 'conflict-title' }, [t('conflict.title')]),
        el('p', { class: 'leave-message' }, [
          conflict.current
            ? t('conflict.message', { path: conflict.path, lang: conflict.lang })
            : t('conflict.deleted'),
        ]),
      ]),
      el('div', { class: 'conflict-body' }, [preview]),
      el('div', { class: 'leave-actions' }, [cancelBtn, diskBtn, keepBtn]),
    ])
    overlay.append(panel)
    overlay.addEventListener('mousedown', (e) => {
      if (e.target === overlay) finish('cancel')
    })

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        finish('cancel')
        return
      }
      if (e.key !== 'Tab') return
      const focusables = [...panel.querySelectorAll<HTMLElement>('button')]
      if (!focusables.length) return
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey, true)
    document.body.append(overlay)
    cancelBtn.focus()
  })
}

export function applyDiskFile(
  state: EditorState,
  data: FrontmatterData,
  content: string,
  version?: FileVersion | null,
  detail?: ArticleDetail,
) {
  if (detail) {
    for (const [lang, info] of Object.entries(detail.files)) {
      state.detail.files[lang] = { ...info }
      state.versions[lang] = info.version ?? null
    }
    state.detail.path = detail.path
  }
  state.data = { ...data }
  state.body = normalizeBody(content)
  state.privateOn = !!state.data.password
  state.versions[state.lang] = version ?? null
  state.detail.files[state.lang] = {
    content,
    data: { ...state.data },
    version: version ?? undefined,
  }
  state.snapshot = makeSnapshot(state)
  state.dirty = false
  state.conflictBlocked = false
  state.seenExternalHash = null
  state.serverErrors = {}
  clearEmergencyDraft(state.path, state.lang)
  const badge = document.querySelector('#dirty-badge') as HTMLElement | null
  if (badge) badge.hidden = true
  const hint = document.querySelector('#autosave-hint') as HTMLElement | null
  if (hint) hint.hidden = true
  syncForm(state)
  bindTabs(state)
  schedulePreview(state, true)
}

export async function reloadFromDisk(state: EditorState) {
  if (state.dirty && !window.confirm(t('conflict.reloadConfirm'))) return
  try {
    const detail = await api.get(state.path)
    const file = detail.files[state.lang]
    if (!file) {
      toast(t('editor.historyLoadFailed'), 'error')
      return
    }
    applyDiskFile(state, file.data, file.content, file.version ?? null, detail)
    toast(t('conflict.reloaded'))
  } catch (e) {
    toast((e as Error).message, 'error')
  }
}
