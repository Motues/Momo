/* preview-drag.js — 预览里的图片拖拽排序（微信朋友圈式）
 *
 * 由 cms/server/preview.mjs 原样内联进预览文档（不是模块，也不会被 Vite 处理）：
 * - 只作用于服务端标了 data-cms-gid 的拼图组（组内 ≥2 张才会被标注）；
 * - 拖动时其它图片**一律不动**：拼图按行算高度，图片换行会让行高重算、位置反复跳，
 *   所以这里只在目标位置画「插入标记」（目标格子描边 + 插入侧竖线），松手才真正换位；
 * - 松手后 postMessage 给父窗口（{ type: 'cms-image-reorder', gid, order }），由它改写
 *   Markdown 并立刻重绘预览，新顺序与新行高一次性出现；
 * - 预览是增量更新的（preview-sync.js），本脚本不会随每次输入重跑，所以扫描做成可重复
 *   调用的 scan()：绑定过节点跳过、新节点补绑，父窗口打完补丁会再调一次。
 */
;(function () {
  var MIN_MOVE = 4
  var LONG_PRESS = 260
  var EDGE = 56

  var drag = null
  // 预览是增量更新的（见 preview-sync.js）：图片节点可能被换掉而本脚本不会重跑，
  // 所以扫描必须可重复调用 —— 绑过的节点记在这里跳过，新节点补绑
  var boundGrids = new WeakSet()
  var boundItems = new WeakSet()

  /** 扫描当前 DOM 里的拼图组并绑定（父窗口打完补丁会再调一次） */
  function scan() {
    var grids = document.querySelectorAll('.image-collage[data-cms-gid]')
    for (var i = 0; i < grids.length; i++) {
      var grid = grids[i]
      var group = { grid: grid, gid: Number(grid.getAttribute('data-cms-gid')) }
      var count = 0
      for (var j = 0; j < grid.children.length; j++) {
        var item = grid.children[j]
        if (!item.classList || !item.classList.contains('collage-item')) continue
        count += 1
        if (boundItems.has(item)) continue
        boundItems.add(item)
        bindItem(group, item)
      }
      if (count < 2 || boundGrids.has(grid)) continue
      boundGrids.add(grid)
      bindGrid(group)
    }
  }

  window.__cmsPreviewDragScan = scan
  scan()

  function bindGrid(group) {
    group.grid.addEventListener('pointermove', onMove)
    group.grid.addEventListener('pointerup', onUp)
    group.grid.addEventListener('pointercancel', onUp)
    group.grid.addEventListener('lostpointercapture', onUp)
    group.grid.addEventListener('dragstart', function (e) {
      if (drag) e.preventDefault()
    })
  }

  function bindItem(group, item) {
    item.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return
      if (e.target && e.target.closest && e.target.closest('a')) return
      if (drag) return
      drag = {
        group: group,
        item: item,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        x: e.clientX,
        y: e.clientY,
        touch: e.pointerType !== 'mouse',
        active: false,
        timer: 0,
        ghost: null,
        wrap: null,
        hit: null,
        scrollSpeed: 0,
        scrollRaf: 0,
      }
      // 捕获到 grid 上：事件在整个窗口范围内都能收回来
      try {
        group.grid.setPointerCapture(e.pointerId)
      } catch (err) {
        /* 老浏览器 / 已被释放：忽略，事件仍会冒泡上来 */
      }
      if (drag.touch) {
        // 触屏：长按才起拖，先让纵向滚动正常工作
        drag.timer = setTimeout(function () {
          begin(drag)
        }, LONG_PRESS)
      } else {
        e.preventDefault()
      }
    })
  }

  function onMove(e) {
    var d = drag
    if (!d || e.pointerId !== d.pointerId) return
    d.x = e.clientX
    d.y = e.clientY

    if (!d.active) {
      var moved = Math.abs(d.x - d.startX) + Math.abs(d.y - d.startY)
      if (d.touch) {
        // 长按之前就滑动了：当成滚动，放弃这次拖动
        if (moved > 10) finish(true)
        return
      }
      if (moved < MIN_MOVE) return
      begin(d)
      if (!d.active) return
    }

    if (e.cancelable) e.preventDefault()
    placeGhost(d)
    update(d)
    autoScroll(d)
  }

  function onUp(e) {
    if (!drag || e.pointerId !== drag.pointerId) return
    finish(false)
  }

  /** 计算「松手后插到哪里」，并画出插入标记；不动任何图片的位置 */
  function update(d) {
    var hit = hitTest(d)
    // undefined = 指针在格子之间的空隙里：保留上一次的落点，避免标记闪烁
    if (hit !== undefined) d.hit = hit
    paint(d)
  }

  /**
   * 落点：{ el: 目标格子, after: 插在它后面, index: 在原顺序里的插入下标 }
   * 返回 null 表示「指针还在被拖的那张图上」（等于不移动），undefined 表示不在任何格子上。
   */
  function hitTest(d) {
    var grid = d.group.grid
    var self = d.item.getBoundingClientRect()
    if (d.x >= self.left && d.x <= self.right && d.y >= self.top && d.y <= self.bottom) return null

    var best = null
    var bestDist = Infinity
    var bestIndex = 0
    for (var i = 0; i < grid.children.length; i++) {
      var el = grid.children[i]
      if (el === d.item) continue
      var r = el.getBoundingClientRect()
      if (!r.width || !r.height) continue
      var inside = d.x >= r.left && d.x <= r.right && d.y >= r.top && d.y <= r.bottom
      var dist = inside
        ? 0
        : Math.abs(d.x - (r.left + r.width / 2)) + Math.abs(d.y - (r.top + r.height / 2))
      if (dist < bestDist) {
        bestDist = dist
        best = { el: el, rect: r, inside: inside, index: i }
      }
    }
    if (!best || !best.inside) return undefined

    var rect = best.rect
    var sameRow = d.y >= rect.top && d.y <= rect.bottom
    var after = sameRow ? d.x > rect.left + rect.width / 2 : d.y > rect.top + rect.height / 2
    return { el: best.el, after: after, index: best.index + (after ? 1 : 0) }
  }

  /** 只改 class：目标格子描边 + 插入侧竖线 */
  function paint(d) {
    var grid = d.group.grid
    for (var i = 0; i < grid.children.length; i++) {
      var el = grid.children[i]
      el.classList.remove('cms-drop-target', 'cms-drop-after')
    }
    if (!d.hit) return
    d.hit.el.classList.add('cms-drop-target')
    if (d.hit.after) d.hit.el.classList.add('cms-drop-after')
  }

  function begin(d) {
    if (!d || d.active) return
    clearTimeout(d.timer)
    var item = d.item
    var rect = item.getBoundingClientRect()
    if (rect.width < 8 || rect.height < 8) return

    d.active = true
    d.grabX = d.startX - rect.left
    d.grabY = d.startY - rect.top

    // 原图留在原位、变淡（它不会被移动，所以行高稳定）
    item.classList.add('cms-drag-source')

    // 幽灵：套一层 .image-collage 以继承拼图的样式变量（fixed 定位，不参与布局）
    var wrap = document.createElement('div')
    wrap.className = 'image-collage cms-drag-ghost-wrap'
    var ghost = item.cloneNode(true)
    ghost.className = item.className.replace('cms-drag-source', '').trim() + ' cms-drag-ghost'
    ghost.style.width = rect.width + 'px'
    ghost.style.height = rect.height + 'px'
    wrap.appendChild(ghost)
    var host = document.querySelector('.markdown-content') || document.body
    host.appendChild(wrap)

    d.ghost = ghost
    d.wrap = wrap
    document.documentElement.classList.add('cms-dragging')
    placeGhost(d)
    post('cms-image-drag-start')
  }

  function placeGhost(d) {
    if (!d.ghost) return
    var x = Math.round(d.x - d.grabX)
    var y = Math.round(d.y - d.grabY)
    d.ghost.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0) scale(1.02)'
  }

  function autoScroll(d) {
    var viewport = window.innerHeight
    var speed = 0
    if (d.y < EDGE) speed = -Math.max(2, Math.round((EDGE - d.y) / 4))
    else if (d.y > viewport - EDGE) speed = Math.max(2, Math.round((d.y - (viewport - EDGE)) / 4))
    d.scrollSpeed = speed
    if (!speed) {
      stopScroll(d)
      return
    }
    if (d.scrollRaf) return
    var step = function () {
      var cur = drag
      if (!cur || !cur.active || !cur.scrollSpeed) {
        if (cur) cur.scrollRaf = 0
        return
      }
      window.scrollBy(0, cur.scrollSpeed)
      update(cur)
      cur.scrollRaf = requestAnimationFrame(step)
    }
    d.scrollRaf = requestAnimationFrame(step)
  }

  function stopScroll(d) {
    if (!d || !d.scrollRaf) return
    cancelAnimationFrame(d.scrollRaf)
    d.scrollRaf = 0
  }

  /** cancel=true：Esc / 触屏滚动，什么都不提交 */
  function finish(cancel) {
    var d = drag
    if (!d) return
    clearTimeout(d.timer)
    drag = null
    stopScroll(d)
    d.item.classList.remove('cms-drag-source')
    for (var i = 0; i < d.group.grid.children.length; i++) {
      d.group.grid.children[i].classList.remove('cms-drop-target', 'cms-drop-after')
    }
    if (d.wrap && d.wrap.parentNode) d.wrap.parentNode.removeChild(d.wrap)
    document.documentElement.classList.remove('cms-dragging')
    post('cms-image-drag-end')
    if (!d.active || cancel || !d.hit) return

    var grid = d.group.grid
    var ids = []
    var from = -1
    for (var k = 0; k < grid.children.length; k++) {
      var el = grid.children[k]
      if (el === d.item) from = k
      var img = el.querySelector && el.querySelector('img[data-cms-idx]')
      if (!img) return
      ids.push(Number(img.getAttribute('data-cms-idx')))
    }
    if (from < 0) return

    // 「把 from 这张插到 hit.index 之前」→ 换算成移动后的完整顺序
    var order = ids.slice()
    var moved = order.splice(from, 1)[0]
    var pos = d.hit.index > from ? d.hit.index - 1 : d.hit.index
    order.splice(pos, 0, moved)
    if (order.join() === ids.join()) return
    post('cms-image-reorder', { gid: d.group.gid, order: order })
  }

  function post(type, extra) {
    var message = extra || {}
    message.type = type
    try {
      parent.postMessage(message, '*')
    } catch (err) {
      /* 父窗口不可用：忽略 */
    }
  }

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || !drag) return
    e.preventDefault()
    finish(true)
  })

  // 触屏上手指离开 iframe 后可能丢事件，兜底收尾
  window.addEventListener('blur', function () {
    if (drag) finish(true)
  })
})()
