import { api } from '../../api'
import { navigate } from '../../router'
import { encodePath } from '../../dom'
import { toast } from '../../ui'
import { t } from '../../i18n'
import { openHistoryDialog } from '../../history-dialog'
import type { FrontmatterData, HistorySnapshot } from '../../types'
import { makeSnapshot, normalizeBody, type EditorState } from './state'
import { bindTabs, markDirty, syncForm } from './form'
import { schedulePreview } from './preview'
import { clearEmergencyDraft } from './draft'

export function openEditorHistory(state: EditorState) {
  openHistoryDialog({
    root: document.body,
    kind: 'article',
    path: state.path,
    lang: state.lang,
    title: t('editor.historyTitle', { path: state.path, lang: state.lang }),
    onRestore: (snapshot: HistorySnapshot) => {
      const data = (snapshot.data || {}) as FrontmatterData
      state.data = { ...data }
      state.body = normalizeBody(snapshot.body ?? snapshot.content ?? '')
      state.privateOn = !!state.data.password
      state.serverErrors = {}
      syncForm(state)
      markDirty(state)
      bindTabs(state)
      schedulePreview(state, true)
    },
  })
}

export async function doDelete(state: EditorState) {
  if (!window.confirm(t('editor.deleteConfirm', { title: state.data.title || state.path }))) {
    return
  }
  try {
    await api.remove(state.path)
    clearEmergencyDraft(state.path, state.lang)
    state.dirty = false
    state.snapshot = makeSnapshot(state)
    toast(t('editor.deleted'))
    navigate('#/list')
  } catch (e) {
    toast((e as Error).message, 'error')
  }
}

// 打开博客中当前文章（新标签页）；博客地址可用 localStorage 键 cms-blog-base 覆盖
export function blogOrigin(): string {
  try {
    return localStorage.getItem('cms-blog-base') || 'http://localhost:4321'
  } catch {
    return 'http://localhost:4321'
  }
}

// 博客 dev 没起来时点「在博客中打开」只会得到空白页，所以先探一下：跨源读不到响应，
// no-cors 下请求能完成就说明服务在跑。探 `/@vite/client`（Vite 自己的模块，不经过 Astro
// 路由，不会触发 catch-all 路由的警告与内容集合渲染；换成别的服务器也只是 404，同样算通）。
export async function blogReachable(origin: string): Promise<boolean> {
  try {
    await fetch(`${origin}/@vite/client`, {
      mode: 'no-cors',
      cache: 'no-store',
      signal: AbortSignal.timeout(1200),
    })
    return true
  } catch {
    return false
  }
}

export async function openInBlog(state: EditorState) {
  const origin = blogOrigin()
  if (!(await blogReachable(origin))) {
    toast(t('editor.blogNotReady'), 'error')
    return
  }
  window.open(`${origin}/blog/${encodePath(state.path)}`, '_blank', 'noopener')
}

// 用系统默认的文件管理器打开当前文章所在文件夹（服务端调用 explorer / open / xdg-open）
export async function openFolder(state: EditorState) {
  try {
    const res = await api.reveal(state.path)
    toast(t('editor.folderOpened', { dir: res.dir }))
  } catch (e) {
    toast((e as Error).message, 'error')
  }
}
