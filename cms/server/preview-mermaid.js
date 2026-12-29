/* preview-mermaid.js — CMS 预览文档里的 Mermaid 渲染与缩放（由 server/preview.mjs 原样内联）
 *
 * 预览 iframe 是 srcdoc（origin 为 null），不能走 Vite 的模块图，所以 mermaid 的 ESM
 * 由 Vite middleware 的 /mermaid-dist/* 直接提供（见 cms/vite.config.ts，带 CORS 头）。
 * 容器结构与 src/plugins/rehype-mermaid.ts 完全一致；主题变量读博客的 variables.css。
 *
 * 交互与博客前台保持一致（见 src/utils/client/mermaid.ts）：
 * Ctrl/⌘ + 滚轮缩放、悬停工具条、点击图表打开放大浮窗、触屏双指捏合。
 * 浮窗与工具条的样式来自内联的 markdown.css / markdown-special/mermaid.css，所以这里只建 DOM 与行为。
 *
 * 增量更新只打补丁、不重建文档，所以 patch 之后要由 preview-sync.js 再调一次扫描。
 */
;(function () {
  var loaded = null
  var queue = Promise.resolve()
  var seq = 0
  var themeKey = ''

  var LABELS = {
    viewer: '图表查看器',
    expand: '放大图表',
    close: '关闭图表查看器',
    zoomIn: '放大',
    zoomOut: '缩小',
    reset: '恢复默认比例',
    codeView: '代码',
    diagramView: '图表',
    showCode: '查看代码',
    showDiagram: '查看图表',
  }

  function icon(markup) {
    return (
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + markup + '</svg>'
    )
  }

  var ICONS = {
    zoomOut: icon('<circle cx="11" cy="11" r="7"></circle><line x1="20" y1="20" x2="16.2" y2="16.2"></line><line x1="8" y1="11" x2="14" y2="11"></line>'),
    zoomIn: icon('<circle cx="11" cy="11" r="7"></circle><line x1="20" y1="20" x2="16.2" y2="16.2"></line><line x1="8" y1="11" x2="14" y2="11"></line><line x1="11" y1="8" x2="11" y2="14"></line>'),
    expand: icon('<polyline points="15 3 21 3 21 9"></polyline><polyline points="9 21 3 21 3 15"></polyline><line x1="21" y1="3" x2="14" y2="10"></line><line x1="3" y1="21" x2="10" y2="14"></line>'),
  }

  var INLINE_MIN_ZOOM = 1
  var INLINE_MAX_ZOOM = 6
  var INLINE_STEP = 1.5
  var VIEWER_MIN_ZOOM = 0.5
  var VIEWER_MAX_ZOOM = 8
  var VIEWER_STEP = 1.6
  var VIEWER_MAX_FIT = 4
  var EPSILON = 0.001

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value))
  }

  function reducedMotion() {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  }

  /* ------------------------------------------------------------------ */
  /* Mermaid 渲染（与博客同一套配置）                                      */
  /* ------------------------------------------------------------------ */

  function isDark() {
    return document.documentElement.getAttribute('data-theme') === 'dark'
  }

  function cssVar(name, fallback) {
    var value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
    return value || fallback
  }

  function readThemeKey() {
    return isDark() ? 'dark' : 'light'
  }

  function config() {
    var dark = isDark()
    var text = cssVar('--text-color', dark ? '#ffffff' : '#000000')
    var textMuted = cssVar('--text-color-70', dark ? '#b5b5b5' : '#4c4c4c')
    var bg = cssVar('--bg-color', dark ? '#0a0a0a' : '#fbfbfb')
    var surface = cssVar('--surface-color', dark ? '#141414' : '#ffffff')
    var surfaceHover = cssVar('--surface-color-hover', dark ? '#262626' : '#eeeeee')
    var border = cssVar('--border-color', dark ? '#3d3d3d' : '#d6d6d6')
    var borderStrong = cssVar('--border-color-strong', dark ? '#5a5a5a' : '#b5b5b5')
    var accent = cssVar('--link-color', dark ? '#57ace7' : '#10558c')
    var accentSoft = cssVar('--accent-soft', dark ? 'rgba(87, 172, 231, 0.12)' : 'rgba(16, 85, 140, 0.08)')
    var fontFamily = cssVar('--momo-font-sans', 'ui-sans-serif, system-ui, sans-serif')

    return {
      startOnLoad: false,
      securityLevel: 'strict',
      theme: 'base',
      fontFamily: fontFamily,
      themeVariables: {
        darkMode: dark,
        background: 'transparent',
        fontFamily: fontFamily,
        fontSize: '15px',
        primaryColor: accentSoft,
        primaryTextColor: text,
        primaryBorderColor: accent,
        secondaryColor: surfaceHover,
        tertiaryColor: bg,
        lineColor: textMuted,
        textColor: text,
        mainBkg: surface,
        nodeBorder: borderStrong,
        clusterBkg: surface,
        clusterBorder: border,
        edgeLabelBackground: bg,
        titleColor: text,
        actorBkg: surface,
        actorBorder: borderStrong,
        actorTextColor: text,
        actorLineColor: border,
        signalColor: textMuted,
        signalTextColor: text,
        labelBoxBkgColor: surface,
        labelBoxBorderColor: border,
        labelTextColor: text,
        loopTextColor: text,
        noteBkgColor: surfaceHover,
        noteTextColor: text,
        noteBorderColor: border,
        activationBkgColor: surfaceHover,
        activationBorderColor: borderStrong,
        sectionBkgColor: surface,
        altSectionBkgColor: bg,
        sectionBkgColor2: surfaceHover,
        taskBkgColor: accentSoft,
        taskBorderColor: accent,
        taskTextColor: text,
        taskTextLightColor: text,
        taskTextDarkColor: text,
        taskTextOutsideColor: text,
        taskTextClickableColor: accent,
        gridColor: border,
        doneTaskBkgColor: surfaceHover,
        doneTaskBorderColor: borderStrong,
      },
      flowchart: { htmlLabels: true, useMaxWidth: true },
      sequence: { useMaxWidth: true },
      gantt: { useMaxWidth: true },
      journey: { useMaxWidth: true },
      timeline: { useMaxWidth: true },
    }
  }

  function loadMermaid() {
    if (!loaded) {
      loaded = import('/mermaid-dist/mermaid.esm.min.mjs').then(function (module) {
        return module.default
      })
    }
    return loaded
  }

  /* ------------------------------------------------------------------ */
  /* 内联缩放                                                            */
  /* ------------------------------------------------------------------ */

  var inlineStates = new WeakMap()
  var zoomTimers = new WeakMap()

  function stateOf(figure) {
    var state = inlineStates.get(figure)
    if (!state) {
      state = { scale: 1, x: 0, y: 0 }
      inlineStates.set(figure, state)
    }
    return state
  }

  function canvasOf(figure) {
    return figure.querySelector('[data-mermaid-canvas]')
  }

  function svgOf(figure) {
    var canvas = canvasOf(figure)
    return canvas ? canvas.querySelector('svg') : null
  }

  function flashZooming(figure) {
    figure.classList.add('is-zooming')
    var previous = zoomTimers.get(figure)
    if (previous) window.clearTimeout(previous)
    zoomTimers.set(
      figure,
      window.setTimeout(function () {
        figure.classList.remove('is-zooming')
      }, 260),
    )
  }

  function applyInlineTransform(figure) {
    var svg = svgOf(figure)
    if (!svg) return
    var state = stateOf(figure)
    svg.style.transform =
      state.scale > INLINE_MIN_ZOOM + EPSILON || state.x !== 0 || state.y !== 0
        ? 'translate3d(' + state.x + 'px, ' + state.y + 'px, 0) scale(' + state.scale + ')'
        : ''
  }

  function clampInlinePan(figure) {
    var canvas = canvasOf(figure)
    var svg = svgOf(figure)
    if (!canvas || !svg) return
    var state = stateOf(figure)
    var rect = svg.getBoundingClientRect()
    var width = rect.width / state.scale
    var height = rect.height / state.scale
    var maxX = Math.max(0, (width * state.scale - canvas.clientWidth) / 2)
    var maxY = Math.max(0, (height * state.scale - canvas.clientHeight) / 2)
    state.x = clamp(state.x, -maxX, maxX)
    state.y = clamp(state.y, -maxY, maxY)
  }

  function syncInlineControls(figure) {
    var state = stateOf(figure)
    figure.classList.toggle('is-zoomed', state.scale > INLINE_MIN_ZOOM + EPSILON)
    var label = figure.querySelector('[data-mermaid-zoom-label]')
    if (label) label.textContent = Math.round(state.scale * 100) + '%'
    var zoomOut = figure.querySelector('[data-mermaid-act="zoom-out"]')
    if (zoomOut) zoomOut.disabled = state.scale <= INLINE_MIN_ZOOM + EPSILON
    var zoomIn = figure.querySelector('[data-mermaid-act="zoom-in"]')
    if (zoomIn) zoomIn.disabled = state.scale >= INLINE_MAX_ZOOM - EPSILON
  }

  function renderInline(figure, animate) {
    var svg = svgOf(figure)
    if (!svg) return
    var state = stateOf(figure)
    if (state.scale <= INLINE_MIN_ZOOM + EPSILON) {
      state.scale = INLINE_MIN_ZOOM
      state.x = 0
      state.y = 0
    }
    if (animate) flashZooming(figure)
    applyInlineTransform(figure)
    clampInlinePan(figure)
    applyInlineTransform(figure)
    syncInlineControls(figure)
  }

  function zoomInline(figure, next, originX, originY, animate) {
    var state = stateOf(figure)
    var target = clamp(next, INLINE_MIN_ZOOM, INLINE_MAX_ZOOM)
    if (Math.abs(target - state.scale) < EPSILON) return
    var ratio = target / state.scale
    state.x = originX - (originX - state.x) * ratio
    state.y = originY - (originY - state.y) * ratio
    state.scale = target
    renderInline(figure, animate)
  }

  function runInlineAction(figure, action) {
    var state = stateOf(figure)
    if (action === 'zoom-in') zoomInline(figure, state.scale * INLINE_STEP, 0, 0, true)
    else if (action === 'zoom-out') zoomInline(figure, state.scale / INLINE_STEP, 0, 0, true)
    else if (action === 'reset') {
      state.scale = INLINE_MIN_ZOOM
      state.x = 0
      state.y = 0
      renderInline(figure, true)
    } else if (action === 'expand') openViewer(figure)
  }

  function createToolButton(action, label, title, markup) {
    var button = document.createElement('button')
    button.type = 'button'
    button.className = 'mermaid-diagram-tool'
    button.dataset.mermaidAct = action
    button.setAttribute('aria-label', label)
    button.title = title
    button.innerHTML = markup
    return button
  }

  function ensureTools(figure) {
    if (figure.querySelector('[data-mermaid-tools]')) return

    var tools = document.createElement('div')
    tools.className = 'mermaid-diagram-tools mermaid-diagram-tools-right'
    tools.dataset.mermaidTools = ''

    var zoomOut = createToolButton('zoom-out', LABELS.zoomOut, LABELS.zoomOut + ' (-)', ICONS.zoomOut)
    var zoomLabel = document.createElement('button')
    zoomLabel.type = 'button'
    zoomLabel.className = 'mermaid-diagram-zoom'
    zoomLabel.dataset.mermaidAct = 'reset'
    zoomLabel.dataset.mermaidZoomLabel = ''
    zoomLabel.textContent = '100%'
    zoomLabel.setAttribute('aria-label', LABELS.reset)
    zoomLabel.title = LABELS.reset + ' (0)'
    var zoomIn = createToolButton('zoom-in', LABELS.zoomIn, LABELS.zoomIn + ' (+)', ICONS.zoomIn)
    var expand = createToolButton('expand', LABELS.expand, LABELS.expand, ICONS.expand)

    tools.appendChild(zoomOut)
    tools.appendChild(zoomLabel)
    tools.appendChild(zoomIn)
    tools.appendChild(expand)
    figure.appendChild(tools)

    tools.addEventListener('click', function (event) {
      event.stopPropagation()
      var button = event.target.closest ? event.target.closest('button[data-mermaid-act]') : null
      if (!button || button.disabled) return
      runInlineAction(figure, button.dataset.mermaidAct || '')
    })
  }

  /* ------------------------------------------------------------------ */
  /* 代码 / 图表切换：源码本来就留在 DOM 里，切换只改显隐                    */
  /* ------------------------------------------------------------------ */

  var MODE_SOURCE = 'source'
  var MODE_DIAGRAM = 'diagram'

  /** 两个按钮同时显示，当前视图高亮；图表态高亮「图表」，代码态高亮「代码」 */
  function syncCodeToggle(figure) {
    var showingSource = figure.classList.contains('is-source')
    Array.prototype.forEach.call(
      figure.querySelectorAll('[data-mermaid-mode]'),
      function (button) {
        var active = (button.dataset.mermaidMode === MODE_SOURCE) === showingSource
        button.classList.toggle('is-active', active)
        button.setAttribute('aria-pressed', String(active))
      },
    )
  }

  function setSourceMode(figure, showSource) {
    figure.classList.toggle('is-source', showSource)
    syncCodeToggle(figure)
  }

  function createModeButton(mode, label, title) {
    var button = document.createElement('button')
    button.type = 'button'
    button.className = 'mermaid-diagram-mode'
    button.dataset.mermaidMode = mode
    button.textContent = label
    button.setAttribute('aria-label', title)
    button.title = title
    return button
  }

  /** 左上角工具条：图表渲染成功后才出现，与右上角缩放工具一样悬停 / 聚焦淡入 */
  function ensureCodeToggle(figure) {
    if (figure.querySelector('[data-mermaid-code-tools]')) return

    var tools = document.createElement('div')
    tools.className = 'mermaid-diagram-tools mermaid-diagram-tools-left'
    tools.dataset.mermaidCodeTools = ''

    tools.appendChild(createModeButton(MODE_SOURCE, LABELS.codeView, LABELS.showCode))
    tools.appendChild(createModeButton(MODE_DIAGRAM, LABELS.diagramView, LABELS.showDiagram))
    figure.appendChild(tools)
    syncCodeToggle(figure)

    tools.addEventListener('click', function (event) {
      event.stopPropagation()
      var button = event.target.closest ? event.target.closest('button[data-mermaid-mode]') : null
      if (!button) return
      setSourceMode(figure, button.dataset.mermaidMode === MODE_SOURCE)
    })
  }

  function bindInline(figure) {
    if (figure.dataset.mermaidZoomBound === '1') return
    var canvas = canvasOf(figure)
    if (!canvas) return
    figure.dataset.mermaidZoomBound = '1'

    var pointers = new Map()
    var pinch = null
    var dragging = false
    var moved = false
    var startX = 0
    var startY = 0
    var lastX = 0
    var lastY = 0

    function originOf(clientX, clientY) {
      var rect = canvas.getBoundingClientRect()
      return { x: clientX - rect.left - rect.width / 2, y: clientY - rect.top - rect.height / 2 }
    }

    function pinchDistance() {
      var values = Array.from(pointers.values())
      var a = values[0]
      var b = values[1]
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0
    }

    function pinchOrigin() {
      var values = Array.from(pointers.values())
      var a = values[0]
      var b = values[1]
      return a && b ? originOf((a.x + b.x) / 2, (a.y + b.y) / 2) : { x: 0, y: 0 }
    }

    canvas.addEventListener('pointerdown', function (event) {
      if (event.pointerType === 'mouse' && event.button !== 0) return
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })

      if (pointers.size === 2) {
        pinch = { distance: pinchDistance(), scale: stateOf(figure).scale }
        dragging = false
        moved = true
        figure.classList.remove('is-dragging')
        return
      }
      if (pointers.size > 2) return

      moved = false
      startX = event.clientX
      startY = event.clientY
      dragging = stateOf(figure).scale > INLINE_MIN_ZOOM + EPSILON
      if (!dragging) return
      lastX = event.clientX
      lastY = event.clientY
      canvas.setPointerCapture(event.pointerId)
      figure.classList.add('is-dragging')
    })

    canvas.addEventListener('pointermove', function (event) {
      var pointer = pointers.get(event.pointerId)
      if (!pointer) return
      pointer.x = event.clientX
      pointer.y = event.clientY

      if (pointers.size >= 2) {
        if (!pinch || pinch.distance <= 0) return
        var distance = pinchDistance()
        if (distance <= 0) return
        var origin = pinchOrigin()
        zoomInline(figure, pinch.scale * (distance / pinch.distance), origin.x, origin.y, false)
        return
      }

      if (!dragging) return
      if (Math.abs(event.clientX - startX) > 4 || Math.abs(event.clientY - startY) > 4) moved = true
      var state = stateOf(figure)
      state.x += event.clientX - lastX
      state.y += event.clientY - lastY
      lastX = event.clientX
      lastY = event.clientY
      renderInline(figure, false)
    })

    function endPointer(event) {
      pointers.delete(event.pointerId)
      if (pointers.size === 2) {
        pinch = { distance: pinchDistance(), scale: stateOf(figure).scale }
      } else if (pointers.size < 2) {
        pinch = null
      }
      if (pointers.size > 0) return
      if (dragging) {
        dragging = false
        figure.classList.remove('is-dragging')
      }
      if (canvas.hasPointerCapture && canvas.hasPointerCapture(event.pointerId)) {
        canvas.releasePointerCapture(event.pointerId)
      }
    }

    canvas.addEventListener('pointerup', endPointer)
    canvas.addEventListener('pointercancel', function (event) {
      endPointer(event)
      moved = false
    })

    canvas.addEventListener('click', function (event) {
      if (moved) {
        moved = false
        return
      }
      if (event.ctrlKey || event.metaKey) return
      var target = event.target
      if (target.closest && target.closest('a')) return
      openViewer(figure)
    })

    canvas.addEventListener(
      'wheel',
      function (event) {
        if (!event.ctrlKey && !event.metaKey) return
        event.preventDefault()
        var origin = originOf(event.clientX, event.clientY)
        zoomInline(
          figure,
          stateOf(figure).scale * Math.exp(-event.deltaY * 0.002),
          origin.x,
          origin.y,
          false,
        )
      },
      { passive: false },
    )
  }

  function enhance(figure) {
    if (!svgOf(figure)) return
    ensureTools(figure)
    ensureCodeToggle(figure)
    bindInline(figure)
    renderInline(figure, false)
  }

  /* ------------------------------------------------------------------ */
  /* 放大浮窗（预览 iframe 覆盖整个预览面板）                               */
  /* ------------------------------------------------------------------ */

  var viewer = null
  var viewerStage = null
  var viewerContent = null
  var viewerZoomLabel = null
  var viewerAvail = { width: 1, height: 1 }
  var viewerBase = { width: 1, height: 1 }
  var viewerFit = 1
  var viewerZoom = 1
  var viewerX = 0
  var viewerY = 0
  var viewerOpen = false
  var activeFigure = null
  var viewerSeq = 0
  var scrollLocked = false
  // 打开时内联图表的屏幕位置：收起动画要飞回这里
  var sourceRect = null
  // 图表被搬进浮窗期间给 figure 保高，避免背后的页面塌陷、关闭时跳动
  var liftedFigure = null
  var liftedMinHeight = ''
  var savedSvgStyles = new WeakMap()

  function lockScroll() {
    if (scrollLocked) return
    scrollLocked = true
    document.documentElement.style.overflow = 'hidden'
  }

  function unlockScroll() {
    if (!scrollLocked) return
    scrollLocked = false
    document.documentElement.style.overflow = ''
  }

  /** 浮窗内容的布局中心（未加 transform 时）；缩放锚点与 FLIP 动画都以它为准 */
  function viewerLayoutCenter() {
    if (!viewerStage) return { x: 0, y: 0 }
    var rect = viewerStage.getBoundingClientRect()
    var style = getComputedStyle(viewerStage)
    var left = rect.left + (parseFloat(style.paddingLeft) || 0)
    var right = rect.right - (parseFloat(style.paddingRight) || 0)
    var top = rect.top + (parseFloat(style.paddingTop) || 0)
    var bottom = rect.bottom - (parseFloat(style.paddingBottom) || 0)
    return { x: (left + right) / 2, y: (top + bottom) / 2 }
  }

  function cancelViewerAnimations() {
    if (viewer) {
      viewer.getAnimations().forEach(function (animation) {
        animation.cancel()
      })
    }
    if (viewerContent) {
      viewerContent.getAnimations().forEach(function (animation) {
        animation.cancel()
      })
    }
  }

  /** 用户开始缩放 / 拖动时停掉入场动画，避免内联 transform 被动画覆盖 */
  function stopViewerContentMotion() {
    if (!viewerContent) return
    viewerContent.getAnimations().forEach(function (animation) {
      animation.cancel()
    })
  }

  function releaseLiftedFigure() {
    if (!liftedFigure) return
    liftedFigure.style.minHeight = liftedMinHeight
    liftedFigure = null
    liftedMinHeight = ''
  }

  /**
   * 浮窗内容的基础 transform（缩放 / 平移）。FLIP 的起止帧都必须保持
   * 「translate + scale」两个函数，浏览器才会逐项插值，而不是退化成矩阵分解。
   */
  function viewerBaseTransform() {
    return 'translate3d(' + viewerX + 'px, ' + viewerY + 'px, 0) scale(' + viewerFit * viewerZoom + ')'
  }

  /** 把内容映射到 source 位置：translate 让中心对齐，scale 让宽度等于 source 宽度 */
  function viewerTargetTransform(source) {
    var center = viewerLayoutCenter()
    if (!viewerBase.width || !source.width) return null
    var ratio = source.width / viewerBase.width
    if (!Number.isFinite(ratio) || ratio <= 0) return null
    var dx = source.left + source.width / 2 - center.x
    var dy = source.top + source.height / 2 - center.y
    return 'translate3d(' + dx + 'px, ' + dy + 'px, 0) scale(' + ratio + ')'
  }

  function createViewer() {
    if (viewer && viewer.isConnected) return viewer
    var root = document.createElement('div')
    root.className = 'mermaid-viewer'
    root.id = 'momo-mermaid-viewer'
    root.setAttribute('role', 'dialog')
    root.setAttribute('aria-modal', 'true')
    root.setAttribute('aria-label', LABELS.viewer)
    root.hidden = true
    root.innerHTML =
      '<div class="mermaid-viewer-stage" data-mermaid-viewer-stage>' +
      '<div class="mermaid-viewer-content" data-mermaid-viewer-content></div>' +
      '</div>' +
      '<div class="mermaid-viewer-bar">' +
      '<button class="mermaid-viewer-btn" type="button" data-act="zoom-out" aria-label="' + LABELS.zoomOut + '" title="' + LABELS.zoomOut + ' (-)">' + ICONS.zoomOut + '</button>' +
      '<span class="mermaid-viewer-zoom" data-mermaid-viewer-zoom>100%</span>' +
      '<button class="mermaid-viewer-btn" type="button" data-act="zoom-in" aria-label="' + LABELS.zoomIn + '" title="' + LABELS.zoomIn + ' (+)">' + ICONS.zoomIn + '</button>' +
      '<button class="mermaid-viewer-btn" type="button" data-act="reset" aria-label="' + LABELS.reset + '" title="' + LABELS.reset + ' (0)">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9V5a2 2 0 0 1 2-2h4"></path><path d="M21 9V5a2 2 0 0 0-2-2h-4"></path><path d="M3 15v4a2 2 0 0 0 2 2h4"></path><path d="M21 15v4a2 2 0 0 1-2 2h-4"></path></svg>' +
      '</button>' +
      '<span class="mermaid-viewer-divider" aria-hidden="true"></span>' +
      '<button class="mermaid-viewer-btn mermaid-viewer-close" type="button" data-act="close" aria-label="' + LABELS.close + '" title="' + LABELS.close + ' (Esc)">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>' +
      '</button>' +
      '</div>'
    document.body.appendChild(root)

    viewer = root
    viewerStage = root.querySelector('[data-mermaid-viewer-stage]')
    viewerContent = root.querySelector('[data-mermaid-viewer-content]')
    viewerZoomLabel = root.querySelector('[data-mermaid-viewer-zoom]')

    root.querySelectorAll('[data-act]').forEach(function (element) {
      element.addEventListener('click', function () {
        var action = element.dataset.act
        if (action === 'close') closeViewer()
        else if (action === 'zoom-in') zoomViewer(viewerZoom * VIEWER_STEP, 0, 0, true)
        else if (action === 'zoom-out') zoomViewer(viewerZoom / VIEWER_STEP, 0, 0, true)
        else if (action === 'reset') resetViewerZoom(true)
      })
    })

    bindViewerStage(viewerStage)
    document.addEventListener('keydown', function (event) {
      if (!viewerOpen) return
      switch (event.key) {
        case 'Escape':
          closeViewer()
          break
        case '+':
        case '=':
          zoomViewer(viewerZoom * VIEWER_STEP, 0, 0, true)
          break
        case '-':
        case '_':
          zoomViewer(viewerZoom / VIEWER_STEP, 0, 0, true)
          break
        case '0':
          resetViewerZoom(true)
          break
        default:
          return
      }
      event.preventDefault()
    })
    window.addEventListener('resize', function () {
      if (viewerOpen) layoutViewer(false)
    })

    return root
  }

  function stageOrigin(clientX, clientY) {
    var center = viewerLayoutCenter()
    return { x: clientX - center.x, y: clientY - center.y }
  }

  function clampViewerPan() {
    var scale = viewerFit * viewerZoom
    var maxX = Math.max(0, (viewerBase.width * scale - viewerAvail.width) / 2)
    var maxY = Math.max(0, (viewerBase.height * scale - viewerAvail.height) / 2)
    viewerX = clamp(viewerX, -maxX, maxX)
    viewerY = clamp(viewerY, -maxY, maxY)
  }

  function syncViewerControls() {
    if (viewerZoomLabel) viewerZoomLabel.textContent = Math.round(viewerZoom * 100) + '%'
    var zoomOut = viewer.querySelector('[data-act="zoom-out"]')
    if (zoomOut) zoomOut.disabled = viewerZoom <= VIEWER_MIN_ZOOM + EPSILON
    var zoomIn = viewer.querySelector('[data-act="zoom-in"]')
    if (zoomIn) zoomIn.disabled = viewerZoom >= VIEWER_MAX_ZOOM - EPSILON
    var reset = viewer.querySelector('[data-act="reset"]')
    if (reset) {
      reset.disabled =
        Math.abs(viewerZoom - 1) < EPSILON && Math.abs(viewerX) < 0.5 && Math.abs(viewerY) < 0.5
    }
  }

  function applyViewerTransform(animate) {
    if (!viewerContent) return
    if (animate) {
      viewerContent.classList.add('is-animating')
      window.setTimeout(function () {
        if (viewerContent) viewerContent.classList.remove('is-animating')
      }, 260)
    }
    viewerContent.style.transform = viewerBaseTransform()
    syncViewerControls()
  }

  function layoutViewer(reset) {
    if (!viewerContent || !viewerStage) return
    var svg = viewerContent.querySelector('svg')
    if (!svg) return
    // 布局变化（打开 / 主题重画 / 视口缩放）会改写基础 transform，先停掉正在跑的 FLIP
    stopViewerContentMotion()

    var box = svg.viewBox && svg.viewBox.baseVal
    var width = box && box.width > 0 ? box.width : 0
    var height = box && box.height > 0 ? box.height : 0
    if (!width || !height) {
      var rect = svg.getBoundingClientRect()
      width = rect.width || 1
      height = rect.height || 1
    }

    viewerContent.style.width = width + 'px'
    viewerContent.style.height = height + 'px'
    svg.style.maxWidth = 'none'
    svg.style.width = '100%'
    svg.style.height = '100%'

    var style = getComputedStyle(viewerStage)
    var availWidth = Math.max(
      1,
      viewerStage.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0),
    )
    var availHeight = Math.max(
      1,
      viewerStage.clientHeight - (parseFloat(style.paddingTop) || 0) - (parseFloat(style.paddingBottom) || 0),
    )
    viewerAvail = { width: availWidth, height: availHeight }
    viewerBase = { width: width, height: height }

    var fit = Math.min(availWidth / width, availHeight / height, VIEWER_MAX_FIT)
    viewerFit = Number.isFinite(fit) && fit > 0 ? fit : 1

    if (reset) {
      viewerZoom = 1
      viewerX = 0
      viewerY = 0
    } else {
      clampViewerPan()
    }
    applyViewerTransform(false)
  }

  function zoomViewer(next, originX, originY, animate) {
    stopViewerContentMotion()
    var target = clamp(next, VIEWER_MIN_ZOOM, VIEWER_MAX_ZOOM)
    if (Math.abs(target - viewerZoom) < EPSILON) return
    var ratio = target / viewerZoom
    viewerX = originX - (originX - viewerX) * ratio
    viewerY = originY - (originY - viewerY) * ratio
    viewerZoom = target
    clampViewerPan()
    applyViewerTransform(animate)
  }

  function resetViewerZoom(animate) {
    stopViewerContentMotion()
    viewerZoom = 1
    viewerX = 0
    viewerY = 0
    clampViewerPan()
    applyViewerTransform(animate)
  }

  function returnSvg(svg, figure) {
    if (!figure || !figure.isConnected) return
    var canvas = canvasOf(figure)
    if (!canvas) return
    var original = savedSvgStyles.get(svg)
    if (original === null || original === undefined) svg.removeAttribute('style')
    else svg.setAttribute('style', original)
    canvas.replaceChildren(svg)
    renderInline(figure, false)
  }

  function openViewer(figure) {
    var svg = svgOf(figure)
    if (!svg) return
    var root = createViewer()
    if (!root || !viewerContent) return

    // 关闭动画还没结束就又打开了：先把上一张还回原位，别让它丢节点
    var previousFigure = activeFigure
    var previousSvg = viewerContent.querySelector('svg')
    if (previousSvg && previousSvg !== svg) returnSvg(previousSvg, previousFigure)

    var openedNow = !viewerOpen
    if (openedNow) {
      viewerOpen = true
      root.hidden = false
      root.setAttribute('aria-hidden', 'false')
      lockScroll()
      cancelViewerAnimations()
      if (!reducedMotion()) {
        root.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' })
      }
    }

    activeFigure = figure
    var state = stateOf(figure)
    state.scale = INLINE_MIN_ZOOM
    state.x = 0
    state.y = 0
    svg.style.transform = ''
    figure.classList.remove('is-zoomed', 'is-zooming')
    syncInlineControls(figure)

    // 飞行起点：复位后的内联位置
    var fromRect = svg.getBoundingClientRect()
    if (liftedFigure !== figure) {
      releaseLiftedFigure()
      liftedFigure = figure
      liftedMinHeight = figure.style.minHeight
      figure.style.minHeight = figure.offsetHeight + 'px'
    }

    savedSvgStyles.set(svg, svg.getAttribute('style'))
    viewerContent.replaceChildren(svg)
    sourceRect = fromRect
    layoutViewer(true)

    // 从正文里的位置放大到全屏（FLIP）
    if (openedNow && !reducedMotion()) {
      var from = viewerTargetTransform(fromRect)
      var to = viewerContent.style.transform
      if (from && to) {
        viewerContent.animate(
          [
            { transform: from, opacity: 0.55 },
            { transform: to, opacity: 1 },
          ],
          { duration: 360, easing: 'cubic-bezier(0.22, 0.61, 0.36, 1)' },
        )
      }
    }

    var closeButton = root.querySelector('[data-act="close"]')
    if (closeButton) closeButton.focus({ preventScroll: true })
  }

  function closeViewer(immediate) {
    if (!viewerOpen) return
    var root = viewer
    if (!root) return

    viewerOpen = false
    var figure = activeFigure
    activeFigure = null
    var content = viewerContent
    var svg = content ? content.querySelector('svg') : null
    var token = ++viewerSeq
    var reduced = reducedMotion()

    // 打开动画还没跑完就收起：先停掉，接下来以当前基础 transform 为准
    cancelViewerAnimations()

    function finish() {
      if (token !== viewerSeq || viewerOpen) return
      root.setAttribute('aria-hidden', 'true')
      root.hidden = true
      cancelViewerAnimations()

      if (svg) returnSvg(svg, figure)
      releaseLiftedFigure()
      if (content) content.replaceChildren()
      sourceRect = null
      unlockScroll()
    }

    if (immediate || reduced || !content) {
      finish()
      return
    }

    var animations = []
    var source = sourceRect
    if (source) {
      var from = content.style.transform
      var to = viewerTargetTransform(source)
      if (from && to) {
        animations.push(
          content.animate(
            [
              { transform: from, opacity: 1 },
              { transform: to, opacity: 0.35 },
            ],
            { duration: 300, easing: 'cubic-bezier(0.32, 0.72, 0, 1)', fill: 'forwards' },
          ),
        )
      }
    }
    animations.push(
      root.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 280,
        easing: 'ease-in',
        fill: 'forwards',
      }),
    )
    Promise.allSettled(
      animations.map(function (animation) {
        return animation.finished
      }),
    ).then(finish)
  }

  function mountActiveSvg() {
    if (!viewerOpen || !viewerContent || !activeFigure) return
    var svg = svgOf(activeFigure)
    if (!svg) return
    svg.style.transform = ''
    savedSvgStyles.set(svg, svg.getAttribute('style'))
    viewerContent.replaceChildren(svg)
    layoutViewer(false)
  }

  function bindViewerStage(stage) {
    var pointers = new Map()
    var pinch = null
    var dragging = false
    var moved = false
    var lastX = 0
    var lastY = 0
    // pointerdown 的原始目标：捕获指针后 click 会被重定向到舞台，只能靠它判断点的是图还是空白
    var downTarget = null

    stage.addEventListener(
      'wheel',
      function (event) {
        if (!viewerOpen) return
        event.preventDefault()
        var origin = stageOrigin(event.clientX, event.clientY)
        zoomViewer(viewerZoom * Math.exp(-event.deltaY * 0.0015), origin.x, origin.y, false)
      },
      { passive: false },
    )

    function distance() {
      var values = Array.from(pointers.values())
      var a = values[0]
      var b = values[1]
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0
    }

    stage.addEventListener('pointerdown', function (event) {
      if (!viewerOpen) return
      if (event.pointerType === 'mouse' && event.button !== 0) return
      stopViewerContentMotion()
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
      if (pointers.size === 2) {
        pinch = { distance: distance(), scale: viewerZoom }
        dragging = false
        moved = true
        stage.classList.remove('is-dragging')
        return
      }
      if (pointers.size > 2) return
      downTarget = event.target
      moved = false
      dragging = true
      lastX = event.clientX
      lastY = event.clientY
      stage.setPointerCapture(event.pointerId)
      stage.classList.add('is-dragging')
    })

    stage.addEventListener('pointermove', function (event) {
      var pointer = pointers.get(event.pointerId)
      if (!pointer) return
      pointer.x = event.clientX
      pointer.y = event.clientY

      if (pointers.size >= 2) {
        if (!pinch || pinch.distance <= 0) return
        var current = distance()
        if (current <= 0) return
        var values = Array.from(pointers.values())
        var a = values[0]
        var b = values[1]
        var origin = a && b ? stageOrigin((a.x + b.x) / 2, (a.y + b.y) / 2) : { x: 0, y: 0 }
        zoomViewer(pinch.scale * (current / pinch.distance), origin.x, origin.y, false)
        return
      }

      if (!dragging) return
      if (Math.abs(event.clientX - lastX) > 1 || Math.abs(event.clientY - lastY) > 1) moved = true
      viewerX += event.clientX - lastX
      viewerY += event.clientY - lastY
      lastX = event.clientX
      lastY = event.clientY
      clampViewerPan()
      applyViewerTransform(false)
    })

    function endPointer(event) {
      pointers.delete(event.pointerId)
      if (pointers.size === 2) {
        pinch = { distance: distance(), scale: viewerZoom }
      } else if (pointers.size < 2) {
        pinch = null
      }
      if (pointers.size > 0) return
      dragging = false
      stage.classList.remove('is-dragging')
      if (stage.hasPointerCapture && stage.hasPointerCapture(event.pointerId)) {
        stage.releasePointerCapture(event.pointerId)
      }
    }

    stage.addEventListener('pointerup', function (event) {
      // 点空白处关闭；点图表本体不算（拖动 / 双击缩放的范围）
      var tappedStage = pointers.size === 1 && !pinch && !moved && downTarget === stage
      endPointer(event)
      if (tappedStage) closeViewer()
    })
    stage.addEventListener('pointercancel', function (event) {
      endPointer(event)
      moved = false
    })

    stage.addEventListener('dblclick', function (event) {
      if (!viewerOpen) return
      // 捕获指针后 dblclick 的 target 是舞台，按坐标判断是否落在图上
      var rect = viewerContent ? viewerContent.getBoundingClientRect() : null
      if (
        !rect ||
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      ) {
        return
      }
      if (viewerZoom > 1 + EPSILON) {
        resetViewerZoom(true)
      } else {
        var origin = stageOrigin(event.clientX, event.clientY)
        zoomViewer(2, origin.x, origin.y, true)
      }
    })
  }

  /* ------------------------------------------------------------------ */
  /* 渲染主流程                                                          */
  /* ------------------------------------------------------------------ */

  function renderAll(force) {
    // 增量 patch 可能把正在浮窗里查看的图表整个换掉（甚至把图表删掉）
    if (activeFigure && !activeFigure.isConnected) closeViewer(true)

    var figures = Array.prototype.slice.call(document.querySelectorAll('[data-mermaid]'))
    if (figures.length === 0) return Promise.resolve()

    var token = ++seq
    themeKey = readThemeKey()

    return loadMermaid()
      .then(function (mermaid) {
        if (token !== seq) return
        mermaid.initialize(config())

        return figures.reduce(function (chain, figure) {
          return chain.then(function () {
            if (token !== seq) return
            var sourceNode = figure.querySelector('[data-mermaid-source]')
            var canvas = figure.querySelector('[data-mermaid-canvas]')
            var source = sourceNode && sourceNode.textContent ? sourceNode.textContent.trim() : ''
            if (!canvas || !source) return
            if (!force && figure.classList.contains('is-rendered') && canvas.childNodes.length > 0) return

            canvas.textContent = ''
            figure.classList.remove('is-rendered', 'is-error')
            return mermaid
              .render('cms-mermaid-' + token + '-' + Math.random().toString(36).slice(2, 8), source)
              .then(function (result) {
                if (token !== seq) return
                canvas.innerHTML = result.svg
                figure.classList.add('is-rendered')
                if (figure === activeFigure) mountActiveSvg()
                else enhance(figure)
              })
              .catch(function (error) {
                if (token !== seq) return
                figure.classList.add('is-error')
                console.error('[cms mermaid] 图表渲染失败', error)
              })
          })
        }, Promise.resolve())
      })
      .catch(function (error) {
        console.error('[cms mermaid] 加载失败', error)
      })
  }

  function schedule(force) {
    queue = queue.then(function () {
      return renderAll(force)
    })
  }

  function scan() {
    if (!document.querySelector('[data-mermaid]')) return
    schedule(false)
  }

  // 增量 patch 之后由 preview-sync.js 调用
  window.__cmsPreviewMermaidScan = scan

  new MutationObserver(function () {
    var next = readThemeKey()
    if (next === themeKey) return
    themeKey = next
    schedule(true)
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })

  // 视口变化会改变 SVG 的布局尺寸，放大中的图表重新夹紧平移
  window.addEventListener('resize', function () {
    Array.prototype.forEach.call(
      document.querySelectorAll('[data-mermaid].is-zoomed'),
      function (figure) {
        renderInline(figure, false)
      },
    )
  })

  scan()
})()
