import { api } from '../../api'
import { el } from '../../dom'
import { toast } from '../../ui'
import { t } from '../../i18n'
import {
  createOverlay,
  formatSize,
  isImageFile,
  mediaRef,
  stripExt,
  videoEmbed,
} from '../../media-shared'
import { formatImageBlocks } from '../../editor-markdown'
import { onlineVideoDirective } from '../../video-embed'
import { openMediaPicker } from '../media-picker'
import { openOnlineVideoDialog } from '../video-dialog'
import { openMusicCardDialog } from '../music-card-dialog'
import type { EditorState } from './state'
import { insertMarkdown } from './editing'
import { markDirty, syncForm } from './form'

// ---------------- 粘贴 / 拖入图片 ----------------

export function setupImagePasteDrop(state: EditorState, root: HTMLElement): () => void {
  const md = document.querySelector('#md-editor') as HTMLTextAreaElement | null
  const pane = root.querySelector('#editor-main') as HTMLElement | null
  const hint = root.querySelector('#editor-drop-hint') as HTMLElement | null
  if (!md) return () => {}
  const editor = md

  function fileList(data: DataTransfer | null): File[] {
    return Array.from(data?.files || []).filter(isImageFile)
  }

  async function uploadAndInsert(files: File[], start: number, end: number) {
    if (!files.length) return
    state.uploading += 1
    toast(t('editor.pasteUploadHint'))
    const blocks: string[] = []
    const names: string[] = []
    try {
      for (const file of files) {
        try {
          const item = await api.mediaUpload(file, 'blog', `${state.path}/images`, 82)
          const ref = item.path ? mediaRef(item, 'blog', state.path) : `./images/${item.name}`
          const alt = item.altName || stripExt(item.name)
          blocks.push(`![${alt}](${ref})`)
          names.push(item.name)
        } catch (e) {
          toast(`${t('editor.uploadFailed')}: ${(e as Error).message}`, 'error')
        }
      }
      if (blocks.length) {
        insertMarkdown(editor, blocks.join('\n\n'), start, end)
        state.body = editor.value
        markDirty(state)
        toast(t('editor.insertedImage', { name: names.join(', ') }))
      }
    } finally {
      state.uploading -= 1
    }
  }

  const onPaste = (e: ClipboardEvent) => {
    const files = fileList(e.clipboardData)
    if (!files.length) return
    e.preventDefault()
    const start = md.selectionStart
    const end = md.selectionEnd
    void uploadAndInsert(files, start, end)
  }

  const hasFileDrag = (e: DragEvent) => Array.from(e.dataTransfer?.types || []).includes('Files')
  const onDragOver = (e: DragEvent) => {
    if (!hasFileDrag(e)) return
    e.preventDefault()
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
    if (hint) hint.hidden = false
  }
  const onDragLeave = (e: DragEvent) => {
    if (!pane) return
    const next = e.relatedTarget as Node | null
    if (next && pane.contains(next)) return
    if (hint) hint.hidden = true
  }
  const onDrop = (e: DragEvent) => {
    if (hint) hint.hidden = true
    const files = fileList(e.dataTransfer)
    if (!files.length) return
    e.preventDefault()
    const start = md.selectionStart
    const end = md.selectionEnd
    void uploadAndInsert(files, start, end)
  }

  md.addEventListener('paste', onPaste)
  pane?.addEventListener('dragenter', onDragOver)
  pane?.addEventListener('dragover', onDragOver)
  pane?.addEventListener('dragleave', onDragLeave)
  pane?.addEventListener('drop', onDrop)
  return () => {
    md.removeEventListener('paste', onPaste)
    pane?.removeEventListener('dragenter', onDragOver)
    pane?.removeEventListener('dragover', onDragOver)
    pane?.removeEventListener('dragleave', onDragLeave)
    pane?.removeEventListener('drop', onDrop)
    if (hint) hint.hidden = true
  }
}

// ---------------- 封面上传（质量滑杆 + 体积预估） ----------------

export function pickFile(state: EditorState) {
  const input = el('input', { type: 'file', accept: 'image/*' })
  input.addEventListener('change', () => {
    const file = input.files?.[0]
    if (!file) return
    openCoverUploadDialog(state, file)
  })
  input.click()
}

