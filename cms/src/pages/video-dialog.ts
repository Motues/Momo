// 在线视频弹窗：粘贴链接 → 服务端解析（官方嵌入 / AnyFetcher 直链）→ 交给编辑器插入
import { api } from '../api'
import { el } from '../dom'
import { t } from '../i18n'
import { createOverlay } from '../media-shared'
import type { OnlineVideoResult } from '../types'

interface OnlineVideoDialogOptions {
  root: HTMLElement
  onPick: (video: OnlineVideoResult) => void
}

export function openOnlineVideoDialog(opts: OnlineVideoDialogOptions) {
  let disposed = false
  let busy = false

  const input = el('input', {
    class: 'input',
    id: 'video-url-input',
    type: 'text',
    inputMode: 'url',
    autocomplete: 'off',
    spellcheck: false,
    placeholder: t('editor.onlineVideoPlaceholder'),
    'aria-label': t('editor.onlineVideoTitle'),
  })
  const error = el('p', { class: 'video-dialog-error', role: 'alert', hidden: true })
  const submit = el(
    'button',
    { class: 'btn btn-primary', id: 'video-resolve-submit', type: 'submit' },
    [t('editor.onlineVideoInsert')],
  )
  const cancel = el(
    'button',
    { class: 'btn', type: 'button', onclick: () => close() },
    [t('common.cancel')],
  )
  const form = el('form', { class: 'video-dialog-form' }, [
    el('div', { class: 'modal-field' }, [input]),
    el('p', { class: 'modal-hint' }, [t('editor.onlineVideoHint')]),
    error,
    el('div', { class: 'modal-actions' }, [cancel, submit]),
  ])

  const { overlay, close } = createOverlay('video-dialog', () => {
    disposed = true
  })

  function setError(message: string) {
    error.textContent = message
    error.hidden = !message
  }

  function setBusy(next: boolean) {
    busy = next
    submit.disabled = next
    input.disabled = next
    submit.textContent = next ? t('editor.onlineVideoResolving') : t('editor.onlineVideoInsert')
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    if (busy || disposed) return
    const value = input.value.trim()
    if (!value) {
      setError(t('editor.onlineVideoEmpty'))
      input.focus()
      return
    }
    setError('')
    setBusy(true)
    try {
      const video = await api.resolveVideo(value)
      if (disposed) return
      opts.onPick(video)
      close()
    } catch (err) {
      if (!disposed) setError(err instanceof Error ? err.message : t('editor.onlineVideoFailed'))
    } finally {
      if (!disposed) setBusy(false)
    }
  })

  overlay.append(
    el('div', { class: 'media-dialog media-dialog-sm video-dialog-box' }, [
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
      el('h2', { class: 'modal-title' }, [t('editor.onlineVideoTitle')]),
      form,
    ]),
  )
  opts.root.append(overlay)
  input.focus()
}
