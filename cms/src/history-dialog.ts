// history-dialog.ts — 文章 / 碎碎念的历史版本列表与还原入口
import { api } from './api'
import type { HistoryItem, HistorySnapshot } from './types'
import { el } from './dom'
import { createOverlay, formatDate, formatSize } from './media-shared'
import { toast } from './ui'
import { t } from './i18n'

export interface HistoryDialogOptions {
  root: HTMLElement
  kind: 'article' | 'memo' | 'config'
  path: string
  lang?: string
  title: string
  onRestore: (snapshot: HistorySnapshot) => void | Promise<void>
}

export function openHistoryDialog(opts: HistoryDialogOptions) {
  const isArticle = opts.kind === 'article'
  const isConfig = opts.kind === 'config'
  const emptyKey = isConfig ? 'config.historyEmpty' : isArticle ? 'editor.historyEmpty' : 'memos.historyEmpty'
  const confirmKey = isConfig
    ? 'config.historyRestoreConfirm'
    : isArticle
      ? 'editor.historyRestoreConfirm'
      : 'memos.historyRestoreConfirm'
  const restoredKey = isConfig
    ? 'config.historyRestored'
    : isArticle
      ? 'editor.historyRestored'
      : 'memos.historyRestored'
  const failedKey = isConfig
    ? 'config.historyLoadFailed'
    : isArticle
      ? 'editor.historyLoadFailed'
      : 'memos.historyLoadFailed'
  const restoreKey = isConfig ? 'config.historyRestore' : isArticle ? 'editor.historyRestore' : 'memos.historyRestore'

  const list = el('div', { class: 'history-list' }, [
    el('div', { class: 'media-detail-muted' }, [t('common.loading')]),
  ])
  const { overlay, close } = createOverlay('media-history', () => {})
  overlay.append(
    el('div', { class: 'media-dialog media-dialog-sm history-dialog', role: 'dialog', 'aria-modal': 'true' }, [
      el('h2', { class: 'modal-title' }, [opts.title]),
      list,
      el('div', { class: 'modal-actions' }, [
        el('button', { class: 'btn', type: 'button', onclick: () => close() }, [t('common.close')]),
      ]),
    ]),
  )
  opts.root.append(overlay)

  function row(item: HistoryItem) {
    const btn = el('button', {
      class: 'btn btn-sm',
      type: 'button',
      onclick: () => void restore(item),
    }, [t(restoreKey)])
    return el('div', { class: 'history-row' }, [
      el('div', { class: 'history-row-info' }, [
        el('div', { class: 'history-row-date' }, [formatDate(item.savedAt)]),
        el('div', { class: 'history-row-meta' }, [formatSize(item.size)]),
      ]),
      btn,
    ])
  }

  async function restore(item: HistoryItem) {
    if (!window.confirm(t(confirmKey))) return
    try {
      const res = await api.historyItem(opts.kind, opts.path, opts.lang || '', item.id)
      await opts.onRestore(res.snapshot)
      toast(t(restoredKey))
      close(true)
    } catch (e) {
      toast((e as Error).message || t(failedKey), 'error')
    }
  }

  async function load() {
    try {
      const res = await api.historyList(opts.kind, opts.path, opts.lang || '')
      list.textContent = ''
      if (!res.items.length) {
        list.append(el('div', { class: 'media-detail-muted' }, [t(emptyKey)]))
        return
      }
      for (const item of res.items) list.append(row(item))
    } catch (e) {
      list.textContent = ''
      list.append(el('div', { class: 'media-detail-muted' }, [(e as Error).message || t(failedKey)]))
      toast((e as Error).message || t(failedKey), 'error')
    }
  }

  void load()
}
