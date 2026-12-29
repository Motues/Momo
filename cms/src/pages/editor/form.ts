import { el } from '../../dom'
import { t } from '../../i18n'
import { confirmUnsaved, type LeaveGuard } from '../../leave-guard'
import {
  emptyData,
  infoControls,
  makeSnapshot,
  normalizeBody,
  type EditorState,
} from './state'
import { INPUT_FIELD_MAP, renderEditorValidation } from './validate'
import { doSave } from './save'
import { schedulePreview } from './preview'
import { checkEmergencyDraft, clearEmergencyDraft } from './draft'

// 文章文件夹里的图片走 /blog-content/<文章路径>/<文件>；
// 以 / 开头的是 public 资源，原样引用（CMS 不托管 public，加载失败时缩略图会提示）
export function coverUrl(state: EditorState) {
  const raw = (state.data.image || '').trim()
  if (!raw) return ''
  if (/^(?:https?:)?\/\//i.test(raw) || raw.startsWith('data:')) return raw
  if (raw.startsWith('/')) return raw
  const rel = raw.replace(/^\.\//, '')
  const base = state.path.split('/').map(encodeURIComponent).join('/')
  return '/blog-content/' + base + '/' + rel.split('/').map(encodeURIComponent).join('/')
}

export function syncCover(state: EditorState) {
  const img = document.querySelector('#cover-img') as HTMLImageElement | null
  const empty = document.querySelector('#cover-empty') as HTMLElement | null
  if (!img || !empty) return
  const src = coverUrl(state)
  if (!src) {
    img.hidden = true
    img.removeAttribute('src')
    empty.hidden = false
    empty.textContent = t('editor.noCover')
    return
  }
  img.hidden = false
  empty.hidden = true
  img.src = src
  img.onload = () => {
    img.hidden = false
    empty.hidden = true
  }
  img.onerror = () => {
    img.hidden = true
    empty.hidden = false
    empty.textContent = t('editor.coverPreviewFailed')
  }
}

// ---------------- 事件绑定 ----------------

export function bindForm(state: EditorState) {
  const on = (id: string, evt: string, fn: (e: Event) => void) => {
    document.querySelector(`#${id}`)?.addEventListener(evt, fn)
  }
  const textInputs: [string, (v: string) => void][] = [
    ['f-title', (v) => { state.data.title = v; markDirty(state); syncHeader(state) }],
    ['f-pubdate', (v) => { state.data.pubDate = v; markDirty(state) }],
    ['f-slugid', (v) => { state.data.slugId = v; markDirty(state) }],
    ['f-image', (v) => { state.data.image = v; markDirty(state); syncCover(state) }],
    ['f-description', (v) => { state.data.description = v; markDirty(state) }],
    ['f-password', (v) => { state.data.password = v; markDirty(state) }],
  ]
  for (const [id, fn] of textInputs) {
    on(id, 'input', (e) => {
      const field = INPUT_FIELD_MAP[id]
      if (field) delete state.serverErrors[field]
      fn((e.target as HTMLInputElement).value)
    })
  }
  on('f-private', 'change', (e) => {
    setPrivateMode(state, (e.target as HTMLInputElement).checked)
  })
  on('f-draft', 'change', (e) => {
    state.data.draft = (e.target as HTMLInputElement).checked
    markDirty(state)
    syncHeader(state)
  })
  on('f-pintop', 'change', (e) => {
    state.data.pinTop = (e.target as HTMLInputElement).checked ? 1 : 0
    markDirty(state)
    syncHeader(state)
  })
  const md = document.querySelector('#md-editor') as HTMLTextAreaElement
  md.addEventListener('input', () => {
    state.body = md.value
    markDirty(state)
    updateStats(state)
  })
}

export function syncForm(state: EditorState) {
  const set = (id: string, v: string | number | boolean) => {
    const node = document.querySelector(`#${id}`) as HTMLInputElement | null
    if (!node) return
    if (node.type === 'checkbox') node.checked = !!v
    else node.value = String(v ?? '')
  }
  set('f-title', state.data.title)
  set('f-pubdate', state.data.pubDate)
  set('f-slugid', state.data.slugId)
  set('f-image', state.data.image)
  set('f-description', state.data.description)
  set('f-password', state.data.password || '')
  set('f-draft', state.data.draft)
  set('f-pintop', !!state.data.pinTop)
  // 分类是自研下拉：走 .value 才会同步它内部的「已采用」值
  if (infoControls.category) infoControls.category.value = state.data.category || ''
  else set('f-category', state.data.category)
  syncPrivateField(state)
  const md = document.querySelector('#md-editor') as HTMLTextAreaElement | null
  if (md) {
    md.value = state.body
    state.lineNumbers?.refresh()
  }
  syncHeader(state)
  syncCover(state)
  updateStats(state)
  renderEditorValidation(state)
}

// 私密文章开关：关掉时密码框灰显不可输入，password 字段也从 frontmatter 里移除
export function syncPrivateField(state: EditorState) {
  const box = document.querySelector('#f-private') as HTMLInputElement | null
  const input = document.querySelector('#f-password') as HTMLInputElement | null
  if (box) box.checked = state.privateOn
  if (!input) return
  if (!state.privateOn) input.value = ''
  input.disabled = !state.privateOn
  input.placeholder = state.privateOn
    ? t('editor.privatePlaceholderOn')
    : t('editor.privatePlaceholderOff')
}

export function setPrivateMode(state: EditorState, on: boolean) {
  if (state.privateOn === on) return
  state.privateOn = on
  if (on) {
    // 只有开启私密才创建 password 字段，先放一个空值，保存前必须填上
    state.data.password = ''
  } else {
    delete state.data.password
  }
  syncPrivateField(state)
  markDirty(state)
  if (on) (document.querySelector('#f-password') as HTMLInputElement | null)?.focus()
}

// 顶栏左侧：标题、草稿 / 置顶状态、文章路径（配置栏收进弹窗后，这些信息靠顶栏外显）
export function syncHeader(state: EditorState) {
  const title = document.querySelector('#doc-title')
  if (title) title.textContent = state.data.title || state.path.split('/').pop() || t('editor.untitled')
  const chip = document.querySelector('#chip-status') as HTMLElement | null
  if (chip) {
    chip.textContent = state.data.draft ? t('editor.draft') : t('editor.published')
    chip.classList.toggle('is-draft', !!state.data.draft)
    chip.classList.toggle('is-live', !state.data.draft)
  }
  const pin = document.querySelector('#chip-pin') as HTMLElement | null
  if (pin) pin.hidden = !state.data.pinTop
  const path = document.querySelector('#doc-path')
  if (path) path.textContent = state.path
}

export function updateStats(state: EditorState) {
  const count = document.querySelector('#stat-count')
  if (count) count.textContent = t('editor.charCount', { count: state.body.length })
  const lines = document.querySelector('#stat-lines')
  if (lines) lines.textContent = t('editor.lineCount', { count: state.body ? state.body.split('\n').length : 0 })
}

// ---------------- 语言版本切换 ----------------

export function bindTabs(state: EditorState) {
  const tabs = document.querySelector('#lang-tabs')
  if (!tabs) return
  tabs.innerHTML = ''
  for (const lang of ['zh-cn', 'en']) {
    const exists = !!state.detail.files[lang]
    tabs.append(
      el('button', {
        class: 'tab' + (lang === state.lang ? ' active' : '') + (exists ? '' : ' tab-new'),
        onclick: () => switchLang(state, lang),
      }, [`${lang}${exists ? '' : ' ＋'}`]),
    )
  }
}

export function switchLang(state: EditorState, lang: string) {
  if (lang === state.lang) return
  const prevLang = state.lang
  const guard: LeaveGuard = {
    isDirty: () => state.dirty,
    save: () => doSave(state, { navigate: false }),
    discard: () => {
      clearEmergencyDraft(state.path, prevLang)
      state.serverErrors = {}
      state.snapshot = makeSnapshot(state)
      state.dirty = false
    },
  }
  void confirmUnsaved(guard).then((ok) => {
    if (!ok) return
    state.lang = lang
    const file = state.detail.files[lang]
    state.data = file ? { ...file.data } : emptyData(state.path)
    state.body = file ? normalizeBody(file.content) : ''
    // 私密开关跟着语言版本的 frontmatter 走
    state.privateOn = !!state.data.password
    state.serverErrors = {}
    state.conflictBlocked = false
    state.seenExternalHash = null
    state.snapshot = makeSnapshot(state)
    state.dirty = false
    const badge = document.querySelector('#dirty-badge') as HTMLElement | null
    if (badge) badge.hidden = true
    // 自动保存时间属于上一个语言版本，切换后不再展示
    const hint = document.querySelector('#autosave-hint') as HTMLElement | null
    if (hint) hint.hidden = true
    syncForm(state)
    bindTabs(state)
    schedulePreview(state, true)
    checkEmergencyDraft(state)
  })
}

// ---------------- 实时预览 ----------------

export function markDirty(state: EditorState) {
  state.dirty = makeSnapshot(state) !== state.snapshot
  const badge = document.querySelector('#dirty-badge') as HTMLElement | null
  if (badge) badge.hidden = !state.dirty
  renderEditorValidation(state)
  schedulePreview(state)
}
