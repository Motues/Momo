import { api } from '../../api'
import type { ImageBedProvider } from '../../types'
import { el } from '../../dom'
import { createSelect, type SelectControl } from '../../select'
import { cmsSwitch } from '../../switch'
import { toast } from '../../ui'
import { t } from '../../i18n'
import { createOverlay } from '../../media-shared'
import type { MediaContext } from './state'

// 第三方 / 自部署图床：只做「上传 + 给外链」，不把远程图片混进本地媒体库。
// 配置由服务端写在 .momo/imagebed.json，密钥留空表示保持原值。
export function openImageBedSettings(ctx: MediaContext, onSaved?: () => void) {
  const state = ctx.state
  const root = ctx.root
  const syncHostButton = () => ctx.syncHostButton()
  const host = state.host
  const draft = {
    provider: (host?.provider || 'none') as ImageBedProvider,
    s3: {
      endpoint: host?.s3.endpoint || '',
      region: host?.s3.region || 'auto',
      bucket: host?.s3.bucket || '',
      accessKeyId: host?.s3.accessKeyId || '',
      secretAccessKey: '',
      publicUrl: host?.s3.publicUrl || '',
      prefix: host?.s3.prefix || '',
      forcePathStyle: host?.s3.forcePathStyle ?? true,
    },
    lsky: {
      apiUrl: host?.lsky.apiUrl || '',
      token: '',
      albumId: host?.lsky.albumId || '',
      strategyId: host?.lsky.strategyId || '',
    },
    custom: {
      url: host?.custom.url || '',
      field: host?.custom.field || 'file',
      jsonPath: host?.custom.jsonPath || 'data.url',
      headers: host?.custom.headers && host.custom.headers !== '{}' ? host.custom.headers : '',
      form: host?.custom.form && host.custom.form !== '{}' ? host.custom.form : '',
    },
  }

  const field = (label: string, control: HTMLElement, hint?: string) =>
    el('label', { class: 'modal-field' }, [
      label,
      control,
      hint ? el('small', { class: 'modal-hint' }, [hint]) : null,
    ])

  const textInput = (
    value: string,
    placeholder: string,
    onInput: (value: string) => void,
    password = false,
  ) =>
    el('input', {
      class: 'input',
      type: password ? 'password' : 'text',
      value,
      placeholder,
      autocomplete: 'off',
      spellcheck: 'false',
      oninput: (e: Event) => onInput((e.target as HTMLInputElement).value),
    })

  const jsonInput = (
    value: string,
    placeholder: string,
    rows: number,
    onInput: (value: string) => void,
  ) => {
    const node = el('textarea', {
      class: 'input cfg-textarea mono',
      rows,
      placeholder,
      spellcheck: 'false',
      oninput: (e: Event) => onInput((e.target as HTMLTextAreaElement).value),
    })
    node.value = value
    return node
  }

  const pathStyleSwitch = cmsSwitch(
    el('input', {
      type: 'checkbox',
      checked: draft.s3.forcePathStyle,
      onchange: (e: Event) => {
        draft.s3.forcePathStyle = (e.target as HTMLInputElement).checked
      },
    }),
  )

  const s3Panel = el('div', {}, [
    field(
      t('media.s3Endpoint'),
      textInput(draft.s3.endpoint, 'https://<account>.r2.cloudflarestorage.com', (v) => { draft.s3.endpoint = v }),
      t('media.s3EndpointHint'),
    ),
    field('Bucket', textInput(draft.s3.bucket, 'momo', (v) => { draft.s3.bucket = v })),
    field(
      t('media.s3Region'),
      textInput(draft.s3.region, 'auto', (v) => { draft.s3.region = v }),
      t('media.s3RegionHint'),
    ),
    field('AccessKey ID', textInput(draft.s3.accessKeyId, 'AKIA…', (v) => { draft.s3.accessKeyId = v })),
    field(
      'Secret Access Key',
      textInput('', host?.s3.hasSecret ? t('media.secretPlaceholder') : '', (v) => { draft.s3.secretAccessKey = v }, true),
    ),
    field(
      t('media.s3PublicUrl'),
      textInput(draft.s3.publicUrl, 'https://img.example.com', (v) => { draft.s3.publicUrl = v }),
      t('media.s3PublicUrlHint'),
    ),
    field(
      t('media.s3Prefix'),
      textInput(draft.s3.prefix, 'blog/', (v) => { draft.s3.prefix = v }),
      t('media.s3PrefixHint'),
    ),
    el('label', { class: 'modal-field' }, [
      t('media.s3ForcePathStyle'),
      el('div', { class: 'modal-switch-row' }, [
        pathStyleSwitch,
        el('small', { class: 'modal-hint' }, [t('media.s3ForcePathStyleHint')]),
      ]),
    ]),
  ])

  const lskyPanel = el('div', {}, [
    field(
      t('media.lskyApiUrl'),
      textInput(draft.lsky.apiUrl, 'https://img.example.com', (v) => { draft.lsky.apiUrl = v }),
      t('media.lskyApiUrlHint'),
    ),
    field(
      'Token',
      textInput('', host?.lsky.hasToken ? t('media.secretPlaceholder') : '', (v) => { draft.lsky.token = v }, true),
      t('media.lskyTokenHint'),
    ),
    field(
      t('media.lskyAlbumId'),
      textInput(draft.lsky.albumId, '', (v) => { draft.lsky.albumId = v }),
    ),
    field(
      t('media.lskyStrategyId'),
      textInput(draft.lsky.strategyId, '', (v) => { draft.lsky.strategyId = v }),
    ),
  ])

  const customPanel = el('div', {}, [
    field(
      t('media.customUrl'),
      textInput(draft.custom.url, 'https://img.example.com/api/upload', (v) => { draft.custom.url = v }),
      t('media.customUrlHint'),
    ),
    field(t('media.customField'), textInput(draft.custom.field, 'file', (v) => { draft.custom.field = v })),
    field(
      t('media.customJsonPath'),
      textInput(draft.custom.jsonPath, 'data.url', (v) => { draft.custom.jsonPath = v }),
      t('media.customJsonPathHint'),
    ),
    field(
      t('media.customHeaders'),
      jsonInput(draft.custom.headers, '{"Authorization": "Bearer xxx"}', 3, (v) => { draft.custom.headers = v }),
    ),
    field(
      t('media.customForm'),
      jsonInput(draft.custom.form, '{"album": "blog"}', 2, (v) => { draft.custom.form = v }),
    ),
  ])

  const noneHint = el('p', { class: 'modal-hint imagebed-note' }, [
    t('media.imagebedNoneHint'),
  ])

  const providerSelect: SelectControl = createSelect({
    id: 'imagebed-provider',
    title: t('media.imagebedProviderTitle'),
    options: [
      { value: 'none', label: t('media.providerNone') },
      { value: 's3', label: t('media.providerS3') },
      { value: 'lsky', label: t('media.providerLsky') },
      { value: 'custom', label: t('media.providerCustom') },
    ],
    value: draft.provider,
    onChange: (value: string) => {
      draft.provider = value as ImageBedProvider
      syncPanels()
    },
  })

  function syncPanels() {
    s3Panel.hidden = draft.provider !== 's3'
    lskyPanel.hidden = draft.provider !== 'lsky'
    customPanel.hidden = draft.provider !== 'custom'
    noneHint.hidden = draft.provider !== 'none'
  }
  syncPanels()

  const envHint = host?.env?.length
    ? el('p', { class: 'modal-hint imagebed-note' }, [
        t('media.imagebedEnvHint', { env: host.env.join(t('media.listSeparator')) }),
      ])
    : null

  const { overlay, close } = createOverlay('media-host-settings', () => {})
  const saveBtn = el('button', {
    class: 'btn btn-primary',
    type: 'button',
    onclick: () => void save(),
  }, [t('common.save')])

  async function save() {
    saveBtn.disabled = true
    try {
      const status = await api.mediaHostSave({
        provider: draft.provider,
        s3: { ...draft.s3 },
        lsky: { ...draft.lsky },
        custom: { ...draft.custom },
      })
      state.host = status
      syncHostButton()
      toast(status.configured ? t('media.imagebedEnabled', { label: status.label }) : t('media.imagebedSaved'))
      close()
      onSaved?.()
    } catch (e) {
      toast((e as Error).message, 'error')
      saveBtn.disabled = false
    }
  }

  overlay.append(
    el('div', { class: 'media-dialog' }, [
      el('h2', { class: 'modal-title' }, [t('media.hostSettings')]),
      el('p', { class: 'modal-hint imagebed-note' }, [
        t('media.imagebedHint'),
      ]),
      envHint,
      field(t('media.imagebedProviderTitle'), providerSelect),
      s3Panel,
      lskyPanel,
      customPanel,
      noneHint,
      el('div', { class: 'modal-actions' }, [
        el('button', { class: 'btn', type: 'button', onclick: () => close() }, [t('common.cancel')]),
        saveBtn,
      ]),
    ]),
  )
  root.append(overlay)
}
