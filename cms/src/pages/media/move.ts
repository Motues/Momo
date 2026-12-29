import { api } from '../../api'
import type { MediaArticleTarget, MediaItem, MediaScope } from '../../types'
import { el } from '../../dom'
import { createSelect, type SelectControl } from '../../select'
import { toast } from '../../ui'
import { t } from '../../i18n'
import { createOverlay } from '../../media-shared'
import type { MediaContext } from './state'

export function openMoveModal(
  ctx: MediaContext,
  item: MediaItem,
  scope: MediaScope = ctx.state.scope,
  onMoved?: (updated: MediaItem, targetScope: MediaScope) => void,
) {
  const state = ctx.state
  const root = ctx.root
  const load = () => ctx.load()
  const isVideo = item.kind === 'video'
  let targetScope: MediaScope = isVideo ? 'public' : scope
  let targetDirValue = ''
  let refList: string[] = []
  if (targetScope === 'memos') targetScope = 'public'

  const targetSelect: SelectControl = createSelect({
    id: 'move-target',
    title: t('media.moveTargetTitle'),
    options: [{ value: '', label: t('common.loading') }],
    onChange: (value: string) => {
      targetDirValue = value
    },
  })

  const blogTab = el('button', { class: 'media-tab' + (targetScope === 'blog' ? ' active' : ''), type: 'button' }, [t('media.blogDirTab')])
  const publicTab = el('button', { class: 'media-tab' + (targetScope === 'public' ? ' active' : ''), type: 'button' }, [t('media.publicDirTab')])
  if (isVideo) {
    blogTab.hidden = true
  }

  const refsHint = el('div', { class: 'media-move-refs' }, [t('media.checkingRefs')])
  const targetHint = el('small', { class: 'modal-hint' })

  function syncTargets(preselect?: string) {
    const list = state.list
    if (targetScope === 'blog') {
      const articles: MediaArticleTarget[] = list?.articles ?? []
      targetSelect.setOptions(
        articles.length
          ? articles.map((a) => ({ value: a.dir, label: a.title ? t('media.articleOptionLabel', { title: a.title, dir: a.dir }) : a.dir }))
          : [{ value: '', label: t('media.noArticlesShort') }],
        preselect ?? articles[0]?.dir ?? '',
      )
      targetHint.textContent = t('media.moveBlogHint')
    } else {
      const dirs = list?.dirs ?? []
      targetSelect.setOptions(
        [{ value: '', label: t('media.publicRoot') }, ...dirs.map((d) => ({ value: d, label: d }))],
        preselect ?? '',
      )
      targetHint.textContent = t('media.movePublicHint')
    }
    targetDirValue = targetSelect.value
    blogTab.classList.toggle('active', targetScope === 'blog')
    publicTab.classList.toggle('active', targetScope === 'public')
  }

  blogTab.addEventListener('click', () => {
    if (isVideo) return
    targetScope = 'blog'
    syncTargets()
  })
  publicTab.addEventListener('click', () => {
    targetScope = 'public'
    syncTargets()
  })
  syncTargets(targetScope === 'blog' ? item.articleDir ?? undefined : undefined)

  const { overlay, close } = createOverlay('media-move', () => {})
  const moveBtn = el('button', {
    class: 'btn btn-primary',
    type: 'button',
    onclick: () => void doMove(),
  }, [t('media.move')])

  overlay.append(
    el('div', { class: 'media-dialog media-dialog-sm' }, [
      el('h2', { class: 'modal-title' }, [isVideo ? t('media.moveVideoTitle') : t('media.moveImageTitle')]),
      el('div', { class: 'media-dialog-path' }, [item.path]),
      el('label', { class: 'modal-field' }, [
        t('media.targetScope'),
        el('div', { class: 'media-tabs' }, [blogTab, publicTab]),
      ]),
      el('label', { class: 'modal-field' }, [
        t('media.targetDir'),
        targetSelect,
        targetHint,
      ]),
      el('div', { class: 'media-move-warning' }, [
        t('media.moveAutoRewrite'),
      ]),
      refsHint,
      el('div', { class: 'modal-actions' }, [
        el('button', { class: 'btn', type: 'button', onclick: () => close() }, [t('common.cancel')]),
        moveBtn,
      ]),
    ]),
  )
  root.append(overlay)

  api.mediaRefs(scope, item.path)
    .then((res) => {
      refList = res.refs
      const kind = isVideo ? t('media.kindVideo') : t('media.kindImage')
      refsHint.textContent = res.refs.length
        ? `${t('media.refsUsedForMove', { kind, count: res.refs.length, refs: res.refs.join(t('media.listSeparator')) })}\n${t('media.refsWillRewrite', { count: res.refs.length })}`
        : t('media.refsNoneForMove', { kind })
    })
    .catch(() => {
      refsHint.textContent = ''
    })

  async function doMove() {
    const destScope = targetScope
    const dir = destScope === 'blog'
      ? (targetDirValue ? `${targetDirValue}/images` : '')
      : targetDirValue
    if (destScope === 'blog' && !dir) {
      toast(t('media.chooseTargetArticle'), 'error')
      return
    }
    if (
      refList.length &&
      !window.confirm(
        t('media.moveRefsConfirm', {
          path: item.path,
          count: refList.length,
          refs: refList.join('\n'),
        }),
      )
    ) {
      return
    }
    moveBtn.disabled = true
    try {
      const res = await api.mediaMove({
        scope,
        path: item.path,
        targetScope: destScope,
        targetDir: dir,
      })
      toast(t('media.movedTo', { path: (destScope === 'public' ? 'public/' : '') + res.path }))
      if (res.rewritten?.length) toast(t('media.rewriteDone', { count: res.rewritten.length }))
      close()
      onMoved?.(res, destScope)
      await load()
    } catch (e) {
      toast((e as Error).message, 'error')
      moveBtn.disabled = false
    }
  }
}
