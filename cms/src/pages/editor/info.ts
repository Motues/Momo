import { api } from '../../api'
import { el } from '../../dom'
import { t } from '../../i18n'
import { createComboSelect } from '../../select'
import { createDatePicker } from '../../date-picker'
import { cmsSwitch } from '../../switch'
import type { EditorState } from './state'
import { infoControls } from './state'
import { iconBtn } from './icons'
import { pickCover, pickFile } from './insert'
import { markDirty } from './form'
import { doSave } from './save'

// ---------------- 文章信息弹窗 ----------------

// 分类下拉挂在文章信息弹窗里；syncForm / 切换语言要直接写它的值，所以记在模块级
// 发布日期用的是自研日历（src/date-picker.ts）：关闭弹窗 / 换页时要收起面板

export function buildInfoModal(root: HTMLElement, state: EditorState) {
  // 分类：自研可输入下拉——点箭头选已有分类，也能直接输入新分类（不再用原生 datalist）
  const category = createComboSelect({
    id: 'f-category',
    placeholder: t('editor.categoryPlaceholder'),
    options: [],
    onChange: (value) => {
      state.data.category = value
      markDirty(state)
    },
  })
  // 输入时就同步：继续打字不会失焦，只等 onChange 的话 Ctrl+S 会漏掉刚输入的分类
  category.input.addEventListener('input', () => {
    delete state.serverErrors.category
    state.data.category = category.value
    markDirty(state)
  })
  infoControls.category = category
  // 已有分类作为候选项；拉取失败也不影响手动输入
  api.meta()
    .then((m) => category.setOptions(m.categories.map((c) => ({ value: c.name, label: c.name }))))
    .catch(() => {})

  // 发布日期：自研日历（原生 input[type=date] 的日期面板跟站点风格不搭，深色模式下尤其突兀）
  const pubDate = createDatePicker({ id: 'f-pubdate', value: state.data.pubDate, time: true })
  infoControls.date = pubDate

  const overlay = el('div', { class: 'cms-modal-overlay info-modal-overlay', id: 'info-modal', hidden: true })
  const panel = el(
    'div',
    { class: 'cms-modal info-modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'info-title' },
    [
      el('div', { class: 'info-head' }, [
        el('div', { class: 'info-head-text' }, [
          el('h2', { class: 'info-title', id: 'info-title' }, [t('editor.articleInfo')]),
          el('p', { class: 'info-sub', id: 'info-sub' }, [`${state.path} · ${state.lang}`]),
        ]),
        iconBtn('info-close', 'close', t('common.close'), () => closeInfo()),
      ]),
      el('div', { class: 'info-body' }, [
        el('div', { class: 'info-grid' }, [
          el('label', { class: 'info-field wide' }, [
            el('span', {}, [t('editor.labelTitle')]),
            el('input', { class: 'input', id: 'f-title' }),
            el('span', { class: 'info-error', id: 'err-title', hidden: true }),
          ]),
          el('label', { class: 'info-field' }, [
            el('span', {}, [t('editor.labelPubDate')]),
            pubDate,
            el('span', { class: 'info-error', id: 'err-pubdate', hidden: true }),
          ]),
          el('div', { class: 'info-field' }, [
            el('span', {}, [t('editor.categoryLabel')]),
            category,
            el('span', { class: 'info-error', id: 'err-category', hidden: true }),
          ]),
          el('label', { class: 'info-field wide' }, [
            el('span', {}, ['slugId']),
            el('input', {
              class: 'input mono',
              id: 'f-slugid',
              placeholder: t('editor.slugPlaceholder'),
            }),
            el('span', { class: 'info-error', id: 'err-slugid', hidden: true }),
          ]),
          el('div', { class: 'info-field wide' }, [
            el('span', {}, [t('editor.labelCover')]),
            el('div', { class: 'cover-row' }, [
              el(
                'button',
                {
                  class: 'cover-thumb',
                  id: 'cover-thumb',
                  type: 'button',
                  title: t('editor.coverPickTitle'),
                  'aria-label': t('editor.coverAria'),
                  onclick: () => pickCover(root, state),
                },
                [
                  el('img', { id: 'cover-img', alt: '', hidden: true }),
                  el('span', { class: 'cover-empty', id: 'cover-empty' }, [t('editor.noCover')]),
                ],
              ),
              el('div', { class: 'cover-side' }, [
                el('input', { class: 'input', id: 'f-image', placeholder: './cover.jpg' }),
                el('div', { class: 'cover-actions' }, [
                  el('button', { class: 'btn btn-sm', id: 'btn-upload', type: 'button', onclick: () => pickFile(state) }, [t('common.upload')]),
                  el('button', { class: 'btn btn-sm', id: 'btn-cover-media', type: 'button', onclick: () => pickCover(root, state) }, [t('common.nav.media')]),
                ]),
                el('span', { class: 'info-error', id: 'err-image', hidden: true }),
              ]),
            ]),
          ]),
          el('label', { class: 'info-field wide' }, [
            el('span', {}, [t('editor.labelDescription')]),
            el('input', { class: 'input', id: 'f-description' }),
            el('span', { class: 'info-error', id: 'err-description', hidden: true }),
          ]),
          el('div', { class: 'info-field wide' }, [
            el('div', { class: 'info-field-head' }, [
              el('span', {}, [t('editor.labelPassword')]),
              // 私密文章是显式选项：不勾选时不会写入 password 字段
              el('label', { class: 'info-toggle-inline' }, [
                cmsSwitch(el('input', { type: 'checkbox', id: 'f-private' })),
                el('span', {}, [t('editor.labelPrivate')]),
              ]),
            ]),
            el('input', {
              class: 'input',
              id: 'f-password',
              autocomplete: 'off',
            }),
            el('span', { class: 'info-error', id: 'err-password', hidden: true }),
          ]),
          el('div', { class: 'info-toggles' }, [
            el('label', { class: 'info-toggle' }, [
              cmsSwitch(el('input', { type: 'checkbox', id: 'f-draft' })),
              el('span', {}, [t('editor.draft')]),
              el('span', { class: 'info-toggle-sub' }, [t('editor.toggleOffline')]),
            ]),
            el('label', { class: 'info-toggle' }, [
              cmsSwitch(el('input', { type: 'checkbox', id: 'f-pintop' })),
              el('span', {}, [t('editor.pinned')]),
              el('span', { class: 'info-toggle-sub' }, [t('editor.toggleListTop')]),
            ]),
          ]),
        ]),
      ]),
      el('div', { class: 'info-foot' }, [
        el('span', { class: 'info-note' }, [t('editor.infoNote')]),
        el('button', { class: 'btn', id: 'info-done', type: 'button', onclick: () => closeInfo() }, [t('common.done')]),
        el('button', { class: 'btn btn-primary', id: 'info-save', type: 'button', onclick: () => void saveInfo(state) }, [t('common.save')]),
      ]),
    ],
  )
  overlay.append(panel)
  overlay.addEventListener('mousedown', (e) => {
    if (e.target === overlay) closeInfo()
  })
  return overlay
}


export function isInfoOpen() {
  const overlay = document.querySelector('#info-modal') as HTMLElement | null
  return !!overlay && !overlay.hidden
}

export function openInfo(state: EditorState) {
  const overlay = document.querySelector('#info-modal') as HTMLElement | null
  if (!overlay) return
  const sub = overlay.querySelector('#info-sub')
  if (sub) sub.textContent = t('editor.infoModified', { path: state.path, lang: state.lang })
  infoControls.returnFocus = document.activeElement as HTMLElement | null
  overlay.hidden = false
  const input = overlay.querySelector('#f-title') as HTMLInputElement | null
  if (input) {
    input.focus()
    input.setSelectionRange(input.value.length, input.value.length)
  }
}

export function closeInfo() {
  const overlay = document.querySelector('#info-modal') as HTMLElement | null
  if (!overlay || overlay.hidden) return
  overlay.hidden = true
  infoControls.date?.closePanel()
  if (infoControls.returnFocus?.isConnected) infoControls.returnFocus.focus()
  infoControls.returnFocus = null
}

// 元信息弹窗里的「保存」：把弹窗内已同步到 state 的元信息和当前正文一起写盘，成功后再收起弹窗
export async function saveInfo(state: EditorState) {
  const btn = document.querySelector('#info-save') as HTMLButtonElement | null
  if (btn) btn.disabled = true
  try {
    const ok = await doSave(state)
    if (ok) closeInfo()
  } finally {
    if (btn?.isConnected) btn.disabled = false
  }
}

// Tab 在弹窗内首尾循环：弹窗是模态的，焦点不该跑到背后的编辑器里
export function trapInfoFocus(e: KeyboardEvent) {
  const overlay = document.querySelector('#info-modal') as HTMLElement | null
  if (!overlay || overlay.hidden || e.key !== 'Tab') return
  // 媒体库 / 选图弹窗盖在信息弹窗之上：焦点交给它，不要在背后的弹窗里循环
  if (document.querySelector('.media-overlay')) return
  const focusables = [...overlay.querySelectorAll<HTMLElement>('button, input, [tabindex]:not([tabindex="-1"])')]
    .filter((n) => !n.hasAttribute('hidden') && n.offsetParent !== null)
  if (!focusables.length) return
  const first = focusables[0]
  const last = focusables[focusables.length - 1]
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault()
    last.focus()
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault()
    first.focus()
  }
}

export function setupInfoFocusTrap() {
  document.addEventListener('keydown', trapInfoFocus)
  return () => document.removeEventListener('keydown', trapInfoFocus)
}

export function closeInfoControls() {
  infoControls.category?.closePanel()
  infoControls.category = null
  infoControls.date?.closePanel()
  infoControls.date = null
}
