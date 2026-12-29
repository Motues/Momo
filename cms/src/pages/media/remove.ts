import { api } from '../../api'
import type { MediaItem, MediaScope } from '../../types'
import { toast } from '../../ui'
import { t } from '../../i18n'
import type { MediaContext } from './state'

export async function removeItem(
  ctx: MediaContext,
  item: MediaItem,
  scope: MediaScope = ctx.state.scope,
  onRemoved?: () => void,
) {
  const load = () => ctx.load()
  let refs: string[] = []
  try {
    refs = (await api.mediaRefs(scope, item.path)).refs
  } catch {
    /* 查询失败按无引用处理，服务端仍会二次拦截 */
  }
  const kind = item.kind === 'video' ? t('media.kindVideo') : t('media.kindImage')
  const message = refs.length
    ? t('media.deleteRefsConfirm', { path: item.path, count: refs.length, refs: refs.join('\n') })
    : t('media.confirmDeleteItem', { kind, path: item.path })
  if (!window.confirm(message)) return
  try {
    const res = await api.mediaRemove(scope, item.path, refs.length > 0)
    toast(t('media.deleted'))
    if (res.rewritten?.length) toast(t('media.rewriteDone', { count: res.rewritten.length }))
    onRemoved?.()
    await load()
  } catch (e) {
    toast((e as Error).message, 'error')
  }
}
