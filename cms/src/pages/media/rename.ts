import { api } from '../../api'
import type { MediaItem, MediaScope } from '../../types'
import { el } from '../../dom'
import { toast } from '../../ui'
import { t } from '../../i18n'
import { createOverlay } from '../../media-shared'
import type { MediaContext } from './state'

export async function renameItem(
  ctx: MediaContext,
  item: MediaItem,
  scope: MediaScope = ctx.state.scope,
  onRenamed?: (updated: MediaItem) => void,
) {
  const root = ctx.root
  const load = () => ctx.load()
  const kind = item.kind === 'video' ? t('media.renameVideoKind') : t('media.renameImageKind')
  let refs: string[] = []
  try {
    refs = (await api.mediaRefs(scope, item.path)).refs
  } catch {
    /* ignore */
  }

  const returnFocus = document.activeElement as HTMLElement | null
  const input = el('input', {
    class: 'input',
    id: 'media-rename-input',
    type: 'text',
    value: item.name,
    autocomplete: 'off',
    spellcheck: false,
    'aria-label': t('media.renameFieldLabel'),
  }) as HTMLInputElement
  const error = el('p', { class: 'media-dialog-error', role: 'alert', hidden: true })
  const submit = el('button', { class: 'btn btn-primary', type: 'submit' }, [t('media.rename')])
  const cancel = el('button', { class: 'btn', type: 'button', onclick: () => close() }, [t('common.cancel')])
  const refsBox = refs.length
    ? el('div', { class: 'media-rename-refs' }, [
        el('div', {}, [t('media.renameRefsNotice', { path: item.path, count: refs.length })]),
        el('div', { class: 'media-rename-refs-list' }, refs.map((ref) => el('div', {}, [ref]))),
      ])
    : null
  const form = el(
    'form',
    { class: 'media-rename-form', id: 'media-rename-form' },
    [
      el('label', { class: 'modal-field', for: 'media-rename-input' }, [
        t('media.renameFieldLabel'),
        input,
      ]),
      refsBox,
      error,
      el('div', { class: 'modal-actions' }, [cancel, submit]),
    ],
  )

  let busy = false
  const { overlay, close } = createOverlay(
    'media-rename',
    () => {
      if (returnFocus?.isConnected) returnFocus.focus()
    },
    () => !busy,
  )

  function setBusy(next: boolean) {
    busy = next
    input.disabled = next
    submit.disabled = next
    cancel.disabled = next
    submit.textContent = next ? t('media.renaming') : t('media.rename')
  }

  function setError(message: string) {
    error.textContent = message
    error.hidden = !message
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    if (busy) return
    const name = input.value.trim()
    if (!name) {
      setError(t('media.renameEmpty'))
      input.focus()
      return
    }
    if (name === item.name) {
      close()
      return
    }
    setError('')
    setBusy(true)
    try {
      const res = await api.mediaRename(scope, item.path, name)
      setBusy(false)
      close(true)
      toast(t('media.renamed', { name: res.name }))
      if (res.rewritten?.length) toast(t('media.rewriteDone', { count: res.rewritten.length }))
      onRenamed?.(res)
      await load()
    } catch (e) {
      setBusy(false)
      setError((e as Error).message || t('media.renameFailed'))
      input.focus()
    }
  })

  overlay.append(
    el('div', { class: 'media-dialog media-dialog-sm' }, [
      el('h2', { class: 'modal-title' }, [t('media.renamePrompt', { kind })]),
      el('div', { class: 'media-dialog-path' }, [item.path]),
      form,
    ]),
  )
  root.append(overlay)
  input.focus()
  const dot = item.name.lastIndexOf('.')
  input.setSelectionRange(0, dot > 0 ? dot : item.name.length)
}
