// 音乐卡片弹窗：选择平台 + 填写歌曲 ID 或粘贴链接（自动识别）→ 交给编辑器插入 ::music 指令
import { el } from '../dom'
import { t } from '../i18n'
import { createOverlay } from '../media-shared'
import { createSelect } from '../select'
import { MUSIC_PLATFORMS, parseMusicLink } from '../../../src/utils/content/musicPlatform'
import type { MusicServer } from '../../../src/utils/content/musicPlatform'

interface MusicCardDialogOptions {
  root: HTMLElement
  onPick: (server: MusicServer, id: string) => void
}

const PLATFORM_LABEL_KEYS = {
  netease: 'editor.musicPlatformNetease',
  tencent: 'editor.musicPlatformTencent',
  kugou: 'editor.musicPlatformKugou',
  kuwo: 'editor.musicPlatformKuwo',
  baidu: 'editor.musicPlatformBaidu',
} as const

export function openMusicCardDialog(opts: MusicCardDialogOptions) {
  let disposed = false

  const platformSelect = createSelect({
    id: 'music-platform-select',
    options: MUSIC_PLATFORMS.map((platform) => ({
      value: platform.server,
      label: t(PLATFORM_LABEL_KEYS[platform.server]),
    })),
    value: 'netease',
  })

  const idInput = el('input', {
    class: 'input',
    id: 'music-id-input',
    type: 'text',
    autocomplete: 'off',
    spellcheck: false,
    placeholder: t('editor.musicIdPlaceholder'),
    'aria-label': t('editor.musicIdLabel'),
  })
  const error = el('p', { class: 'video-dialog-error', role: 'alert', hidden: true })
  const recognized = el('p', {
    class: 'modal-hint music-dialog-recognized',
    id: 'music-link-status',
    role: 'status',
    hidden: true,
  })
  const submit = el(
    'button',
    { class: 'btn btn-primary', id: 'music-insert-submit', type: 'submit' },
    [t('editor.musicInsert')],
  )
  const cancel = el(
    'button',
    { class: 'btn', type: 'button', onclick: () => close() },
    [t('common.cancel')],
  )

  const form = el('form', { class: 'video-dialog-form music-dialog-form' }, [
    el('div', { class: 'modal-field' }, [
      el('span', { class: 'music-dialog-label' }, [t('editor.musicPlatformLabel')]),
      platformSelect,
    ]),
    el('label', { class: 'modal-field', for: 'music-id-input' }, [
      t('editor.musicIdLabel'),
      idInput,
    ]),
    el('p', { class: 'modal-hint' }, [t('editor.musicIdHint')]),
    recognized,
    error,
    el('div', { class: 'modal-actions' }, [cancel, submit]),
  ])

  const { overlay, close } = createOverlay('music-dialog', () => {
    disposed = true
  })

  function setError(message: string) {
    error.textContent = message
    error.hidden = !message
  }

  function setRecognized(server: MusicServer, id: string) {
    platformSelect.value = server
    recognized.textContent = t('editor.musicLinkRecognized', {
      platform: t(PLATFORM_LABEL_KEYS[server]),
      id,
    })
    recognized.hidden = false
  }

  function clearRecognized() {
    recognized.hidden = true
    recognized.textContent = ''
  }

  function showLinkError(kind: 'unsupported' | 'unrecognized') {
    setError(t(kind === 'unsupported' ? 'editor.musicLinkUnsupported' : 'editor.musicLinkUnrecognized'))
  }

  idInput.addEventListener('input', () => {
    const parsed = parseMusicLink(idInput.value)
    if (parsed.kind === 'recognized') {
      setError('')
      setRecognized(parsed.server, parsed.id)
      return
    }
    clearRecognized()
    setError('')
  })

  idInput.addEventListener('blur', () => {
    if (disposed) return
    const parsed = parseMusicLink(idInput.value)
    if (parsed.kind === 'unsupported' || parsed.kind === 'unrecognized') showLinkError(parsed.kind)
  })

  form.addEventListener('submit', (event) => {
    event.preventDefault()
    if (disposed) return
    const value = idInput.value.trim()
    if (!value) {
      setError(t('editor.musicEmpty'))
      idInput.focus()
      return
    }
    const parsed = parseMusicLink(value)
    if (parsed.kind === 'unsupported' || parsed.kind === 'unrecognized') {
      clearRecognized()
      showLinkError(parsed.kind)
      idInput.focus()
      return
    }
    if (parsed.kind === 'recognized') {
      setError('')
      setRecognized(parsed.server, parsed.id)
      opts.onPick(parsed.server, parsed.id)
      close()
      return
    }
    const id = value
    if (/[\s"'\\{}<>]/.test(id)) {
      setError(t('editor.musicInvalid'))
      idInput.focus()
      return
    }
    setError('')
    const server = platformSelect.value as MusicServer
    opts.onPick(server, id)
    close()
  })

  overlay.append(
    el('div', { class: 'media-dialog media-dialog-sm video-dialog-box music-dialog-box' }, [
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
      el('h2', { class: 'modal-title' }, [t('editor.musicDialogTitle')]),
      form,
    ]),
  )
  opts.root.append(overlay)
  idInput.focus()
}
