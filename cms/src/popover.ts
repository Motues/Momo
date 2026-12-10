// popover.ts —— 锚定在按钮上的浮层菜单（编辑器「更多语法」、顶栏主题菜单共用）
// 面板挂在 body 上、fixed 定位：不会被卡片 / 弹窗的 overflow 裁掉
import { el } from './dom'

export interface Popover {
  open(anchor: HTMLElement, build: (box: HTMLElement) => void, align?: 'left' | 'right'): void
  close(): void
  readonly isOpen: boolean
}

export function createPopover(): Popover {
  let pop: HTMLElement | null = null
  let anchor: HTMLElement | null = null

  const onDown = (e: MouseEvent) => {
    if (!pop) return
    const target = e.target as Node
    if (pop.contains(target) || (anchor && anchor.contains(target))) return
    close()
  }

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close()
  }

  function close() {
    if (!pop) return
    document.removeEventListener('mousedown', onDown, true)
    document.removeEventListener('keydown', onKey)
    pop.remove()
    pop = null
    anchor = null
  }

  function open(btn: HTMLElement, build: (box: HTMLElement) => void, align: 'left' | 'right' = 'left') {
    if (pop && anchor === btn) {
      close()
      return
    }
    close()
    const box = el('div', { class: 'cms-popover', role: 'menu' })
    build(box)
    document.body.append(box)

    const r = btn.getBoundingClientRect()
    const left = align === 'right' ? r.right - box.offsetWidth : r.left
    box.style.left = `${Math.round(Math.max(8, Math.min(left, window.innerWidth - box.offsetWidth - 8)))}px`
    let top = r.bottom + 6
    if (top + box.offsetHeight > window.innerHeight - 8) {
      top = Math.max(8, r.top - box.offsetHeight - 6)
    }
    box.style.top = `${Math.round(top)}px`

    pop = box
    anchor = btn
    document.addEventListener('mousedown', onDown, true)
    document.addEventListener('keydown', onKey)
    box.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
      e.preventDefault()
      const items = [...box.querySelectorAll<HTMLElement>('.cms-pop-item')]
      if (!items.length) return
      const idx = items.indexOf(document.activeElement as HTMLElement)
      const next = e.key === 'ArrowDown' ? (idx + 1) % items.length : (idx - 1 + items.length) % items.length
      items[next].focus()
    })
    box.querySelector<HTMLElement>('.cms-pop-item')?.focus()
  }

  return {
    open,
    close,
    get isOpen() {
      return !!pop
    },
  }
}
