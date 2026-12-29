import { api } from '../../api'
import type { MediaItem } from '../../types'
import { el } from '../../dom'
import { toast } from '../../ui'
import { t } from '../../i18n'
import { createOverlay, formatSize, mediaThumb } from '../../media-shared'
import type { MediaContext } from './state'

export async function openUnusedModal(ctx: MediaContext) {
  const state = ctx.state
  const root = ctx.root
  const load = () => ctx.load()
  const scope = state.scope
  const listEl = el('div', { class: 'media-unused-list' }, [
    el('div', { class: 'media-detail-muted' }, [t('media.scanningRefs')]),
  ])
  const summary = el('div', { class: 'media-unused-summary' })
  const deleteBtn = el('button', {
    class: 'btn btn-danger',
    type: 'button',
    disabled: true,
    onclick: () => void doDelete(),
  }, [t('media.deleteSelected')])

  const { overlay, close } = createOverlay('media-unused', () => {})
  overlay.append(
    el('div', { class: 'media-dialog' }, [
      el('h2', { class: 'modal-title' }, [t('media.unusedTitle')]),
      el('p', { class: 'modal-hint' }, [
        t('media.unusedHint'),
      ]),
      summary,
      listEl,
      el('div', { class: 'modal-actions' }, [
        el('button', { class: 'btn', type: 'button', onclick: () => close() }, [t('common.cancel')]),
        deleteBtn,
      ]),
    ]),
  )
  root.append(overlay)

  let checked = new Set<string>()
  let items: MediaItem[] = []

  function syncSummary() {
    const selected = items.filter((i) => checked.has(i.path))
    const bytes = selected.reduce((sum, i) => sum + i.size, 0)
    summary.textContent = items.length
      ? t('media.unusedSummary', { total: items.length, selected: selected.length, size: formatSize(bytes) })
      : t('media.unusedNone')
    deleteBtn.disabled = selected.length === 0
  }

  function row(item: MediaItem) {
    const box = el('input', {
      type: 'checkbox',
      class: 'media-check',
      checked: true,
      'aria-label': t('media.selectItem', { name: item.name }),
      onchange: (e: Event) => {
        if ((e.target as HTMLInputElement).checked) checked.add(item.path)
        else checked.delete(item.path)
        syncSummary()
      },
    })
    return el('div', { class: 'media-unused-row' }, [
      box,
      mediaThumb(item, 'media-unused-thumb'),
      el('div', { class: 'media-unused-meta' }, [
        el('div', { class: 'media-name', title: item.path }, [item.name]),
        el('div', { class: 'media-sub' }, [
          item.kind === 'video'
            ? t('media.videoMeta', { size: formatSize(item.size), path: item.path })
            : `${item.width && item.height ? `${item.width}×${item.height} · ` : ''}${formatSize(item.size)} · ${item.path}`,
        ]),
      ]),
    ])
  }

  async function scan() {
    try {
      const res = await api.mediaUnused(scope)
      items = res.unused
      checked = new Set(items.map((i) => i.path))
      listEl.textContent = ''
      if (!items.length) listEl.append(el('div', { class: 'media-detail-muted' }, [t('media.unusedEmpty')]))
      else for (const item of items) listEl.append(row(item))
      syncSummary()
    } catch (e) {
      listEl.textContent = ''
      listEl.append(el('div', { class: 'media-detail-muted' }, [(e as Error).message]))
      summary.textContent = ''
    }
  }

  async function doDelete() {
    const paths = items.filter((i) => checked.has(i.path))
    if (!paths.length) return
    if (!window.confirm(t('media.confirmDeleteUnused', { count: paths.length }))) return
    deleteBtn.disabled = true
    let ok = 0
    const failed: string[] = []
    for (const item of paths) {
      try {
        await api.mediaRemove(scope, item.path)
        ok++
      } catch (e) {
        failed.push(t('media.itemError', { path: item.path, error: (e as Error).message }))
      }
    }
    toast(failed.length ? t('media.deleteResultMixed', { ok, failed: failed.length }) : t('media.deletedCount', { count: ok }), failed.length ? 'error' : 'info')
    close()
    await load()
  }

  await scan()
}
