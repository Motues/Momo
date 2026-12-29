import { api } from '../../api'
import type { MediaItem } from '../../types'
import { el } from '../../dom'
import { t } from '../../i18n'
import {
  altFor,
  copyText,
  createOverlay,
  formatDate,
  formatSize,
  markdownFor,
} from '../../media-shared'
import type { MediaContext } from './state'
import { openMoveModal } from './move'
import { removeItem } from './remove'
import { renameItem } from './rename'
import { replaceItem } from './replace'

export function openLightbox(ctx: MediaContext, initial: MediaItem) {
  const state = ctx.state
  const root = ctx.root
  const scope = state.scope
  let item = initial
  let refsSeq = 0

  const body = el('div', { class: 'media-lightbox-body' })
  const { overlay, close } = createOverlay('media-lightbox', () => {})
  const closeBtn = el('button', {
    class: 'media-lightbox-close',
    type: 'button',
    'aria-label': t('common.close'),
    onclick: () => close(),
  }, ['×'])

  // 替换后文件路径不变、mtime 会变：带上 mtime 让大图 / 视频重新加载，避免浏览器沿用旧内容
  function displayUrl(target: MediaItem) {
    return target.url + (target.url.includes('?') ? '&' : '?') + 'v=' + encodeURIComponent(target.mtime)
  }

  // 详情弹窗保持在最底层，重命名 / 移动 / 替换等弹窗叠在它上面；
  // 操作成功后只更新详情内容，操作失败或取消时详情仍然可见。
  function render() {
    const isVideo = item.kind === 'video'
    const refsEl = el('div', { class: 'media-detail-refs' }, [t('media.findingRefs')])
    const info = el('div', { class: 'media-detail-info' }, [
      el('div', { class: 'media-detail-title' }, [item.name]),
      el('div', { class: 'media-detail-sub' }, [
        isVideo ? t('media.videoLabel') : item.width && item.height ? `${item.width}×${item.height}` : t('media.unknownSize'),
        ' · ',
        formatSize(item.size),
        ' · ',
        formatDate(item.mtime),
      ]),
      el('div', { class: 'media-detail-path' }, [item.path]),
      refsEl,
      el('div', { class: 'media-detail-actions' }, [
        el('button', {
          class: 'btn btn-sm',
          type: 'button',
          onclick: () =>
            copyText(markdownFor(item, scope), isVideo ? t('media.copiedVideoCode') : t('media.copiedMarkdown')),
        }, [isVideo ? t('media.copyVideoCode') : t('media.copyMarkdown')]),
        isVideo
          ? null
          : el('button', {
              class: 'btn btn-sm',
              type: 'button',
              onclick: () => copyText(altFor(item), t('media.copiedAltSuggestion')),
            }, [t('media.copyAlt')]),
        el('button', {
          class: 'btn btn-sm',
          type: 'button',
          onclick: () => copyText(item.path, t('media.copiedPath')),
        }, [t('media.copyPath')]),
        el('span', { class: 'batch-sep' }),
        el('button', {
          class: 'btn btn-sm',
          type: 'button',
          onclick: () => replaceItem(ctx, item, scope, (updated) => {
            if (!overlay.isConnected) return
            item = updated
            render()
          }),
        }, [isVideo ? t('media.replaceVideo') : t('media.replaceImage')]),
        el('button', {
          class: 'btn btn-sm',
          type: 'button',
          onclick: () => openMoveModal(ctx, item, scope, (moved, targetScope) => {
            if (targetScope !== scope) {
              close()
              return
            }
            if (!overlay.isConnected) return
            item = moved
            render()
          }),
        }, [t('media.moveTo')]),
        el('button', {
          class: 'btn btn-sm',
          type: 'button',
          onclick: () => void renameItem(ctx, item, scope, (updated) => {
            if (!overlay.isConnected) return
            item = updated
            render()
          }),
        }, [t('media.rename')]),
        el('button', {
          class: 'btn btn-sm btn-danger',
          type: 'button',
          onclick: () => void removeItem(ctx, item, scope, () => close()),
        }, [t('common.delete')]),
      ]),
    ])
    const media = isVideo
      ? el('video', {
          class: 'media-lightbox-media',
          src: displayUrl(item),
          controls: true,
          playsInline: true,
          preload: 'metadata',
        })
      : el('img', { class: 'media-lightbox-img', src: displayUrl(item), alt: altFor(item) })

    body.textContent = ''
    body.append(closeBtn, media, info)

    const seq = ++refsSeq
    api.mediaRefs(scope, item.path)
      .then((res) => {
        if (seq !== refsSeq || !overlay.isConnected) return
        refsEl.textContent = ''
        if (!res.refs.length) {
          refsEl.append(el('span', { class: 'media-detail-muted' }, [t('media.noRefs')]))
          return
        }
        refsEl.append(el('div', {}, [t('media.refsCount', { count: res.refs.length })]))
        const list = el('ul', { class: 'media-detail-list' })
        for (const file of res.refs) list.append(el('li', {}, [file]))
        refsEl.append(list)
      })
      .catch(() => {
        if (seq !== refsSeq || !overlay.isConnected) return
        refsEl.textContent = t('media.refsLoadFailed')
      })
  }

  overlay.append(body)
  root.append(overlay)
  render()
}
