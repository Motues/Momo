/**
 * 全局页面运行时：装配滚动恢复、锚点跟随与加载遮罩。
 *
 * ⚠️ 监听器注册顺序决定 swup / astro 事件上的执行顺序，不要随意调换：
 * - swup:visit:start：先记当前滚动位置，再停锚点跟随并起遮罩计时
 * - astro:after-swap：先让锚点落位，再恢复前进 / 后退滚动位置，最后收起遮罩
 * - astro:page-load：先收起遮罩并恢复滚动 / 跟随 hash，再等两帧交还 scroll-behavior
 */
import {
    followHash,
    handleSamePageHashClick,
    settleInitialHash,
    settleRevealForHash,
    stopHashFollow,
} from '@utils/client/hashAnchor';
import { hideLoadingOverlay, scheduleLoadingOverlay } from '@utils/client/loadingOverlay';
import {
    capturePendingScroll,
    rememberScrollOnVisitStart,
    rememberScrollPositionThrottled,
    restorePendingScrollAfterSwap,
    restorePendingScrollOnPageLoad,
} from '@utils/client/scrollRestore';

export function initPageRuntime(): void {
    // 前进 / 后退的滚动位置自己接管
    if ('scrollRestoration' in window.history) {
        window.history.scrollRestoration = 'manual';
    }

    window.addEventListener('scroll', rememberScrollPositionThrottled, { passive: true });
    document.addEventListener('swup:visit:start', (event) => {
        rememberScrollOnVisitStart((event as CustomEvent).detail);
    });
    window.addEventListener('popstate', (event) => {
        capturePendingScroll(event.state);
    });

    document.addEventListener('click', handleSamePageHashClick, true);

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', settleInitialHash, { once: true });
    } else {
        settleInitialHash();
    }

    document.addEventListener('astro:after-swap', () => {
        // 先让目标落位，再让 swup 的 content:scroll 量位置；page-load 时再补一次精确偏移
        settleRevealForHash(window.location.hash);
        restorePendingScrollAfterSwap();
    });

    document.addEventListener('swup:visit:start', () => {
        stopHashFollow();
        scheduleLoadingOverlay();
    });

    document.addEventListener('astro:after-swap', hideLoadingOverlay);

    document.addEventListener('astro:page-load', () => {
        hideLoadingOverlay();
        // 内容变高后（图片等）再补一次：after-swap 那一刻可能还没到目标位置
        const restored = restorePendingScrollOnPageLoad();
        if (!restored) followHash(window.location.hash);
        // ⚠️ 交还 scroll-behavior 必须晚两帧：swup 的 ScrollPlugin 用 rAF 延后回顶部，
        // 同帧同步复位会让那次 scrollTo(0, 0) 带着 smooth 执行成一段动画。
        requestAnimationFrame(() => requestAnimationFrame(() => {
            document.documentElement.style.scrollBehavior = '';
        }));
    });
}
