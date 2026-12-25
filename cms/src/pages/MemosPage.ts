import { api } from '../api'
import type { MemoList, MemoSummary } from '../types'
import { el } from '../dom'
import { toast } from '../ui'
import { closeActiveOverlays, createOverlay, isImageFile } from '../media-shared'
import { createDatePicker } from '../date-picker'
import { attachLineNumbers, type LineNumbersHandle } from '../line-numbers'
import { t } from '../i18n'
import { pageHeader } from './header'
import { writeTextUndoable } from '../text-write'
import { openHistoryDialog } from '../history-dialog'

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
    placeholder: t('memos.searchPlaceholder'),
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
    [t('memos.new')],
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
        status.enabled
          ? t('memos.notEditableProvider', { provider: status.provider })
          : t('memos.notEditableDisabled'),
        el('p', { class: 'memo-notice-line' }, [
          t('memos.notEditableHint'),
        ]),
        el('a', { class: 'btn', href: '#/config' }, [t('memos.goConfig')]),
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

    countEl.textContent = t('memos.count', { count: filtered.length })
    listEl.textContent = ''
    if (!filtered.length) {
      listEl.append(
        el('div', { class: 'cms-empty' }, [
          view.memos.length ? t('memos.emptySearch') : t('memos.empty'),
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
          el('button', { class: 'btn btn-sm', type: 'button', onclick: () => openEditor(memo) }, [t('memos.edit')]),
          el(
            'button',
            {
              class: 'btn btn-sm btn-danger',
              type: 'button',
              onclick: () => void remove(memo),
            },
            [t('common.delete')],
          ),
        ]),
      ]),
      el('p', { class: 'article-card-desc memo-admin-excerpt' }, [excerpt(memo.content)]),
      el('div', { class: 'article-card-meta' }, [
        el('span', { class: 'article-card-path' }, [memo.file]),
        el('span', {}, [t('memos.words', { count: memo.words })]),
      ]),
    ])
  }

  async function remove(memo: MemoSummary) {
    if (!window.confirm(t('memos.deleteConfirm', { file: memo.file }))) return
    try {
      await api.removeMemo(memo.file)
      toast(t('memos.deleted'))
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
      placeholder: t('memos.placeholder'),
    }) as HTMLTextAreaElement
    textarea.value = memo?.content ?? ''

    const previewStatus = el('span', { class: 'preview-status', id: 'memo-preview-status' })
    const frame = el('iframe', {
      class: 'preview-frame',
      id: 'memo-preview-frame',
      sandbox: 'allow-scripts',
      title: t('memos.previewTitle'),
    }) as HTMLIFrameElement

    const saveBtn = el(
      'button',
      { class: 'btn btn-primary', id: 'memo-save', type: 'button', onclick: () => void save() },
      [t('common.save')],
    ) as HTMLButtonElement
    const cancelBtn = el(
      'button',
      { class: 'btn', type: 'button', onclick: () => requestClose() },
      [t('common.cancel')],
    )
    const deleteBtn = memo
      ? el(
          'button',
          {
            class: 'btn btn-danger',
            type: 'button',
            onclick: () => void removeFromEditor(memo),
          },
          [t('common.delete')],
        )
      : null
    const historyBtn = memo
      ? el(
          'button',
          {
            class: 'btn btn-sm',
            type: 'button',
            onclick: () => openMemoHistory(),
          },
          [t('memos.history')],
        )
      : null

    // 图片上传：文件先落到 src/content/memos/images/，再把相对引用插到光标处
    const fileInput = el('input', { type: 'file', accept: 'image/*', hidden: true }) as HTMLInputElement
    const uploadBtn = el(
      'button',
      { class: 'btn btn-sm memo-tool', type: 'button', title: t('memos.uploadTooltip') },
      [t('memos.image')],
    ) as HTMLButtonElement
    uploadBtn.addEventListener('click', () => fileInput.click())
    fileInput.addEventListener('change', () => void uploadImage())

    const toolbar = el('div', { class: 'memo-toolbar' }, [
      el('button', { class: 'btn btn-sm memo-tool', type: 'button', title: t('memos.bold'), onclick: () => wrapSelection('**', '**') }, ['B']),
      el('button', { class: 'btn btn-sm memo-tool', type: 'button', title: t('memos.italic'), onclick: () => wrapSelection('*', '*') }, ['I']),
      el('button', { class: 'btn btn-sm memo-tool', type: 'button', title: t('memos.inlineCode'), onclick: () => wrapSelection('`', '`') }, ['</>']),
      el('button', { class: 'btn btn-sm memo-tool', type: 'button', title: t('memos.quoteTooltip'), onclick: () => prefixLines('> ') }, [t('memos.quote')]),
      el('button', { class: 'btn btn-sm memo-tool', type: 'button', title: t('memos.link'), onclick: () => wrapSelection('[', '](https://)') }, [t('memos.link')]),
      uploadBtn,
    ])

    const dialog = el('div', {
      class: 'memo-dialog',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'memo-dialog-title',
    }, [
      el('div', { class: 'memo-dialog-head' }, [
        el('h2', { class: 'modal-title', id: 'memo-dialog-title' }, [isNew ? t('memos.newTitle') : t('memos.editTitle')]),
        el('label', { class: 'memo-date-field' }, [t('memos.date'), datePicker]),
        el('span', { class: 'memo-head-spacer' }),
        previewStatus,
        historyBtn,
        cancelBtn,
        deleteBtn,
        saveBtn,
      ]),
      el('div', { class: 'memo-dialog-body' }, [
        el('div', { class: 'memo-editor-pane' }, [
          toolbar,
          textarea,
          fileInput,
          el('div', { class: 'memo-drop-hint', id: 'memo-drop-hint', hidden: true }, [t('memos.dropHint')]),
        ]),
        el('div', { class: 'memo-preview-pane' }, [frame]),
      ]),
    ])

    let closed = false
    let busy = false
    let previewTimer = 0
    let previewSeq = 0
    let previewStyle = ''
    let previewReady = false
    let lineNumbers: LineNumbersHandle | null = null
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
      if (dirty && !window.confirm(t('memos.unsavedConfirm'))) return
      close(true)
    }

    function cleanup() {
      closed = true
      window.clearTimeout(previewTimer)
      previewSeq++
      datePicker.closePanel()
      lineNumbers?.destroy()
      lineNumbers = null
      document.removeEventListener('keydown', onKey)
    }

    const { overlay, close } = createOverlay('memo-overlay', cleanup, () => {
      if (!dirty) return true
      return window.confirm(t('memos.unsavedConfirm'))
    })

    overlay.append(dialog)
    document.body.append(overlay)
    lineNumbers = attachLineNumbers(textarea)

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

    // 粘贴 / 拖入图片：走同一个上传接口，写入用可撤销的 execCommand
    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files || []).filter(isImageFile)
      if (!files.length) return
      e.preventDefault()
      const start = textarea.selectionStart
      const end = textarea.selectionEnd
      void uploadAndInsertFiles(files, start, end)
    }
    textarea.addEventListener('paste', onPaste)

    const pane = textarea.closest('.memo-editor-pane') as HTMLElement | null
    const dropHint = () => document.querySelector('#memo-drop-hint') as HTMLElement | null
    const hasFileDrag = (e: DragEvent) => Array.from(e.dataTransfer?.types || []).includes('Files')
    const onDragOver = (e: DragEvent) => {
      if (!hasFileDrag(e)) return
      e.preventDefault()
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
      const hint = dropHint()
      if (hint) hint.hidden = false
    }
    const onDragLeave = (e: DragEvent) => {
      if (!pane) return
      const next = e.relatedTarget as Node | null
      if (next && pane.contains(next)) return
      const hint = dropHint()
      if (hint) hint.hidden = true
    }
    const onDrop = (e: DragEvent) => {
      const hint = dropHint()
      if (hint) hint.hidden = true
      const files = Array.from(e.dataTransfer?.files || []).filter(isImageFile)
      if (!files.length) return
      e.preventDefault()
      const start = textarea.selectionStart
      const end = textarea.selectionEnd
      void uploadAndInsertFiles(files, start, end)
    }
    pane?.addEventListener('dragenter', onDragOver)
    pane?.addEventListener('dragover', onDragOver)
    pane?.addEventListener('dragleave', onDragLeave)
    pane?.addEventListener('drop', onDrop)

    function openMemoHistory() {
      if (!memo) return
      openHistoryDialog({
        root: document.body,
        kind: 'memo',
        path: memo.file,
        title: t('memos.historyTitle', { file: memo.file }),
        onRestore: (snapshot) => {
          if (snapshot.date) datePicker.value = snapshot.date
          textarea.value = snapshot.body ?? snapshot.content ?? ''
          syncDirty()
          schedulePreview(true)
          textarea.focus()
        },
      })
    }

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
      if (!res.doc) {
        previewStyle = ''
        previewReady = false
        schedulePreview(true)
        return
      }
      previewStyle = res.style
      previewReady = false
      frame.srcdoc = res.doc
    }

    async function renderPreview() {
      const seq = ++previewSeq
      previewStatus.textContent = t('memos.rendering')
      try {
        const res = await api.preview({
          data: { date: dateInput.value },
          body: textarea.value,
          base: '',
          lang: 'zh-cn',
          scope: 'memos',
          style: previewStyle || undefined,
        })
        if (closed || seq !== previewSeq) return
        paint(res)
        previewStatus.textContent = t('memos.rendered')
      } catch (e) {
        if (closed || seq !== previewSeq) return
        previewStyle = ''
        previewReady = false
        previewStatus.textContent = t('memos.renderFailed')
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
      const text = before + selected + after
      const caret = collapsed ? start + before.length : start + text.length
      writeTextUndoable(textarea, { start, end, text }, { start: caret, end: caret })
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
      const caret = lineStart + prefixed.length
      writeTextUndoable(textarea, { start: lineStart, end, text: prefixed }, { start: caret, end: caret })
    }

    async function uploadAndInsertFiles(files: File[], start: number, end: number) {
      if (!files.length) return
      toast(t('memos.uploading'))
      const parts: string[] = []
      for (const file of files) {
        try {
          const res = await api.uploadMemo(file)
          parts.push(res.markdown)
        } catch (e) {
          toast((e as Error).message, 'error')
        }
      }
      if (!parts.length) return
      const text = parts.join('\n\n')
      writeTextUndoable(
        textarea,
        { start, end, text },
        { start: start + text.length, end: start + text.length },
      )
      toast(t('memos.imageInserted'))
    }

    async function uploadImage() {
      const file = fileInput.files?.[0]
      fileInput.value = ''
      if (!file) return
      uploadBtn.disabled = true
      try {
        await uploadAndInsertFiles([file], textarea.selectionStart, textarea.selectionEnd)
      } finally {
        uploadBtn.disabled = false
      }
    }

    async function save() {
      if (busy || closed) return
      const date = dateInput.value
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        toast(t('memos.dateRequired'), 'error')
        dateInput.focus()
        return
      }
      if (!textarea.value.trim()) {
        toast(t('memos.contentRequired'), 'error')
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
        toast(t('memos.saved'))
        await reload()
      } catch (e) {
        toast((e as Error).message, 'error')
      } finally {
        busy = false
        saveBtn.disabled = false
      }
    }

    async function removeFromEditor(item: MemoSummary) {
      if (!window.confirm(t('memos.deleteConfirm', { file: item.file }))) return
      try {
        await api.removeMemo(item.file)
        dirty = false
        close(true)
        toast(t('memos.deleted'))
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
    .replace(/!\[[^\]]*\]\([^)]*\)/g, t('memos.imageAlt'))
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
