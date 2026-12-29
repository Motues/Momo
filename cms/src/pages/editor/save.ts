import { api, ApiError } from '../../api'
import type {
  ArticleDetail,
  FileVersion,
  SaveConflict,
} from '../../types'
import { navigate } from '../../router'
import { encodePath } from '../../dom'
import { toast } from '../../ui'
import { t } from '../../i18n'
import { infoControls, makeSnapshot, type EditorState } from './state'
import { INPUT_FIELD_MAP, firstEditorError, renderEditorValidation } from './validate'
import { syncHeader } from './form'
import { clearEmergencyDraft } from './draft'
import { applyDiskFile, openConflictDialog } from './conflict'
import { openInfo } from './info'

export function focusEditorField(field: string) {
  if (field === 'category') {
    infoControls.category?.input.focus()
    return
  }
  const inputId = Object.entries(INPUT_FIELD_MAP).find(([, value]) => value === field)?.[0]
  if (!inputId) return
  const node = document.getElementById(inputId) as HTMLElement | null
  node?.focus()
  if (node instanceof HTMLInputElement) node.select?.()
}

// 文件夹因 slugId 改名挪走后，地址栏与 main.ts 的当前路由记录一起对齐（不重建编辑器）
export function syncUrlAfterMove(newPath: string) {
  history.replaceState(null, '', `#/edit/${encodePath(newPath)}`)
  window.dispatchEvent(new Event('cms:hash-synced'))
}

export async function resolveSaveConflict(
  state: EditorState,
  conflict: SaveConflict,
  opts: { auto?: boolean; navigate?: boolean },
): Promise<boolean> {
  state.conflictBlocked = true
  const choice = await openConflictDialog(conflict)
  if (choice === 'local') {
    state.conflictBlocked = false
    return doSave(state, {
      auto: opts.auto,
      navigate: opts.navigate,
      baseVersion: conflict.current?.version ?? null,
    })
  }
  if (choice === 'disk' && conflict.current) {
    applyDiskFile(state, conflict.current.data, conflict.current.content, conflict.current.version)
    toast(t('conflict.loadedDisk'))
    return true
  }
  return false
}

// 窗口聚焦时检查外部修改：没改动就直接同步磁盘内容，有改动就弹冲突选择
export async function checkExternalChange(state: EditorState) {
  if (state.saving || state.conflictBlocked || document.querySelector('.conflict-overlay')) return
  const pathAtStart = state.path
  const lang = state.lang
  let detail: ArticleDetail
  try {
    detail = await api.get(pathAtStart)
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) {
      if (!state.dirty || state.seenExternalHash === 'missing') return
      state.seenExternalHash = 'missing'
      const choice = await openConflictDialog({
        conflict: true,
        error: '',
        path: pathAtStart,
        lang,
        current: null,
      })
      if (choice === 'local') {
        state.conflictBlocked = false
        await doSave(state, { auto: false, baseVersion: null })
      } else if (choice === 'cancel') {
        state.conflictBlocked = true
      }
    }
    return
  }
  if (state.path !== pathAtStart || state.lang !== lang || state.saving) return
  const file = detail.files[lang]
  const diskVersion = file?.version ?? null
  const localVersion = state.versions[lang] ?? null
  if ((diskVersion?.hash ?? null) === (localVersion?.hash ?? null)) return
  if (!state.dirty) {
    if (file) {
      applyDiskFile(state, file.data, file.content, diskVersion, detail)
      toast(t('conflict.loadedDisk'))
    }
    return
  }
  const seenKey = diskVersion?.hash ?? 'missing'
  if (state.seenExternalHash === seenKey) return
  state.seenExternalHash = seenKey
  toast(t('conflict.externalChanged'), 'error')
  const choice = await openConflictDialog({
    conflict: true,
    error: '',
    path: pathAtStart,
    lang,
    current: file ? { content: file.content, data: file.data, version: diskVersion as FileVersion } : null,
  })
  if (choice === 'local') {
    state.conflictBlocked = false
    await doSave(state, { auto: false, baseVersion: diskVersion })
  } else if (choice === 'disk' && file) {
    applyDiskFile(state, file.data, file.content, diskVersion, detail)
    toast(t('conflict.loadedDisk'))
  } else {
    state.conflictBlocked = true
  }
}

