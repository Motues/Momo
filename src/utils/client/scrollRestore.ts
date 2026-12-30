/**
 * 换页（swup）下的滚动位置记忆与恢复。
 *
 * 前进 / 后退时 swup 不做滚动，浏览器原生恢复时文档里还是旧页面、位置会被旧高度截断；
 * 所以按历史条目（history.state.scrollY）记一份，内容就位后再恢复。滚动中节流写，
 * 真正离开当前条目之前（swup:visit:start）再补一次；popstate 时位置可能已经被浏览器
 * 截断，写了反而会污染目标条目的记录，只记录目标条目里的待恢复位置。
 *
 * 本模块顶层不访问 window / document，纯函数与事件绑定分开，Node 单测可直接 import。
 */

export const SCROLL_SAVE_THROTTLE = 150;
export const SCROLL_RESTORE_TOLERANCE = 4;

export interface SwupVisitDetail {
    visit?: { history?: { popstate?: boolean } };
}

/** 把滚动位置合并进历史条目 state；state 非对象或位置未变时返回 null（不用写） */
export function withRememberedScrollY(state: unknown, y: number): Record<string, unknown> | null {
    if (!state || typeof state !== 'object') return null;
    const rounded = Math.round(y);
    if ((state as { scrollY?: unknown }).scrollY === rounded) return null;
    return { ...(state as Record<string, unknown>), scrollY: rounded };
}

/** 从 popstate 的历史条目 state 里读回待恢复位置；没有记录时返回 null */
export function readPendingScrollY(state: unknown): number | null {
    if (!state || typeof state !== 'object') return null;
    const y = (state as { scrollY?: unknown }).scrollY;
    return typeof y === 'number' ? y : null;
}

/** swup:visit:start 的 detail 是否来自 popstate（前进 / 后退） */
export function isPopstateVisit(detail: unknown): boolean {
    return Boolean((detail as SwupVisitDetail | null | undefined)?.visit?.history?.popstate);
}

/** page-load 时是否需要再校正一次滚动位置（容差内不重复滚，避免抖动） */
export function needsScrollCorrection(currentY: number, pendingY: number): boolean {
    return Math.abs(currentY - pendingY) > SCROLL_RESTORE_TOLERANCE;
}

let pendingScrollY: number | null = null;
let scrollWriteTimer: ReturnType<typeof setTimeout> | undefined;
let lastVisitWasPopstate = false;

/** 把当前滚动位置写进当前历史条目（保留 swup 自己的 state 标记） */
export function rememberScrollPosition(): void {
    const state = window.history.state;
    const next = withRememberedScrollY(state, window.scrollY);
    if (!next) return;
    window.history.replaceState(next, '');
}

/** 滚动中节流写；真正离开当前条目之前再补一次 */
export function rememberScrollPositionThrottled(): void {
    clearTimeout(scrollWriteTimer);
    scrollWriteTimer = setTimeout(rememberScrollPosition, SCROLL_SAVE_THROTTLE);
}

/** swup:visit:start：非 popstate 离开时立即写一次 */
export function rememberScrollOnVisitStart(detail: unknown): void {
    lastVisitWasPopstate = isPopstateVisit(detail);
    if (lastVisitWasPopstate) return;
    clearTimeout(scrollWriteTimer);
    rememberScrollPosition();
}

/** popstate：记录目标历史条目里的待恢复位置（不受当前文档截断影响） */
export function capturePendingScroll(state: unknown): void {
    pendingScrollY = readPendingScrollY(state);
    lastVisitWasPopstate = true;
}

/** 当前这次页面加载是否来自前进 / 后退；阅读进度提示据此避让原生滚动恢复，避免重复提示 */
export function isHistoryNavigation(): boolean {
    return lastVisitWasPopstate;
}

/** astro:after-swap：内容就位但可能还没撑开；先把待恢复位置应用一次（滚动行为临时切成 auto） */
export function restorePendingScrollAfterSwap(): void {
    if (pendingScrollY === null) return;
    document.documentElement.style.scrollBehavior = 'auto';
    window.scrollTo(0, pendingScrollY);
}

/**
 * astro:page-load：内容变高后（图片等）再补一次精确位置，并消费掉待恢复标记。
 * @returns 本次是否处理了前进 / 后退恢复（true 时调用方不要再按 hash 跟随）
 */
export function restorePendingScrollOnPageLoad(): boolean {
    if (pendingScrollY === null) return false;
    const y = pendingScrollY;
    pendingScrollY = null;
    if (needsScrollCorrection(window.scrollY, y)) window.scrollTo(0, y);
    return true;
}
