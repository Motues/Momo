// 冒烟测试：在 jsdom 中真实点击「新建文章」→ 创建 → 编辑 → 实时预览 → 保存 → 删除
// 覆盖：新建弹窗标题 / 自定义分类、空路径自动生成 yyyy/yyyy-mm-dd、el() 只读属性（input.list）、
//       文章信息弹窗的私密开关与分类下拉、列表批量模式的开关、媒体库图床弹窗 / 外链 Markdown / 图床设置 / 大图详情（不执行上传与删除）、
//       配置页的统计开关与自定义脚本、碎碎念列表 / 新建 / 编辑 / 删除（含日期与实时预览）
import { JSDOM } from 'jsdom'

// 默认打 5188；临时起了别的端口时用 CMS_SMOKE_URL 覆盖（如 CMS_SMOKE_URL=http://localhost:5189/）
const BASE = process.env.CMS_SMOKE_URL || 'http://localhost:5188/'

const dom = new JSDOM('<!doctype html><html><body><div id="app"></div></body></html>', {
  url: BASE,
  pretendToBeVisual: true,
})

const { window } = dom
const setGlobal = (name, value) => {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
}
setGlobal('window', window)
setGlobal('document', window.document)
setGlobal('location', window.location)
setGlobal('navigator', window.navigator)
setGlobal('HTMLElement', window.HTMLElement)
setGlobal('HTMLInputElement', window.HTMLInputElement)
setGlobal('HTMLIFrameElement', window.HTMLIFrameElement)
setGlobal('Node', window.Node)
setGlobal('Event', window.Event)
setGlobal('HashChangeEvent', window.HashChangeEvent)
setGlobal('KeyboardEvent', window.KeyboardEvent)
// 页面模块直接读全局 localStorage / sessionStorage（浏览器里就是 window 上这两个）
setGlobal('localStorage', window.localStorage)
setGlobal('sessionStorage', window.sessionStorage)
setGlobal('confirm', () => true)
setGlobal('requestAnimationFrame', (cb) => setTimeout(cb, 0))
window.confirm = () => true
window.requestAnimationFrame = (cb) => setTimeout(cb, 0)

// 默认界面语言跟随浏览器；冒烟用例的断言用中文文案，固定成 zh-cn
window.localStorage.setItem('cms-locale', 'zh-cn')

// 浏览器里相对 URL 由页面 origin 解析；node fetch 需要绝对 URL，这里模拟浏览器行为
const realFetch = globalThis.fetch
setGlobal('fetch', (input, init) => {
  const url = typeof input === 'string' ? new URL(input, window.location.origin).href : input
  return realFetch(url, init)
})

// 在 window 上跑模块（模块内部使用全局 document/window/location）
const { renderList } = await import('./src/pages/ListPage.ts')
const { renderEditor } = await import('./src/pages/EditorPage.ts')

const app = document.getElementById('app')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
// 模拟 main.ts 的路由渲染：每次先清空 app 再渲染
const render = (fn, ...args) => {
  app.innerHTML = ''
  return fn(app, ...args)
}

async function waitFor(fn, timeout = 8000, interval = 100) {
  const start = Date.now()
  let result
  while (Date.now() - start < timeout) {
    result = await fn()
    if (result) return result
    await sleep(interval)
  }
  return false
}

// 轮询直到文章被删除（GET 返回 404）
async function waitDeleted(path, timeout = 10000) {
  return waitFor(async () => {
    const res = await realFetch(new URL('/api/articles/' + encodeURI(path), BASE).href)
    return res.status === 404
  }, timeout, 200)
}

// ---------- 1. 列表页渲染 ----------
await render(renderList)
let btnNew = document.getElementById('btn-new')
if (!btnNew) throw new Error('FAIL: 列表页未渲染出「新建文章」按钮')
console.log('PASS: 列表页渲染，新建按钮存在')

// ---------- 1.1 概览页渲染 ----------
const { renderOverview } = await import('./src/pages/OverviewPage.ts')
await render(renderOverview)
const statCards = await waitFor(() => app.querySelectorAll('.stat-card').length >= 4, 8000)
if (!statCards) throw new Error('FAIL: 概览页未渲染统计卡片')
const statText = app.querySelector('.stat-grid').textContent
if (!statText.includes('文章总数') || !statText.includes('正文总字数')) {
  throw new Error('FAIL: 概览页统计卡片内容缺失: ' + statText)
}
const heatmapPanel = app.querySelector('.heatmap-panel')
if (!heatmapPanel) throw new Error('FAIL: 概览页缺少写作热力图面板')
if (heatmapPanel.querySelector('.panel-title')?.textContent !== '写作热力图') {
  throw new Error('FAIL: 写作热力图标题错误')
}
const heatmapCells = heatmapPanel.querySelectorAll('.heatmap-grid .heatmap-cell')
if (heatmapCells.length !== 364) throw new Error('FAIL: 写作热力图应为 52 周 × 7 天共 364 格，实际 ' + heatmapCells.length)
for (const cell of heatmapCells) {
  if (!cell.dataset.date || !cell.dataset.level || !cell.getAttribute('title') || !cell.getAttribute('aria-label')) {
    throw new Error('FAIL: 热力图格子缺少 data-date / data-level / title / aria-label')
  }
}
const nonEmptyHeatmapCell = [...heatmapCells].find((cell) => Number(cell.dataset.level) > 0)
if (!nonEmptyHeatmapCell) throw new Error('FAIL: 热力图没有渲染任何有文章的日期')
if (!nonEmptyHeatmapCell.getAttribute('title').includes('篇文章') || !nonEmptyHeatmapCell.getAttribute('title').includes('字')) {
  throw new Error('FAIL: 热力图悬停文案缺少文章数或字数')
}
const heatmapLegendCells = heatmapPanel.querySelectorAll('.heatmap-legend .heatmap-cell')
if (heatmapLegendCells.length !== 5) throw new Error('FAIL: 热力图图例应有 5 档色块')
if (!heatmapPanel.querySelector('.heatmap-legend')?.textContent.includes('少') || !heatmapPanel.querySelector('.heatmap-legend')?.textContent.includes('多')) {
  throw new Error('FAIL: 热力图图例缺少少 / 多文案')
}
if (!app.querySelector('.stat-grid + .heatmap-panel + .overview-cols') || !app.querySelector('.overview-cols + .panel .recent-list')) {
  throw new Error('FAIL: 热力图或最近文章面板位置错误')
}
if (!app.querySelectorAll('.heatmap-panel .heatmap-weekday').length) {
  throw new Error('FAIL: 热力图缺少星期标签')
}
console.log('PASS: 概览页渲染，统计卡片数量=' + app.querySelectorAll('.stat-card').length)
console.log('PASS: 概览页写作热力图与最近文章面板正常')

// ---------- 1.2 列表页表格 / 卡片视图切换 ----------
await render(renderList)
const viewTable = document.getElementById('view-table')
if (!viewTable) throw new Error('FAIL: 未渲染「表格」视图切换按钮')
viewTable.click()
await sleep(200)
if (!app.querySelector('.article-table')) throw new Error('FAIL: 表格视图未渲染出表格')
console.log('PASS: 表格视图切换成功')
document.getElementById('view-card').click()
await sleep(200)
if (app.querySelector('.article-table')) throw new Error('FAIL: 切回卡片视图后表格未移除')
if (app.querySelector('#article-list').classList.contains('is-table')) throw new Error('FAIL: 卡片视图容器仍带表格样式')
console.log('PASS: 卡片视图切换成功')

// ---------- 1.3 主题按钮：按 跟随系统 → 浅色 → 深色 顺序循环，不弹菜单 ----------
const themeBtn = app.querySelector('.theme-btn')
if (!themeBtn) throw new Error('FAIL: 顶栏缺少主题按钮')
window.localStorage.setItem('cms-theme', 'auto')
for (const expected of ['light', 'dark', 'auto']) {
  themeBtn.click()
  const actual = window.localStorage.getItem('cms-theme')
  if (actual !== expected) throw new Error(`FAIL: 主题切换顺序错误（期望 ${expected}，实际 ${actual}）`)
  if (document.querySelector('.cms-popover')) throw new Error('FAIL: 点击主题按钮不应再弹出菜单')
}
window.localStorage.setItem('cms-theme', 'auto')
console.log('PASS: 主题按钮按顺序循环切换，无弹窗')

// ---------- 1.4 中英文切换：按钮切换语言并写入 localStorage，重绘后界面文案跟着变 ----------
const langBtn = app.querySelector('.lang-btn')
if (!langBtn) throw new Error('FAIL: 顶栏缺少语言切换按钮')
if (langBtn.textContent !== '中') throw new Error(`FAIL: 语言按钮应显示当前语言「中」，实际「${langBtn.textContent}」`)
if (app.querySelector('.cms-header-right')?.lastElementChild !== langBtn) {
  throw new Error('FAIL: 语言切换按钮应位于顶栏最右侧')
}
const headerTheme = app.querySelector('.theme-btn')
const headerTrash = app.querySelector('.header-trash')
if (!headerTrash || headerTrash.getAttribute('href') !== '#/trash') {
  throw new Error('FAIL: 顶栏缺少回收站图标入口')
}
if (app.querySelector('.cms-nav a[href="#/trash"]')) {
  throw new Error('FAIL: 回收站不应再占用导航文字入口')
}
if (headerTheme?.previousElementSibling !== headerTrash || headerTheme?.nextElementSibling !== langBtn) {
  throw new Error('FAIL: 顶栏图标顺序应为 回收站 → 主题 → 语言')
}
if (app.querySelector('.cms-header-right .theme-btn + .header-sep')) {
  throw new Error('FAIL: 主题与语言按钮之间不应有分隔线')
}
langBtn.click()
if (window.localStorage.getItem('cms-locale') !== 'en') {
  throw new Error('FAIL: 点击语言按钮后未切换到英文')
}
if (langBtn.textContent !== 'EN') throw new Error(`FAIL: 切换后语言按钮应显示当前语言「EN」，实际「${langBtn.textContent}」`)
await render(renderList)
if (!app.textContent.includes('Posts')) throw new Error('FAIL: 英文界面未渲染 Posts 导航')
if (app.textContent.includes('文章列表')) throw new Error('FAIL: 英文界面仍显示中文导航')
app.querySelector('.lang-btn').click()
if (window.localStorage.getItem('cms-locale') !== 'zh-cn') {
  throw new Error('FAIL: 再次点击语言按钮后未切回中文')
}
await render(renderList)
if (!app.textContent.includes('文章列表')) throw new Error('FAIL: 切回中文后导航未恢复')
if (app.querySelector('.lang-btn')?.textContent !== '中') {
  throw new Error('FAIL: 切回中文后语言按钮未显示当前语言「中」')
}
const firstLangBadge = await waitFor(() => app.querySelector('.badge-lang'), 8000)
if (!firstLangBadge) throw new Error('FAIL: 列表页缺少语言徽章')
if (!/^(zh-cn|en)$/.test(firstLangBadge.textContent)) {
  throw new Error('FAIL: 语言徽章应只显示语言，不再附带逐语言状态: ' + firstLangBadge.textContent)
}
if (document.getElementById('list-lang-scope')) {
  throw new Error('FAIL: 列表筛选不应再出现操作语言范围选择器')
}
btnNew = document.getElementById('btn-new')
console.log('PASS: 中英文切换生效并持久化')

// ---------- 2. 点击「新建文章」打开弹窗 ----------
btnNew.click()
await sleep(300)
const titleField = document.getElementById('new-title')
const pathField = document.getElementById('new-path')
const modalSubmit = document.getElementById('modal-submit')
const combo = app.querySelector('.modal .cms-combo')
const comboInput = combo?.querySelector('.cms-combo-input')
if (!titleField || !pathField || !modalSubmit || !comboInput) {
  throw new Error('FAIL: 新建弹窗字段缺失（标题 / 路径 / 可输入分类下拉）')
}
console.log('PASS: 点击新建文章，弹窗打开且标题 / 路径 / 分类下拉齐全')