export function openCoverUploadDialog(state: EditorState, file: File) {
  let quality = 82
  let estimateTimer = 0
  let estimateSeq = 0
  const { overlay, close } = createOverlay('media-cover-upload', () => {
    window.clearTimeout(estimateTimer)
    estimateSeq++
  })
  const estimateEl = el('div', { class: 'modal-hint' }, [t('common.loading')])
  const qualityLabel = el('span', { class: 'cover-upload-quality-value' }, [String(quality)])
  const slider = el('input', {
    type: 'range',
    min: '40',
    max: '100',
    step: '1',
    value: String(quality),
    class: 'cover-upload-range',
    oninput: (e: Event) => {
      quality = Number((e.target as HTMLInputElement).value)
      qualityLabel.textContent = String(quality)
      scheduleEstimate()
    },
  })
  const submitBtn = el('button', {
    class: 'btn btn-primary',
    type: 'button',
    id: 'cover-upload-submit',
    onclick: () => void submit(),
  }, [t('editor.coverUploadSubmit')])

  function scheduleEstimate() {
    window.clearTimeout(estimateTimer)
    estimateTimer = window.setTimeout(() => void estimate(), 180)
  }

  async function estimate() {
    const seq = ++estimateSeq
    try {
      const res = await api.mediaEstimate(file, quality)
      if (seq !== estimateSeq) return
      estimateEl.textContent = t('editor.coverUploadEstimate', {
        size: formatSize(res.size),
        original: formatSize(res.originalSize),
      })
    } catch {
      if (seq !== estimateSeq) return
      estimateEl.textContent = ''
    }
  }

  async function submit() {
    submitBtn.disabled = true
    submitBtn.textContent = t('editor.uploading')
    try {
      const res = await api.upload(file, state.path, quality)
      state.data.image = res.url
      syncForm(state)
      markDirty(state)
      toast(t('editor.uploadedCover', { name: res.name }))
      close(true)
    } catch (e) {
      toast(`${t('editor.uploadFailed')}: ${(e as Error).message}`, 'error')
      submitBtn.disabled = false
      submitBtn.textContent = t('editor.coverUploadSubmit')
    }
  }

  const dialog = el('div', { class: 'media-dialog media-dialog-sm cover-upload-dialog' }, [
    el('h2', { class: 'modal-title' }, [t('editor.coverUploadTitle')]),
    el('div', { class: 'media-dialog-path' }, [file.name]),
    el('p', { class: 'modal-hint imagebed-note' }, [t('editor.coverUploadHint')]),
    el('label', { class: 'modal-field cover-upload-quality' }, [
      el('span', { class: 'cover-upload-quality-head' }, [
        el('span', {}, [t('editor.coverUploadQuality')]),
        qualityLabel,
      ]),
      slider,
      estimateEl,
    ]),
    el('div', { class: 'modal-actions' }, [
      el('button', { class: 'btn', type: 'button', onclick: () => close() }, [t('common.cancel')]),
      submitBtn,
    ]),
  ])
  overlay.append(dialog)
  document.body.append(overlay)
  scheduleEstimate()
}

// 从媒体库插入正文图片：可一次选多张，按点选顺序写入；选中了文字且只选一张时当作 alt
export function pickMedia(root: HTMLElement, state: EditorState) {
  const md = document.querySelector('#md-editor') as HTMLTextAreaElement | null
  if (!md) return
  const selected = md.value.slice(md.selectionStart, md.selectionEnd).trim()
  openMediaPicker({
    root,
    articleDir: state.path,
    title: t('editor.mediaPickerImages'),
    multiple: true,
    // 正文可以引用其他文章的图片：按当前文章目录生成相对路径
    includeOtherArticles: true,
    onPick: (picked, layout = 'auto') => {
      const blocks = picked.map(({ item, ref }) => {
        const alt = picked.length === 1 && selected
          ? selected
          : item.altName || stripExt(item.name)
        return `![${alt}](${ref})`
      })
      // 多张之间空一行：源码更好读，博客的拼图插件仍会把连续的图片块合并
      insertMarkdown(md, formatImageBlocks(blocks, layout))
    },
  })
}

// 从 media 库插入视频：只列 public 下的视频，片段默认 muted loop playsinline controls
export function pickVideo(root: HTMLElement, state: EditorState) {
  const md = document.querySelector('#md-editor') as HTMLTextAreaElement | null
  if (!md) return
  const start = md.selectionStart
  const end = md.selectionEnd
  openMediaPicker({
    root,
    articleDir: state.path,
    title: t('editor.mediaPickerVideos'),
    multiple: true,
    scopes: ['public'],
    kinds: ['video'],
    onPick: (picked) => {
      const blocks = picked.map(({ item, scope }) => videoEmbed(item, scope, state.path))
      insertMarkdown(md, blocks.join('\n\n'), start, end)
    },
  })
}

// 在线视频：先记录弹窗打开前的光标位置，解析成功后插回原处；直链来源会提示时效性
export function pickOnlineVideo(root: HTMLElement) {
  const md = document.querySelector('#md-editor') as HTMLTextAreaElement | null
  if (!md) return
  const start = md.selectionStart
  const end = md.selectionEnd
  openOnlineVideoDialog({
    root,
    onPick: (video) => {
      const directive = onlineVideoDirective(video)
      if (!directive) {
        throw new Error(t('editor.onlineVideoFailed'))
      }
      insertMarkdown(md, directive, start, end)
      toast(video.temporary ? t('editor.onlineVideoInsertedTemp') : t('editor.onlineVideoInserted'))
    },
  })
}

// 音乐卡片：记录打开弹窗前的选区，选好平台并填写 ID 后插入；网易云保持最短写法
export function pickMusic(root: HTMLElement) {
  const md = document.querySelector('#md-editor') as HTMLTextAreaElement | null
  if (!md) return
  const start = md.selectionStart
  const end = md.selectionEnd
  openMusicCardDialog({
    root,
    onPick: (server, id) => {
      const directive =
        server === 'netease'
          ? `::music{id="${id}"}`
          : `::music{server="${server}" id="${id}"}`
      insertMarkdown(md, directive, start, end)
      toast(t('editor.musicInserted'))
    },
  })
}

// 从媒体库选择封面：只回填 frontmatter 的 image 字段
export function pickCover(root: HTMLElement, state: EditorState) {
  openMediaPicker({
    root,
    articleDir: state.path,
    title: t('editor.coverPickerTitle'),
    multiple: false,
    onPick: (picked) => {
      const first = picked[0]
      if (!first) return
      state.data.image = first.ref
      syncForm(state)
      markDirty(state)
      toast(t('editor.coverPicked', { name: first.item.name }))
    },
  })
}
