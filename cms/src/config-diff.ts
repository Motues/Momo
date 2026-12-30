// config-diff.ts — 配置保存前的逐行 diff 预览弹窗
import { el } from './dom'
import { t } from './i18n'
import { createOverlay } from './media-shared'

export type DiffLineKind = 'same' | 'add' | 'del' | 'gap'

export interface DiffLine {
  kind: DiffLineKind
  text: string
  oldNo?: number
  newNo?: number
}

// 行级 LCS；只保留改动附近 context 行，多段改动之间用 gap 分隔
export function diffLines(before: string, after: string, context = 3): DiffLine[] {
  const a = before.replace(/\r\n?/g, '\n').split('\n')
  const b = after.replace(/\r\n?/g, '\n').split('\n')
  const n = a.length
  const m = b.length
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
    }
  }
  const ops: DiffLine[] = []
  let i = 0
  let j = 0
  let oldNo = 1
  let newNo = 1
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ kind: 'same', text: a[i], oldNo: oldNo++, newNo: newNo++ })
      i++
      j++
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ kind: 'del', text: a[i], oldNo: oldNo++ })
      i++
    } else {
      ops.push({ kind: 'add', text: b[j], newNo: newNo++ })
      j++
    }
  }
  while (i < n) ops.push({ kind: 'del', text: a[i], oldNo: oldNo++ }), i++
  while (j < m) ops.push({ kind: 'add', text: b[j], newNo: newNo++ }), j++

  const ranges: [number, number][] = []
  for (let index = 0; index < ops.length; index++) {
    if (ops[index].kind === 'same') continue
    const start = Math.max(0, index - context)
    const end = Math.min(ops.length, index + context + 1)
    const last = ranges[ranges.length - 1]
    if (last && start <= last[1]) last[1] = Math.max(last[1], end)
    else ranges.push([start, end])
  }
  if (!ranges.length) return []
  const out: DiffLine[] = []
  for (let r = 0; r < ranges.length; r++) {
    if (r > 0) out.push({ kind: 'gap', text: '…' })
    const [start, end] = ranges[r]
    out.push(...ops.slice(start, end))
  }
  return out
}

// 返回 true 表示确认保存；点遮罩 / Esc / 取消返回 false
export function openConfigDiffDialog(before: string, after: string): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false
    let close: (force?: boolean) => void = () => {}
    const finish = (ok: boolean) => {
      if (settled) return
      settled = true
      close(true)
      resolve(ok)
    }
    const created = createOverlay('config-diff-overlay', () => {
      if (settled) return
      settled = true
      resolve(false)
    })
    close = created.close
    const lines = diffLines(before, after)
    const body = el(
      'div',
      { class: 'cfg-diff-scroll', role: 'region', 'aria-label': t('config.diffTitle') },
      lines.length
        ? lines.map((line) =>
            line.kind === 'gap'
              ? el('div', { class: 'cfg-diff-line cfg-diff-gap' }, [
                  el('span', { class: 'cfg-diff-sign' }, ['…']),
                  el('span', { class: 'cfg-diff-text' }, ['']),
                ])
              : el('div', { class: `cfg-diff-line cfg-diff-${line.kind}` }, [
                  el('span', { class: 'cfg-diff-sign' }, [
                    line.kind === 'add' ? '+' : line.kind === 'del' ? '-' : ' ',
                  ]),
                  el('span', { class: 'cfg-diff-text' }, [line.text]),
                ]),
          )
        : [el('div', { class: 'panel-empty' }, [t('config.diffEmpty')])],
    )
    created.overlay.append(
      el('div', { class: 'media-dialog cfg-diff-dialog', role: 'dialog', 'aria-modal': 'true' }, [
        el('h2', { class: 'modal-title' }, [t('config.diffTitle')]),
        el('p', { class: 'cfg-diff-desc' }, [t('config.diffDesc')]),
        body,
        el('div', { class: 'modal-actions' }, [
          el('button', { class: 'btn', type: 'button', onclick: () => finish(false) }, [t('config.diffCancel')]),
          el('button', { class: 'btn btn-primary', type: 'button', onclick: () => finish(true) }, [
            t('config.diffConfirm'),
          ]),
        ]),
      ]),
    )
    document.body.append(created.overlay)
  })
}