// ---------- 2.1 分类：输入自定义分类 → 出现「使用「xxx」」→ 点击采用 ----------
comboInput.value = '冒烟分类'
comboInput.dispatchEvent(new window.Event('input', { bubbles: true }))
await sleep(60)
const createRow = document.querySelector('.cms-select-panel .cms-select-option.is-create')
if (!createRow || !createRow.textContent.includes('冒烟分类')) {
  throw new Error('FAIL: 输入自定义分类后未出现「使用当前输入」选项')
}
createRow.click()
await sleep(30)
if (comboInput.value !== '冒烟分类') throw new Error('FAIL: 采用自定义分类后未回填输入框')
if (document.querySelector('.cms-select-panel')) throw new Error('FAIL: 采用分类后下拉面板未收起')
console.log('PASS: 分类下拉支持自定义分类')

// ---------- 3. 填写标题 / 路径并创建 ----------
titleField.value = '冒烟测试文章'
pathField.value = 'smoke-test-post'
modalSubmit.click()

// 等待跳转（api.create 完成）
const navigated = await waitFor(() => location.hash.startsWith('#/edit/'), 10000)
if (!navigated) throw new Error('FAIL: 创建后未跳转到编辑页 (hash=' + location.hash + ')')
console.log('PASS: 创建成功并跳转编辑页 →', location.hash)

