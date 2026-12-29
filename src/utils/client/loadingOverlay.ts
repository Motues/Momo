/**
 * 换页加载遮罩：swup:visit:start 后 500ms 才显示；换页完成（astro:after-swap = content:replace）
 * 或 page-load 时收起。显隐交给 CSS 的 opacity / visibility 过渡，避免瞬间硬切。
 */

export const LOADING_OVERLAY_ID = 'loading-overlay';
export const LOADING_OVERLAY_VISIBLE_CLASS = 'is-visible';
export const LOADING_OVERLAY_DELAY = 500;

let loaderTimeout: ReturnType<typeof setTimeout> | undefined;

/** visit:start：清掉上一次计时器，500ms 后仍未换完才显示遮罩 */
export function scheduleLoadingOverlay(): void {
    clearTimeout(loaderTimeout);
    loaderTimeout = setTimeout(() => {
        const overlay = document.getElementById(LOADING_OVERLAY_ID);
        if (overlay) overlay.classList.add(LOADING_OVERLAY_VISIBLE_CLASS);
    }, LOADING_OVERLAY_DELAY);
}

/** 换页完成 / page-load：取消待显示的计时器并收起遮罩 */
export function hideLoadingOverlay(): void {
    clearTimeout(loaderTimeout);
    const overlay = document.getElementById(LOADING_OVERLAY_ID);
    if (overlay) overlay.classList.remove(LOADING_OVERLAY_VISIBLE_CLASS);
}
