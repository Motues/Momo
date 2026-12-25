import './styles.css'
import { parseRoute } from './router'
import { renderOverview } from './pages/OverviewPage'
import { renderList } from './pages/ListPage'
import { renderMedia } from './pages/MediaPage'
import { renderEditor } from './pages/EditorPage'
import { renderConfig } from './pages/ConfigPage'
import { renderMemos } from './pages/MemosPage'
import { renderTrash } from './pages/TrashPage'
import { loadMemoStatus } from './memo-status'
import { onLocaleChange, t } from './i18n'
import { confirmActiveLeave } from './leave-guard'

interface AppElement extends HTMLElement {
  __cleanup?: () => void
}

const app = document.getElementById('app') as AppElement
let renderedHash = location.hash || '#/'
let navToken = 0

async function render() {
  const prev = app
  prev.__cleanup?.()
  prev.__cleanup = undefined
  app.innerHTML = ''
  // 顶栏的碎碎念入口依赖 config 里的 enable / provider，渲染页面之前先刷新一次
  await loadMemoStatus().catch(() => null)
  const route = parseRoute(location.hash)
  renderedHash = location.hash || '#/'
  if (route.name === 'edit') await renderEditor(app, route.path)
  else if (route.name === 'list') await renderList(app)
  else if (route.name === 'media') await renderMedia(app)
  else if (route.name === 'memos') await renderMemos(app)
  else if (route.name === 'trash') await renderTrash(app)
  else if (route.name === 'config') await renderConfig(app)
  else await renderOverview(app)
}

async function handleHashChange() {
  const target = location.hash || '#/'
  if (target === renderedHash) {
    await render()
    return
  }
  const token = ++navToken
  const allowed = await confirmActiveLeave()
  if (!allowed) {
    // 取消离开：把地址栏恢复到当前页面，不重新渲染（不丢状态）
    history.replaceState(null, '', renderedHash || '#/')
    return
  }
  if (token !== navToken) return
  await render()
}

window.addEventListener('hashchange', () => {
  handleHashChange().catch((e) => {
    app.textContent = t('common.app.initFailed', { error: String(e) })
  })
})
window.addEventListener('cms:hash-synced', () => {
  renderedHash = location.hash || '#/'
})
onLocaleChange(() => {
  render().catch((e) => {
    app.textContent = t('common.app.initFailed', { error: String(e) })
  })
})

render().catch((e) => {
  app.textContent = t('common.app.initFailed', { error: String(e) })
})
