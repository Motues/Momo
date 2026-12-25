// leave-guard.ts — 路由 / 切换语言 / 切换语言版本前的未保存保护弹窗
import { el } from './dom'
import { t } from './i18n'

export interface LeaveGuard {
  isDirty(): boolean
  /** 返回 true 表示可以继续离开（保存成功或已处理冲突）；false 留在当前页 */
  save?: () => Promise<boolean>
  discard?: () => void
}

let activeGuard: LeaveGuard | null = null
let openPromise: Promise<boolean> | null = null

export function setActiveLeaveGuard(guard: LeaveGuard) {
  activeGuard = guard
}

export function clearActiveLeaveGuard(guard?: LeaveGuard) {
  if (!guard || activeGuard === guard) activeGuard = null
}

export function confirmActiveLeave(): Promise<boolean> {
  return activeGuard ? confirmUnsaved(activeGuard) : Promise.resolve(true)
}

export function confirmUnsaved(guard: LeaveGuard): Promise<boolean> {
  if (!guard.isDirty()) return Promise.resolve(true)
  if (openPromise) return Promise.resolve(false)
  openPromise = new Promise<boolean>((resolve) => {
    openDialog(guard, resolve)
  }).finally(() => {
    openPromise = null
  })
  return openPromise
}

function openDialog(guard: LeaveGuard, resolve: (ok: boolean) => void) {
  const returnFocus = document.activeElement as HTMLElement | null
  const overlay = el('div', { class: 'cms-modal-overlay leave-overlay', role: 'presentation' })
  let settled = false

  const finish = (ok: boolean) => {
    if (settled) return
    settled = true
    document.removeEventListener('keydown', onKey, true)
    overlay.remove()
    if (returnFocus?.isConnected) returnFocus.focus()
    resolve(ok)
  }

  const cancelBtn = el('button', {
    class: 'btn',
    id: 'leave-cancel',
    type: 'button',
    onclick: () => finish(false),
  }, [t('leave.cancel')])

  const discardBtn = el('button', {
    class: 'btn btn-danger',
    id: 'leave-discard',
    type: 'button',
    onclick: () => {
      if (settled) return
      guard.discard?.()
      finish(true)
    },
  }, [t('leave.discard')])

  const saveBtn = guard.save
    ? el('button', {
        class: 'btn btn-primary',
        id: 'leave-save',
        type: 'button',
        onclick: () => {
          if (settled) return
          // 先关掉离开弹窗：保存失败时编辑器会弹出字段 / 冲突弹窗，避免两层叠加
          settled = true
          document.removeEventListener('keydown', onKey, true)
          overlay.remove()
          void Promise.resolve(guard.save?.())
            .then((ok) => {
              if (ok) {
                resolve(true)
              } else {
                if (returnFocus?.isConnected) returnFocus.focus()
                resolve(false)
              }
            })
            .catch(() => resolve(false))
        },
      }, [t('leave.save')])
    : null

  const panel = el('div', {
    class: 'cms-modal leave-modal',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-labelledby': 'leave-title',
    'aria-describedby': 'leave-message',
  }, [
    el('div', { class: 'leave-head' }, [
      el('h2', { class: 'leave-title', id: 'leave-title' }, [t('leave.title')]),
      el('p', { class: 'leave-message', id: 'leave-message' }, [t('leave.message')]),
    ]),
    el('div', { class: 'leave-actions' }, [
      cancelBtn,
      discardBtn,
      saveBtn,
    ]),
  ])
  overlay.append(panel)
  overlay.addEventListener('mousedown', (e) => {
    if (e.target === overlay) finish(false)
  })

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      finish(false)
      return
    }
    if (e.key !== 'Tab') return
    const focusables = [...panel.querySelectorAll<HTMLElement>('button')]
      .filter((node) => !node.hasAttribute('hidden') && !(node as HTMLButtonElement).disabled)
    if (!focusables.length) return
    const first = focusables[0]
    const last = focusables[focusables.length - 1]
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first.focus()
    }
  }
  document.addEventListener('keydown', onKey, true)

  document.body.append(overlay)
  const target = saveBtn || cancelBtn
  target.focus()
}
