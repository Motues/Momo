/* musicPlayerCore.ts — 音乐卡片数据、全局播放器与悬浮专辑播放浮窗（站点与 CMS 预览共用）
 *
 * 由站点在 Layout 中动态 import；CMS 预览读取本文件并用 TypeScript 去掉类型后内联
 *（见 cms/server/preview.mjs）。本文件必须保持普通脚本而不是 ES 模块：加载后挂到
 * window.__momoMusicScan，供 swup 换页 / 预览增量更新重复扫描。
 * 结构由 src/plugins/rehype-component-music-card.ts 生成；样式在 src/styles/music-player.css。
 */
;(function () {
  'use strict'

  if (typeof window === 'undefined' || typeof document === 'undefined') return
  if (window.__momoMusicScan) return

  interface CardRecord {
    card: HTMLElement
    button: HTMLButtonElement | null
    coverEl: HTMLElement | null
    titleEl: HTMLElement | null
    artistEl: HTMLElement | null
    statusEl: HTMLElement | null
    server: string
    id: string
    key: string
    title: string
    artist: string
    album: string
    cover: string
    loaded: boolean
    loadingDetails: boolean
  }

  interface Track {
    server: string
    id: string
    key: string
    title: string
    artist: string
    album: string
    cover: string
    duration: number
    retry: number
    loading: boolean
    failed: boolean
    ended: boolean
    url: string
  }

  var API_BASE = 'https://open.motues.top/music'
  // 播放直链带时效：短缓存让点击能直接触发 play()，过期后重新请求
  var URL_TTL = 5 * 60 * 1000
  // 被限流后至少等这么久再请求播放直链（若响应带 Retry-After 则取两者较大值）
  var RATE_LIMIT_COOLDOWN = 60 * 1000
  var RATE_LIMIT_MIN_COOLDOWN = 5 * 1000
  // 与 CSS 中收起 / 关闭动画时长保持一致
  var CLOSE_ANIMATION_MS = 380
  // 悬浮专辑出现前的延迟（与 CSS 动画节奏配合，避免点击播放后立刻弹出）
  var PLAYER_APPEAR_DELAY = 300
  // 音频暂停 / 恢复时的音量淡入淡出时长
  var AUDIO_FADE_MS = 260
  var records = new WeakMap<Element, CardRecord>()
  var boundCards = new Set<CardRecord>()
  var urlCache: Record<string, { url: string; at: number } | undefined> = Object.create(null)
  var urlInflight: Record<string, Promise<string> | undefined> = Object.create(null)
  var durationProbes: Record<string, HTMLAudioElement | undefined> = Object.create(null)
  var urlRateLimitedUntil = 0

  var current: Track | null = null
  var playlist: Track[] = []
  var playlistIndex = -1
  var listOpen = false
  var audio: HTMLAudioElement | null = null
  var playerEl: HTMLElement | null = null
  var coverBtnEl: HTMLButtonElement | null = null
  var coverArtEl: HTMLElement | null = null
  var bodyEl: HTMLElement | null = null
  var playerTitleEl: HTMLElement | null = null
  var playerSubEl: HTMLElement | null = null
  var progressEl: HTMLInputElement | null = null
  var currentTimeEl: HTMLElement | null = null
  var durationEl: HTMLElement | null = null
  var toggleBtnEl: HTMLButtonElement | null = null
  var prevBtnEl: HTMLButtonElement | null = null
  var nextBtnEl: HTMLButtonElement | null = null
  var listBtnEl: HTMLButtonElement | null = null
  var playlistEl: HTMLElement | null = null
  var collapseBtnEl: HTMLButtonElement | null = null
  var closeBtnEl: HTMLButtonElement | null = null
  var playSeq = 0
  var closeTimer = 0
  var appearTimer = 0
  var audioFadeToken = 0
  var audioFadeRaf = 0
  var pausingWithFade = false
  var seeking = false

  function prefersEnglish(): boolean {
    var lang = (document.documentElement && document.documentElement.getAttribute('lang')) || ''
    return /^en\b/i.test(lang)
  }

  function msg(zh: string, en: string): string {
    return prefersEnglish() ? en : zh
  }

  function prefersReducedMotion(): boolean {
    try {
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches
    } catch (error) {
      return false
    }
  }

  function normalizeServer(value: string | null): string {
    var server = String(value || '').trim().toLowerCase()
    if (server === 'qq') return 'tencent'
    if (server === 'netease' || server === 'tencent' || server === 'kugou' || server === 'kuwo' || server === 'baidu') {
      return server
    }
    return ''
  }

  function apiUrl(server: string, type: string, id: string): string {
    var url = API_BASE + '?server=' + encodeURIComponent(server) + '&type=' + encodeURIComponent(type) + '&id=' + encodeURIComponent(id)
    if (type === 'url') url += '&br=320'
    return url
  }

  function normalizeAssetUrl(raw: string): string {
    var url = String(raw || '').trim()
    if (!url) return ''
    if (url.indexOf('//') === 0) url = window.location.protocol + url
    if (window.location.protocol === 'https:' && /^http:\/\//i.test(url)) {
      url = url.replace(/^http:/i, 'https:')
    }
    return url
  }

  function isRateLimitError(error: any): boolean {
    return !!(error && (error.rateLimited === true || error.status === 429))
  }

  function rateLimitError(): any {
    var error: any = new Error('music url rate limited')
    error.rateLimited = true
    error.status = 429
    return error
  }

  function parseRetryAfter(value: string | null): number {
    if (!value) return 0
    var seconds = parseInt(value, 10)
    if (isFinite(seconds) && seconds > 0) return seconds * 1000
    var timestamp = Date.parse(value)
    if (isFinite(timestamp) && timestamp > Date.now()) return timestamp - Date.now()
    return 0
  }

  function markRateLimited(error: any): void {
    var wait = error && typeof error.retryAfterMs === 'number' ? error.retryAfterMs : 0
    var cooldown = Math.max(RATE_LIMIT_MIN_COOLDOWN, wait || RATE_LIMIT_COOLDOWN)
    urlRateLimitedUntil = Math.max(urlRateLimitedUntil, Date.now() + cooldown)
  }

  function fetchJson(url: string): Promise<any> {
    return fetch(url, { referrerPolicy: 'no-referrer' }).then(function (response) {
      if (!response.ok) {
        var error: any = new Error('HTTP ' + response.status)
        error.status = response.status
        error.rateLimited = response.status === 429
        if (response.status === 429) {
          try {
            var retryAfter = response.headers && typeof response.headers.get === 'function'
              ? response.headers.get('retry-after')
              : null
            var retryMs = parseRetryAfter(retryAfter)
            if (retryMs > 0) error.retryAfterMs = retryMs
          } catch (err) {}
        }
        throw error
      }
      return response.json()
    })
  }

  function fetchUrl(server: string, id: string, force?: boolean): Promise<string> {
    var key = server + ':' + id
    var cached = urlCache[key]
    if (!force && cached && Date.now() - cached.at < URL_TTL) {
      return Promise.resolve(cached.url)
    }
    var pending = urlInflight[key]
    if (!force && pending) return pending
    if (Date.now() < urlRateLimitedUntil) {
      return Promise.reject(rateLimitError())
    }

    var promise = fetchJson(apiUrl(server, 'url', id)).then(function (data) {
      var raw = data && typeof data.url === 'string' ? data.url.trim() : ''
      if (!raw) {
        var reason = data && typeof data.error === 'string'
          ? data.error
          : data && typeof data.message === 'string' ? data.message : ''
        if (reason && /rate|limit|frequen|too many|频繁|限流|稍后/i.test(reason)) {
          throw rateLimitError()
        }
        throw new Error('empty music url')
      }
      var url = normalizeAssetUrl(raw)
      urlCache[key] = { url: url, at: Date.now() }
      return url
    }).catch(function (error) {
      if (isRateLimitError(error)) markRateLimited(error)
      throw error
    })
    urlInflight[key] = promise
    var clear = function () {
      if (urlInflight[key] === promise) delete urlInflight[key]
    }
    promise.then(clear, clear)
    return promise
  }

  function rateLimitMessage(): string {
    return msg('播放链接请求过于频繁，请稍后再试', 'Playback link requests are too frequent. Please try again later.')
  }

  function prefetchUrl(server: string, id: string, record?: CardRecord): void {
    fetchUrl(server, id).catch(function (error) {
      if (record && isRateLimitError(error)) setStatus(record, rateLimitMessage())
    })
  }

  function setStatus(record: CardRecord, message: string): void {
    if (!record.statusEl) return
    record.statusEl.textContent = message
    record.statusEl.hidden = !message
  }

  function clearStatusForKey(key: string): void {
    boundCards.forEach(function (record) {
      if (record.key === key) setStatus(record, '')
    })
  }

  function makeEl(tag: string, className: string): HTMLElement {
    var el = document.createElement(tag)
    el.className = className
    return el
  }

  function makeIconButton(className: string, iconClass: string, label: string): HTMLButtonElement {
    var button = document.createElement('button')
    button.type = 'button'
    button.className = className
    button.setAttribute('aria-label', label)
    button.setAttribute('title', label)
    var icon = makeEl('span', 'momo-music-icon ' + iconClass)
    icon.setAttribute('aria-hidden', 'true')
    button.appendChild(icon)
    return button
  }

  function findPlaylistIndex(key: string): number {
    for (var i = 0; i < playlist.length; i++) {
      if (playlist[i].key === key) return i
    }
    return -1
  }

  function setCurrentIndex(index: number): void {
    playlistIndex = index
    current = index >= 0 && index < playlist.length ? playlist[index] : null
  }

  function createTrack(record: CardRecord): Track {
    return {
      server: record.server,
      id: record.id,
      key: record.key,
      title: record.title || msg('未知曲目', 'Unknown track'),
      artist: record.artist || msg('未知艺术家', 'Unknown artist'),
      album: record.album || '',
      cover: record.cover || '',
      duration: 0,
      retry: 0,
      loading: true,
      failed: false,
      ended: false,
      url: '',
    }
  }

  function refreshPlaylistItems(): void {
    if (!playlistEl) return
    if (playlistEl.children.length !== playlist.length) {
      playlistEl.textContent = ''
      for (var i = 0; i < playlist.length; i++) {
        var item = document.createElement('button')
        item.type = 'button'
        item.className = 'momo-music-playlist-item'
        item.setAttribute('data-music-playlist-index', String(i))
        var indexEl = makeEl('span', 'momo-music-playlist-index')
        indexEl.setAttribute('aria-hidden', 'true')
        var numberEl = makeEl('span', 'momo-music-playlist-number')
        var indexPlayEl = makeEl('span', 'momo-music-icon momo-music-icon--play momo-music-playlist-index-play')
        indexPlayEl.setAttribute('aria-hidden', 'true')
        indexEl.appendChild(numberEl)
        indexEl.appendChild(indexPlayEl)
        var coverEl = makeEl('span', 'momo-music-playlist-cover')
        coverEl.setAttribute('aria-hidden', 'true')
        var textEl = makeEl('span', 'momo-music-playlist-text')
        textEl.appendChild(makeEl('span', 'momo-music-playlist-title'))
        textEl.appendChild(makeEl('span', 'momo-music-playlist-artist'))
        var durationEl = makeEl('span', 'momo-music-playlist-duration')
        item.appendChild(indexEl)
        item.appendChild(coverEl)
        item.appendChild(textEl)
        item.appendChild(durationEl)
        playlistEl.appendChild(item)
      }
    }
    for (var j = 0; j < playlist.length; j++) {
      var track = playlist[j]
      var row = playlistEl.children[j] as HTMLElement | undefined
      if (!row) continue
      var isCurrent = j === playlistIndex
      row.classList.toggle('is-current', isCurrent)
      if (isCurrent) row.setAttribute('aria-current', 'true')
      else row.removeAttribute('aria-current')
      var titleText = track.title || msg('未知曲目', 'Unknown track')
      var artistText = track.artist || msg('未知艺术家', 'Unknown artist')
      var durationText = track.duration > 0 ? formatTime(track.duration) : '--:--'
      var numberNode = row.querySelector<HTMLElement>('.momo-music-playlist-number')
      var coverNode = row.querySelector<HTMLElement>('.momo-music-playlist-cover')
      var titleNode = row.querySelector<HTMLElement>('.momo-music-playlist-title')
      var artistNode = row.querySelector<HTMLElement>('.momo-music-playlist-artist')
      var durationNode = row.querySelector<HTMLElement>('.momo-music-playlist-duration')
      if (coverNode) applyCover(coverNode, track.cover)
      if (titleNode) titleNode.textContent = titleText
      if (artistNode) artistNode.textContent = artistText
      if (durationNode) durationNode.textContent = durationText
      if (numberNode) numberNode.textContent = String(j + 1)
      var label = (isCurrent ? msg('当前播放：', 'Now playing: ') : '') + titleText + ' - ' + artistText
      if (track.duration > 0) label += ' · ' + durationText
      row.setAttribute('aria-label', label)
      row.setAttribute('title', label)
    }
  }

  function probeTrackDuration(track: Track): void {
    if (track.duration > 0 || durationProbes[track.key]) return
    fetchUrl(track.server, track.id).then(function (url) {
      if (track.duration > 0 || durationProbes[track.key]) return
      if (findPlaylistIndex(track.key) === -1) return
      var probe = document.createElement('audio')
      durationProbes[track.key] = probe
      probe.preload = 'metadata'
      function cleanup(): void {
        probe.removeEventListener('loadedmetadata', onMeta)
        probe.removeEventListener('error', cleanup)
        probe.removeAttribute('src')
        try { probe.load() } catch (error) {}
        if (durationProbes[track.key] === probe) delete durationProbes[track.key]
      }
      function onMeta(): void {
        var duration = probe.duration
        if (isFinite(duration) && duration > 0) {
          track.duration = duration
          refreshPlaylistItems()
        }
        cleanup()
      }
      probe.addEventListener('loadedmetadata', onMeta)
      probe.addEventListener('error', cleanup)
      probe.src = url
    }).catch(function () {})
  }

  function clearDurationProbes(): void {
    for (var key in durationProbes) {
      var probe = durationProbes[key]
      if (!probe) continue
      try {
        probe.removeAttribute('src')
        probe.load()
      } catch (error) {}
      delete durationProbes[key]
    }
  }

  function captureCurrentDuration(): void {
    if (!current || !audio) return
    var duration = audio.duration
    if (!isFinite(duration) || duration <= 0) return
    if (current.duration > 0 && Math.abs(current.duration - duration) < 0.5) return
    current.duration = duration
    refreshPlaylistItems()
  }

  function updateTrackMetadata(key: string, title: string, artist: string, album: string): void {
    var changed = false
    for (var i = 0; i < playlist.length; i++) {
      var track = playlist[i]
      if (track.key !== key) continue
      track.title = title
      track.artist = artist
      track.album = album
      changed = true
    }
    if (!changed) return
    if (current && current.key === key) updatePlayer()
    else refreshPlaylistItems()
  }

  function updateListButton(): void {
    if (!listBtnEl) return
    var label = msg('播放列表', 'Playlist')
    listBtnEl.setAttribute('aria-label', label)
    listBtnEl.setAttribute('title', label)
    listBtnEl.setAttribute('aria-expanded', listOpen ? 'true' : 'false')
  }

  function updateTransport(): void {
    var hasPrev = playlistIndex > 0
    var hasNext = playlistIndex >= 0 && playlistIndex < playlist.length - 1
    if (prevBtnEl) prevBtnEl.disabled = !hasPrev
    if (nextBtnEl) nextBtnEl.disabled = !hasNext
  }

  function scrollCurrentPlaylistIntoView(): void {
    if (!listOpen || !playlistEl) return
    var active = playlistEl.querySelector<HTMLElement>('.momo-music-playlist-item.is-current')
    if (!active) return
    var listRect = playlistEl.getBoundingClientRect()
    var activeRect = active.getBoundingClientRect()
    if (activeRect.top < listRect.top) playlistEl.scrollTop -= listRect.top - activeRect.top
    else if (activeRect.bottom > listRect.bottom) playlistEl.scrollTop += activeRect.bottom - listRect.bottom
  }

  function setListOpen(open: boolean): void {
    ensurePlayer()
    if (!playerEl || !current) return
    if (listOpen === open) return
    listOpen = open
    updatePlayer()
    if (!open) return
    for (var i = 0; i < playlist.length; i++) probeTrackDuration(playlist[i])
    if (prefersReducedMotion()) scrollCurrentPlaylistIntoView()
    else window.setTimeout(scrollCurrentPlaylistIntoView, 360)
  }

  function onPlaylistClick(event: MouseEvent): void {
    if (!playlistEl) return
    var target = event.target instanceof Element
      ? event.target.closest<HTMLElement>('[data-music-playlist-index]')
      : null
    if (!target || !playlistEl.contains(target)) return
    var index = parseInt(target.getAttribute('data-music-playlist-index') || '', 10)
    if (!isFinite(index) || index < 0 || index >= playlist.length) return
    if (index === playlistIndex && current) {
      if (current.loading) return
      clearStatusForKey(current.key)
      toggleCurrentPlayback()
      return
    }
    playTrackAt(index)
  }

  function playTrackAt(index: number): void {
    if (index < 0 || index >= playlist.length) return
    var track = playlist[index]
    var previous = current
    if (previous && previous !== track) {
      previous.loading = false
      if (previous.duration <= 0) probeTrackDuration(previous)
    }
    var seq = ++playSeq
    cancelAudioFade()
    if (audio) {
      audio.pause()
      setAudioVolume(1)
    }
    setCurrentIndex(index)
    track.loading = true
    track.failed = false
    track.ended = false
    track.retry = 0
    track.url = ''
    clearStatusForKey(track.key)
    ensurePlayer()
    setPlayerVisible(true)
    resetProgressDisplay()
    updatePlayer()
    syncCards()
    if (listOpen) window.requestAnimationFrame(scrollCurrentPlaylistIntoView)
    loadAndPlay(track, seq, false)
  }

  function ensurePlayer(): void {
    if (!playerEl) {
      playerEl = document.createElement('div')
      playerEl.id = 'momo-music-player'
      playerEl.className = 'momo-music-player'
      playerEl.hidden = true

      var shellEl = makeEl('div', 'momo-music-shell')

      coverBtnEl = document.createElement('button')
      coverBtnEl.type = 'button'
      coverBtnEl.id = 'momo-music-cover'
      coverBtnEl.className = 'momo-music-cover'
      coverBtnEl.setAttribute('aria-label', msg('展开播放器', 'Open player'))
      coverBtnEl.setAttribute('title', msg('展开播放器', 'Open player'))
      coverBtnEl.setAttribute('aria-haspopup', 'dialog')
      coverBtnEl.setAttribute('aria-controls', 'momo-music-panel')
      coverBtnEl.setAttribute('aria-expanded', 'false')
      coverArtEl = makeEl('span', 'momo-music-cover-art')
      coverArtEl.setAttribute('aria-hidden', 'true')
      coverBtnEl.appendChild(coverArtEl)
      coverBtnEl.addEventListener('click', onCoverClick)

      bodyEl = document.createElement('div')
      bodyEl.id = 'momo-music-panel'
      bodyEl.className = 'momo-music-body'
      bodyEl.setAttribute('role', 'dialog')
      bodyEl.setAttribute('aria-modal', 'false')
      bodyEl.setAttribute('aria-label', msg('播放器', 'Player'))
      bodyEl.setAttribute('aria-hidden', 'true')

      var head = makeEl('div', 'momo-music-head')
      var meta = makeEl('div', 'momo-music-meta')
      playerTitleEl = makeEl('div', 'momo-music-player-title')
      playerSubEl = makeEl('div', 'momo-music-player-sub')
      meta.appendChild(playerTitleEl)
      meta.appendChild(playerSubEl)

      var headActions = makeEl('div', 'momo-music-head-actions')
      listBtnEl = makeIconButton(
        'momo-btn momo-btn--sm momo-btn--ghost momo-music-icon-btn momo-music-list-btn',
        'momo-music-icon--list',
        msg('播放列表', 'Playlist'),
      )
      listBtnEl.setAttribute('aria-controls', 'momo-music-playlist')
      listBtnEl.setAttribute('aria-expanded', 'false')
      listBtnEl.addEventListener('click', function () { setListOpen(!listOpen) })
      collapseBtnEl = makeIconButton(
        'momo-btn momo-btn--sm momo-btn--ghost momo-music-icon-btn',
        'momo-music-icon--chevron',
        msg('收起播放器', 'Collapse player'),
      )
      collapseBtnEl.addEventListener('click', function () { setExpanded(false, true) })
      closeBtnEl = makeIconButton(
        'momo-btn momo-btn--sm momo-btn--ghost momo-music-icon-btn',
        'momo-music-icon--close',
        msg('关闭播放器', 'Close player'),
      )
      closeBtnEl.addEventListener('click', closePlayer)
      headActions.appendChild(listBtnEl)
      headActions.appendChild(collapseBtnEl)
      headActions.appendChild(closeBtnEl)
      head.appendChild(meta)
      head.appendChild(headActions)

      var progressWrap = makeEl('div', 'momo-music-progress')
      progressEl = document.createElement('input')
      progressEl.type = 'range'
      progressEl.className = 'momo-music-range'
      progressEl.min = '0'
      progressEl.max = '100'
      progressEl.step = '0.1'
      progressEl.value = '0'
      progressEl.disabled = true
      progressEl.setAttribute('aria-label', msg('播放进度', 'Playback progress'))
      progressEl.addEventListener('pointerdown', function () { seeking = true })
      progressEl.addEventListener('input', onProgressInput)
      progressEl.addEventListener('change', function () {
        seeking = false
        updateProgressDisplay()
      })
      var times = makeEl('div', 'momo-music-times')
      currentTimeEl = makeEl('span', 'momo-music-time')
      currentTimeEl.textContent = '0:00'
      durationEl = makeEl('span', 'momo-music-time')
      durationEl.textContent = '--:--'
      times.appendChild(currentTimeEl)
      times.appendChild(durationEl)
      progressWrap.appendChild(progressEl)
      progressWrap.appendChild(times)

      var actions = makeEl('div', 'momo-music-actions')
      prevBtnEl = makeIconButton(
        'momo-btn momo-btn--sm momo-btn--ghost momo-music-skip',
        'momo-music-icon--prev',
        msg('上一首', 'Previous track'),
      )
      prevBtnEl.addEventListener('click', function () { playTrackAt(playlistIndex - 1) })
      toggleBtnEl = document.createElement('button')
      toggleBtnEl.type = 'button'
      toggleBtnEl.className = 'momo-btn momo-btn--primary momo-btn--icon momo-music-toggle'
      toggleBtnEl.setAttribute('aria-label', msg('播放', 'Play'))
      toggleBtnEl.setAttribute('title', msg('播放', 'Play'))
      var togglePlay = makeEl('span', 'momo-music-icon momo-music-icon--play momo-music-toggle-play')
      togglePlay.setAttribute('aria-hidden', 'true')
      var togglePause = makeEl('span', 'momo-music-icon momo-music-icon--pause momo-music-toggle-pause')
      togglePause.setAttribute('aria-hidden', 'true')
      var toggleReplay = makeEl('span', 'momo-music-icon momo-music-icon--replay momo-music-toggle-replay')
      toggleReplay.setAttribute('aria-hidden', 'true')
      var toggleSpinner = makeEl('span', 'momo-music-toggle-spinner')
      toggleSpinner.setAttribute('aria-hidden', 'true')
      toggleBtnEl.appendChild(togglePlay)
      toggleBtnEl.appendChild(togglePause)
      toggleBtnEl.appendChild(toggleReplay)
      toggleBtnEl.appendChild(toggleSpinner)
      toggleBtnEl.addEventListener('click', onToggleClick)
      nextBtnEl = makeIconButton(
        'momo-btn momo-btn--sm momo-btn--ghost momo-music-skip',
        'momo-music-icon--next',
        msg('下一首', 'Next track'),
      )
      nextBtnEl.addEventListener('click', function () { playTrackAt(playlistIndex + 1) })
      actions.appendChild(prevBtnEl)
      actions.appendChild(toggleBtnEl)
      actions.appendChild(nextBtnEl)

      var mainEl = makeEl('div', 'momo-music-main')
      mainEl.appendChild(head)
      mainEl.appendChild(progressWrap)
      mainEl.appendChild(actions)

      playlistEl = makeEl('div', 'momo-music-playlist')
      playlistEl.id = 'momo-music-playlist'
      playlistEl.setAttribute('role', 'group')
      playlistEl.setAttribute('aria-label', msg('播放列表', 'Playlist'))
      playlistEl.addEventListener('click', onPlaylistClick)

      bodyEl.appendChild(mainEl)
      bodyEl.appendChild(playlistEl)

      shellEl.appendChild(coverBtnEl)
      shellEl.appendChild(bodyEl)
      playerEl.appendChild(shellEl)
      document.body.appendChild(playerEl)

      window.addEventListener('pointerup', function () {
        if (!seeking) return
        seeking = false
        updateProgressDisplay()
      })
      window.addEventListener('pointercancel', function () {
        if (!seeking) return
        seeking = false
        updateProgressDisplay()
      })

      document.addEventListener('click', function (event) {
        if (!playerEl || playerEl.hidden || !playerEl.classList.contains('is-expanded')) return
        var target = event.target instanceof Node ? event.target : null
        if (target && playerEl.contains(target)) return
        setExpanded(false, false)
      })
      document.addEventListener('keydown', function (event) {
        if (event.key !== 'Escape' || !playerEl || playerEl.hidden || !playerEl.classList.contains('is-expanded')) return
        setExpanded(false, true)
      })
    }
    if (!audio) {
      audio = document.createElement('audio')
      audio.id = 'momo-music-audio'
      audio.className = 'momo-music-audio'
      audio.preload = 'none'
      audio.addEventListener('play', onAudioPlay)
      audio.addEventListener('pause', onAudioPause)
      audio.addEventListener('ended', onAudioEnded)
      audio.addEventListener('error', onAudioError)
      audio.addEventListener('timeupdate', updateProgressDisplay)
      audio.addEventListener('loadedmetadata', function () {
        captureCurrentDuration()
        updateProgressDisplay()
      })
      audio.addEventListener('durationchange', function () {
        captureCurrentDuration()
        updateProgressDisplay()
      })
      audio.addEventListener('progress', updateProgressDisplay)
      audio.addEventListener('canplay', updateProgressDisplay)
      audio.addEventListener('waiting', updateProgressDisplay)
      audio.addEventListener('seeked', updateProgressDisplay)
      document.body.appendChild(audio)
    }
  }

  function applyCover(el: HTMLElement | null, cover: string): void {
    if (!el) return
    if (cover) {
      el.style.backgroundImage = 'url(' + JSON.stringify(cover) + ')'
      el.style.backgroundColor = 'transparent'
    } else {
      el.style.backgroundImage = ''
      el.style.backgroundColor = ''
    }
  }

  function cancelAudioFade(): void {
    audioFadeToken += 1
    if (audioFadeRaf) {
      try { window.cancelAnimationFrame(audioFadeRaf) } catch (error) {}
      audioFadeRaf = 0
    }
    pausingWithFade = false
  }

  function setAudioVolume(value: number): void {
    if (!audio) return
    var next = Math.min(1, Math.max(0, value))
    try { audio.volume = next } catch (error) {}
  }

  function fadeAudioTo(target: number, duration: number, done?: () => void): void {
    if (!audio) return
    var token = ++audioFadeToken
    if (audioFadeRaf) {
      try { window.cancelAnimationFrame(audioFadeRaf) } catch (error) {}
      audioFadeRaf = 0
    }
    if (prefersReducedMotion() || !(duration > 0)) {
      setAudioVolume(target)
      if (done) done()
      return
    }
    var from = audio.volume
    if (!isFinite(from)) from = 1
    var startAt = 0
    var step = function (now: number): void {
      if (token !== audioFadeToken || !audio) return
      if (!startAt) startAt = now
      var progress = Math.min(1, (now - startAt) / duration)
      var eased = 1 - (1 - progress) * (1 - progress)
      setAudioVolume(from + (target - from) * eased)
      if (progress < 1) {
        audioFadeRaf = window.requestAnimationFrame(step)
      } else {
        audioFadeRaf = 0
        if (done) done()
      }
    }
    audioFadeRaf = window.requestAnimationFrame(step)
  }

  function pauseCurrentWithFade(): void {
    if (!audio || audio.paused) return
    var track = current
    pausingWithFade = true
    fadeAudioTo(0, AUDIO_FADE_MS, function () {
      pausingWithFade = false
      if (!audio || current !== track) return
      if (!audio.paused) audio.pause()
    })
  }

  function bufferedPercent(duration: number): number {
    if (!audio || !audio.buffered || !audio.buffered.length || !(duration > 0)) return 0
    var end = 0
    try {
      for (var i = 0; i < audio.buffered.length; i++) {
        var stop = audio.buffered.end(i)
        if (stop > end) end = stop
      }
    } catch (error) {}
    return Math.min(100, Math.max(0, (end / duration) * 100))
  }

  function resetProgressDisplay(): void {
    seeking = false
    if (progressEl) {
      progressEl.disabled = true
      progressEl.value = '0'
      progressEl.style.setProperty('--music-progress', '0%')
      progressEl.style.setProperty('--music-buffered', '0%')
    }
    if (currentTimeEl) currentTimeEl.textContent = '0:00'
    if (durationEl) durationEl.textContent = '--:--'
  }

  function resetPlayerDisplay(): void {
    applyCover(coverArtEl, '')
    if (playerTitleEl) playerTitleEl.textContent = ''
    if (playerSubEl) playerSubEl.textContent = ''
    resetProgressDisplay()
  }

  function formatTime(value: number): string {
    if (!isFinite(value) || value < 0) value = 0
    var total = Math.floor(value)
    var hours = Math.floor(total / 3600)
    var minutes = Math.floor((total % 3600) / 60)
    var seconds = total % 60
    var sec = seconds < 10 ? '0' + seconds : String(seconds)
    if (hours > 0) {
      var min = minutes < 10 ? '0' + minutes : String(minutes)
      return hours + ':' + min + ':' + sec
    }
    return minutes + ':' + sec
  }

  function updateProgressDisplay(): void {
    if (!progressEl) return
    var duration = audio && isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0
    var time = audio && isFinite(audio.currentTime) && audio.currentTime > 0 ? audio.currentTime : 0
    var buffered = bufferedPercent(duration)
    progressEl.disabled = !(current && !current.loading && duration > 0)
    if (seeking) {
      var seekingPct = parseFloat(progressEl.value)
      if (!isFinite(seekingPct)) seekingPct = 0
      seekingPct = Math.min(100, Math.max(0, seekingPct))
      progressEl.style.setProperty('--music-progress', seekingPct + '%')
      progressEl.style.setProperty('--music-buffered', Math.max(seekingPct, buffered) + '%')
      if (currentTimeEl) currentTimeEl.textContent = duration > 0 ? formatTime((seekingPct / 100) * duration) : formatTime(time)
      if (durationEl) durationEl.textContent = duration > 0 ? formatTime(duration) : '--:--'
      return
    }
    var pct = duration > 0 ? Math.min(100, Math.max(0, (time / duration) * 100)) : 0
    progressEl.value = String(pct)
    progressEl.style.setProperty('--music-progress', pct + '%')
    progressEl.style.setProperty('--music-buffered', Math.max(pct, buffered) + '%')
    if (currentTimeEl) currentTimeEl.textContent = formatTime(time)
    if (durationEl) durationEl.textContent = duration > 0 ? formatTime(duration) : '--:--'
  }

  function onProgressInput(): void {
    if (!progressEl || !audio) return
    var duration = isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0
    if (!duration) return
    var pct = parseFloat(progressEl.value)
    if (!isFinite(pct)) pct = 0
    pct = Math.min(100, Math.max(0, pct))
    progressEl.style.setProperty('--music-progress', pct + '%')
    progressEl.style.setProperty('--music-buffered', Math.max(pct, bufferedPercent(duration)) + '%')
    if (currentTimeEl) currentTimeEl.textContent = formatTime((pct / 100) * duration)
    try { audio.currentTime = (pct / 100) * duration } catch (error) {}
    if (current && current.ended && pct < 100) {
      current.ended = false
      updatePlayer()
      syncCards()
    }
  }

  function setExpanded(expanded: boolean, returnFocus: boolean): void {
    ensurePlayer()
    if (!playerEl || !coverBtnEl) return
    if (expanded && !current) return
    playerEl.classList.toggle('is-expanded', expanded)
    if (!expanded && returnFocus) {
      try { coverBtnEl.focus() } catch (error) {}
    }
    updatePlayer()
  }

  function updatePlayer(): void {
    if (!playerEl || !coverBtnEl) return
    var track = current
    if (!track) {
      playerEl.classList.remove('is-playing', 'is-loading', 'is-ended', 'is-expanded', 'is-list-open')
      listOpen = false
      coverBtnEl.setAttribute('aria-expanded', 'false')
      if (bodyEl) bodyEl.setAttribute('aria-hidden', 'true')
      updateListButton()
      updateTransport()
      refreshPlaylistItems()
      return
    }
    applyCover(coverArtEl, track.cover)
    var playing = !!(audio && !audio.paused)
    playerEl.classList.toggle('is-playing', playing)
    playerEl.classList.toggle('is-loading', !!track.loading)
    playerEl.classList.toggle('is-ended', !!track.ended && !playing)
    playerEl.classList.toggle('is-list-open', listOpen)
    var expanded = playerEl.classList.contains('is-expanded')
    if (playerTitleEl) playerTitleEl.textContent = track.title || msg('未知曲目', 'Unknown track')
    if (playerSubEl) {
      var parts: string[] = []
      if (track.artist) parts.push(track.artist)
      if (track.album) parts.push(track.album)
      playerSubEl.textContent = parts.join(' · ')
    }
    var action = expanded ? msg('收起播放器', 'Collapse player') : msg('展开播放器', 'Open player')
    var coverLabel = action + (track.title ? msg('：', ': ') + track.title : '')
    coverBtnEl.setAttribute('aria-label', coverLabel)
    coverBtnEl.setAttribute('title', coverLabel)
    coverBtnEl.setAttribute('aria-expanded', expanded ? 'true' : 'false')
    if (bodyEl) {
      bodyEl.setAttribute('aria-hidden', expanded ? 'false' : 'true')
      bodyEl.setAttribute('aria-label', msg('播放器：', 'Player: ') + (track.title || msg('音乐', 'Music')))
    }
    if (collapseBtnEl) {
      var collapseLabel = msg('收起播放器', 'Collapse player')
      collapseBtnEl.setAttribute('aria-label', collapseLabel)
      collapseBtnEl.setAttribute('title', collapseLabel)
    }
    if (closeBtnEl) {
      var closeLabel = msg('关闭播放器', 'Close player')
      closeBtnEl.setAttribute('aria-label', closeLabel)
      closeBtnEl.setAttribute('title', closeLabel)
    }
    if (toggleBtnEl) {
      var toggleLabel = track.loading
        ? msg('正在获取播放链接', 'Loading playback link')
        : track.ended && !playing ? msg('重新播放', 'Replay')
        : playing ? msg('暂停', 'Pause') : msg('继续播放', 'Resume playback')
      toggleBtnEl.setAttribute('aria-label', toggleLabel)
      toggleBtnEl.setAttribute('title', toggleLabel)
      toggleBtnEl.setAttribute('aria-busy', track.loading ? 'true' : 'false')
    }
    updateListButton()
    updateTransport()
    refreshPlaylistItems()
    updateProgressDisplay()
  }

  function setPlayerVisible(visible: boolean): void {
    ensurePlayer()
    if (!playerEl) return
    if (appearTimer) {
      window.clearTimeout(appearTimer)
      appearTimer = 0
    }
    if (closeTimer) {
      window.clearTimeout(closeTimer)
      closeTimer = 0
    }
    if (visible) {
      var wasHidden = playerEl.hidden
      playerEl.classList.remove('is-closing')
      playerEl.hidden = false
      if (wasHidden && !prefersReducedMotion()) {
        playerEl.classList.add('is-entering')
        appearTimer = window.setTimeout(function () {
          appearTimer = 0
          if (playerEl) playerEl.classList.remove('is-entering')
        }, PLAYER_APPEAR_DELAY)
      } else {
        playerEl.classList.remove('is-entering')
      }
      updatePlayer()
      return
    }
    playerEl.classList.remove('is-expanded', 'is-entering')
    if (bodyEl) bodyEl.setAttribute('aria-hidden', 'true')
    if (coverBtnEl) coverBtnEl.setAttribute('aria-expanded', 'false')
    if (prefersReducedMotion() || playerEl.hidden) {
      playerEl.classList.remove('is-closing')
      playerEl.hidden = true
      updatePlayer()
      return
    }
    playerEl.classList.add('is-closing')
    closeTimer = window.setTimeout(function () {
      closeTimer = 0
      if (!playerEl) return
      playerEl.classList.remove('is-closing')
      playerEl.hidden = true
      updatePlayer()
    }, CLOSE_ANIMATION_MS)
    updatePlayer()
  }

  function updateCard(record: CardRecord): void {
    var isCurrent = !!current && current.key === record.key
    var loading = isCurrent && !!current && current.loading
    var playing = isCurrent && !!audio && !audio.paused
    var ended = isCurrent && !!current && !!current.ended && !playing
    record.card.classList.toggle('is-playing', playing)
    record.card.classList.toggle('is-loading', loading)
    record.card.classList.toggle('is-ended', ended)
    if (record.button) {
      record.button.classList.toggle('is-loading', loading)
      var title = record.title || (isCurrent && current ? current.title : '')
      var label = ended ? msg('重新播放', 'Replay') : playing ? msg('暂停', 'Pause') : msg('播放', 'Play')
      if (title) label += ' ' + title
      if (loading) label = msg('正在获取播放链接', 'Loading playback link')
      record.button.setAttribute('aria-label', label)
      record.button.setAttribute('title', label)
    }
  }

  function syncCards(): void {
    boundCards.forEach(function (record) {
      if (!record.card.isConnected) return
      updateCard(record)
    })
  }

  function loadDetails(record: CardRecord): void {
    if (record.loaded || record.loadingDetails) return
    record.loadingDetails = true
    fetchJson(apiUrl(record.server, 'details', record.id))
      .then(function (data) {
        var rawTitle = data && typeof data.name === 'string' ? data.name.trim() : ''
        var title = rawTitle || msg('未知曲目', 'Unknown track')
        var rawArtist = data && Array.isArray(data.artist)
          ? data.artist.filter(function (item: unknown) { return typeof item === 'string' && item.trim() }).join(', ')
          : data && typeof data.artist === 'string' ? data.artist.trim() : ''
        var artist = rawArtist || msg('未知艺术家', 'Unknown artist')
        var album = data && typeof data.album === 'string'
          ? data.album.trim()
          : data && data.album && typeof data.album.name === 'string' ? data.album.name.trim() : ''
        record.title = title
        record.artist = artist
        record.album = album
        record.loaded = true
        if (record.card.isConnected) {
          if (record.titleEl) record.titleEl.textContent = title
          if (record.artistEl) record.artistEl.textContent = album ? artist + ' · ' + album : artist
          record.card.classList.remove('fetch-waiting')
          record.card.classList.remove('fetch-error')
        }
        updateTrackMetadata(record.key, title, artist, album)
        if (record.card.isConnected) syncCards()
      })
      .catch(function (error) {
        if (record.card.isConnected) {
          record.card.classList.remove('fetch-waiting')
          record.card.classList.add('fetch-error')
          if (record.titleEl) record.titleEl.textContent = msg('获取失败', 'Failed to load')
          if (record.artistEl) record.artistEl.textContent = msg('点击卡片前往平台', 'Open the platform page')
        }
        console.warn('[MUSIC-CARD] Error loading details:', error)
      })
      .then(function () {
        record.loadingDetails = false
      })
  }

  function loadCover(record: CardRecord): void {
    fetchJson(apiUrl(record.server, 'cover', record.id))
      .then(function (data) {
        var raw = data && typeof data.url === 'string' ? data.url.trim() : ''
        if (!raw) return
        var url = normalizeAssetUrl(raw)
        record.cover = url
        if (record.coverEl) {
          record.coverEl.style.backgroundImage = 'url(' + JSON.stringify(url) + ')'
          record.coverEl.style.backgroundColor = 'transparent'
        }
        var matched = false
        var changedCurrent = false
        for (var i = 0; i < playlist.length; i++) {
          if (playlist[i].key !== record.key) continue
          playlist[i].cover = url
          matched = true
          if (current === playlist[i]) changedCurrent = true
        }
        if (changedCurrent) updatePlayer()
        else if (matched) refreshPlaylistItems()
      })
      .catch(function (error) {
        console.warn('[MUSIC-CARD] Error loading cover:', error)
      })
  }

  function handleTrackFailure(track: Track, message: string): void {
    track.loading = false
    track.failed = true
    track.ended = false
    track.url = ''
    delete urlCache[track.key]
    cancelAudioFade()
    if (audio) {
      audio.pause()
      setAudioVolume(1)
    }
    boundCards.forEach(function (record) {
      if (record.card.isConnected && record.key === track.key) setStatus(record, message)
    })
    updatePlayer()
    syncCards()
  }

  function onAudioPlay(): void {
    if (!current) return
    current.loading = false
    current.failed = false
    current.retry = 0
    current.ended = false
    clearStatusForKey(current.key)
    updatePlayer()
    syncCards()
  }

  function onAudioPause(): void {
    updatePlayer()
    syncCards()
  }

  function onAudioEnded(): void {
    cancelAudioFade()
    setAudioVolume(1)
    if (current) {
      current.loading = false
      current.ended = true
    }
    if (playlistIndex >= 0 && playlistIndex < playlist.length - 1) {
      playTrackAt(playlistIndex + 1)
      return
    }
    updatePlayer()
    syncCards()
  }

  function onAudioError(): void {
    var track = current
    if (!track || !track.url) return
    if (track.retry < 1) {
      track.retry += 1
      track.loading = true
      track.failed = false
      delete urlCache[track.key]
      updatePlayer()
      syncCards()
      loadAndPlay(track, ++playSeq, true)
      return
    }
    handleTrackFailure(track, msg('播放失败，请重试', 'Playback failed, please try again'))
  }

  function loadAndPlay(track: Track, seq: number, force: boolean): void {
    fetchUrl(track.server, track.id, force)
      .then(function (url) {
        if (seq !== playSeq || current !== track) return
        track.url = url
        track.ended = false
        ensurePlayer()
        if (!audio) return
        cancelAudioFade()
        audio.src = url
        setAudioVolume(0)
        var promise = audio.play()
        fadeAudioTo(1, AUDIO_FADE_MS)
        if (promise && typeof promise.then === 'function') {
          promise.catch(function (error: any) {
            if (seq !== playSeq || current !== track) return
            if (error && error.name === 'AbortError') return
            handleTrackFailure(track, msg('播放失败，请重试', 'Playback failed, please try again'))
          })
        }
      })
      .catch(function (error) {
        if (seq !== playSeq || current !== track) return
        if (isRateLimitError(error)) {
          handleTrackFailure(track, rateLimitMessage())
          return
        }
        console.warn('[MUSIC-CARD] Error loading playback url:', error)
        handleTrackFailure(track, msg('暂无可用播放链接', 'No playable link available'))
      })
  }

  function toggleCurrentPlayback(): void {
    if (!current || current.loading) return
    var track: Track = current
    clearStatusForKey(track.key)
    if (audio && (pausingWithFade || !audio.paused)) {
      if (pausingWithFade) {
        pausingWithFade = false
        fadeAudioTo(1, AUDIO_FADE_MS)
        return
      }
      pauseCurrentWithFade()
      return
    }
    if (audio && track.url) {
      var seq = playSeq
      if (track.ended || audio.ended) {
        try { audio.currentTime = 0 } catch (error) {}
        track.ended = false
      }
      track.loading = true
      track.failed = false
      syncCards()
      updatePlayer()
      cancelAudioFade()
      setAudioVolume(0)
      var promise = audio.play()
      fadeAudioTo(1, AUDIO_FADE_MS)
      if (promise && typeof promise.then === 'function') {
        promise.catch(function (error: any) {
          if (seq !== playSeq || current !== track) return
          if (error && error.name === 'AbortError') return
          handleTrackFailure(track, msg('播放失败，请重试', 'Playback failed, please try again'))
        })
      }
      return
    }
    track.loading = true
    track.failed = false
    track.retry = 0
    setPlayerVisible(true)
    syncCards()
    loadAndPlay(track, ++playSeq, false)
  }

  function onPlayClick(record: CardRecord): void {
    if (!record || !record.server || !record.id) return
    var index = findPlaylistIndex(record.key)
    if (index === -1) {
      playlist.push(createTrack(record))
      playTrackAt(playlist.length - 1)
      return
    }
    if (index === playlistIndex && current) {
      if (current.loading) {
        closePlayer()
        return
      }
      setStatus(record, '')
      toggleCurrentPlayback()
      return
    }
    playTrackAt(index)
  }

  function onToggleClick(): void {
    if (!current || current.loading) return
    toggleCurrentPlayback()
  }

  function onCoverClick(): void {
    if (!current || !playerEl) return
    setExpanded(!playerEl.classList.contains('is-expanded'), false)
  }

  function closePlayer(): void {
    if (!current && playlist.length === 0 && (!playerEl || playerEl.hidden)) return
    playSeq += 1
    clearDurationProbes()
    for (var i = 0; i < playlist.length; i++) clearStatusForKey(playlist[i].key)
    playlist = []
    setCurrentIndex(-1)
    listOpen = false
    seeking = false
    updateListButton()
    updateTransport()
    refreshPlaylistItems()
    cancelAudioFade()
    if (audio) {
      audio.pause()
      setAudioVolume(1)
      audio.removeAttribute('src')
      try { audio.load() } catch (error) {}
    }
    syncCards()
    if (!playerEl) return
    var el: HTMLElement = playerEl
    if (appearTimer) {
      window.clearTimeout(appearTimer)
      appearTimer = 0
    }
    if (closeTimer) {
      window.clearTimeout(closeTimer)
      closeTimer = 0
    }
    if (prefersReducedMotion()) {
      el.classList.remove('is-playing', 'is-loading', 'is-ended', 'is-expanded', 'is-list-open', 'is-closing', 'is-entering')
      el.hidden = true
      if (coverBtnEl) coverBtnEl.setAttribute('aria-expanded', 'false')
      if (bodyEl) bodyEl.setAttribute('aria-hidden', 'true')
      resetPlayerDisplay()
      return
    }
    el.classList.remove('is-playing', 'is-loading', 'is-ended', 'is-expanded', 'is-list-open', 'is-entering')
    if (coverBtnEl) coverBtnEl.setAttribute('aria-expanded', 'false')
    if (bodyEl) bodyEl.setAttribute('aria-hidden', 'true')
    el.classList.add('is-closing')
    closeTimer = window.setTimeout(function () {
      closeTimer = 0
      el.classList.remove('is-closing')
      el.hidden = true
      resetPlayerDisplay()
    }, CLOSE_ANIMATION_MS)
  }

  function bindCard(card: HTMLElement): CardRecord | null {
    var server = normalizeServer(card.getAttribute('data-music-server'))
    var id = (card.getAttribute('data-song-id') || '').trim()
    var button = card.querySelector<HTMLButtonElement>('[data-music-play]')
    if (!server || !id || !button) return null

    var record: CardRecord = {
      card: card,
      button: button,
      coverEl: card.querySelector<HTMLElement>('[data-music-cover]') || card.querySelector<HTMLElement>('.music-cover'),
      titleEl: card.querySelector<HTMLElement>('[data-music-title]') || card.querySelector<HTMLElement>('.music-title'),
      artistEl: card.querySelector<HTMLElement>('[data-music-artist]') || card.querySelector<HTMLElement>('.music-artist'),
      statusEl: card.querySelector<HTMLElement>('[data-music-status]'),
      server: server,
      id: id,
      key: server + ':' + id,
      title: '',
      artist: '',
      album: '',
      cover: '',
      loaded: false,
      loadingDetails: false,
    }

    button.addEventListener('click', function (event) {
      event.preventDefault()
      event.stopPropagation()
      onPlayClick(record)
    })

    var warm = function () { prefetchUrl(record.server, record.id, record) }
    card.addEventListener('pointerenter', warm)
    card.addEventListener('focusin', warm)
    card.addEventListener('pointerdown', warm)

    return record
  }

  function scan(): void {
    boundCards.forEach(function (record) {
      if (!record.card.isConnected) boundCards.delete(record)
    })

    var cards = document.querySelectorAll<HTMLElement>('.card-music[data-music-server][data-song-id]')
    for (var i = 0; i < cards.length; i++) {
      var card = cards[i]
      var existing = records.get(card)
      if (existing) {
        updateCard(existing)
        continue
      }
      var record = bindCard(card)
      if (!record) continue
      records.set(card, record)
      boundCards.add(record)
      updateCard(record)
      loadDetails(record)
      loadCover(record)
    }
    if (current) updatePlayer()
    syncCards()
  }

  function onPageLoad(): void {
    scan()
    if (current) updatePlayer()
  }

  window.__momoMusicScan = scan
  document.addEventListener('astro:page-load', onPageLoad)
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', scan, { once: true })
  } else {
    scan()
  }
})()
