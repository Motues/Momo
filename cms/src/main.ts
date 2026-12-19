import './styles.css'
import { parseRoute } from './router'
import { renderOverview } from './pages/OverviewPage'
import { renderList } from './pages/ListPage'
import { renderMedia } from './pages/MediaPage'
import { renderEditor } from './pages/EditorPage'
import { renderConfig } from './pages/ConfigPage'
import { renderMemos } from './pages/MemosPage'
import { loadMemoStatus } from './memo-status'
import { onLocaleChange, t } from './i18n'

interface AppElement extends HTMLElement {
  __cleanup?: () => void
}

const app = document.getElementById('app') as AppElement

async function render() {
  const prev = app
  prev.__cleanup?.()
  prev.__cleanup = undefined
  app.innerHTML = ''
  // 顶栏的碎碎念入口依赖 config 里的 enable / provider，渲染页面之前先刷新一次
  await loadMemoStatus().catch(() => null)
  const route = parseRoute(location.hash)
  if (route.name === 'edit') await renderEditor(app, route.path)
  else if (route.name === 'list') await renderList(app)
  else if (route.name === 'media') await renderMedia(app)
  else if (route.name === 'memos') await renderMemos(app)
  else if (route.name === 'config') await renderConfig(app)
  else await renderOverview(app)
}

window.addEventListener('hashchange', render)
onLocaleChange(() => {
  render().catch((e) => {
    app.textContent = t('common.app.initFailed', { error: String(e) })
  })
})

render().catch((e) => {
  app.textContent = t('common.app.initFailed', { error: String(e) })
})
