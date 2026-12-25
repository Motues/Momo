import { api } from '../api'
import type { TrashItem } from '../types'
import { el } from '../dom'
import { toast } from '../ui'
import { formatDate, formatSize } from '../media-shared'
import { pageHeader } from './header'
import { t } from '../i18n'

interface AppRoot extends HTMLElement {
  __cleanup?: () => void
}

function kindLabel(kind: string) {
  if (kind === 'article') return t('trash.kind.article')
  if (kind === 'media') return t('trash.kind.media')
  if (kind === 'memo') return t('trash.kind.memo')
  return t('trash.kind.unknown')
}

export async function renderTrash(root: HTMLElement) {
  const listEl = el('div', { class: 'trash-list', id: 'trash-list' })
  const refreshBtn = el('button', {
    class: 'btn',
    type: 'button',
    onclick: () => void load(),
  }, [t('trash.refresh')])
  root.append(
    pageHeader('trash', refreshBtn),
    el('main', { class: 'cms-main' }, [
      el('div', { class: 'panel trash-panel' }, [
        el('div', { class: 'trash-head' }, [
          el('h2', { class: 'panel-title' }, [t('trash.title')]),
          el('p', { class: 'panel-desc' }, [t('trash.desc')]),
        ]),
        listEl,
      ]),
    ]),
  )

  let items: TrashItem[] = []

  function itemRow(item: TrashItem) {
    const restoreBtn = el('button', {
      class: 'btn btn-sm btn-primary',
      type: 'button',
      onclick: () => void restore(item),
    }, [t('trash.restore')])
    const purgeBtn = el('button', {
      class: 'btn btn-sm btn-danger',
      type: 'button',
      onclick: () => void purge(item),
    }, [t('trash.purge')])
    return el('div', { class: 'trash-row', 'data-id': item.id }, [
      el('div', { class: 'trash-row-main' }, [
        el('div', { class: 'trash-row-title' }, [
          el('span', { class: 'badge badge-lang' }, [kindLabel(item.kind)]),
          el('span', { class: 'trash-name' }, [item.name || item.originalPath]),
        ]),
        el('div', { class: 'trash-row-path' }, [item.originalPath]),
      ]),
      el('div', { class: 'trash-row-meta' }, [
        el('span', {}, [formatDate(item.deletedAt)]),
        item.size !== null ? el('span', {}, [formatSize(item.size)]) : null,
      ]),
      el('div', { class: 'trash-row-actions' }, [restoreBtn, purgeBtn]),
    ])
  }

  function render() {
    listEl.textContent = ''
    if (!items.length) {
      listEl.append(el('div', { class: 'cms-empty' }, [t('trash.empty')]))
      return
    }
    for (const item of items) listEl.append(itemRow(item))
  }

  async function load() {
    listEl.textContent = t('common.loading')
    try {
      const res = await api.trashList()
      items = res.items
      render()
    } catch (e) {
      listEl.textContent = t('trash.loadFailed')
      toast((e as Error).message || t('trash.loadFailed'), 'error')
    }
  }

  async function restore(item: TrashItem) {
    if (!window.confirm(t('trash.restoreConfirm', { path: item.originalPath }))) return
    try {
      await api.trashRestore(item.id)
      toast(t('trash.restored', { path: item.originalPath }))
      await load()
    } catch (e) {
      toast((e as Error).message || t('trash.restoreFailed'), 'error')
    }
  }

  async function purge(item: TrashItem) {
    if (!window.confirm(t('trash.purgeConfirm', { path: item.originalPath }))) return
    try {
      await api.trashPurge(item.id)
      toast(t('trash.purged'))
      await load()
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }

  ;(root as AppRoot).__cleanup = () => {}
  await load()
}
