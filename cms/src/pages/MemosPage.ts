import { api } from '../api'
import type { MemoList, MemoSummary } from '../types'
import { el } from '../dom'
import { toast } from '../ui'
import { closeActiveOverlays, createOverlay } from '../media-shared'
import { createDatePicker } from '../date-picker'
import { pageHeader } from './header'

interface AppRoot extends HTMLElement {
  __cleanup?: () => void
}

interface ListView {
  memos: MemoSummary[]
  query: string
}

// 碎碎念页面：本地数据的列表 + 弹窗编辑器（日期 / Markdown / 实时预览 / 图片上传）。
// 只有 config 里 enable 打开且 provider 为 local 时才会显示入口；远程 memos-api 不在这里编辑。
export async function renderMemos(root: HTMLElement) {
  let status: MemoList
  try {
    status = await api.memos()
  } catch (e) {
    root.append(el('div', { class: 'cms-error' }, [(e as Error).message]))
    return
  }

  const view: ListView = { memos: status.memos, query: '' }
  const listEl = el('div', { class: 'article-list', id: 'memo-list' })
  const countEl = el('span', { class: 'cms-count' })
  const search = el('input', {
    class: 'input input-search',
    id: 'memo-search',
    type: 'search',
    placeholder: '搜索内容 / 日期 / 文件名…',
  })
  search.addEventListener('input', () => {
    view.query = search.value.trim().toLowerCase()
    renderList()
  })

  const newBtn = el(
    'button',
    {
      class: 'btn btn-primary',
      id: 'memo-new',
      type: 'button',
      onclick: () => openEditor(),
    },
    ['＋ 新建碎碎念'],
  )

  root.append(
    pageHeader('memos', newBtn),
    el('main', { class: 'cms-main' }, [
      el('div', { class: 'cms-toolbar' }, [search, countEl]),
      listEl,
    ]),
  )

  // 换路由时把打开着的弹窗关掉（overlay 在 app 里会被一起清掉，但 Esc 监听还在）
  ;(root as AppRoot).__cleanup = () => closeActiveOverlays()

  if (!status.editable) {
    newBtn.disabled = true
    search.disabled = true
    countEl.remove()
    listEl.replaceWith(
      el('div', { class: 'cms-empty' }, [
        `碎碎念当前不可编辑：${status.enabled ? `数据源是 ${status.provider}` : '开关未打开'}。`,
        el('p', { class: 'memo-notice-line' }, [
          '请到「网站配置 → 碎碎念」打开开关，并把 provider 设为 local。',
        ]),
        el('a', { class: 'btn', href: '#/config' }, ['去网站配置']),
      ]),
    )
    return
  }

  function renderList() {
    const needle = view.query
    const filtered = needle
      ? view.memos.filter((memo) =>
          `${memo.date} ${memo.file} ${memo.content}`.toLowerCase().includes(needle),
        )
      : view.memos

    countEl.textContent = `${filtered.length} 条`
    listEl.textContent = ''
    if (!filtered.length) {
      listEl.append(
        el('div', { class: 'cms-empty' }, [
          view.memos.length ? '没有匹配的碎碎念' : '还没有碎碎念，点右上角新建一条',
        ]),
      )
      return
    }
    for (const memo of filtered) listEl.append(memoCard(memo))
  }

  function memoCard(memo: MemoSummary) {
    return el('div', { class: 'article-card memo-admin-card' }, [
      el('div', { class: 'article-card-head' }, [
        el('span', { class: 'memo-admin-date' }, [memo.date]),
        el('div', { class: 'memo-admin-actions' }, [
          el('button', { class: 'btn btn-sm', type: 'button', onclick: () => openEditor(memo) }, ['编辑']),
          el(
            'button',
            {
              class: 'btn btn-sm btn-danger',
              type: 'button',
              onclick: () => void remove(memo),
            },
            ['删除'],
          ),
        ]),
      ]),
      el('p', { class: 'article-card-desc memo-admin-excerpt' }, [excerpt(memo.content)]),
      el('div', { class: 'article-card-meta' }, [
        el('span', { class: 'article-card-path' }, [memo.file]),
        el('span', {}, [`${memo.words} 字`]),
      ]),
    ])
  }

  async function remove(memo: MemoSummary) {
    if (!window.confirm(`删除 ${memo.file}？此操作不可撤销。`)) return
    try {
      await api.removeMemo(memo.file)
      toast('已删除')
      await reload()
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }

  async function reload() {
    const next = await api.memos().catch(() => null)
    if (!next) return
    view.memos = next.memos
    renderList()
  }

  function openEditor(memo?: MemoSummary) {
    const isNew = !memo
    // 日期：自研日历（原生 input[type=date] 的日期面板样式跟这里不搭）
    const datePicker = createDatePicker({
      id: 'memo-date',
      class: 'memo-date-input',
      value: memo?.date ?? today(),
    })
    const dateInput = datePicker.input
    const textarea = el('textarea', {
      class: 'memo-editor',
      id: 'memo-editor',
      spellcheck: false,
      placeholder: '写点什么…\n\n支持基础 Markdown：**加粗**、*斜体*、[链接](https://)、图片、引用与代码块',
    }) as HTMLTextAreaElement
    textarea.value = memo?.content ?? ''

    const previewStatus = el('span', { class: 'preview-status', id: 'memo-preview-status' })
    const frame = el('iframe', {
      class: 'preview-frame',
      id: 'memo-preview-frame',
      sandbox: 'allow-scripts',
      title: '碎碎念预览',
    }) as HTMLIFrameElement

    const saveBtn = el(
      'button',
      { class: 'btn btn-primary', id: 'memo-save', type: 'button', onclick: () => void save() },
      ['保存'],
    ) as HTMLButtonElement
    const cancelBtn = el(
      'button',
      { class: 'btn', type: 'button', onclick: () => requestClose() },
      ['取消'],
    )
    const deleteBtn = memo
      ? el(
          'button',
          {
            class: 'btn btn-danger',
            type: 'button',
            onclick: () => void removeFromEditor(memo),
          },
          ['删除'],
        )
      : null

    // 图片上传：文件先落到 src/content/memos/images/，再把相对引用插到光标处
    const fileInput = el('input', { type: 'file', accept: 'image/*', hidden: true }) as HTMLInputElement
    const uploadBtn = el(
      'button',
      { class: 'btn btn-sm memo-tool', type: 'button', title: '上传图片并插入引用' },
      ['图片'],
    ) as HTMLButtonElement
    uploadBtn.addEventListener('click', () => fileInput.click())
    fileInput.addEventListener('change', () => void uploadImage())

    const toolbar = el('div', { class: 'memo-toolbar' }, [
      el('button', { class: 'btn btn-sm memo-tool', type: 'button', title: '加粗', onclick: () => wrapSelection('**', '**') }, ['B']),
      el('button', { class: 'btn btn-sm memo-tool', type: 'button', title: '斜体', onclick: () => wrapSelection('*', '*') }, ['I']),
      el('button', { class: 'btn btn-sm memo-tool', type: 'button', title: '行内代码', onclick: () => wrapSelection('`', '`') }, ['</>']),
      el('button', { class: 'btn btn-sm memo-tool', type: 'button', title: '引用（逐行加 >）', onclick: () => prefixLines('> ') }, ['引用']),
      el('button', { class: 'btn btn-sm memo-tool', type: 'button', title: '链接', onclick: () => wrapSelection('[', '](https://)') }, ['链接']),
      uploadBtn,
    ])

    const dialog = el('div', {
      class: 'memo-dialog',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'memo-dialog-title',
    }, [
      el('div', { class: 'memo-dialog-head' }, [
        el('h2', { class: 'modal-title', id: 'memo-dialog-title' }, [isNew ? '新建碎碎念' : '编辑碎碎念']),
        el('label', { class: 'memo-date-field' }, ['日期', datePicker]),
        el('span', { class: 'memo-head-spacer' }),
        previewStatus,
        cancelBtn,
        deleteBtn,
        saveBtn,
      ]),
      el('div', { class: 'memo-dialog-body' }, [
        el('div', { class: 'memo-editor-pane' }, [toolbar, textarea, fileInput]),
        el('div', { class: 'memo-preview-pane' }, [frame]),
      ]),
    ])

    let closed = false
    let busy = false
    let previewTimer = 0
    let previewSeq = 0
    let previewStyle = ''
    let previewReady = false
    let snapshot = stateOf()
    let dirty = false

    function stateOf() {
      return JSON.stringify({ date: dateInput.value, content: textarea.value })
    }

    function syncDirty() {
      dirty = stateOf() !== snapshot
    }

    function requestClose() {
      if (closed) return
      if (dirty && !window.confirm('有未保存的修改，确定关闭？')) return
      close(true)
    }

    function cleanup() {
      closed = true
      window.clearTimeout(previewTimer)
      previewSeq++
      datePicker.closePanel()
      document.removeEventListener('keydown', onKey)
    }

    const { overlay, close } = createOverlay('memo-overlay', cleanup, () => {
      if (!dirty) return true
      return window.confirm('有未保存的修改，确定关闭？')
    })

    overlay.append(dialog)
    document.body.append(overlay)

    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        void save()
      }
    }
    document.addEventListener('keydown', onKey)

    textarea.addEventListener('input', () => {
      syncDirty()
      schedulePreview()
    })
    // 日期不参与预览内容，但改了要重新计算「是否有未保存改动」
    dateInput.addEventListener('change', syncDirty)

    frame.addEventListener('load', () => {
      previewReady = true
    })

    function schedulePreview(immediate = false) {
      window.clearTimeout(previewTimer)
      previewTimer = window.setTimeout(() => void renderPreview(), immediate ? 0 : 400)
    }

    function paint(res: Awaited<ReturnType<typeof api.preview>>) {
      if (previewReady && previewStyle === res.style) {
        frame.contentWindow?.postMessage({ type: 'cms-render', html: res.html }, '*')
        return
      }
      previewStyle = res.style
      previewReady = false
      frame.srcdoc = res.doc
    }

    async function renderPreview() {
      const seq = ++previewSeq
      previewStatus.textContent = '渲染中…'
      try {
        const res = await api.preview({
          data: { date: dateInput.value },
          body: textarea.value,
          base: '',
          lang: 'zh-cn',
          scope: 'memos',
        })
        if (closed || seq !== previewSeq) return
        paint(res)
        previewStatus.textContent = '✓ 已更新'
      } catch (e) {
        if (closed || seq !== previewSeq) return
        previewStyle = ''
        previewReady = false
        previewStatus.textContent = '✗ 渲染失败'
        frame.srcdoc =
          `<html><body style="font-family:system-ui;padding:24px;color:#dc2626">` +
          escapeHtml((e as Error).message) +
          '</body></html>'
      }
    }

    function wrapSelection(before: string, after: string) {
      const start = textarea.selectionStart
      const end = textarea.selectionEnd
      const selected = textarea.value.slice(start, end)
      const collapsed = start === end
      textarea.setRangeText(before + selected + after, start, end, 'end')
      if (collapsed) {
        textarea.setSelectionRange(start + before.length, start + before.length)
      }
      textarea.dispatchEvent(new Event('input', { bubbles: true }))
      textarea.focus()
    }

    function prefixLines(prefix: string) {
      const start = textarea.selectionStart
      const end = textarea.selectionEnd
      const lineStart = textarea.value.lastIndexOf('\n', start - 1) + 1
      const block = textarea.value.slice(lineStart, end)
      const prefixed = block
        .split('\n')
        .map((line) => prefix + line)
        .join('\n')
      textarea.setRangeText(prefixed, lineStart, end, 'end')
      textarea.dispatchEvent(new Event('input', { bubbles: true }))
      textarea.focus()
    }

    async function uploadImage() {
      const file = fileInput.files?.[0]
      fileInput.value = ''
      if (!file) return
      uploadBtn.disabled = true
      try {
        const res = await api.uploadMemo(file)
        const start = textarea.selectionStart
        textarea.setRangeText(res.markdown, start, textarea.selectionEnd, 'end')
        textarea.dispatchEvent(new Event('input', { bubbles: true }))
        textarea.focus()
        toast('图片已插入')
      } catch (e) {
        toast((e as Error).message, 'error')
      } finally {
        uploadBtn.disabled = false
      }
    }

    async function save() {
      if (busy || closed) return
      const date = dateInput.value
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        toast('请选择日期', 'error')
        dateInput.focus()
        return
      }
      if (!textarea.value.trim()) {
        toast('碎碎念内容不能为空', 'error')
        textarea.focus()
        return
      }

      busy = true
      saveBtn.disabled = true
      try {
        if (memo) await api.saveMemo(memo.file, { date, content: textarea.value })
        else await api.createMemo({ date, content: textarea.value })
        dirty = false
        close(true)
        toast('已保存')
        await reload()
      } catch (e) {
        toast((e as Error).message, 'error')
      } finally {
        busy = false
        saveBtn.disabled = false
      }
    }

    async function removeFromEditor(item: MemoSummary) {
      if (!window.confirm(`删除 ${item.file}？此操作不可撤销。`)) return
      try {
        await api.removeMemo(item.file)
        dirty = false
        close(true)
        toast('已删除')
        await reload()
      } catch (e) {
        toast((e as Error).message, 'error')
      }
    }

    // 初始预览与焦点
    schedulePreview(true)
    textarea.focus()
  }

  renderList()
}

function today(): string {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

function excerpt(content: string): string {
  const text = content
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^:::.*$/gm, ' ')
    .replace(/::[\w-]+\[[^\]]*\]/g, ' ')
    .replace(/::[\w-]+\{[^}]*\}/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '[图片]')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_~`|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return text.length > 140 ? `${text.slice(0, 140)}…` : text
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] as string
  })
}
