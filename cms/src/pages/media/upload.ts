import { api } from '../../api'
import type {
  ImageBedUpload,
  MediaArticleTarget,
  MediaEstimate,
  MediaItem,
  MediaKind,
  MediaScope,
} from '../../types'
import { el } from '../../dom'
import { createSelect, type SelectControl } from '../../select'
import { toast } from '../../ui'
import { t } from '../../i18n'
import {
  copyText,
  createOverlay,
  formatSize,
  isMediaFile,
  markdownFor,
  mediaKindOfFile,
  stripExt,
} from '../../media-shared'
import { memosEditable } from '../../memo-status'
import type { MediaContext } from './state'
import { openImageBedSettings as openImageBedSettingsImpl } from './imagebed'

type QueueStatus = 'pending' | 'uploading' | 'done' | 'duplicate' | 'error'

/** 上传目标：两个本地范围 + 图床（图床只上传，不在媒体库里浏览） */
type UploadTarget = MediaScope | 'imagebed'

interface QueueItem {
  id: number
  file: File
  url: string
  name: string
  size: number
  kind: MediaKind
  status: QueueStatus
  error?: string
  result?: MediaItem
}

interface UploadResult {
  key: string
  name: string
  kind: MediaKind
  /** 预览地址（本地图片走 /api/media/file，外链直接用原地址） */
  url: string
  markdown: string
  /** 本地图片的路径；外链为空 */
  path: string
  note: string
}

function statusText(status: QueueStatus) {
  if (status === 'pending') return t('media.statusPending')
  if (status === 'uploading') return t('media.uploading')
  if (status === 'done') return t('media.statusDone')
  if (status === 'duplicate') return t('media.statusDuplicate')
  return t('media.statusError')
}