// ---------- 4. 编辑器渲染 + 预览 ----------
const path = decodeURIComponent(location.hash.replace(/^#\/edit\//, ''))
await render(renderEditor, path)
await sleep(500)
const titleInput = document.getElementById('f-title')
const mdEditor = document.getElementById('md-editor')
const frame = document.getElementById('preview-frame')
if (!titleInput || !mdEditor || !frame) throw new Error('FAIL: 编辑器页面元素缺失')
if (titleInput.value !== '冒烟测试文章') {
  throw new Error('FAIL: 新建弹窗的标题未写入 frontmatter，实际为 ' + titleInput.value)
}
const catField = document.getElementById('f-category')
if (!catField || catField.value !== '冒烟分类') {
  throw new Error('FAIL: 新建弹窗的分类未写入 frontmatter，实际为 ' + (catField && catField.value))
}
if (!document.querySelector('#md-editor')?.closest('.ln-editor')?.querySelector('.ln-gutter .ln-number')) {
  throw new Error('FAIL: 编辑区缺少行号栏')
}
console.log('PASS: 编辑器渲染（表单 + textarea + 预览 iframe），标题 / 分类已写入')

// ---------- 4.0 编辑区字号：步进 / 直接输入 / 重置 / 记忆 ----------
const fontSizeInput = document.getElementById('font-size-input')
const fontDecrease = document.getElementById('font-size-decrease')
const fontIncrease = document.getElementById('font-size-increase')
const fontReset = document.getElementById('font-size-reset')
if (!fontSizeInput || !fontDecrease || !fontIncrease || !fontReset) {
  throw new Error('FAIL: 编辑区底栏缺少字号控件')
}
if (fontSizeInput.value !== '13.5' || mdEditor.style.fontSize !== '13.5px') {
  throw new Error('FAIL: 编辑区默认字号应为 13.5px，实际 ' + fontSizeInput.value + ' / ' + mdEditor.style.fontSize)
}
fontIncrease.click()
if (fontSizeInput.value !== '14' || mdEditor.style.fontSize !== '14px') {
  throw new Error('FAIL: 增大字号未生效')
}
if (window.localStorage.getItem('cms-editor-font-size') !== '14') {
  throw new Error('FAIL: 字号选择未写入 localStorage')
}
fontDecrease.click()
if (fontSizeInput.value !== '13.5' || mdEditor.style.fontSize !== '13.5px') {
  throw new Error('FAIL: 减小字号未生效')
}
fontSizeInput.value = '18'
fontSizeInput.dispatchEvent(new window.Event('change', { bubbles: true }))
if (fontSizeInput.value !== '18' || mdEditor.style.fontSize !== '18px') {
  throw new Error('FAIL: 直接输入字号未生效')
}
fontSizeInput.value = '999'
fontSizeInput.dispatchEvent(new window.Event('change', { bubbles: true }))
if (fontSizeInput.value !== '24' || mdEditor.style.fontSize !== '24px' || !fontIncrease.disabled) {
  throw new Error('FAIL: 超界字号未夹到上限并禁用增大按钮')
}
fontReset.click()
if (
  fontSizeInput.value !== '13.5' ||
  mdEditor.style.fontSize !== '13.5px' ||
  window.localStorage.getItem('cms-editor-font-size') !== '13.5'
) {
  throw new Error('FAIL: 重置字号未恢复默认值')
}
console.log('PASS: 编辑区底栏可增减 / 输入 / 重置字号并持久化')

// ---------- 4.1 文章信息弹窗：分类是自研下拉；私密开关控制密码框 ----------
document.getElementById('btn-info').click()
await sleep(150)
const infoModal = document.getElementById('info-modal')
const pwdField = document.getElementById('f-password')
const privateBox = document.getElementById('f-private')
const catCombo = infoModal?.querySelector('.info-field .cms-combo')
if (!infoModal || infoModal.hidden || !pwdField || !privateBox || !catCombo) {
  throw new Error('FAIL: 文章信息弹窗缺少分类下拉 / 私密开关 / 密码框')
}
if (!pwdField.disabled) throw new Error('FAIL: 未勾选私密文章时密码框应禁用')
privateBox.click() // 开启私密：创建 password 字段、密码框可输入
if (pwdField.disabled) throw new Error('FAIL: 勾选私密文章后密码框应可输入')
pwdField.value = '冒烟密码'
pwdField.dispatchEvent(new window.Event('input', { bubbles: true }))
privateBox.click() // 取消私密：清空密码并重新禁用
if (!pwdField.disabled || pwdField.value !== '') {
  throw new Error('FAIL: 取消私密文章后密码框应清空并禁用')
}

// 发布日期同样换成了自研日历（原生 date 输入已替换）
const pubdateField = document.getElementById('f-pubdate')
const pubdateBox = pubdateField?.closest('.cms-date')
if (!pubdateField || !pubdateBox || !/^\d{4}-\d{2}-\d{2}$/.test(pubdateField.value)) {
  throw new Error('FAIL: 文章信息弹窗的发布日期不是 YYYY-MM-DD 的日历控件: ' + pubdateField?.value)
}
pubdateBox.querySelector('.cms-date-toggle').click()
const infoPanel = await waitFor(() => document.querySelector('.cms-date-panel:not([hidden])'), 3000)
if (!infoPanel) throw new Error('FAIL: 文章信息弹窗里日历面板未展开')
const infoDay = [...infoPanel.querySelectorAll('.cms-date-day')].find(
  (cell) => cell.dataset.date && cell.dataset.date !== pubdateField.value,
)
if (!infoDay) throw new Error('FAIL: 文章信息弹窗的日历没有可点选的日期')
infoDay.click()
if (pubdateField.value !== infoDay.dataset.date) {
  throw new Error(`FAIL: 文章信息弹窗里点选日期未写回（${pubdateField.value} ≠ ${infoDay.dataset.date}）`)
}
if (document.querySelector('.cms-date-panel')) throw new Error('FAIL: 选完日期后日历面板未收起')

// 时分秒改为三个选择控件：展开日历面板，依次选时 / 分 / 秒，再清除回仅日期
pubdateBox.querySelector('.cms-date-toggle').click()
const timePanel = await waitFor(() => document.querySelector('.cms-date-panel:not([hidden])'), 3000)
const timeSelects = [...(timePanel?.querySelectorAll('.cms-date-time-select') || [])]
if (!timePanel || timeSelects.length !== 3) {
  throw new Error('FAIL: 日期面板缺少时 / 分 / 秒三个选择控件')
}
if (timeSelects.some((btn) => btn.querySelector('.cms-date-time-value')?.textContent !== '--')) {
  throw new Error('FAIL: 仅填写日期时，时分秒应显示为 --')
}
if (timePanel.querySelector('.cms-date-time-input')) {
  throw new Error('FAIL: 时分秒不应再使用文本框输入')
}
const pickTimePart = async (index, value) => {
  timeSelects[index].click()
  const grid = await waitFor(() => timePanel.querySelector('.cms-date-time-grid:not([hidden])'), 3000)
  if (!grid) throw new Error('FAIL: 时分秒选择列表未展开')
  const option = [...grid.querySelectorAll('.cms-date-time-option')].find((node) => node.textContent === value)
  if (!option) throw new Error('FAIL: 时分秒选择列表缺少选项 ' + value)
  option.click()
  await sleep(20)
}
await pickTimePart(0, '09')
if (!timePanel.isConnected) throw new Error('FAIL: 选择时间时不应收起日历面板')
if (!pubdateField.value.endsWith(' 09:00:00')) {
  throw new Error('FAIL: 选择小时未写回完整日期时间: ' + pubdateField.value)
}
await pickTimePart(1, '30')
if (!pubdateField.value.endsWith(' 09:30:00')) {
  throw new Error('FAIL: 选择分钟未写回完整日期时间: ' + pubdateField.value)
}
await pickTimePart(2, '15')
if (!pubdateField.value.endsWith(' 09:30:15')) {
  throw new Error('FAIL: 选择秒未写回完整日期时间: ' + pubdateField.value)
}
const clearTime = timePanel.querySelector('.cms-date-time-clear')
if (!clearTime || clearTime.hidden) throw new Error('FAIL: 设置时间后应出现清除时间按钮')
clearTime.click()
if (pubdateField.value !== infoDay.dataset.date || !clearTime.hidden) {
  throw new Error('FAIL: 清除时间后应回到仅日期: ' + pubdateField.value)
}
pubdateBox.querySelector('.cms-date-toggle').click()
if (document.querySelector('.cms-date-panel')) throw new Error('FAIL: 关闭日历面板失败')

// 点选日期要真的驱动编辑器 state（input 事件 → state.data.pubDate → 脏标记）
const dirtyAfterDate = document.getElementById('dirty-badge')
if (!dirtyAfterDate || dirtyAfterDate.hidden) {
  throw new Error('FAIL: 点选发布日期后编辑器未标记为已修改')
}

document.getElementById('info-done').click()
await sleep(80)
console.log('PASS: 文章信息弹窗：分类为自研下拉，私密开关联动密码框，发布日期为自研日历')

// 等待首次预览渲染
const previewOk = await waitFor(() => frame.srcdoc && frame.srcdoc.length > 200, 15000)
if (!previewOk) throw new Error('FAIL: 预览未渲染')
console.log('PASS: 实时预览已渲染, srcdoc len=' + frame.srcdoc.length)

// 预览的增量更新走 postMessage（父窗口 → iframe）：jsdom 里把发进去的消息记下来，
// 这样「文档没重建、只打了补丁」这条路径也能被断言到
const frameMessages = []
frame.contentWindow?.addEventListener('message', (e) => frameMessages.push(e.data))
const previewHtml = () =>
  frame.srcdoc +
  frameMessages
    .filter((m) => m && m.type === 'cms-render' && typeof m.html === 'string')
    .map((m) => m.html)
    .join('')

// ---------- 5. 修改正文 → 防抖预览 ----------
mdEditor.value = '# 冒烟测试\n\n::note[hello]\n\n$E=mc^2$'
mdEditor.dispatchEvent(new window.Event('input', { bubbles: true }))
const preview2 = await waitFor(() => previewHtml().includes('admonition-title'), 15000)
if (!preview2) throw new Error('FAIL: 编辑后预览未更新（含 note 组件）')
const lineCount = mdEditor.value.split('\n').length
const lineNumbers = await waitFor(() => {
  const numbers = [...document.querySelectorAll('.ln-number')].map((node) => node.textContent)
  return numbers.length === lineCount && numbers[0] === '1' ? numbers : null
}, 3000)
if (!lineNumbers) throw new Error('FAIL: 行号数量未跟随正文更新')
console.log('PASS: 编辑正文后实时预览更新（Alert 组件渲染成功）')

// ---------- 5.1 预览模式切换：完整文章（标题 / 日期 / 封面等）+ 正文 ----------
const fullModeBtn = app.querySelector('.preview-mode-btn[data-mode="full"]')
const bodyModeBtn = app.querySelector('.preview-mode-btn[data-mode="body"]')
if (!fullModeBtn || !bodyModeBtn) throw new Error('FAIL: 预览栏缺少正文 / 完整文章切换按钮')
fullModeBtn.click()
const fullPreview = await waitFor(
  () => frame.srcdoc.includes('cms-article-title') && frame.srcdoc.includes('冒烟测试文章'),
  15000,
)
if (!fullPreview) throw new Error('FAIL: 完整文章预览未渲染标题')
if (!frame.srcdoc.includes('cms-article-date') || !frame.srcdoc.includes('cms-article-meta')) {
  throw new Error('FAIL: 完整文章预览缺少日期 / 元信息')
}
if (window.localStorage.getItem('cms-preview-mode') !== 'full') {
  throw new Error('FAIL: 预览模式选择未写入 localStorage')
}
bodyModeBtn.click()
const bodyPreview = await waitFor(
  () => !frame.srcdoc.includes('<h1 class="cms-article-title">') && !frame.srcdoc.includes('冒烟测试文章'),
  15000,
)
if (!bodyPreview) throw new Error('FAIL: 切回正文预览失败')
console.log('PASS: 预览支持正文 / 完整文章切换')

// ---------- 5.2 预览视口切换：桌面 / 手机 390px（只改显示宽度，不重发预览） ----------
await sleep(120)
const previewStage = document.getElementById('preview-stage')
const previewDevice = document.getElementById('preview-device')
const phoneViewBtn = app.querySelector('.preview-view-btn[data-view="phone"]')
const desktopViewBtn = app.querySelector('.preview-view-btn[data-view="desktop"]')
if (!previewStage || !previewDevice || !phoneViewBtn || !desktopViewBtn) {
  throw new Error('FAIL: 预览栏缺少桌面 / 手机视口切换')
}
const srcdocBeforeView = frame.srcdoc
phoneViewBtn.click()
await sleep(60)
if (!previewStage.classList.contains('is-phone')) throw new Error('FAIL: 手机视口未启用')
if (previewDevice.style.width !== '390px') {
  throw new Error('FAIL: 手机视口宽度应为 390px，实际 ' + JSON.stringify(previewDevice.style.width))
}
if (!previewDevice.style.transform.startsWith('scale(')) {
  throw new Error('FAIL: 手机视口未按窗格缩放')
}
if (window.localStorage.getItem('cms-preview-view') !== 'phone') {
  throw new Error('FAIL: 视口选择未写入 localStorage')
}
if (frame.srcdoc !== srcdocBeforeView) {
  throw new Error('FAIL: 切换预览视口不应重新生成预览文档')
}
desktopViewBtn.click()
await sleep(60)
if (previewStage.classList.contains('is-phone')) throw new Error('FAIL: 切回桌面视口失败')
if (previewDevice.style.transform || previewDevice.style.width) {
  throw new Error('FAIL: 切回桌面视口后仍残留手机视口尺寸')
}
if (window.localStorage.getItem('cms-preview-view') !== 'desktop') {
  throw new Error('FAIL: 桌面视口选择未写入 localStorage')
}
console.log('PASS: 预览支持桌面 / 手机 390px 视口切换')

// ---------- 6. 保存 ----------
const saveBtn = document.getElementById('btn-save')
saveBtn.click()
await sleep(1200)
const dirtyBadge = document.getElementById('dirty-badge')
console.log('PASS: 保存完成, dirty=' + (!dirtyBadge || dirtyBadge.hidden))

// ---------- 7. 清理测试文章 ----------
const delBtn = document.getElementById('btn-delete')
const smokePath = 'smoke-test-post'
delBtn.click()
const smokeDeleted = await waitDeleted(smokePath)
if (!smokeDeleted) throw new Error('FAIL: smoke-test-post 删除未完成')
console.log('PASS: 删除完成, hash=' + location.hash)

// ---------- 8. 空路径新建 → 自动生成 yyyy/yyyy-mm-dd ----------
// 今天已经有同路径的文章（很可能是用户自己的内容）时直接跳过：新建会被拒绝，也绝不能覆盖
const { autoPath: defaultArticlePath } = await import('./src/pages/new-article.ts')
const todayPath = defaultArticlePath()
const todayExists = await fetch('/api/articles/' + encodeURI(todayPath))
  .then((res) => res.ok)
  .catch(() => false)
if (todayExists) {
  console.log('SKIP: 日期路径 ' + todayPath + ' 已有文章，跳过空路径自动生成测试')
} else {
  await render(renderList)
  await sleep(300)
  document.getElementById('btn-new').click()
  await sleep(200)
  document.getElementById('new-title').value = '自动路径文章'
  document.getElementById('new-path').value = '' // 路径留空
  document.getElementById('modal-submit').click()
  const autoPath = await waitFor(() => {
    const m = location.hash.match(/^#\/edit\/(\d{4})\/(\d{4}-\d{2}-\d{2})$/)
    return m ? m[1] + '/' + m[2] : null
  }, 10000)
  if (!autoPath) throw new Error('FAIL: 空路径未自动生成日期路径 (hash=' + location.hash + ')')
  console.log('PASS: 空路径自动生成 → #/edit/' + autoPath)

  // 清理自动生成的文章
  const autoPathStr = decodeURIComponent(location.hash.replace(/^#\/edit\//, ''))
  await render(renderEditor, autoPathStr)
  await sleep(500)
  document.getElementById('btn-delete').click()
  const autoDeleted = await waitDeleted(autoPathStr)
  if (!autoDeleted) throw new Error('FAIL: 自动生成文章删除未完成: ' + autoPathStr)
  console.log('PASS: 自动生成文章已删除 (' + autoPathStr + ')')
}

// ---------- 9. 列表批量模式：默认隐藏，点按钮才出现多选框与操作条 ----------
await render(renderList)
const batchToggle = await waitFor(() => document.getElementById('batch-toggle'))
const batchBar = document.getElementById('batch-bar')
if (!batchToggle || !batchBar) throw new Error('FAIL: 批量操作按钮/操作条缺失')
if (batchBar.hidden !== true) throw new Error('FAIL: 批量操作条默认应隐藏')
if (app.querySelectorAll('.card-check').length) throw new Error('FAIL: 默认不应出现卡片多选框')
batchToggle.click()
await sleep(150)
if (batchBar.hidden !== false) throw new Error('FAIL: 开启批量模式后操作条应显示')
if (!app.querySelectorAll('.card-check').length) throw new Error('FAIL: 开启批量模式后卡片应出现多选框')
batchToggle.click()
await sleep(150)
if (batchBar.hidden !== true || app.querySelectorAll('.card-check').length) {
  throw new Error('FAIL: 退出批量模式后应恢复默认')
}
console.log('PASS: 批量模式默认关闭，开关切换正常')

// ---------- 10. 媒体库：列表渲染 + 图床弹窗 / 大图开关（不执行上传与删除） ----------
const { renderMedia } = await import('./src/pages/MediaPage.ts')
await render(renderMedia)
const mediaCards = await waitFor(() => app.querySelectorAll('.media-card').length, 15000)
if (!mediaCards) throw new Error('FAIL: 媒体库未渲染图片卡片')
if (app.querySelectorAll('.media-check').length) throw new Error('FAIL: 媒体库默认不应出现多选框')
if (app.querySelectorAll('.media-card .media-act').length) throw new Error('FAIL: 卡片上不应直接放操作按钮')
document.getElementById('media-upload').click()
const uploadDialog = await waitFor(() => app.querySelector('.media-upload-dialog'), 5000)
if (!uploadDialog || !app.querySelector('.media-dropzone')) throw new Error('FAIL: 图床上传弹窗未打开')
if (!app.querySelector('.media-quality-range')) throw new Error('FAIL: 上传弹窗缺少压缩质量滑块')
if (!app.querySelector('.media-estimate-summary')) throw new Error('FAIL: 上传弹窗缺少预估大小区域')
console.log('PASS: 图床上传弹窗打开，含拖拽区、目标选择与压缩质量')
const uploadTargets = [...uploadDialog.querySelectorAll('.media-tabs .media-tab')].map((b) => b.textContent)
if (!uploadTargets.includes('图床')) throw new Error('FAIL: 上传弹窗缺少「图床」目标')
document.getElementById('media-host').click()
const hostDialog = await waitFor(() => app.querySelector('.media-host-settings'), 5000)
if (!hostDialog) throw new Error('FAIL: 图床设置弹窗未打开')
if (!hostDialog.querySelector('.cms-select-trigger')) throw new Error('FAIL: 图床设置缺少类型下拉')
if (hostDialog.querySelectorAll('.modal-field').length < 3) throw new Error('FAIL: 图床设置字段过少')
hostDialog.querySelector('.modal-actions .btn').click()
await sleep(100)
if (app.querySelector('.media-host-settings')) throw new Error('FAIL: 图床设置弹窗未关闭')
console.log('PASS: 上传弹窗含图床目标，图床设置弹窗可开关')
const feedInputs = app.querySelectorAll('.media-external-row .input')
app.querySelector('.media-external summary').click()
feedInputs[0].value = 'https://example.com/a.png'
feedInputs[1].value = '回归测试'
app.querySelector('.media-external-row .btn').click()
await sleep(100)
const md = app.querySelector('.media-result-md')?.textContent || ''
if (md !== '![回归测试](https://example.com/a.png)') throw new Error('FAIL: 外链 Markdown 生成错误: ' + md)
console.log('PASS: 外链生成 Markdown 片段')
closeDialog()
await sleep(100)
if (app.querySelector('.media-upload-dialog')) throw new Error('FAIL: 上传弹窗未关闭')

document.getElementById('media-batch-toggle').click()
await sleep(100)
document.getElementById('media-batch-toggle').click()
await sleep(100)
app.querySelector('.media-card .media-thumb').click()
if (!(await waitFor(() => app.querySelector('.media-lightbox'), 5000))) throw new Error('FAIL: 大图详情未打开')
const detailActions = [...app.querySelectorAll('.media-detail-actions .btn')].map((b) => b.textContent)
for (const label of ['复制 Markdown', '复制 alt', '替换图片', '移动到…', '重命名', '删除']) {
  if (!detailActions.includes(label)) throw new Error('FAIL: 详情缺少操作「' + label + '」')
}
app.querySelector('.media-lightbox-close').click()
await sleep(100)
if (app.querySelector('.media-lightbox')) throw new Error('FAIL: 大图详情未关闭')
// 重命名打开站内自定义弹窗（不是浏览器 prompt），取消后回到大图详情
app.querySelector('.media-card .media-thumb').click()
if (!(await waitFor(() => app.querySelector('.media-lightbox'), 5000))) throw new Error('FAIL: 大图详情未再次打开')
const renameBtn = [...app.querySelectorAll('.media-detail-actions .btn')].find((b) => b.textContent === '重命名')
if (!renameBtn) throw new Error('FAIL: 详情缺少重命名操作')
renameBtn.click()
const renameDialog = await waitFor(() => app.querySelector('.media-rename'), 5000)
if (!renameDialog) throw new Error('FAIL: 重命名未打开自定义弹窗')
const renameInput = renameDialog.querySelector('#media-rename-input')
if (!renameInput || !renameInput.value) throw new Error('FAIL: 重命名弹窗缺少预填文件名的输入框')
renameDialog.querySelector('.modal-actions .btn').click()
await sleep(100)
if (app.querySelector('.media-rename')) throw new Error('FAIL: 取消后重命名弹窗未关闭')
if (!app.querySelector('.media-lightbox')) throw new Error('FAIL: 取消重命名后大图详情不应消失')
app.querySelector('.media-lightbox-close').click()
await sleep(100)
if (app.querySelector('.media-lightbox')) throw new Error('FAIL: 大图详情未关闭')
console.log('PASS: 媒体库多选开关、详情操作与大图开关正常')

// ---------- 10.1 媒体库：分组顺序可在「博客顺序 / ID 顺序」之间切换 ----------
const orderBlog = document.getElementById('media-order-blog')
const orderId = document.getElementById('media-order-id')
if (!orderBlog || !orderId) throw new Error('FAIL: 媒体库缺少分组顺序切换')
orderId.click()
await sleep(300)
if (!orderId.classList.contains('active') || orderBlog.classList.contains('active')) {
  throw new Error('FAIL: 切到 ID 顺序后按钮状态未更新')
}
orderBlog.click()
await sleep(300)
if (!orderBlog.classList.contains('active') || orderId.classList.contains('active')) {
  throw new Error('FAIL: 切回博客顺序后按钮状态未更新')
}
console.log('PASS: 媒体库分组顺序可切换（博客顺序 / ID 顺序）')

// ---------- 10.2 配置页：网站统计开关与自定义脚本 ----------
const { renderConfig } = await import('./src/pages/ConfigPage.ts')
await render(renderConfig)
const analyticsSection = await waitFor(() => document.getElementById('cfg-analytics'), 15000)
if (!analyticsSection) throw new Error('FAIL: 配置页缺少「网站统计」分区')
const analyticsScript = analyticsSection.querySelector('textarea')
if (!analyticsScript || !analyticsScript.value.includes('umami')) {
  throw new Error('FAIL: 统计脚本文本框没有显示当前脚本')
}
const analyticsEnable = analyticsSection.querySelector('.cfg-row-check input[type=checkbox]')
if (!analyticsEnable || analyticsEnable.checked !== true) throw new Error('FAIL: 统计开关默认状态错误')
console.log('PASS: 配置页可查看 / 编辑统计脚本')

// ---------- 10.3 配置页搜索 + themeReveal 配置项 ----------
const themeSection = await waitFor(() => document.getElementById('cfg-theme'), 10000)
if (!themeSection) throw new Error('FAIL: 配置页缺少「主题与动效」分区')
const themeRevealRow = [...themeSection.querySelectorAll('.cfg-row')].find((row) =>
  (row.dataset.search || '').includes('themereveal'),
)
if (!themeRevealRow) throw new Error('FAIL: 配置页缺少 themeReveal 开关')
for (const key of ['LQIP', 'PhotoSwipe', 'readingProgress', 'themeReveal']) {
  const row = [...themeSection.querySelectorAll('.cfg-row')].find((item) =>
    (item.dataset.search || '').includes(key.toLowerCase()),
  )
  const code = row?.querySelector('.cfg-label .cfg-key')
  if (!code || code.textContent !== key) {
    throw new Error(`FAIL: 配置项 ${key} 未以代码样式显示，实际「${code?.textContent ?? '无'}」`)
  }
}
if ([...app.querySelectorAll('.cfg-key')].some((code) => code.textContent === 'Code')) {
  throw new Error('FAIL: Expressive Code 是产品名，不应被当成配置键')
}
const searchInput = document.getElementById('cfg-search-input')
if (!searchInput) throw new Error('FAIL: 配置页缺少搜索框')
searchInput.value = 'themeReveal'
searchInput.dispatchEvent(new window.Event('input', { bubbles: true }))
if (themeRevealRow.hidden) throw new Error('FAIL: 搜索 themeReveal 后目标行应可见')
if (themeSection.hidden) throw new Error('FAIL: 搜索 themeReveal 后主题分区应可见')
const searchCount = await waitFor(() => app.querySelector('.cfg-search-count')?.textContent?.includes('1'), 3000)
if (!searchCount) throw new Error('FAIL: 搜索后未显示匹配计数')
const analyticsHidden = document.getElementById('cfg-analytics')?.hidden
if (analyticsHidden !== true) throw new Error('FAIL: 搜索后无关分区应隐藏')
searchInput.value = ''
searchInput.dispatchEvent(new window.Event('input', { bubbles: true }))
if (document.getElementById('cfg-analytics')?.hidden !== false) {
  throw new Error('FAIL: 清空搜索后全部分区应恢复显示')
}
if (themeRevealRow.hidden) throw new Error('FAIL: 清空搜索后行显示异常')
if (app.querySelector('.cfg-search-count')?.textContent) {
  throw new Error('FAIL: 清空搜索后匹配计数应清空')
}
console.log('PASS: 配置页搜索过滤与 themeReveal 开关正常')

// favicon 配置复用 media 字段：输入框 + 从媒体库选图按钮
const faviconRow = [...document.querySelectorAll('#cfg-site .cfg-row')].find((row) =>
  (row.dataset.search || '').includes('siteconfig.favicon'),
)
const faviconMedia = faviconRow?.querySelector('.cfg-media-row')
if (!faviconMedia?.querySelector('input') || !faviconMedia.querySelector('.btn')) {
  throw new Error('FAIL: favicon 配置缺少路径输入框或从媒体库选图按钮')
}
if (!faviconMedia.querySelector('input').value.includes('favicon')) {
  throw new Error('FAIL: favicon 配置输入框未显示当前路径')
}
console.log('PASS: favicon 配置支持从媒体库选图')

// ---------- 10.4 配置页：开关关闭时隐藏从属配置项 ----------
const findCfgRow = (scope, key) =>
  [...scope.querySelectorAll('.cfg-row')].find((row) => (row.dataset.search || '').includes(key))
const toggleCfgRow = async (row) => {
  const checkbox = row.querySelector('input[type=checkbox]')
  if (!checkbox) throw new Error('FAIL: 配置行缺少开关控件')
  checkbox.click()
  await sleep(80)
}
const switchChildren = [
  ['cfg-site', 'siteconfig.logo.enable', ['siteconfig.logo.image', 'siteconfig.logo.text']],
  ['cfg-page', 'siteconfig.toc.enable', ['siteconfig.toc.depth']],
  ['cfg-comments', 'siteconfig.comments.enable', ['siteconfig.comments.platform', 'siteconfig.comments.backendurl']],
  ['cfg-analytics', 'siteconfig.analytics.enable', ['siteconfig.analytics.script', 'siteconfig.analytics.spapageview']],
  ['cfg-theme', 'siteconfig.theme.photocover.enable', ['siteconfig.theme.photocover.image', 'siteconfig.theme.photocover.mask']],
  ['cfg-theme', 'siteconfig.theme.overlayscrollbars.enable', ['siteconfig.theme.overlayscrollbars.autohide', 'siteconfig.theme.overlayscrollbars.size']],
  ['cfg-code', 'siteconfig.expressivecode.enable', ['siteconfig.expressivecode.theme']],
  ['cfg-license', 'licenseconfig.enable', ['licenseconfig.name', 'licenseconfig.url']],
]
for (const [sectionId, parentKey, childKeys] of switchChildren) {
  const section = document.getElementById(sectionId)
  const parentRow = section && findCfgRow(section, parentKey)
  if (!parentRow) throw new Error(`FAIL: 配置页缺少开关 ${parentKey}`)
  const children = childKeys.map((key) => {
    const row = findCfgRow(section, key)
    if (!row) throw new Error(`FAIL: 配置页缺少从属配置项 ${key}`)
    return row
  })
  const checkbox = parentRow.querySelector('input[type=checkbox]')
  const initial = checkbox.checked
  if (initial) await toggleCfgRow(parentRow)
  if (children.some((row) => !row.hidden)) {
    throw new Error(`FAIL: ${parentKey} 关闭后仍显示从属配置项`)
  }
  await toggleCfgRow(parentRow)
  if (children.some((row) => row.hidden)) {
    throw new Error(`FAIL: ${parentKey} 打开后未显示从属配置项`)
  }
  if (!initial) await toggleCfgRow(parentRow)
}
console.log('PASS: 开关关闭隐藏从属配置项，打开后显示')

// 图片折叠：总开关控制整组；样式决定 maxColumns 还是 stack 参数可见
const collageSection = document.getElementById('cfg-theme')
const collageEnableRow = collageSection && findCfgRow(collageSection, 'siteconfig.theme.imagecollage.enable')
const collageStyleRow = collageSection && findCfgRow(collageSection, 'siteconfig.theme.imagecollage.style')
const collageColumnsRow = collageSection && findCfgRow(collageSection, 'siteconfig.theme.imagecollage.maxcolumns')
const collageStackRow = collageSection && findCfgRow(collageSection, 'siteconfig.theme.imagecollage.stack.ratio')
if (!collageEnableRow || !collageStyleRow || !collageColumnsRow || !collageStackRow) {
  throw new Error('FAIL: 配置页缺少图片折叠配置行')
}
const collageInitial = collageEnableRow.querySelector('input[type=checkbox]').checked
if (collageInitial) await toggleCfgRow(collageEnableRow)
if (!collageStyleRow.hidden || !collageColumnsRow.hidden || !collageStackRow.hidden) {
  throw new Error('FAIL: 图片折叠关闭后仍显示样式 / 列数 / 轮播参数')
}
await toggleCfgRow(collageEnableRow)
const collageStyle = collageStyleRow.querySelector('.cms-select-trigger')?.value
if (collageStyleRow.hidden) throw new Error('FAIL: 图片折叠打开后样式下拉应显示')
if (collageStyle === 'stack') {
  if (collageStackRow.hidden || !collageColumnsRow.hidden) {
    throw new Error('FAIL: stack 样式应只显示 stack 参数')
  }
} else if (collageColumnsRow.hidden || !collageStackRow.hidden) {
  throw new Error('FAIL: collage 样式应只显示 maxColumns')
}
if (!collageInitial) await toggleCfgRow(collageEnableRow)
console.log('PASS: 图片折叠配置按总开关与默认样式显隐')

// 碎碎念的 options 需要「启用 + provider 为 memos-api」两个条件同时满足
const memosSection = document.getElementById('cfg-memos')
const memosEnableRow = memosSection && findCfgRow(memosSection, 'siteconfig.memos.enable')
const memosProviderRow = memosSection && findCfgRow(memosSection, 'siteconfig.memos.provider')
const memosApiUrlRow = memosSection && findCfgRow(memosSection, 'siteconfig.memos.options.apiurl')
if (!memosEnableRow || !memosProviderRow || !memosApiUrlRow) {
  throw new Error('FAIL: 配置页缺少碎碎念显隐测试所需的配置项')
}
const memosInitial = memosEnableRow.querySelector('input[type=checkbox]').checked
if (memosInitial) await toggleCfgRow(memosEnableRow)
if (!memosProviderRow.hidden || !memosApiUrlRow.hidden) {
  throw new Error('FAIL: 碎碎念关闭后仍显示 provider / options')
}
await toggleCfgRow(memosEnableRow)
if (memosProviderRow.hidden) throw new Error('FAIL: 碎碎念打开后未显示 provider')
const providerTrigger = memosProviderRow.querySelector('.cms-select-trigger')
if (providerTrigger.value !== 'memos-api') {
  providerTrigger.click()
  await sleep(60)
  const option = [...document.querySelectorAll('.cms-select-panel:not([hidden]) .cms-select-option')].find(
    (item) => item.textContent === 'memos-api',
  )
  if (!option) throw new Error('FAIL: 碎碎念数据源下拉缺少 memos-api')
  option.click()
  await sleep(80)
}
if (memosApiUrlRow.hidden) throw new Error('FAIL: provider 为 memos-api 时应显示 options')
await toggleCfgRow(memosEnableRow)
if (!memosProviderRow.hidden || !memosApiUrlRow.hidden) {
  throw new Error('FAIL: provider 为 memos-api 但碎碎念关闭时仍显示 provider / options')
}
if (memosInitial) await toggleCfgRow(memosEnableRow)
console.log('PASS: 碎碎念配置项按启用开关与 provider 组合显隐')

// ---------- 10.5 配置页：保存前 diff 预览可取消，历史版本入口可打开 ----------
const cfgSite = document.getElementById('cfg-site')
const cfgTitleRow = cfgSite && findCfgRow(cfgSite, 'siteconfig.title')
const cfgTitleInput = cfgTitleRow?.querySelector('input')
if (!cfgTitleInput) throw new Error('FAIL: 配置页缺少站点标题输入框')
const originalTitle = cfgTitleInput.value
cfgTitleInput.value = originalTitle + ' (diff-test)'
cfgTitleInput.dispatchEvent(new window.Event('input', { bubbles: true }))
const cfgSaveBtn = document.getElementById('cfg-save-btn')
const cfgReloadBtn = document.getElementById('cfg-reload-btn')
const cfgHistoryBtn = document.getElementById('cfg-history-btn')
if (!cfgSaveBtn || !cfgReloadBtn || !cfgHistoryBtn) {
  throw new Error('FAIL: 配置页缺少历史 / 加载 / 保存图标按钮')
}
for (const [btn, label] of [
  [cfgHistoryBtn, '历史版本'],
  [cfgReloadBtn, '重新加载'],
  [cfgSaveBtn, '保存配置'],
]) {
  if (!btn.classList.contains('icon-btn') || !btn.querySelector('svg')) {
    throw new Error('FAIL: 配置页顶栏按钮应为带图标的 icon-btn: ' + label)
  }
  if (btn.textContent.trim() !== '') throw new Error('FAIL: 配置页顶栏按钮不应显示文字: ' + label)
  if (btn.getAttribute('aria-label') !== label || btn.getAttribute('title') !== label) {
    throw new Error('FAIL: 配置页图标按钮缺少无障碍名称 / 提示: ' + label)
  }
}
if (!cfgSaveBtn.classList.contains('primary')) throw new Error('FAIL: 保存图标按钮应为主色')
cfgSaveBtn.click()
const diffDialog = await waitFor(() => document.querySelector('.cfg-diff-dialog'), 5000)
if (!diffDialog) throw new Error('FAIL: 保存配置前未出现 diff 预览')
if (!diffDialog.querySelector('.cfg-diff-add') || !diffDialog.querySelector('.cfg-diff-del')) {
  throw new Error('FAIL: diff 预览缺少新增 / 删除行')
}
if (!diffDialog.textContent.includes(originalTitle + ' (diff-test)')) {
  throw new Error('FAIL: diff 预览未显示本次修改')
}
const diffCancel = [...diffDialog.querySelectorAll('button')].find((btn) => btn.textContent.trim() === '取消')
if (!diffCancel) throw new Error('FAIL: diff 预览缺少取消按钮')
diffCancel.click()
await sleep(150)
if (document.querySelector('.cfg-diff-dialog')) throw new Error('FAIL: 取消后 diff 预览未关闭')
const cfgAfterCancel = await (await realFetch(new URL('/api/config', BASE).href)).json()
if (cfgAfterCancel.source.includes('(diff-test)')) throw new Error('FAIL: 取消 diff 预览仍写入了配置')
cfgTitleInput.value = originalTitle
cfgTitleInput.dispatchEvent(new window.Event('input', { bubbles: true }))
await sleep(150)
cfgHistoryBtn.click()
const historyDialog = await waitFor(() => document.querySelector('.history-dialog'), 5000)
if (!historyDialog) throw new Error('FAIL: 配置页历史版本入口未打开弹窗')
const historyLoaded = await waitFor(() => {
  const list = historyDialog.querySelector('.history-list')
  if (!list) return false
  return !!list.querySelector('.history-row') || (list.textContent || '').includes('还没有配置历史版本')
}, 5000)
if (!historyLoaded) throw new Error('FAIL: 配置历史列表加载失败: ' + historyDialog.textContent)
const historyClose = historyDialog.querySelector('.modal-actions .btn')
if (!historyClose) throw new Error('FAIL: 历史版本弹窗缺少关闭按钮')
historyClose.click()
await sleep(100)
if (document.querySelector('.history-dialog')) throw new Error('FAIL: 历史版本弹窗未关闭')
console.log('PASS: 配置保存前 diff 预览可取消，历史版本入口正常')

// ---------- 11. 编辑器：从媒体库一次插入多张图片 ----------
await render(renderEditor, 'markdown')
const editorMd = await waitFor(() => document.getElementById('md-editor'), 10000)
if (!editorMd) throw new Error('FAIL: 编辑器未渲染')
const toolLabels = [...document.querySelectorAll('#editor-toolbar .tool-btn')].map((btn) =>
  btn.getAttribute('aria-label'),
)
if (toolLabels.indexOf('高亮') !== toolLabels.indexOf('下划线') + 1 || toolLabels.indexOf('下划线') < 0) {
  throw new Error('FAIL: 高亮工具按钮应紧挨在下划线按钮之后，实际顺序: ' + toolLabels.join(' / '))
}
const highlightTool = [...document.querySelectorAll('#editor-toolbar .tool-btn')].find(
  (btn) => btn.getAttribute('aria-label') === '高亮',
)
if (highlightTool?.getAttribute('data-tip-hint') !== '^^文字^^') {
  throw new Error('FAIL: 高亮工具按钮提示不是 ^^文字^^')
}
console.log('PASS: 高亮工具按钮位于下划线之后')

// 提示块类型色点必须和正文里的提示块图标同色（NOTE_TYPES 与 markdown-special/admonition.css 对齐）
const alertCaret = [...app.querySelectorAll('.tool-caret')]
  .find((b) => b.getAttribute('aria-label') === '选择提示块类型')
if (!alertCaret) throw new Error('FAIL: 工具栏缺少提示块类型箭头')
alertCaret.click()
const dots = await waitFor(() => {
  const list = [...document.querySelectorAll('.cms-popover .cms-pop-dot')]
  return list.length === 5 ? list : null
}, 3000)
if (!dots) throw new Error('FAIL: 提示块类型菜单没有渲染 5 个色点')
const toRgb = (value) => {
  const matched = /^#([0-9a-f]{6})$/i.exec(value)
  if (!matched) return value
  const n = parseInt(matched[1], 16)
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`
}
const expectedDots = ['#757575', '#009400', '#4cb3d4', '#e13238', '#e6a700'].map(toRgb)
const dotColors = dots.map((d) => toRgb(d.style.color))
if (JSON.stringify(dotColors) !== JSON.stringify(expectedDots)) {
  throw new Error('FAIL: 提示块色点与正文图标不一致: ' + dotColors.join(', '))
}
document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }))
await sleep(100)
console.log('PASS: 提示块色点与正文图标同色')

document.getElementById('tool-media').click()
if (!(await waitFor(() => app.querySelector('.media-picker-dialog'), 5000))) {
  throw new Error('FAIL: 编辑器媒体库选图弹窗未打开')
}
if (!(await waitFor(() => app.querySelector('.picker-item'), 15000))) {
  throw new Error('FAIL: 选图弹窗没有列出本文图片')
}
const pickerGroups = [...app.querySelectorAll('.picker-group')]
if (pickerGroups.length < 2) {
  throw new Error('FAIL: 选图弹窗应分组列出其他文章的图片')
}
if (
  pickerGroups[0].getAttribute('data-dir') !== 'markdown' ||
  !pickerGroups[0].querySelector('.picker-group-badge')
) {
  throw new Error('FAIL: 选图弹窗应把本文分组排在最前并标记')
}
const otherPickerGroup = pickerGroups.find((group) => group.getAttribute('data-dir') !== 'markdown')
const otherPickerRef = otherPickerGroup?.querySelector('.picker-ref')?.textContent || ''
if (!otherPickerRef.startsWith('../')) {
  throw new Error('FAIL: 其他文章的图片应生成跨文章相对引用，实际: ' + otherPickerRef)
}
const pickerItems = app.querySelectorAll('.picker-item')
if (pickerItems.length < 2) throw new Error('FAIL: 测试文章图片不足 2 张，无法验证多选插入')
pickerItems[0].click()
pickerItems[1].click()
await sleep(100)
const pickerInsert = document.getElementById('picker-insert')
if (!pickerInsert || pickerInsert.disabled || !pickerInsert.textContent.includes('插入 2 张')) {
  throw new Error('FAIL: 多选后「插入」按钮状态不正确: ' + (pickerInsert?.textContent || '缺失'))
}
pickerInsert.click()
await sleep(300)
if (app.querySelector('.media-picker-dialog')) throw new Error('FAIL: 插入后选图弹窗未关闭')
const inserted = editorMd.value.match(/!\[[^\]]*\]\(\.\/[^)]+\)/g) || []
if (inserted.length < 2) throw new Error('FAIL: 一次插入多张图片失败: ' + editorMd.value)
console.log('PASS: 编辑器可从媒体库一次插入多张图片')

// 关闭多选后恢复「点一张即插入」
document.getElementById('tool-media').click()
if (!(await waitFor(() => app.querySelector('.picker-item'), 15000))) {
  throw new Error('FAIL: 第二次打开选图弹窗没有列出图片')
}
const multiToggle = document.getElementById('picker-multi')
if (!multiToggle) throw new Error('FAIL: 选图弹窗缺少多选开关')
multiToggle.click()
await sleep(100)
const beforeSingle = editorMd.value.length
app.querySelector('.picker-item').click()
await sleep(200)
if (app.querySelector('.media-picker-dialog')) throw new Error('FAIL: 单选模式点击图片后弹窗未关闭')
if (editorMd.value.length <= beforeSingle) throw new Error('FAIL: 单选模式点击图片未插入引用')
console.log('PASS: 关闭多选后恢复点一张即插入')

// 多选插入样式：选「堆叠轮播」后，插入的多张图片带 :::stack 样式框
document.getElementById('tool-media').click()
if (!(await waitFor(() => app.querySelector('.picker-item'), 15000))) {
  throw new Error('FAIL: 选图弹窗未列出图片')
}
const styleTrigger = document.getElementById('picker-style')
if (!styleTrigger) throw new Error('FAIL: 多选插入弹窗缺少样式下拉')
styleTrigger.click()
const stackStyleOption = await waitFor(
  () => [...document.querySelectorAll('.cms-select-panel:not([hidden]) .cms-select-option')]
    .find((option) => option.textContent.includes(':::stack')),
  3000,
)
if (!stackStyleOption) throw new Error('FAIL: 样式下拉缺少堆叠轮播选项')
stackStyleOption.click()
await sleep(60)
const styledItems = app.querySelectorAll('.picker-item')
styledItems[0].click()
styledItems[1].click()
await sleep(60)
document.getElementById('picker-insert').click()
await sleep(250)
if (!editorMd.value.includes(':::stack')) {
  throw new Error('FAIL: 选择堆叠样式后插入未生成 :::stack 样式框')
}
console.log('PASS: 媒体库多选插入支持拼图 / 堆叠样式')

// ---------- 11.1 工具栏下拉：图片样式 / 链接打开方式 / 提示块类型立即应用 ----------
const popRow = (label) => [...document.querySelectorAll('.cms-popover .cms-pop-item')]
  .find((row) => row.querySelector('.cms-pop-label')?.textContent === label)
const pickPop = async (label) => {
  const row = await waitFor(() => popRow(label), 3000)
  if (!row) throw new Error('FAIL: 弹出菜单缺少选项 ' + label)
  row.click()
  await sleep(50)
}
const findCaret = (label) => [...app.querySelectorAll('.tool-caret')]
  .find((button) => button.getAttribute('aria-label') === label)

editorMd.value = '![a](./a.png)\n\n![b](./b.png)'
editorMd.dispatchEvent(new window.Event('input', { bubbles: true }))
editorMd.setSelectionRange(0, editorMd.value.length)
const imageCaret = findCaret('选择图片排版样式')
if (!imageCaret) throw new Error('FAIL: 工具栏图片按钮缺少样式下拉箭头')
imageCaret.click()
await pickPop('拼图')
if (!editorMd.value.startsWith(':::collage\n')) throw new Error('FAIL: 图片拼图样式未立即应用: ' + editorMd.value)
findCaret('选择图片排版样式').click()
await pickPop('堆叠轮播')
if (!editorMd.value.startsWith(':::stack\n')) throw new Error('FAIL: 图片堆叠样式未立即应用: ' + editorMd.value)
findCaret('选择图片排版样式').click()
await pickPop('自动（按站点配置）')
if (editorMd.value.includes(':::')) throw new Error('FAIL: 自动样式未移除 ::: 样式框: ' + editorMd.value)

editorMd.value = '看 [Momo](https://x.test)'
editorMd.dispatchEvent(new window.Event('input', { bubbles: true }))
editorMd.setSelectionRange(2, editorMd.value.length)
const linkCaret = findCaret('选择链接打开方式')
if (!linkCaret) throw new Error('FAIL: 工具栏链接按钮缺少打开方式箭头')
linkCaret.click()
await pickPop('新标签页打开')
if (!editorMd.value.includes('{target="_blank"}')) throw new Error('FAIL: 链接打开方式未立即应用: ' + editorMd.value)
findCaret('选择链接打开方式').click()
await pickPop('当前页打开')
if (editorMd.value.includes('target=')) throw new Error('FAIL: 当前页打开未移除 target: ' + editorMd.value)

// 下拉选择时没有既有链接：立即在光标处插入对应打开方式的链接片段
editorMd.value = '前文 '
editorMd.dispatchEvent(new window.Event('input', { bubbles: true }))
editorMd.setSelectionRange(editorMd.value.length, editorMd.value.length)
findCaret('选择链接打开方式').click()
await pickPop('新标签页打开')
if (!editorMd.value.endsWith('[](https://){target="_blank"}')) {
  throw new Error('FAIL: 链接下拉未在光标处直接插入: ' + editorMd.value)
}
editorMd.value = '看 Momo'
editorMd.dispatchEvent(new window.Event('input', { bubbles: true }))
editorMd.setSelectionRange(2, editorMd.value.length)
findCaret('选择链接打开方式').click()
await pickPop('当前页打开')
if (editorMd.value !== '看 [Momo](https://)') {
  throw new Error('FAIL: 链接下拉未用选中文字插入: ' + editorMd.value)
}
console.log('PASS: 链接下拉在无既有链接时直接于光标处插入')

// 链接菜单里的「插入已发布文章」：搜索并插入站内文章链接
editorMd.value = ''
editorMd.dispatchEvent(new window.Event('input', { bubbles: true }))
editorMd.setSelectionRange(0, 0)
findCaret('选择链接打开方式').click()
await pickPop('插入已发布文章')
const articlePicker = await waitFor(() => app.querySelector('.article-picker-dialog'), 5000)
if (!articlePicker) throw new Error('FAIL: 选择已发布文章弹窗未打开')
const pickerSearch = articlePicker.querySelector('.input-search')
if (!pickerSearch) throw new Error('FAIL: 已发布文章弹窗缺少搜索框')
const firstArticle = await waitFor(() => articlePicker.querySelector('.article-picker-item'), 10000)
if (!firstArticle) throw new Error('FAIL: 已发布文章弹窗未列出文章')
pickerSearch.value = 'zzzz-no-match-article'
pickerSearch.dispatchEvent(new window.Event('input', { bubbles: true }))
if (!articlePicker.querySelector('.picker-empty')) {
  throw new Error('FAIL: 搜索无结果时未显示空状态')
}
pickerSearch.value = ''
pickerSearch.dispatchEvent(new window.Event('input', { bubbles: true }))
const pickArticle = await waitFor(() => articlePicker.querySelector('.article-picker-item'), 3000)
if (!pickArticle) throw new Error('FAIL: 清空搜索后文章列表未恢复')
pickArticle.click()
const insertedLink = await waitFor(() =>
  /^\[.+\]\(\/(?:[a-z-]+\/)?blog\/.+\)$/.test(editorMd.value) ? editorMd.value : null,
  5000,
)
if (!insertedLink) throw new Error('FAIL: 已发布文章链接未插入: ' + editorMd.value)
if (app.querySelector('.article-picker-dialog')) throw new Error('FAIL: 插入文章链接后弹窗未关闭')
console.log('PASS: 链接菜单可搜索并插入已发布文章')

editorMd.value = ':::note{name="提示"}\n内容\n:::'
editorMd.dispatchEvent(new window.Event('input', { bubbles: true }))
editorMd.setSelectionRange(0, editorMd.value.length)
const calloutCaret = findCaret('选择提示块类型')
if (!calloutCaret) throw new Error('FAIL: 工具栏提示块按钮缺少类型箭头')
calloutCaret.click()
await pickPop('warning')
if (!editorMd.value.startsWith(':::warning{name="提示"}')) {
  throw new Error('FAIL: 提示块类型未立即应用到选中提示块: ' + editorMd.value)
}

// 下拉选择时不在既有提示块内：立即在光标处插入所选类型的提示块
editorMd.value = '前文\n\n'
editorMd.dispatchEvent(new window.Event('input', { bubbles: true }))
editorMd.setSelectionRange(editorMd.value.length, editorMd.value.length)
findCaret('选择提示块类型').click()
await pickPop('tip')
if (!editorMd.value.endsWith(':::tip{name="提示"}\n内容\n:::')) {
  throw new Error('FAIL: 提示块下拉未在光标处直接插入: ' + editorMd.value)
}
console.log('PASS: 提示块下拉在无既有提示块时直接于光标处插入')

// 视频拆分按钮：在线视频弹窗解析直链并插入；B站走官方嵌入
const videoCaret = findCaret('选择视频来源')
if (!videoCaret) throw new Error('FAIL: 工具栏视频按钮缺少来源下拉箭头')
editorMd.value = '前文\n\n'
editorMd.dispatchEvent(new window.Event('input', { bubbles: true }))
editorMd.setSelectionRange(editorMd.value.length, editorMd.value.length)
videoCaret.click()
await pickPop('在线视频')
if (!(await waitFor(() => app.querySelector('.video-dialog-box'), 3000))) {
  throw new Error('FAIL: 在线视频弹窗未打开')
}
const directInput = document.getElementById('video-url-input')
if (!directInput) throw new Error('FAIL: 在线视频弹窗缺少链接输入框')
directInput.value = 'https://example.com/clip.mp4'
document.getElementById('video-resolve-submit').click()
const insertedDirect = await waitFor(
  () => editorMd.value.includes('::video{url="https://example.com/clip.mp4"') ? editorMd.value : null,
  5000,
)
if (!insertedDirect) {
  throw new Error('FAIL: 在线直链视频未按指令插入: ' + editorMd.value)
}
if (app.querySelector('.video-dialog-box')) throw new Error('FAIL: 插入在线视频后弹窗未关闭')

editorMd.value = ''
editorMd.dispatchEvent(new window.Event('input', { bubbles: true }))
editorMd.setSelectionRange(0, 0)
findCaret('选择视频来源').click()
await pickPop('在线视频')
await waitFor(() => document.getElementById('video-url-input'), 3000)
document.getElementById('video-url-input').value = 'https://www.bilibili.com/video/BV1n281ePEd9/'
document.getElementById('video-resolve-submit').click()
const insertedEmbed = await waitFor(
  () => editorMd.value.includes('::video{url="https://www.bilibili.com/video/BV1n281ePEd9/"') ? editorMd.value : null,
  5000,
)
if (!insertedEmbed) {
  throw new Error('FAIL: B站视频未按视频指令插入: ' + editorMd.value)
}
console.log('PASS: 视频拆分按钮可从在线弹窗插入直链视频与 B站嵌入')
console.log('PASS: 图片 / 链接 / 提示块下拉选择后立即应用并切换')

// ---------- 12. 预览里的图片拖拽排序：服务端分组元数据 + 源码改写的纯函数 ----------
const { reorderImageTokens } = await import('./src/image-order.ts')
// 显式 :::collage：无论站点默认样式是拼图还是堆叠，都能稳定测试拼图的拖拽元数据
const sampleBody = '开头\n\n:::collage\n\n![a](./a.png)\n\n![b](./b.png)\n\n![c](./c.png)\n\n:::\n\n结尾'
const previewRes = await fetch('/api/preview', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    data: { title: '预览测试', pubDate: '2026-01-01' },
    body: sampleBody,
    base: '',
    lang: 'zh-cn',
  }),
})
if (!previewRes.ok) throw new Error('FAIL: /api/preview 请求失败 (' + previewRes.status + ')')
const preview = await previewRes.json()
if (!Array.isArray(preview.imageGroups) || preview.imageGroups.length !== 1) {
  throw new Error('FAIL: 预览未返回单一图片组：' + JSON.stringify(preview.imageGroups))
}
const group = preview.imageGroups[0]
if (group.gid !== 1 || group.images.length !== 3) {
  throw new Error('FAIL: 图片组元数据不对：' + JSON.stringify(group))
}
const slices = group.images.map((img) => sampleBody.slice(img.start, img.end))
if (slices.join('|') !== '![a](./a.png)|![b](./b.png)|![c](./c.png)') {
  throw new Error('FAIL: 图片区间与正文对不上：' + slices.join('|'))
}
if (!preview.doc.includes('data-cms-gid="1"') || !preview.doc.includes('data-cms-idx="2"')) {
  throw new Error('FAIL: 预览文档缺少拖拽排序用的 data-cms-gid / data-cms-idx 标注')
}
if (!preview.doc.includes('image-collage')) throw new Error('FAIL: 预览未生成拼图容器')
// 增量更新要用的字段：正文 HTML + 文档外壳指纹
if (typeof preview.html !== 'string' || !preview.html.includes('image-collage')) {
  throw new Error('FAIL: /api/preview 未返回可增量更新的正文 html')
}
if (typeof preview.style !== 'string' || !preview.style) {
  throw new Error('FAIL: /api/preview 未返回文档外壳指纹 style')
}
console.log('PASS: 预览返回图片组元数据（区间 / gid / idx 均可用于排序）')

// 完整文章模式：返回博客文章页结构的标题 / 日期 / 元信息 / 封面，风格指纹与正文模式不同
const fullPreviewRes = await fetch('/api/preview', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    data: {
      title: '完整预览测试',
      pubDate: '2026-01-01',
      category: '测试分类',
      image: '/cover.jpg',
      draft: true,
    },
    body: sampleBody,
    base: '',
    lang: 'zh-cn',
    mode: 'full',
    uiLang: 'zh-cn',
  }),
})
if (!fullPreviewRes.ok) throw new Error('FAIL: 完整文章预览请求失败 (' + fullPreviewRes.status + ')')
const fullPreviewData = await fullPreviewRes.json()
if (!fullPreviewData.html.includes('cms-article-title') || !fullPreviewData.html.includes('完整预览测试')) {
  throw new Error('FAIL: 完整文章预览未包含标题')
}
if (!fullPreviewData.html.includes('cms-article-date') || !fullPreviewData.html.includes('2026')) {
  throw new Error('FAIL: 完整文章预览未包含日期')
}
if (!fullPreviewData.html.includes('cms-article-cover') || !fullPreviewData.html.includes('scope=public')) {
  throw new Error('FAIL: 完整文章预览未正确解析 / 开头的封面路径')
}
if (!fullPreviewData.html.includes('cms-draft-banner')) throw new Error('FAIL: 完整文章预览缺少草稿提示')
if (!fullPreviewData.doc.includes('data-cms-preview-root')) {
  throw new Error('FAIL: 预览文档缺少统一补丁根节点')
}
if (fullPreviewData.style === preview.style) {
  throw new Error('FAIL: 正文与完整文章模式的 style 指纹应不同')
}
if (!fullPreviewData.doc.includes('.momo-card')) {
  throw new Error('FAIL: 完整文章预览文档未内联博客 components.css')
}
// 页脚组件严格遵循 /api/config 里的当前快照
const cfgRes = await fetch('/api/config')
if (!cfgRes.ok) throw new Error('FAIL: 读取配置失败 (' + cfgRes.status + ')')
const cfgValues = (await cfgRes.json()).values || {}
const licenseEnabled = cfgValues.licenseConfig?.enable === true
const footerHtml = fullPreviewData.html
if (footerHtml.includes('data-cms-footer="license"') !== licenseEnabled) {
  throw new Error('FAIL: 许可卡片显隐与 licenseConfig.enable 不一致')
}
const comments = cfgValues.siteConfig?.comments || {}
const commentsEnabled =
  comments.enable === true && (comments.platform === 'default' || comments.platform === 'twikoo')
if (footerHtml.includes('data-cms-footer="comments"') !== commentsEnabled) {
  throw new Error('FAIL: 评论区外壳显隐与 comments 配置不一致')
}
if (cfgValues.siteConfig?.relatedPosts?.enable !== true && footerHtml.includes('data-cms-footer="relatedPosts"')) {
  throw new Error('FAIL: 相关文章关闭时预览仍渲染了相关文章')
}
console.log('PASS: 完整文章预览按博客文章页结构与样式渲染')

const patch = reorderImageTokens(sampleBody, group, [2, 0, 1])
if (!patch) throw new Error('FAIL: 拖拽排序未生成替换区间')
const reordered = sampleBody.slice(0, patch.start) + patch.text + sampleBody.slice(patch.end)
if (reordered !== '开头\n\n:::collage\n\n![c](./c.png)\n\n![a](./a.png)\n\n![b](./b.png)\n\n:::\n\n结尾') {
  throw new Error('FAIL: 拖拽排序结果不对：' + JSON.stringify(reordered))
}
const reSlices = patch.images.map((img) => reordered.slice(img.start, img.end))
if (reSlices.join('|') !== '![c](./c.png)|![a](./a.png)|![b](./b.png)') {
  throw new Error('FAIL: 换位后的区间没有跟着图片走：' + reSlices.join('|'))
}
if (reorderImageTokens(sampleBody, group, [0, 0, 0]) !== null) {
  throw new Error('FAIL: 非法顺序应当被拒绝')
}
if (reorderImageTokens('x' + sampleBody, group, [0, 1, 2]) !== null) {
  throw new Error('FAIL: 区间错位（正文被改过）应当被拒绝')
}
// 连续拖两次：第二次的 order 用图片的稳定 idx，位置映射必须仍然正确
const patch2 = reorderImageTokens(reordered, { ...group, images: patch.images }, [0, 1, 2])
if (!patch2) throw new Error('FAIL: 连续第二次拖拽排序失败')
const restored = reordered.slice(0, patch2.start) + patch2.text + reordered.slice(patch2.end)
if (restored !== sampleBody) throw new Error('FAIL: 连续两次拖拽未能还原顺序：' + JSON.stringify(restored))
console.log('PASS: 拖拽排序可精确改写源码（含连续两次、非法输入拒绝）')

// ---------- 12.1 视频引用：默认属性与 <source> 类型 / 路径 ----------
const { videoEmbed, markdownFor, mediaKindOfFile } = await import('./src/media-shared.ts')
const sampleVideo = {
  kind: 'video',
  path: 'videos/VID_20261215_164924.mp4',
  name: 'VID_20261215_164924.mp4',
  dir: 'videos',
  articleDir: null,
  url: '',
  size: 0,
  width: null,
  height: null,
  mtime: '',
  altName: 'VID_20261215_164924',
}
const expectedVideo =
  '<video muted loop playsinline controls>\n' +
  '<source src="/videos/VID_20261215_164924.mp4" type="video/mp4">\n' +
  '您的浏览器不支持 HTML5 视频。\n' +
  '</video>'
if (videoEmbed(sampleVideo, 'public') !== expectedVideo || markdownFor(sampleVideo, 'public') !== expectedVideo) {
  throw new Error('FAIL: 视频 HTML5 片段生成错误: ' + videoEmbed(sampleVideo, 'public'))
}
if (mediaKindOfFile({ name: 'clip.mp4', type: '' }) !== 'video' || mediaKindOfFile({ name: 'a.png', type: '' }) !== 'image') {
  throw new Error('FAIL: 文件类型识别错误')
}
console.log('PASS: 视频 HTML5 片段与媒体类型识别正确')

// ---------- 12.1.1 在线视频：平台识别 / AnyFetcher 挑选 / 片段生成 / 解析接口 ----------
const { detectVideoProvider, buildEmbedUrl, selectAnyFetcherVideo, onlineVideoSnippet } = await import('./src/video-embed.ts')
if (detectVideoProvider('https://cdn.test/a.mp4?x=1') !== 'direct') {
  throw new Error('FAIL: 视频直链识别错误')
}
if (
  buildEmbedUrl('BV1n281ePEd9') !==
  'https://player.bilibili.com/player.html?isOutside=true&bvid=BV1n281ePEd9&page=1'
) {
  throw new Error('FAIL: B站 BV 号嵌入地址错误: ' + buildEmbedUrl('BV1n281ePEd9'))
}
if (buildEmbedUrl('https://youtu.be/dQw4w9WgXcQ') !== 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ') {
  throw new Error('FAIL: YouTube 嵌入地址错误')
}
if (
  buildEmbedUrl('https://www.tiktok.com/@tiktok/video/7106594312292453675') !==
  'https://www.tiktok.com/embed/v2/7106594312292453675'
) {
  throw new Error('FAIL: TikTok 嵌入地址错误')
}
if (
  buildEmbedUrl('https://www.instagram.com/reel/AbC123/') !==
  'https://www.instagram.com/reel/AbC123/embed/'
) {
  throw new Error('FAIL: Instagram 嵌入地址错误')
}
if (!buildEmbedUrl('https://x.com/user/status/123456789')?.includes('id=123456789')) {
  throw new Error('FAIL: X / Twitter 嵌入地址错误')
}

const fetchedVideo = selectAnyFetcherVideo({
  title: '示例视频',
  preview_url: 'http://img.test/p.jpg',
  medias: [
    { media_type: 'audio', resource_url: 'https://cdn.test/a.m4a' },
    { media_type: 'video', resource_url: 'http://cdn.test/v.mp4', preview_url: 'http://img.test/p.jpg' },
  ],
})
if (
  !fetchedVideo ||
  fetchedVideo.videoUrl !== 'https://cdn.test/v.mp4' ||
  fetchedVideo.posterUrl !== 'https://img.test/p.jpg' ||
  fetchedVideo.title !== '示例视频'
) {
  throw new Error('FAIL: AnyFetcher 视频结果挑选错误: ' + JSON.stringify(fetchedVideo))
}
if (
  selectAnyFetcherVideo({
    medias: [{ media_type: 'video', formats: [{ quality: 1080, separate: 1, video_url: 'https://cdn.test/v.m4s' }] }],
  }) !== null
) {
  throw new Error('FAIL: 分离音轨的 DASH 流不应被当成完整视频')
}

const embedSnippet = onlineVideoSnippet(
  { kind: 'embed', provider: 'bilibili', sourceUrl: 'https://b23.test/x', embedUrl: 'https://player.test/?a=1&b=2' },
  { fallback: 'fallback', title: '在线视频' },
)
if (!embedSnippet.includes('src="https://player.test/?a=1&amp;b=2"') || !embedSnippet.includes('class="video-embed"')) {
  throw new Error('FAIL: 嵌入视频片段生成错误: ' + embedSnippet)
}
// 社交平台不能裸嵌 iframe：X / TikTok / Instagram 要输出官方 blockquote + 平台脚本
const twitterSnippet = onlineVideoSnippet(
  {
    kind: 'embed',
    provider: 'twitter',
    sourceUrl: 'https://x.com/user/status/123456789',
    embedUrl: 'https://platform.twitter.com/embed/Tweet.html?dnt=true&id=123456789',
  },
  { fallback: 'fallback', title: '在线视频' },
)
if (
  twitterSnippet.includes('<iframe') ||
  !twitterSnippet.includes('<blockquote class="twitter-tweet">') ||
  !twitterSnippet.includes('src="https://platform.twitter.com/widgets.js"')
) {
  throw new Error('FAIL: X / Twitter 官方脚本嵌入片段错误: ' + twitterSnippet)
}
const tiktokSnippet = onlineVideoSnippet(
  {
    kind: 'embed',
    provider: 'tiktok',
    sourceUrl: 'https://www.tiktok.com/@tiktok/video/7106594312292453675',
    embedUrl: 'https://www.tiktok.com/embed/v2/7106594312292453675',
  },
  { fallback: 'fallback', title: '在线视频' },
)
if (
  tiktokSnippet.includes('<iframe') ||
  !tiktokSnippet.includes('class="tiktok-embed"') ||
  !tiktokSnippet.includes('data-video-id="7106594312292453675"') ||
  !tiktokSnippet.includes('src="https://www.tiktok.com/embed.js"')
) {
  throw new Error('FAIL: TikTok 官方脚本嵌入片段错误: ' + tiktokSnippet)
}
const instagramSnippet = onlineVideoSnippet(
  {
    kind: 'embed',
    provider: 'instagram',
    sourceUrl: 'https://www.instagram.com/reel/AbC123/',
    embedUrl: 'https://www.instagram.com/reel/AbC123/embed/',
  },
  { fallback: 'fallback', title: '在线视频' },
)
if (
  instagramSnippet.includes('<iframe') ||
  !instagramSnippet.includes('class="instagram-media"') ||
  !instagramSnippet.includes('data-instgrm-permalink="https://www.instagram.com/reel/AbC123/"') ||
  !instagramSnippet.includes('src="https://www.instagram.com/embed.js"')
) {
  throw new Error('FAIL: Instagram 官方脚本嵌入片段错误: ' + instagramSnippet)
}
const fileSnippet = onlineVideoSnippet(
  {
    kind: 'file',
    provider: 'douyin',
    sourceUrl: 'https://douyin.test/x',
    videoUrl: 'https://cdn.test/v.mp4',
    posterUrl: 'https://cdn.test/p.jpg',
    title: '视频标题',
  },
  { fallback: 'fallback', title: '在线视频' },
)
if (
  !fileSnippet.includes('<video controls playsinline preload="metadata"') ||
  !fileSnippet.includes('poster="https://cdn.test/p.jpg"') ||
  !fileSnippet.includes('<source src="https://cdn.test/v.mp4" type="video/mp4">')
) {
  throw new Error('FAIL: 直链视频片段生成错误: ' + fileSnippet)
}

const resolveBiliRes = await fetch('/api/video/resolve', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ url: 'https://www.bilibili.com/video/BV1n281ePEd9/' }),
})
const resolveBili = await resolveBiliRes.json()
if (!resolveBiliRes.ok || resolveBili.kind !== 'embed' || !resolveBili.embedUrl?.includes('bvid=BV1n281ePEd9')) {
  throw new Error('FAIL: 视频解析接口未返回 B站嵌入: ' + JSON.stringify(resolveBili))
}
const resolveDirectRes = await fetch('/api/video/resolve', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ url: 'https://cdn.test/clip.mp4' }),
})
const resolveDirect = await resolveDirectRes.json()
if (!resolveDirectRes.ok || resolveDirect.kind !== 'file' || resolveDirect.provider !== 'direct') {
  throw new Error('FAIL: 视频解析接口未返回直链文件: ' + JSON.stringify(resolveDirect))
}
// 有官方播放器的平台必须优先返回嵌入，不能先去调用 AnyFetcher
for (const sample of [
  {
    url: 'https://www.tiktok.com/@tiktok/video/7106594312292453675',
    provider: 'tiktok',
    embed: 'https://www.tiktok.com/embed/v2/7106594312292453675',
  },
  {
    url: 'https://www.instagram.com/reel/AbC123/',
    provider: 'instagram',
    embed: 'https://www.instagram.com/reel/AbC123/embed/',
  },
  {
    url: 'https://x.com/user/status/123456789',
    provider: 'twitter',
    embed: 'https://platform.twitter.com/embed/Tweet.html?dnt=true&id=123456789',
  },
]) {
  const res = await fetch('/api/video/resolve', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: sample.url }),
  })
  const body = await res.json()
  if (!res.ok || body.kind !== 'embed' || body.provider !== sample.provider || body.embedUrl !== sample.embed) {
    throw new Error('FAIL: 有官方播放器的平台未优先嵌入: ' + JSON.stringify(body))
  }
}
const resolveBadRes = await fetch('/api/video/resolve', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ url: 'not a url' }),
})
if (resolveBadRes.ok || !(await resolveBadRes.json()).error) {
  throw new Error('FAIL: 无效视频链接应返回错误')
}
console.log('PASS: 在线视频平台识别、AnyFetcher 结果挑选、片段生成与解析接口正确')

// ---------- 12.2 已发布文章链接：语言回退与站内路径 ----------
const { articleLinkUrl, articleTargetLang } = await import('./src/pages/article-picker.ts')
if (articleLinkUrl('a/b', 'zh-cn', 'zh-cn') !== '/blog/a/b/') {
  throw new Error('FAIL: 默认语言的文章链接路径错误: ' + articleLinkUrl('a/b', 'zh-cn', 'zh-cn'))
}
if (articleLinkUrl('a/b', 'en', 'zh-cn') !== '/en/blog/a/b/') {
  throw new Error('FAIL: 非默认语言的文章链接路径错误: ' + articleLinkUrl('a/b', 'en', 'zh-cn'))
}
if (articleLinkUrl('a b/中文', 'en', 'zh-cn') !== '/en/blog/a%20b/%E4%B8%AD%E6%96%87/') {
  throw new Error('FAIL: 文章链接路径未正确编码: ' + articleLinkUrl('a b/中文', 'en', 'zh-cn'))
}
if (articleTargetLang({ langs: ['en'] }, 'zh-cn') !== 'en') {
  throw new Error('FAIL: 缺少当前语言版本时应回退到文章已有语言')
}
if (articleTargetLang({ langs: ['en', 'zh-cn'] }, 'en') !== 'en') {
  throw new Error('FAIL: 有当前编辑语言版本时应优先使用当前语言')
}
console.log('PASS: 已发布文章链接路径与语言回退正确')

// ---------- 13. 碎碎念：列表 / 新建 / 预览 / 编辑 / 删除 ----------
// 只有 config 里 memos.enable 打开且 provider 为 local 时才可编辑；未启用时页面只显示
// 启用提示，这一节退化为断言该提示（两种配置下都要通过）
const { renderMemos } = await import('./src/pages/MemosPage.ts')
await render(renderMemos)
const memoStatus = await (await fetch('/api/memos/status')).json()
const memoNew = await waitFor(() => document.getElementById('memo-new'), 10000)
if (!memoNew) throw new Error('FAIL: 碎碎念页面未渲染「新建碎碎念」按钮')

if (!memoStatus.editable) {
  // 未启用 / provider 不是 local：新建与搜索禁用，列表换成启用提示
  if (!memoNew.disabled) throw new Error('FAIL: 碎碎念不可编辑时新建按钮应禁用')
  const notice = app.querySelector('.cms-empty')
  if (!notice || !notice.textContent.includes('碎碎念当前不可编辑')) {
    throw new Error('FAIL: 碎碎念不可编辑时未显示启用提示')
  }
  console.log('PASS: 碎碎念未启用时显示启用提示，新建按钮禁用')
} else {
  const memoFilesBefore = new Set(
    (await (await fetch('/api/memos')).json()).memos.map((m) => m.file),
  )

  memoNew.click()
  const memoDate = await waitFor(() => document.getElementById('memo-date'), 5000)
  const memoEditor = document.getElementById('memo-editor')
  const memoFrame = document.getElementById('memo-preview-frame')
  if (!memoDate || !memoEditor || !memoFrame) {
    throw new Error('FAIL: 碎碎念编辑器缺少日期 / 正文 / 预览 iframe')
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(memoDate.value)) {
    throw new Error('FAIL: 新建碎碎念的日期默认值不是 YYYY-MM-DD: ' + memoDate.value)
  }
  const memoPreview = await waitFor(() => memoFrame.srcdoc && memoFrame.srcdoc.length > 200, 15000)
  if (!memoPreview) throw new Error('FAIL: 碎碎念预览未渲染')

  // 增量预览同样走 postMessage，这里把消息搜集起来一起断言
  const memoFrameMessages = []
  memoFrame.contentWindow?.addEventListener('message', (e) => memoFrameMessages.push(e.data))
  const memoPreviewHtml = () =>
    memoFrame.srcdoc +
    memoFrameMessages
      .filter((m) => m && m.type === 'cms-render' && typeof m.html === 'string')
      .map((m) => m.html)
      .join('')

  memoEditor.value = '碎碎念冒烟测试\n\n**加粗**'
  memoEditor.dispatchEvent(new window.Event('input', { bubbles: true }))
  const memoPreview2 = await waitFor(() => memoPreviewHtml().includes('碎碎念冒烟测试'), 15000)
  if (!memoPreview2) throw new Error('FAIL: 碎碎念正文修改后预览未更新')
  console.log('PASS: 碎碎念弹窗渲染，日期 / 正文 / 实时预览可用')

  // 日期选择：自研日历面板（原生 date 输入的浏览器默认样式已替换）
  const { normalizeDateText } = await import('./src/date-picker.ts')
  if (normalizeDateText('2026/1/2') !== '2026-01-02') {
    throw new Error('FAIL: 日期归一化未处理 2026/1/2 → ' + normalizeDateText('2026/1/2'))
  }
  if (normalizeDateText('2026-02-31') !== '') {
    throw new Error('FAIL: 不存在的日期（2026-02-31）应判为非法')
  }
  const dateField = memoDate.closest('.cms-date')
  const dateToggle = dateField?.querySelector('.cms-date-toggle')
  if (!dateToggle) throw new Error('FAIL: 碎碎念日期字段缺少日历按钮')
  dateToggle.click()
  const datePanel = await waitFor(() => document.querySelector('.cms-date-panel:not([hidden])'), 3000)
  if (!datePanel) throw new Error('FAIL: 点日历按钮后日历面板未展开')
  if (!datePanel.querySelector('.cms-date-day.is-today')) {
    throw new Error('FAIL: 日历面板没有标出今天')
  }
  const otherDay = [...datePanel.querySelectorAll('.cms-date-day')].find(
    (cell) => cell.dataset.date && cell.dataset.date !== memoDate.value,
  )
  if (!otherDay) throw new Error('FAIL: 日历面板没有可点选的日期')
  otherDay.click()
  if (memoDate.value !== otherDay.dataset.date) {
    throw new Error(`FAIL: 点选日期未写回输入框（${memoDate.value} ≠ ${otherDay.dataset.date}）`)
  }
  if (document.querySelector('.cms-date-panel')) {
    throw new Error('FAIL: 选中日期后日历面板未收起')
  }
  console.log('PASS: 日期选择使用自研日历面板，点选写回 YYYY-MM-DD')

  document.getElementById('memo-save').click()
  const memoCreated = await waitFor(async () => {
    const list = await (await fetch('/api/memos')).json()
    return list.memos.find(
      (m) => !memoFilesBefore.has(m.file) && m.content.includes('碎碎念冒烟测试'),
    )
  }, 10000)
  if (!memoCreated) throw new Error('FAIL: 新建碎碎念未写入 src/content/memos')
  console.log('PASS: 新建碎碎念并保存 →', memoCreated.file)

  const findMemoCard = (file) =>
    [...app.querySelectorAll('.memo-admin-card')].find(
      (card) => card.querySelector('.article-card-path')?.textContent === file,
    )

  let memoCard = await waitFor(() => findMemoCard(memoCreated.file), 8000)
  if (!memoCard) throw new Error('FAIL: 保存后列表未刷新出新碎碎念卡片')

  // 编辑：卡片上的「编辑」按钮打开同一个弹窗，正文应已带入
  memoCard.querySelector('.memo-admin-actions .btn').click()
  await sleep(200)
  const memoEditor2 = document.getElementById('memo-editor')
  if (!memoEditor2 || !memoEditor2.value.includes('碎碎念冒烟测试')) {
    throw new Error('FAIL: 编辑碎碎念时未带入原有正文: ' + JSON.stringify(memoEditor2?.value))
  }
  memoEditor2.value = '碎碎念冒烟测试（已修改）'
  memoEditor2.dispatchEvent(new window.Event('input', { bubbles: true }))
  document.getElementById('memo-save').click()
  const memoUpdated = await waitFor(async () => {
    const list = await (await fetch('/api/memos')).json()
    return list.memos.some((m) => m.file === memoCreated.file && m.content.includes('已修改'))
  }, 10000)
  if (!memoUpdated) throw new Error('FAIL: 编辑碎碎念未保存')
  console.log('PASS: 编辑碎碎念并保存')

  // 删除：列表卡片上的「删除」按钮（确认框已在测试环境里固定返回 true）
  memoCard = await waitFor(() => findMemoCard(memoCreated.file), 8000)
  if (!memoCard) throw new Error('FAIL: 编辑后列表里找不到该碎碎念')
  memoCard.querySelector('.memo-admin-actions .btn-danger').click()
  const memoDeleted = await waitFor(async () => {
    const list = await (await fetch('/api/memos')).json()
    return !list.memos.some((m) => m.file === memoCreated.file)
  }, 10000)
  if (!memoDeleted) throw new Error('FAIL: 删除碎碎念未完成: ' + memoCreated.file)
  console.log('PASS: 删除碎碎念完成 (' + memoCreated.file + ')')
}

function closeDialog() {
  const btns = [...app.querySelectorAll('.media-upload-dialog .modal-actions .btn')]
  const close = btns.find((b) => b.textContent === '关闭')
  close?.click()
}

console.log('\n=== 冒烟测试全部通过 ===')
process.exit(0)
