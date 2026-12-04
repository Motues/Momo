// memo-status.ts — 碎碎念入口的显隐状态
// 顶栏在每次路由渲染前刷新一次：config 里的 enable / provider 改了，下一次导航就能看到入口变化。
import { api } from './api'
import type { MemoStatus } from './types'

let current: MemoStatus | null = null
let inflight: Promise<MemoStatus> | null = null

/** 读取状态（并发调用共用同一个请求；force 用于 config 保存后主动刷新） */
export function loadMemoStatus(force = false): Promise<MemoStatus> {
  if (inflight && !force) return inflight
  const request = api
    .memoStatus()
    .then((status) => {
      current = status
      return status
    })
    .finally(() => {
      if (inflight === request) inflight = null
    })
  inflight = request
  return request
}

export function memoStatus(): MemoStatus | null {
  return current
}

/** 只有「已启用 + 本地数据源」才显示碎碎念入口 */
export function memosEditable(): boolean {
  return current?.editable === true
}
