import { api } from '../api'
import type { ArticleDetail } from '../types'
import { navigate } from '../router'
import { el, escapeHtml } from '../dom'
import { closeActiveOverlays } from '../media-shared'
import { attachLineNumbers } from '../line-numbers'
import { createPopover } from '../popover'
import { createThemeButton } from '../theme'
import { createLanguageButton, onBeforeLocaleChange, t } from '../i18n'
import {
  clearActiveLeaveGuard,
  confirmUnsaved,
  setActiveLeaveGuard,
  type LeaveGuard,
} from '../leave-guard'
import {
  AUTOSAVE_INTERVAL,
  emptyData,
  makeSnapshot,
  normalizeBody,
  type EditorState,
} from './editor/state'
import { iconBtn } from './editor/icons'
import { buildToolbar, setupTooltip } from './editor/toolbar'
import {
  buildInfoModal,
  closeInfo,
  closeInfoControls,
  isInfoOpen,
  openInfo,
  setupInfoFocusTrap,
} from './editor/info'
import {
  previewModeButton,
  previewViewButton,
  readPreviewMode,
  readPreviewView,
  schedulePreview,
  setupPreviewLinks,
  setupPreviewTheme,
  setupPreviewViewport,
  setupScrollSync,
  togglePreview,
} from './editor/preview'
import { setupImageReorder } from './editor/reorder'
import { applyEditorFontSize, createFontSizeControl, readEditorFontSize } from './editor/font-size'
import { bindForm, bindTabs, syncForm } from './editor/form'
import { checkEmergencyDraft, discardEdits, writeEmergencyDraft } from './editor/draft'
import { openEditorHistory, openInBlog, openFolder, doDelete } from './editor/article-actions'
import { autoSave, checkExternalChange, doSave } from './editor/save'
import { reloadFromDisk } from './editor/conflict'
import { setupImagePasteDrop } from './editor/insert'

interface AppRoot extends HTMLElement {
  __cleanup?: () => void
}

export async function renderEditor(root: HTMLElement, path: string) {
  let detail: ArticleDetail
  try {
    detail = await api.get(path)
  } catch (e) {
    root.append(el('div', { class: 'cms-error' }, [escapeHtml((e as Error).message)]))
    return
  }

  const langs = Object.keys(detail.files)
  const initialLang = langs.includes('zh-cn') ? 'zh-cn' : langs[0] || 'zh-cn'
  const file = detail.files[initialLang] || { content: '', data: emptyData(detail.path) }

  const state: EditorState = {
    path: detail.path,
    lang: initialLang,
    detail,
    data: { ...file.data },
    body: normalizeBody(file.content),
    snapshot: '',
    dirty: false,
    saving: false,
    previewTimer: 0,
    previewSeq: 0,
    previewBody: '',
    imageGroups: [],
    previewStyle: '',
    previewReady: false,
    previewPending: false,
    previewHold: false,
    previewDirty: false,
    previewMode: readPreviewMode(),
    previewView: readPreviewView(),
    fontSize: readEditorFontSize(),
    noteType: 'note',
    linkBlank: false,
    imageLayout: 'auto',
    lineNumbers: null,
    privateOn: !!file.data.password,
    versions: Object.fromEntries(langs.map((lang) => [lang, detail.files[lang]?.version ?? null])),
    conflictBlocked: false,
    seenExternalHash: null,
    uploading: 0,
    serverErrors: {},
  }
  state.snapshot = makeSnapshot(state)

  buildShell(root, state)
  syncForm(state)
  bindTabs(state)
  schedulePreview(state, true)
  checkEmergencyDraft(state)
}

// ---------------- 界面骨架 ----------------

