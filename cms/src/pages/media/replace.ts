import { api } from '../../api'
import type { MediaItem, MediaScope } from '../../types'
import { el } from '../../dom'
import { toast } from '../../ui'
import { t } from '../../i18n'
import type { MediaContext } from './state'

export function replaceItem(
  ctx: MediaContext,
  item: MediaItem,
  scope: MediaScope = ctx.state.scope,
  onReplaced?: (updated: MediaItem) => void,
) {
  const load = () => ctx.load()
  const input = el('input', {
    type: 'file',
    accept: item.kind === 'video' ? 'video/*' : 'image/*',
  }) as HTMLInputElement
  input.addEventListener('change', () => {
    const file = input.files?.[0]
    if (!file) return
    void (async () => {
      try {
        const res = await api.mediaReplace(scope, item.path, file)
        toast(item.kind === 'video'
          ? t('media.replacedVideo', { name: res.name })
          : res.compressed
            ? t('media.replacedCompressed', { name: res.name })
            : t('media.replacedRaw', { name: res.name }))
        onReplaced?.(res)
        await load()
      } catch (e) {
        toast((e as Error).message, 'error')
      }
    })()
  })
  input.click()
}