export async function openUploadModal(
  ctx: MediaContext,
  opts: { scope: MediaScope; dir?: string; files?: File[] },
) {
  const state = ctx.state
  const root = ctx.root
  const load = () => ctx.load()
  const loadHost = () => ctx.loadHost()
  const setScope = (scope: MediaScope) => ctx.setScope(scope)
  const showDuplicate = (item: MediaItem) => ctx.showDuplicate(item)
  const openImageBedSettings = (onSaved?: () => void) => openImageBedSettingsImpl(ctx, onSaved)
  let targetScope: UploadTarget = opts.scope
  let targetDirValue = ''
  let uploading = false
  let seq = 0
  let quality = 82
  let estimateTimer = 0
  let estimateSeq = 0
  let estimating = false
  const queue: QueueItem[] = []
  const results: UploadResult[] = []
  const estimates = new Map<number, MediaEstimate>()
  const estimateCache = new Map<string, MediaEstimate>()
  // public 上传目标目录：当前页若是博客图片，需要单独取一次 public 的目录列表（含 videos）
  let publicDirs: string[] | null = state.list?.scope === 'public' ? [...state.list.dirs] : null

  // 目标选择
  const targetSelect: SelectControl = createSelect({
    id: 'upload-target',
    title: t('media.uploadTargetTitle'),
    options: [{ value: '', label: t('common.loading') }],
    search: true,
    searchPlaceholder: t('media.uploadTargetSearchPlaceholder'),
    onChange: (value: string) => {
      targetDirValue = value
      syncTargetHint()
    },
  })

  const blogTab = el('button', { class: 'media-tab', type: 'button' }, [t('media.uploadBlogTab')])
  const publicTab = el('button', { class: 'media-tab', type: 'button' }, ['public'])
  const memoTab = el('button', { class: 'media-tab', type: 'button' }, [t('media.tabMemos')])
  memoTab.hidden = !memosEditable()
  const hostTab = el('button', {
    class: 'media-tab',
    type: 'button',
    title: t('media.uploadHostTabTitle'),
  }, [t('media.imagebedTab')])
  const targetHint = el('div', { class: 'media-target-hint' })
  const hostSetupBtn = el('button', {
    class: 'btn btn-sm media-host-setup',
    type: 'button',
    hidden: true,
    onclick: () => openImageBedSettings(() => {
      void loadHost().then(() => syncTargets())
    }),
  }, [t('media.configureImagebed')])

  function finalDir() {
    if (targetScope === 'blog') return targetDirValue ? `${targetDirValue}/images` : ''
    return targetDirValue
  }

  const pendingImages = () => queue.filter((q) => q.status === 'pending' && q.kind === 'image')
  const pendingVideos = () => queue.filter((q) => q.status === 'pending' && q.kind === 'video')

  function syncTargetHint() {
    if (targetScope === 'imagebed') {
      const configured = !!state.host?.configured
      targetHint.textContent = configured
        ? t('media.imagebedTargetHint', { label: state.host?.label || '' })
        : t('media.imagebedNotConfiguredHint')
      hostSetupBtn.hidden = configured
      return
    }
    hostSetupBtn.hidden = true
    if (targetScope === 'memos') {
      targetHint.textContent = t('media.uploadMemoHint')
      return
    }
    const dir = finalDir()
    const base = targetScope === 'blog' ? 'src/content/blog/' : 'public/'
    targetHint.textContent = dir
      ? t('media.saveToPath', { path: `${base}${dir}/` })
      : targetScope === 'blog'
        ? t('media.chooseArticleHint')
        : t('media.saveToPublicRoot')
  }

  function syncTargets(preselect?: string) {
    const list = state.list
    blogTab.classList.toggle('active', targetScope === 'blog')
    publicTab.classList.toggle('active', targetScope === 'public')
    memoTab.classList.toggle('active', targetScope === 'memos')
    hostTab.classList.toggle('active', targetScope === 'imagebed')
    targetSelect.disabled = uploading || targetScope === 'imagebed'
    if (targetScope === 'imagebed') {
      targetSelect.setOptions(
        [{ value: '', label: state.host?.configured ? state.host.label : t('media.imagebedNotConfigured') }],
        '',
      )
      targetDirValue = ''
      syncTargetHint()
      syncFooter()
      return
    }
    if (targetScope === 'memos') {
      targetSelect.setOptions([{ value: '', label: t('media.memosImagesDir') }], '')
      targetDirValue = ''
      syncTargetHint()
      syncFooter()
      return
    }
    if (targetScope === 'blog') {
      const articles: MediaArticleTarget[] = list?.articles ?? []
      targetSelect.setOptions(
        articles.length
          ? articles.map((a) => ({ value: a.dir, label: a.title ? t('media.articleOptionLabel', { title: a.title, dir: a.dir }) : a.dir }))
          : [{ value: '', label: t('media.noArticlesCreateFirst') }],
        preselect && articles.some((a) => a.dir === preselect) ? preselect : articles[0]?.dir ?? '',
      )
    } else {
      const dirs = publicDirs?.length ? publicDirs : ['videos']
      const options = dirs.includes('videos') ? dirs : ['videos', ...dirs]
      targetSelect.setOptions(
        [{ value: '', label: t('media.publicRoot') }, ...options.map((d) => ({ value: d, label: d }))],
        preselect ?? '',
      )
    }
    targetDirValue = targetSelect.value
    syncTargetHint()
    syncFooter()
  }

  blogTab.addEventListener('click', () => {
    if (uploading) return
    targetScope = 'blog'
    syncTargets(opts.dir)
  })
  publicTab.addEventListener('click', () => {
    if (uploading) return
    targetScope = 'public'
    syncTargets()
  })
  memoTab.addEventListener('click', () => {
    if (uploading) return
    targetScope = 'memos'
    syncTargets()
  })
  hostTab.addEventListener('click', () => {
    if (uploading) return
    targetScope = 'imagebed'
    syncTargets()
  })

  // 压缩质量 + 预估大小（与上传使用同一套 sharp 参数）
  const qualityValue = el('span', { class: 'media-quality-value' }, ['82'])
  const estimateSummary = el('div', { class: 'media-estimate-summary' }, [t('media.estimateInitial')])
  const qualityInput = el('input', {
    class: 'media-quality-range',
    type: 'range',
    min: '40',
    max: '100',
    step: '1',
    value: '82',
    'aria-label': t('media.compressQuality'),
    oninput: () => applyQuality(),
  }) as HTMLInputElement
  const qualityBox = el('div', { class: 'media-compress' }, [
    el('div', { class: 'media-compress-head' }, [
      el('span', { class: 'media-compress-label' }, [t('media.compressQuality')]),
      qualityValue,
    ]),
    qualityInput,
    el('div', { class: 'modal-hint' }, [
      t('media.compressHint'),
    ]),
    estimateSummary,
  ])

  function applyQuality() {
    quality = Math.min(100, Math.max(40, Number(qualityInput.value) || 82))
    qualityValue.textContent = String(quality)
    // 掉质量后旧预估作废，避免 320ms 防抖窗口里还显示上一档的大小
    estimateSeq++
    for (const item of pendingImages()) estimates.delete(item.id)
    if (!pendingImages().length) estimating = false
    scheduleEstimate()
    updateEstimateSummary()
  }

  function estimateKey(item: QueueItem) {
    return `${item.file.name}:${item.file.size}:${item.file.lastModified}:${quality}`
  }

  function scheduleEstimate(delay = 320) {
    clearTimeout(estimateTimer)
    if (!pendingImages().length) {
      estimating = false
      updateEstimateSummary()
      return
    }
    // 防抖窗口里也显示「预估中」，避免刚拖入图片时闪一下「失败」
    estimating = true
    updateEstimateSummary()
    estimateTimer = window.setTimeout(() => void runEstimate(), delay)
  }

  // 逐个问服务端要「压缩后大小」：只读内存、不写盘，所以预估与真正上传的结果一致
  async function runEstimate() {
    const pending = pendingImages()
    if (!pending.length || uploading) return
    const run = ++estimateSeq
    estimating = true
    renderQueue()
    updateEstimateSummary()
    syncFooter()
    for (const item of pending) {
      const key = estimateKey(item)
      const cached = estimateCache.get(key)
      if (cached) {
        estimates.set(item.id, cached)
        continue
      }
      try {
        const res = await api.mediaEstimate(item.file, quality)
        if (run !== estimateSeq) return
        estimateCache.set(key, res)
        estimates.set(item.id, res)
      } catch {
        if (run !== estimateSeq) return
        estimates.delete(item.id)
      }
      renderQueue()
      updateEstimateSummary()
    }
    if (run !== estimateSeq) return
    estimating = false
    renderQueue()
    updateEstimateSummary()
    syncFooter()
  }

  function updateEstimateSummary() {
    const pending = queue.filter((q) => q.status === 'pending')
    const images = pendingImages()
    const videoCount = pendingVideos().length
    if (!pending.length) {
      estimateSummary.textContent = queue.some((q) => q.kind === 'video')
        ? t('media.videoNotCompressed')
        : t('media.estimateInitial')
      estimateSummary.classList.remove('is-ready')
      return
    }
    if (!images.length) {
      estimateSummary.textContent = t('media.videosNotCompressed', { count: videoCount })
      estimateSummary.classList.remove('is-ready')
      return
    }
    const ready = images
      .map((q) => estimates.get(q.id))
      .filter((e): e is MediaEstimate => !!e)
    if (estimating) {
      estimateSummary.textContent = t('media.estimating', { ready: ready.length, total: images.length })
      estimateSummary.classList.remove('is-ready')
      return
    }
    if (ready.length < images.length) {
      estimateSummary.textContent = t('media.estimateFailed', { count: images.length - ready.length })
      estimateSummary.classList.remove('is-ready')
      return
    }
    const totalSize = ready.reduce((sum, e) => sum + e.size, 0)
    const totalOriginal = ready.reduce((sum, e) => sum + e.originalSize, 0)
    const saved = totalOriginal > 0 ? Math.round((1 - totalSize / totalOriginal) * 100) : 0
    const size = formatSize(totalSize)
    const original = formatSize(totalOriginal)
    estimateSummary.textContent = videoCount
      ? saved > 0
        ? t('media.estimateSummarySavedVideos', { count: images.length, size, original, percent: saved, videos: videoCount })
        : t('media.estimateSummaryVideos', { count: images.length, size, original, videos: videoCount })
      : saved > 0
        ? t('media.estimateSummarySaved', { count: images.length, size, original, percent: saved })
        : t('media.estimateSummary', { count: images.length, size, original })
    estimateSummary.classList.add('is-ready')
  }

  // 拖拽区
  const fileInput = el('input', { type: 'file', accept: 'image/*,video/*', multiple: true }) as HTMLInputElement
  fileInput.style.display = 'none'
  fileInput.addEventListener('change', () => {
    addFiles([...(fileInput.files || [])])
    fileInput.value = ''
  })
  const dropBox = el('div', {
    class: 'media-dropzone',
    role: 'button',
    tabindex: '0',
    onclick: () => fileInput.click(),
    onkeydown: (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        fileInput.click()
      }
    },
  }, [
    el('div', { class: 'media-dropzone-icon' }, ['⬆']),
    el('div', { class: 'media-dropzone-title' }, [t('media.dropzoneTitle')]),
    el('div', { class: 'media-dropzone-sub' }, [t('media.dropzoneSub')]),
    fileInput,
  ])

  let dragDepth = 0
  dropBox.addEventListener('dragenter', (e) => {
    e.preventDefault()
    e.stopPropagation()
    dragDepth++
    dropBox.classList.add('is-drag')
  })
  dropBox.addEventListener('dragover', (e) => {
    e.preventDefault()
    e.stopPropagation()
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
  })
  dropBox.addEventListener('dragleave', (e) => {
    e.stopPropagation()
    dragDepth = Math.max(0, dragDepth - 1)
    if (!dragDepth) dropBox.classList.remove('is-drag')
  })
  dropBox.addEventListener('drop', (e) => {
    e.preventDefault()
    e.stopPropagation()
    dragDepth = 0
    dropBox.classList.remove('is-drag')
    addFiles([...(e.dataTransfer?.files || [])])
  })

  // 队列与结果
  const queueEl = el('div', { class: 'media-queue' })
  const resultEl = el('div', { class: 'media-results' })

  // 外链
  const urlInput = el('input', { class: 'input', placeholder: 'https://example.com/a.png' })
  const altInput = el('input', { class: 'input', placeholder: t('media.altPlaceholder') })
  const addUrlBtn = el('button', {
    class: 'btn btn-sm',
    type: 'button',
    onclick: () => addExternal(),
  }, [t('media.addExternal')])
  const externalBox = el('details', { class: 'media-external' }, [
    el('summary', {}, [t('media.externalSummary')]),
    el('div', { class: 'media-external-row' }, [urlInput, altInput, addUrlBtn]),
    el('div', { class: 'modal-hint' }, [t('media.externalHint')]),
  ])

  // 底部按钮
  const submitBtn = el('button', {
    class: 'btn btn-primary',
    type: 'button',
    disabled: true,
    onclick: () => void startUpload(),
  }, [t('common.upload')])
  const cancelBtn = el('button', { class: 'btn', type: 'button' }, [t('common.close')])

  function addFiles(files: File[]) {
    if (uploading) return
    const media = files.filter(isMediaFile)
    if (media.length !== files.length) toast(t('media.onlyMediaFiles'), 'error')
    const hadQueue = queue.length > 0
    let addedVideo = false
    for (const file of media) {
      // 同名同大小同修改时间视为同一个文件，避免重复拖入
      if (queue.some((q) => q.name === file.name && q.size === file.size && q.file.lastModified === file.lastModified)) continue
      const kind = mediaKindOfFile(file)
      if (kind === 'video') addedVideo = true
      queue.push({
        id: ++seq,
        file,
        url: URL.createObjectURL(file),
        name: file.name,
        size: file.size,
        kind,
        status: 'pending',
      })
    }
    // 视频只放在 public：首次加入视频时自动切到 public/videos（用户此前已经选了 public 子目录则尊重原选择）
    if (addedVideo && !hadQueue) {
      if (targetScope === 'blog' || targetScope === 'imagebed' || targetScope === 'memos') {
        targetScope = 'public'
        syncTargets('videos')
      } else if (targetScope === 'public' && !targetDirValue) {
        syncTargets('videos')
      }
    }
    renderQueue()
    syncFooter()
    updateEstimateSummary()
    scheduleEstimate()
  }

  function renderQueue() {
    queueEl.textContent = ''
    for (const item of queue) {
      const estimate = estimates.get(item.id)
      const statusParts: string[] = []
      if (item.error) {
        statusParts.push(t('media.statusWithError', { status: statusText(item.status), error: item.error }))
      } else {
        statusParts.push(statusText(item.status))
        if (item.status === 'pending') {
          if (item.kind === 'video') {
            statusParts.push(t('media.queueVideoPending', { size: formatSize(item.size) }))
          } else if (estimate) {
            const saved = estimate.originalSize > 0
              ? Math.round((1 - estimate.size / estimate.originalSize) * 100)
              : 0
            statusParts.push(
              estimate.compressed && saved > 0
                ? t('media.queueEstimateCompressed', { original: formatSize(item.size), estimated: formatSize(estimate.size), saved })
                : t('media.queueEstimateUncompressed', { original: formatSize(item.size), estimated: formatSize(estimate.size) }),
            )
          } else if (estimating) {
            statusParts.push(t('media.queueEstimating', { size: formatSize(item.size) }))
          } else {
            statusParts.push(formatSize(item.size))
          }
        } else if (item.status === 'done' && item.result) {
          statusParts.push(
            item.result.compressed
              ? t('media.queueDoneCompressed', { size: formatSize(item.result.size) })
              : t('media.queueDoneRaw', { size: formatSize(item.result.size) }),
          )
        } else if (item.status === 'duplicate' && item.result) {
          statusParts.push(item.result.path)
        }
      }
      const removeBtn = el('button', {
        class: 'media-queue-remove',
        type: 'button',
        title: t('media.removeFromQueue'),
        disabled: uploading || item.status === 'uploading',
        onclick: (e: Event) => {
          e.stopPropagation()
          const i = queue.indexOf(item)
          if (i >= 0) queue.splice(i, 1)
          estimates.delete(item.id)
          URL.revokeObjectURL(item.url)
          renderQueue()
          syncFooter()
          updateEstimateSummary()
          scheduleEstimate()
        },
      }, ['×'])
      queueEl.append(
        el('div', { class: `media-queue-row is-${item.status}` }, [
          item.kind === 'video'
            ? el('video', {
                class: 'media-queue-thumb',
                src: item.url,
                muted: true,
                preload: 'metadata',
                playsInline: true,
              })
            : el('img', { class: 'media-queue-thumb', src: item.url, alt: item.name }),
          el('div', { class: 'media-queue-info' }, [
            el('div', { class: 'media-queue-name', title: item.name }, [item.name]),
            el('div', { class: 'media-queue-status' }, [statusParts.join(' · ')]),
          ]),
          removeBtn,
        ]),
      )
    }
  }

  function pushResult(item: MediaItem, scope: MediaScope, note: string) {
    results.unshift({
      key: `${item.path}:${results.length}`,
      name: item.name,
      kind: item.kind,
      url: item.url,
      markdown: markdownFor(item, scope),
      path: item.path,
      note,
    })
    renderResults()
  }

  function pushHostResult(res: ImageBedUpload) {
    const alt = stripExt(res.name) || 'image'
    results.unshift({
      key: `host:${Date.now()}:${results.length}`,
      name: res.name,
      kind: 'image',
      url: res.url,
      markdown: `![${alt}](${res.url})`,
      path: '',
      note: res.compressed
        ? t('media.hostResultNoteCompressed', { label: state.host?.label || res.provider })
        : t('media.hostResultNoteRaw', { label: state.host?.label || res.provider }),
    })
    renderResults()
  }

  function addExternal() {
    const url = urlInput.value.trim()
    if (!/^https?:\/\/\S+$/i.test(url)) {
      toast(t('media.invalidExternalUrl'), 'error')
      return
    }
    const name = stripExt(url.split('/').pop() || 'image')
    const alt = altInput.value.trim() || name
    results.unshift({
      key: `external:${Date.now()}:${results.length}`,
      name,
      kind: 'image',
      url,
      markdown: `![${alt}](${url})`,
      path: '',
      note: t('media.externalLinkNote'),
    })
    urlInput.value = ''
    altInput.value = ''
    renderResults()
  }

  function renderResults() {
    resultEl.textContent = ''
    if (!results.length) {
      resultEl.hidden = true
      return
    }
    resultEl.hidden = false
    resultEl.append(el('div', { class: 'media-results-title' }, [t('media.resultsTitle')]))
    for (const item of results) {
      const img = item.kind === 'video'
        ? el('video', {
            class: 'media-result-thumb',
            src: item.url,
            muted: true,
            preload: 'metadata',
            playsInline: true,
          })
        : el('img', { class: 'media-result-thumb', src: item.url, alt: item.name })
      if (item.kind !== 'video') {
        img.addEventListener('error', () => img.classList.add('is-broken'))
      }
      const actions: HTMLElement[] = [
        el('button', {
          class: 'btn btn-sm',
          type: 'button',
          onclick: () => copyText(item.markdown, item.kind === 'video' ? t('media.copiedVideoCode') : t('media.copiedMarkdown')),
        }, [item.kind === 'video' ? t('media.copyCode') : t('media.copyMd')]),
      ]
      if (item.path) {
        actions.push(el('button', {
          class: 'btn btn-sm',
          type: 'button',
          onclick: () => copyText(item.path, t('media.copiedPath')),
        }, [t('media.copyPath')]))
      } else if (item.url) {
        actions.push(el('button', {
          class: 'btn btn-sm',
          type: 'button',
          onclick: () => copyText(item.url, t('media.copiedImageLink')),
        }, [t('media.copyLink')]))
      }
      resultEl.append(
        el('div', { class: 'media-result-row' }, [
          img,
          el('div', { class: 'media-result-info' }, [
            el('div', { class: 'media-result-name' }, [item.name]),
            el('code', { class: 'media-result-md' }, [item.markdown]),
            el('div', { class: 'media-result-note' }, [item.note]),
          ]),
          el('div', { class: 'media-result-actions' }, actions),
        ]),
      )
    }
  }

  function syncFooter() {
    const pending = queue.filter((q) => q.status === 'pending')
    const videoCount = pending.filter((q) => q.kind === 'video').length
    submitBtn.textContent = uploading
      ? t('media.uploading')
      : pending.length
        ? videoCount === pending.length && videoCount > 0
          ? t('media.uploadCountVideos', { count: pending.length })
          : videoCount > 0
            ? t('media.uploadCountFiles', { count: pending.length })
            : t('media.uploadCountImages', { count: pending.length })
        : t('common.upload')
    const videoBlocked = videoCount > 0 && (targetScope === 'blog' || targetScope === 'imagebed' || targetScope === 'memos')
    submitBtn.disabled =
      uploading ||
      pending.length === 0 ||
      (targetScope === 'blog' && !finalDir()) ||
      (targetScope === 'imagebed' && !state.host?.configured) ||
      videoBlocked
    blogTab.disabled = uploading || videoCount > 0
    publicTab.disabled = uploading
    memoTab.disabled = uploading || videoCount > 0
    hostTab.disabled = uploading || videoCount > 0
    targetSelect.disabled = uploading || targetScope === 'imagebed'
    qualityInput.disabled = uploading
  }

  async function startUpload() {
    if (uploading) return
    const scopeAtStart = targetScope
    const dir = finalDir()
    if (scopeAtStart === 'blog' && !dir) {
      toast(t('media.chooseUploadArticleError'), 'error')
      return
    }
    if (scopeAtStart === 'imagebed' && !state.host?.configured) {
      toast(t('media.configureImagebedFirst'), 'error')
      return
    }
    const pending = queue.filter((q) => q.status === 'pending')
    if (!pending.length) return
    if (scopeAtStart === 'blog' && pending.some((q) => q.kind === 'video')) {
      toast(t('media.videoPublicOnly'), 'error')
      return
    }
    if (scopeAtStart === 'memos' && pending.some((q) => q.kind === 'video')) {
      toast(t('media.videoPublicOnly'), 'error')
      return
    }
    if (scopeAtStart === 'imagebed' && pending.some((q) => q.kind === 'video')) {
      toast(t('media.imagebedImagesOnly'), 'error')
      return
    }
    // 上传一开始就锁定质量，并取消还在跑的预估
    clearTimeout(estimateTimer)
    estimateSeq++
    estimating = false
    const qualityAtStart = quality
    uploading = true
    let uploadedVideo = false
    syncFooter()
    renderQueue()
    for (const item of pending) {
      item.status = 'uploading'
      renderQueue()
      try {
        if (scopeAtStart === 'imagebed') {
          const res = await api.mediaHostUpload(item.file, qualityAtStart)
          item.status = 'done'
          pushHostResult(res)
        } else {
          const res = await api.mediaUpload(item.file, scopeAtStart, dir, qualityAtStart)
          if (res.duplicate) {
            item.status = 'duplicate'
            item.result = res.duplicate
            if (res.duplicate.kind === 'video') uploadedVideo = true
            pushResult(res.duplicate, scopeAtStart, res.duplicate.kind === 'video' ? t('media.duplicateVideoNote') : t('media.duplicateImageNote'))
            showDuplicate(res.duplicate)
          } else {
            item.status = 'done'
            item.result = res
            if (res.kind === 'video') uploadedVideo = true
            pushResult(
              res,
              scopeAtStart,
              res.kind === 'video'
                ? t('media.uploadedVideoNote')
                : res.compressed ? t('media.uploadedCompressedNote') : t('media.uploadedRawNote'),
            )
          }
        }
      } catch (e) {
        item.status = 'error'
        item.error = (e as Error).message
      }
      renderQueue()
    }
    uploading = false
    // 在「博客图片」页上传视频时视频会落到 public：传完自动切到 public 标签让用户马上看到
    if (uploadedVideo && state.scope !== 'public') setScope('public')
    else if (scopeAtStart !== 'imagebed') await load()
    syncFooter()
    updateEstimateSummary()
  }

  // 组装弹窗
  const { overlay, close } = createOverlay(
    'media-upload',
    () => {
      clearTimeout(estimateTimer)
      estimateSeq++
      for (const item of queue) URL.revokeObjectURL(item.url)
    },
    () => {
      if (!uploading) return true
      return window.confirm(t('media.confirmCloseWhileUploading'))
    },
  )

  cancelBtn.addEventListener('click', () => close())

  overlay.append(
    el('div', { class: 'media-dialog media-upload-dialog' }, [
      el('h2', { class: 'modal-title' }, [t('media.uploadDialogTitle')]),
      el('div', { class: 'media-upload-target' }, [
        el('label', { class: 'modal-field' }, [
          t('media.uploadTo'),
          el('div', { class: 'media-tabs' }, [blogTab, publicTab, memoTab, hostTab]),
        ]),
        el('div', { class: 'media-upload-target-select' }, [targetSelect]),
        targetHint,
        hostSetupBtn,
      ]),
      qualityBox,
      dropBox,
      queueEl,
      externalBox,
      resultEl,
      el('div', { class: 'modal-actions' }, [cancelBtn, submitBtn]),
    ]),
  )
  root.append(overlay)

  syncTargets(opts.dir)
  // 从「上传到这里」或整页拖拽打开时预先塞入文件
  if (opts.files?.length) addFiles(opts.files)
  const refreshTargets = () => syncTargets(targetDirValue || opts.dir)
  if (!state.list) void load().then(refreshTargets)
  if (!state.host) void loadHost().then(refreshTargets)
  if (!publicDirs) {
    api
      .mediaList({ scope: 'public' })
      .then((res) => {
        publicDirs = res.dirs
        if (targetScope === 'public') syncTargets(targetDirValue || opts.dir)
      })
      .catch(() => {
        publicDirs = ['videos']
      })
  }
  dropBox.focus()
}