function buildShell(root: HTMLElement, state: EditorState) {
  const pop = createPopover()
  const stopTips = setupTooltip()

  const shell = el('div', { class: 'editor-shell' }, [
    el('header', { class: 'editor-header-bar' }, [
      el('div', { class: 'editor-header' }, [
        el('div', { class: 'eh-left' }, [
          iconBtn('btn-back', 'back', t('editor.backToList'), () => navigate('#/list')),
          el('div', { class: 'eh-doc' }, [
            el('div', { class: 'eh-doc-line' }, [
              el('span', { class: 'eh-title', id: 'doc-title' }, [t('editor.untitled')]),
              el('span', { class: 'eh-chip is-draft', id: 'chip-status' }, [t('editor.draft')]),
              el('span', { class: 'eh-chip is-pin', id: 'chip-pin', hidden: true }, [t('editor.pinned')]),
            ]),
            el('div', { class: 'eh-path', id: 'doc-path' }, [state.path]),
          ]),
        ]),
        el('div', { class: 'eh-center' }, [
          el('div', { class: 'editor-tabs', id: 'lang-tabs' }),
        ]),
        el('div', { class: 'eh-right' }, [
          el('span', { class: 'dirty-badge editor-dirty', id: 'dirty-badge', hidden: true }, [t('editor.unsaved')]),
          el('span', { class: 'autosave-hint', id: 'autosave-hint', hidden: true }, ['']),
          iconBtn('btn-info', 'info', t('editor.articleInfo'), () => openInfo(state)),
          iconBtn('btn-history', 'history', t('editor.history'), () => openEditorHistory(state)),
          iconBtn('btn-reload', 'refresh', t('editor.reload'), () => void reloadFromDisk(state)),
          el('span', { class: 'eh-sep' }),
          iconBtn('btn-open-blog', 'external', t('editor.openInBlog'), () => void openInBlog(state)),
          iconBtn('btn-open-folder', 'folder', t('editor.openFolder'), () => openFolder(state)),
          iconBtn('btn-preview', 'eye', t('editor.hidePreview'), () => togglePreview()),
          el('span', { class: 'eh-sep' }),
          iconBtn('btn-delete', 'trash', t('editor.deleteArticle'), () => doDelete(state), 'danger'),
          iconBtn('btn-save', 'save', t('common.save'), () => doSave(state), 'primary'),
          el('span', { class: 'eh-sep' }),
          createThemeButton(),
          createLanguageButton(),
        ]),
      ]),
    ]),
    el('main', { class: 'editor-main', id: 'editor-main' }, [
      el('section', { class: 'editor-left' }, [
        buildToolbar(root, state, pop),
        el('textarea', {
          class: 'md-editor',
          id: 'md-editor',
          spellcheck: false,
          placeholder:
            t('editor.placeholder'),
        }),
        el('div', { class: 'editor-drop-hint', id: 'editor-drop-hint', hidden: true }, [t('editor.dropHint')]),
        el('div', { class: 'editor-status' }, [
          el('span', { class: 'st-count', id: 'stat-count' }, [t('editor.charCount', { count: 0 })]),
          el('div', { class: 'editor-status-right' }, [
            el('span', { class: 'st-lines', id: 'stat-lines' }, [t('editor.lineCount', { count: 0 })]),
            createFontSizeControl(state),
          ]),
        ]),
      ]),
      el('section', { class: 'editor-right', id: 'editor-right' }, [
        el('div', { class: 'preview-bar' }, [
          el('span', { class: 'preview-title' }, [t('editor.livePreview')]),
          el('div', { class: 'preview-bar-right' }, [
            el('span', { class: 'preview-status', id: 'preview-status' }),
            el('div', {
              class: 'preview-modes',
              role: 'group',
              'aria-label': t('editor.previewModeLabel'),
            }, [
              previewModeButton(state, 'body', t('editor.previewModeBody')),
              previewModeButton(state, 'full', t('editor.previewModeFull')),
            ]),
            el('div', {
              class: 'preview-views',
              role: 'group',
              'aria-label': t('editor.previewViewLabel'),
            }, [
              previewViewButton(
                state,
                'desktop',
                t('editor.previewViewDesktop'),
                t('editor.previewViewDesktopTip'),
              ),
              previewViewButton(
                state,
                'phone',
                t('editor.previewViewPhone'),
                t('editor.previewViewPhoneTip'),
              ),
            ]),
          ]),
        ]),
        el('div', { class: 'preview-stage', id: 'preview-stage' }, [
          el('div', { class: 'preview-device', id: 'preview-device' }, [
            el('iframe', {
              class: 'preview-frame',
              id: 'preview-frame',
              sandbox: 'allow-scripts',
              title: t('editor.previewTitle'),
            }),
          ]),
        ]),
      ]),
    ]),
  ])
  root.append(shell)
  root.append(buildInfoModal(root, state))

  const mdEditor = document.querySelector('#md-editor') as HTMLTextAreaElement | null
  if (mdEditor) state.lineNumbers = attachLineNumbers(mdEditor)
  applyEditorFontSize(state)

  bindForm(state)

  const offScrollSync = setupScrollSync(state)
  const offPreviewTheme = setupPreviewTheme()
  const offPreviewViewport = setupPreviewViewport(state)
  const offPreviewLinks = setupPreviewLinks()
  const offImageReorder = setupImageReorder(state)
  const offTrap = setupInfoFocusTrap()
  const offPasteDrop = setupImagePasteDrop(state, root)
  const leaveGuard: LeaveGuard = {
    isDirty: () => state.dirty,
    save: () => doSave(state, { navigate: false }),
    discard: () => discardEdits(state),
  }
  setActiveLeaveGuard(leaveGuard)
  const offLocaleGuard = onBeforeLocaleChange(() =>
    state.dirty ? confirmUnsaved(leaveGuard) : true,
  )

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      // 媒体库 / 选图弹窗盖在文章信息弹窗之上：Esc 只关它（由 createOverlay 处理）
      if (document.querySelector('.media-overlay')) return
      if (pop.isOpen) {
        pop.close()
        return
      }
      if (isInfoOpen()) closeInfo()
      return
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault()
      doSave(state)
    }
  }
  const onBeforeUnload = (e: BeforeUnloadEvent) => {
    if (state.dirty) {
      e.preventDefault()
      e.returnValue = ''
    }
  }
  document.addEventListener('keydown', onKey)
  window.addEventListener('beforeunload', onBeforeUnload)

  // 页面隐藏 / 关闭时写入本地应急草稿（visibilitychange / pagehide）
  const onVisibility = () => {
    if (document.hidden) writeEmergencyDraft(state)
  }
  const onPageHide = () => writeEmergencyDraft(state)
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('pagehide', onPageHide)

  // 窗口重新聚焦时检查磁盘上的文件是否被外部修改
  let focusTimer = 0
  const onWindowFocus = () => {
    clearTimeout(focusTimer)
    focusTimer = window.setTimeout(() => void checkExternalChange(state), 250)
  }
  window.addEventListener('focus', onWindowFocus)

  // 自动保存：定时器跟着编辑器界面走，换路由时在 __cleanup 里清掉
  const autosaveTimer = window.setInterval(() => {
    void autoSave(state)
  }, AUTOSAVE_INTERVAL)

  ;(root as AppRoot).__cleanup = () => {
    document.removeEventListener('keydown', onKey)
    window.removeEventListener('beforeunload', onBeforeUnload)
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('pagehide', onPageHide)
    window.removeEventListener('focus', onWindowFocus)
    clearTimeout(focusTimer)
    clearTimeout(state.previewTimer)
    clearInterval(autosaveTimer)
    pop.close()
    stopTips()
    closeInfoControls()
    offScrollSync()
    offPreviewTheme()
    offPreviewViewport()
    offPreviewLinks()
    offImageReorder()
    offTrap()
    offLocaleGuard()
    offPasteDrop()
    clearActiveLeaveGuard(leaveGuard)
    state.lineNumbers?.destroy()
    state.lineNumbers = null
    closeActiveOverlays()
  }
}
