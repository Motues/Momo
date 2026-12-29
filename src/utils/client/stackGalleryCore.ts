/* stackGalleryCore.ts — 正文 :::stack 与自动折叠 stack 样式的堆叠轮播交互（站点与 CMS 预览共用）
 *
 * 由站点在 Layout 中动态 import；CMS 预览读取本文件并用 TypeScript 去掉类型后内联
 *（见 cms/server/preview.mjs）。本文件必须保持普通脚本而不是 ES 模块：加载后挂到
 * window.__momoStackGalleryScan，供 swup 换页 / 预览增量更新重复扫描。
 * 结构由 src/plugins/rehype-stack-gallery.ts 生成；样式在 src/styles/markdown-special/stack.css。
 */
interface Window {
  __momoStackGalleryScan?: () => void
}

;(function () {
  'use strict'

  if (typeof window === 'undefined' || typeof document === 'undefined') return
  if (window.__momoStackGalleryScan) return

  interface CarouselInstance {
    sync: () => void
  }

  interface PointerState {
    id: number
    x: number
    y: number
    captured: boolean
  }

  var instances = new WeakMap<Element, CarouselInstance>()

  function scan(): void {
    var roots = document.querySelectorAll<HTMLElement>('[data-stack-gallery]')
    for (var i = 0; i < roots.length; i++) {
      var root = roots[i]
      var existing = instances.get(root)
      if (existing) {
        existing.sync()
        continue
      }
      var instance = init(root)
      if (instance) instances.set(root, instance)
    }
  }

  function init(root: HTMLElement): CarouselInstance | null {
    var slides = Array.prototype.slice.call(
      root.querySelectorAll<HTMLElement>('[data-stack-slide]'),
    ) as HTMLElement[]
    if (slides.length < 2) return null

    const viewport = root.querySelector<HTMLElement>('[data-stack-viewport]')
    var counter = root.querySelector<HTMLElement>('[data-stack-counter]')
    var total = slides.length
    var active = parseInt(root.getAttribute('data-active') || '0', 10)
    if (!isFinite(active)) active = 0
    active = ((active % total) + total) % total

    var SWIPE_MIN = 44
    var MOVE_MIN = 12
    var suppressClickUntil = 0
    var pointer: PointerState | null = null

    function normalize(value: number): number {
      return ((value % total) + total) % total
    }

    /** 环形的有符号最短距离：正数在右边，负数在左边；偶数张对半时优先放右边 */
    function offsetOf(index: number): number {
      var diff = (index - active + total) % total
      if (diff > total / 2) diff -= total
      return diff
    }

    function render(): void {
      root.setAttribute('data-active', String(active))
      if (counter) counter.textContent = (active + 1) + ' / ' + total

      var desktopSides = parseInt(root.getAttribute('data-stack-sides') || '2', 10)
      var mobileSides = parseInt(root.getAttribute('data-stack-mobile-sides') || '1', 10)
      if (!isFinite(desktopSides) || desktopSides < 0) desktopSides = 2
      if (!isFinite(mobileSides) || mobileSides < 0) mobileSides = 1
      var maxSides = Math.max(desktopSides, mobileSides)

      for (var i = 0; i < slides.length; i++) {
        var slide = slides[i]
        var index = i
        var diff = offsetOf(index)
        // 超过 ±3 的收进同一条隐藏轨道：按方向区分，隐藏时不会横向溢出
        var slot = diff > 3 ? 4 : diff < -3 ? -4 : diff
        slide.setAttribute('data-slot', String(slot))
        slide.setAttribute('tabindex', index === active ? '0' : '-1')
        if (index === active) slide.setAttribute('aria-current', 'true')
        else slide.removeAttribute('aria-current')
        if (Math.abs(diff) > maxSides) slide.setAttribute('aria-hidden', 'true')
        else slide.removeAttribute('aria-hidden')
      }
    }

    /** 预览增量更新可能增删轮播项：重新收幻灯片并恢复运行期属性，保留当前 active 位置 */
    function sync(): void {
      var next = Array.prototype.slice.call(
        root.querySelectorAll<HTMLElement>('[data-stack-slide]'),
      ) as HTMLElement[]
      if (next.length < 2) return
      var changed = next.length !== slides.length
      if (!changed) {
        for (var i = 0; i < next.length; i++) {
          if (next[i] !== slides[i]) {
            changed = true
            break
          }
        }
      }
      if (changed) {
        slides = next
        total = slides.length
        active = ((active % total) + total) % total
      }
      render()
    }

    function setActive(next: number): void {
      var target = normalize(next)
      if (target === active) return

      // 键盘切换时焦点跟着新的居中图片走；点箭头按钮不抢焦点
      var focused = document.activeElement
      var focusedSlide = focused && typeof focused.closest === 'function' ? focused.closest('[data-stack-slide]') : null
      var onSlide = !!focusedSlide && root.contains(focusedSlide)
      active = target
      render()
      if (onSlide && slides[active] && typeof slides[active].focus === 'function') {
        slides[active].focus({ preventScroll: true })
      }
    }

    // 侧图滑动后抬手时浏览器还会补发 click：在捕获阶段拦掉，别让它误切图或打开灯箱
    root.addEventListener(
      'pointerdown',
      function () {
        suppressClickUntil = 0
      },
      true,
    )

    root.addEventListener(
      'click',
      function (event) {
        if (performance.now() < suppressClickUntil) {
          event.preventDefault()
          event.stopPropagation()
          suppressClickUntil = 0
        }
      },
      true,
    )

    root.addEventListener('click', function (event) {
      var target = event.target as Element | null
      if (!target || typeof target.closest !== 'function') return

      var arrow = target.closest('[data-stack-prev], [data-stack-next]')
      if (arrow && root.contains(arrow)) {
        event.preventDefault()
        setActive(active + (arrow.hasAttribute('data-stack-next') ? 1 : -1))
        return
      }

      var slide = target.closest('[data-stack-slide]')
      if (!slide || !root.contains(slide)) return
      var index = parseInt(slide.getAttribute('data-index') || '', 10)
      if (!isFinite(index)) return

      if (index !== active) {
        event.preventDefault()
        setActive(index)
        return
      }

      // 中间图片由站点自己的灯箱监听点击；键盘激活按钮时把点击转给里面的 img
      if (!target.closest('img')) {
        var img = slide.querySelector<HTMLElement>('img')
        if (img) {
          event.preventDefault()
          img.click()
        }
      }
    })

    root.addEventListener('keydown', function (event) {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      event.preventDefault()
      setActive(active + (event.key === 'ArrowRight' ? 1 : -1))
    })

    if (viewport) {
      const view = viewport
      view.addEventListener('pointerdown', function (event) {
        if (event.pointerType === 'mouse' || !event.isPrimary || pointer) return
        pointer = {
          id: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          captured: false,
        }
      })

      view.addEventListener('pointermove', function (event) {
        if (!pointer || pointer.id !== event.pointerId) return
        var dx = event.clientX - pointer.x
        var dy = event.clientY - pointer.y
        if (Math.abs(dy) > MOVE_MIN && Math.abs(dy) > Math.abs(dx)) {
          // 纵向滚动优先：放弃这次横向手势，让页面正常滚
          pointer = null
          return
        }
        if (!pointer.captured && Math.abs(dx) > MOVE_MIN && Math.abs(dx) > Math.abs(dy) * 1.2) {
          pointer.captured = true
          try {
            view.setPointerCapture(event.pointerId)
          } catch (err) {
            /* 旧浏览器或指针已释放：仍然靠冒泡收事件 */
          }
        }
      })

      function endPointer(event: PointerEvent, cancelled: boolean): void {
        if (!pointer || pointer.id !== event.pointerId) return
        var state = pointer
        pointer = null
        if (view.hasPointerCapture && view.hasPointerCapture(event.pointerId)) {
          try {
            view.releasePointerCapture(event.pointerId)
          } catch (err) {
            /* 忽略 */
          }
        }
        if (cancelled || !state.captured) return
        suppressClickUntil = performance.now() + 350
        var dx = event.clientX - state.x
        var dy = event.clientY - state.y
        if (Math.abs(dx) >= SWIPE_MIN && Math.abs(dx) > Math.abs(dy) * 1.2) {
          setActive(active + (dx < 0 ? 1 : -1))
        }
      }

      view.addEventListener('pointerup', function (event) {
        endPointer(event, false)
      })
      view.addEventListener('pointercancel', function (event) {
        endPointer(event, true)
      })
    }

    render()
    return { sync: sync }
  }

  window.__momoStackGalleryScan = scan
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', scan, { once: true })
  } else {
    scan()
  }
})()