// 自动保存：只在「有改动」且「没有保存在进行」时写盘
export async function autoSave(state: EditorState) {
  if (!state.dirty || state.saving || state.conflictBlocked) return
  await doSave(state, { auto: true })
}

// 自动保存的提示：顶栏显示最近一次保存时间，不弹 toast
export function showAutosaveHint() {
  const hint = document.querySelector('#autosave-hint') as HTMLElement | null
  if (!hint) return
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  hint.textContent = t('editor.autosaved', { time: `${pad(now.getHours())}:${pad(now.getMinutes())}` })
  hint.hidden = false
}

export async function doSave(
  state: EditorState,
  opts: { auto?: boolean; navigate?: boolean; baseVersion?: FileVersion | null } = {},
): Promise<boolean> {
  if (state.saving) return false
  // 私密文章必须有密码：没有 password 时构建期不会加密，私密开关会静默失效
  if (state.privateOn && !String(state.data.password || '').trim()) {
    if (!opts.auto) {
      toast(t('editor.privateNeedsPassword'), 'error')
      openInfo(state)
      ;(document.querySelector('#f-password') as HTMLInputElement | null)?.focus()
    }
    return false
  }
  // 每次保存都让服务端重新校验字段（例如封面文件可能已在外部补齐）
  state.serverErrors = {}
  renderEditorValidation(state)
  const invalid = firstEditorError(state)
  if (invalid) {
    if (!opts.auto) {
      toast(invalid.message, 'error')
      openInfo(state)
      focusEditorField(invalid.field)
    }
    return false
  }
  state.saving = true
  const btn = document.querySelector('#btn-save') as HTMLButtonElement | null
  if (btn) btn.disabled = true
  // 先固化本次要写盘的内容：快照按已发出的那一份算，请求期间的新输入才不会被误标成已保存
  const payload = { data: { ...state.data }, body: state.body }
  const sent = JSON.stringify(payload)
  const before = state.path
  const baseVersion =
    opts.baseVersion !== undefined ? opts.baseVersion : state.versions[state.lang] ?? null
  try {
    const res = await api.save(before, state.lang, { ...payload, baseVersion })
    const savedData = { ...state.data }
    state.path = res.path
    state.versions[state.lang] = res.version ?? null
    // 更新本语言版本的本地副本：切走再切回来才会读到刚保存的内容
    state.detail.files[state.lang] = {
      content: payload.body,
      data: savedData,
      version: res.version ?? undefined,
    }
    state.snapshot = sent
    state.dirty = makeSnapshot(state) !== state.snapshot
    state.conflictBlocked = false
    state.seenExternalHash = null
    state.serverErrors = {}
    clearEmergencyDraft(before, state.lang)
    if (res.path !== before) clearEmergencyDraft(res.path, state.lang)
    const badge = document.querySelector('#dirty-badge') as HTMLElement | null
    if (badge) badge.hidden = !state.dirty
    // slugId 改名会把文件夹挪走：顶栏的路径跟着更新
    if (res.path !== before) syncHeader(state)
    if (opts.auto) {
      // 自动保存不重建界面（navigate 会重建编辑器、丢掉光标与撤销栈），仅在真的移动过文件夹时静默对齐地址栏
      if (res.path !== before) syncUrlAfterMove(res.path)
      showAutosaveHint()
      return true
    }
    toast(t('editor.saved'))
    if (opts.navigate !== false) {
      const current = decodeURIComponent(location.hash.replace(/^#\/edit\//, ''))
      if (res.path !== current) {
        navigate(`#/edit/${encodePath(res.path)}`)
      }
    } else if (res.path !== before) {
      syncUrlAfterMove(res.path)
    }
    return true
  } catch (e) {
    if (e instanceof ApiError && e.status === 409 && (e.data as { conflict?: boolean }).conflict) {
      state.saving = false
      if (btn) btn.disabled = false
      return resolveSaveConflict(state, e.data as unknown as SaveConflict, opts)
    }
    if (e instanceof ApiError && e.status === 422 && typeof e.data.field === 'string') {
      state.serverErrors[e.data.field] = (e.data as { error?: string }).error || (e as Error).message
      renderEditorValidation(state)
      if (!opts.auto) {
        openInfo(state)
        focusEditorField(e.data.field)
      }
    }
    toast((e as Error).message, 'error')
    return false
  } finally {
    state.saving = false
    if (btn) btn.disabled = false
  }
}
