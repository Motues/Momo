/**
 * 页内锚点（#hash）的落位、跟随与高亮。
 *
 * 正文块入场带 translateY，直接 scrollIntoView 量到的是位移后的位置；所以跳转前先把
 * 目标切成已落位并临时关掉过渡。锚点落位后 3 秒内持续对齐（图片 / 字体晚到会改变目标
 * 上方高度），用户一滚动（滚轮 / 触摸 / 拖滚动条 / 键盘）立刻停。
 *
 * 本模块顶层不访问 window / document，纯函数（hash 解析 / 目标滚动位置计算 / 链接判定）
 * 与事件绑定分开，Node 单测可直接 import。
 */

export const REVEAL_TARGET_SELECTOR =
    '.markdown-content > *, .markdown-content > ul > li, .markdown-content > ol > li';

/** 目标高于视口该比例时退化为「顶栏下方」，从块首开始读 */
export const LARGE_TARGET_RATIO = 0.75;
export const MOBILE_BREAKPOINT = 776;
export const FALLBACK_SCROLL_MARGIN_MOBILE = 88;
export const FALLBACK_SCROLL_MARGIN_DESKTOP = 96;

/** 落位容差与校正参数 */
export const SETTLE_TOLERANCE = 8;
export const SETTLE_HARD_SNAP = 96;
export const SETTLE_MAX_CORRECTIONS = 3;

/** 高亮闪烁时长与类名 */
export const HASH_TARGET_FLASH_MS = 2400;
export const HASH_TARGET_CLASS = 'is-search-target';
export const HASH_TARGET_EVENT = 'momo:hash-target';

const INTERRUPT_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);

export interface AnchorClickModifiers {
    button: number;
    metaKey: boolean;
    ctrlKey: boolean;
    shiftKey: boolean;
    altKey: boolean;
}

export interface SamePageLocation {
    origin: string;
    pathname: string;
}

export interface TargetScrollMetrics {
    /** 目标顶边在文档中的纵坐标（window.scrollY + rect.top） */
    documentTop: number;
    targetHeight: number;
    viewportHeight: number;
    /** 页面最大可滚动距离（scrollHeight - viewportHeight，最小 0） */
    maxScroll: number;
    /** 目标的 scroll-margin-top，非法 / 非正值时按视口宽度回退 */
    scrollMarginTop: number;
    viewportWidth: number;
}

/** 把 URL hash 解析成元素 id；非法百分号编码时按字面 id 找，空 hash 返回 null */
export function parseHashId(hash: string): string | null {
    if (!hash) return null;
    let id = hash.replace(/^#/, '');
    try {
        id = decodeURIComponent(id);
    } catch {
        // 保留原样：非法百分号编码时按字面 id 找
    }
    return id || null;
}

/** scroll-margin-top 非法 / 非正值时按视口宽度回退到顶栏高度 */
export function resolveScrollMargin(scrollMarginTop: number, viewportWidth: number): number {
    if (!Number.isFinite(scrollMarginTop) || scrollMarginTop <= 0) {
        return viewportWidth <= MOBILE_BREAKPOINT
            ? FALLBACK_SCROLL_MARGIN_MOBILE
            : FALLBACK_SCROLL_MARGIN_DESKTOP;
    }
    return scrollMarginTop;
}

/** 目标应该在的滚动位置：视口居中；目标高于视口 75% 时退化为「顶栏下方」，从块首开始读 */
export function computeTargetScrollY(metrics: TargetScrollMetrics): number {
    const { documentTop, targetHeight, viewportHeight, maxScroll, scrollMarginTop, viewportWidth } = metrics;
    let expected: number;
    if (targetHeight > viewportHeight * LARGE_TARGET_RATIO) {
        expected = documentTop - resolveScrollMargin(scrollMarginTop, viewportWidth);
    } else {
        expected = documentTop + targetHeight / 2 - viewportHeight / 2;
    }
    return Math.min(Math.max(0, expected), maxScroll);
}

/** 只处理未按修饰键的左键点击 */
export function isPlainAnchorClick(event: AnchorClickModifiers): boolean {
    return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

/**
 * 解析点击的链接：同源、同路径且带 hash 时返回 URL hash，否则 null。
 * @param href 链接的绝对地址（如 link.href）
 * @param baseHref 当前页面地址（如 window.location.href）
 */
export function resolveSamePageHash(
    href: string,
    baseHref: string,
    location: SamePageLocation,
): string | null {
    let url: URL;
    try {
        url = new URL(href, baseHref);
    } catch {
        return null;
    }
    if (url.origin !== location.origin || url.pathname !== location.pathname || !url.hash) return null;
    return url.hash;
}

/** 键盘上会让锚点跟随立刻停下的按键（与页面滚动方向相关的键） */
export function isFollowInterruptKey(key: string): boolean {
    return INTERRUPT_KEYS.has(key);
}

/** 偏移是否超出落位容差，需要校正 */
export function needsScrollCorrection(drift: number): boolean {
    return Math.abs(drift) > SETTLE_TOLERANCE;
}

/** 校正时的滚动方式：大幅漂移才瞬移，其余用短平滑补过去 */
export function correctionBehavior(drift: number, settleBehavior: ScrollBehavior): ScrollBehavior {
    return Math.abs(drift) > SETTLE_HARD_SNAP ? 'instant' : settleBehavior;
}

/** 用户滚动 / 原生锚点滚动是否真的离开了起点（超过 2px） */
export function hasMovedFrom(startY: number, currentY: number): boolean {
    return Math.abs(currentY - startY) > 2;
}

let activeHashFollow: (() => void) | null = null;
let flashTimer: ReturnType<typeof setTimeout> | undefined;

/** 停掉当前锚点跟随（新跳转 / 换页开始 / 用户主动滚动时调用） */
export function stopHashFollow(): void {
    if (!activeHashFollow) return;
    const stop = activeHashFollow;
    activeHashFollow = null;
    stop();
}

// 用户要求减弱动画时不做平滑滚动（与 CSS 那边 prefers-reduced-motion 的口径一致）
function prefersReducedMotion(): boolean {
    return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

function findHashTarget(hash: string): HTMLElement | null {
    const id = parseHashId(hash);
    return id ? document.getElementById(id) : null;
}

/** 把目标（或其外层正文块）切成已落位并临时关掉过渡，返回真正要滚动到的目标 */
export function settleRevealForHash(hash: string): HTMLElement | null {
    const target = findHashTarget(hash);
    if (!target) return null;

    // 顶层块自带入场位移；块内目标（脚注 li 等）由外层块带着位移，落位的是外层
    let reveal = target;
    if (!target.matches(REVEAL_TARGET_SELECTOR)) {
        const block = target.closest<HTMLElement>('.markdown-content > *');
        if (!block) return null;
        reveal = block;
    }

    reveal.style.transition = 'none';
    reveal.classList.add('is-revealed');
    void reveal.offsetHeight;
    requestAnimationFrame(() => {
        reveal.style.transition = '';
    });
    return target;
}

function targetScrollY(target: HTMLElement): number {
    const rect = target.getBoundingClientRect();
    const viewportHeight = window.innerHeight;
    const maxScroll = Math.max(0, document.documentElement.scrollHeight - viewportHeight);
    let scrollMarginTop = 0;
    if (rect.height > viewportHeight * LARGE_TARGET_RATIO) {
        scrollMarginTop = parseFloat(getComputedStyle(target).scrollMarginTop);
    }
    return computeTargetScrollY({
        documentTop: window.scrollY + rect.top,
        targetHeight: rect.height,
        viewportHeight,
        maxScroll,
        scrollMarginTop,
        viewportWidth: window.innerWidth,
    });
}

// swup 用 pushState 改 hash 时浏览器不会重算 :target，闪烁高亮必须由脚本补 class
function flashHashTarget(target: HTMLElement): void {
    document.querySelectorAll('.' + HASH_TARGET_CLASS).forEach((el) => {
        el.classList.remove(HASH_TARGET_CLASS);
    });
    target.classList.add(HASH_TARGET_CLASS);
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => target.classList.remove(HASH_TARGET_CLASS), HASH_TARGET_FLASH_MS);
}

/** 平滑滚动到同一页的 #hash，并在资源晚到时持续校正落点 */
export function followHash(hash: string, { smooth = false }: { smooth?: boolean } = {}): void {
    stopHashFollow();

    // 跳转前先把落点块放到位：这一步会强制一次布局，量到的位置才是最终位置。
    // 之后的校正只读位置，不再重跑它（否则每补一次都要强制布局 + 打断入场过渡）。
    const target = settleRevealForHash(hash);
    if (!target) return;

    const scrollingSmooth = smooth && !prefersReducedMotion();
    const settleBehavior = prefersReducedMotion() ? 'instant' : 'smooth';
    const restY = () => targetScrollY(target);
    const startY = window.scrollY;
    const startedAt = performance.now();

    let stopped = false;
    let landed = false;
    let flashed = false;
    /** 这次跟随期间页面是否真的动过（用来识别「别的滚动操作派发的 scrollend」） */
    let moved = false;
    let corrections = 0;
    let endTimer = 0;
    let stillRaf = 0;

    const stop = () => {
        if (stopped) return;
        stopped = true;
        window.clearTimeout(endTimer);
        cancelAnimationFrame(stillRaf);
        document.removeEventListener('scrollend', onScrollEnd);
        window.removeEventListener('scroll', onScrollMove);
        window.removeEventListener('wheel', stop);
        window.removeEventListener('touchmove', stop);
        window.removeEventListener('pointerdown', stop);
        window.removeEventListener('keydown', onKeyDown);
        if (activeHashFollow === stop) activeHashFollow = null;
    };
    const onKeyDown = (event: KeyboardEvent) => {
        if (isFollowInterruptKey(event.key)) {
            stop();
        }
    };
    const onScrollMove = () => {
        if (hasMovedFrom(startY, window.scrollY)) moved = true;
    };

    const correct = () => {
        if (stopped || corrections >= SETTLE_MAX_CORRECTIONS) return;
        if (!target.isConnected) {
            stop();
            return;
        }
        const drift = restY() - window.scrollY;
        if (!needsScrollCorrection(drift)) return;
        corrections += 1;
        window.scrollTo({
            top: restY(),
            // 大幅漂移（图片 / 字体把内容顶开）才瞬移，其余用一次短平滑补过去
            behavior: correctionBehavior(drift, settleBehavior),
        });
    };

    /** 落位：闪高亮 + 按容差收敛。只做一次，之后晚到的资源只走 correct() */
    const land = () => {
        if (stopped || landed || !target.isConnected) return;
        landed = true;
        if (!flashed) {
            flashHashTarget(target);
            flashed = true;
        }
        // 通知目录：把落点章节钉住（居中落位时它还在判定线下方，常规规则会算成上一节）
        if (target.id) {
            document.dispatchEvent(new CustomEvent(HASH_TARGET_EVENT, { detail: { id: target.id } }));
        }
        correct();
    };

    /** scrollend：平滑滚动真正结束时才会派发 */
    function onScrollEnd() {
        // 没动过 / 刚发起就派发：说明是别的滚动操作（swup 的锚点处理会顺手滚一下）
        if (stopped || !moved || performance.now() - startedAt < 100) return;
        document.removeEventListener('scrollend', onScrollEnd);
        window.clearTimeout(endTimer);
        // 再让一帧：scrollend 与浏览器收尾同帧时，等它画完再量
        requestAnimationFrame(land);
    }

    /** 没有 scrollend 的浏览器：连续 8 帧不动、且确实动过，才算落位 */
    const watchStillEnd = () => {
        let lastY = window.scrollY;
        let still = 0;
        let shifted = false;
        const tick = () => {
            if (stopped) return;
            const y = window.scrollY;
            if (Math.abs(y - lastY) >= 1) shifted = true;
            still = Math.abs(y - lastY) < 1 ? still + 1 : 0;
            lastY = y;
            if (shifted && still >= 8 && performance.now() - startedAt > 100) {
                land();
                return;
            }
            stillRaf = requestAnimationFrame(tick);
        };
        stillRaf = requestAnimationFrame(tick);
    };

    activeHashFollow = stop;
    window.addEventListener('scroll', onScrollMove, { passive: true });
    window.addEventListener('wheel', stop, { passive: true });
    window.addEventListener('touchmove', stop, { passive: true });
    window.addEventListener('pointerdown', stop, { passive: true });
    window.addEventListener('keydown', onKeyDown);
    // 图片 / 字体晚到会改变目标上方的位置：只在已经落位之后补，
    // 动画途中插一脚正是「落位卡一下」的来源
    const lateCorrect = () => {
        if (landed) correct();
    };
    window.addEventListener('load', lateCorrect, { once: true });
    document.fonts?.ready.then(lateCorrect).catch(() => {});

    const expected = restY();
    if (Math.abs(window.scrollY - expected) <= 2) {
        // 本来就在落点上：不会有滚动，也就不会有 scrollend
        land();
        return;
    }

    window.scrollTo({ top: expected, behavior: scrollingSmooth ? 'smooth' : 'instant' });

    if (!scrollingSmooth) {
        // instant：下一帧就已经在最终位置（浏览器原生的 #hash 跳转可能还要晚一点，交给校正）
        requestAnimationFrame(land);
        return;
    }

    if ('onscrollend' in document) {
        document.addEventListener('scrollend', onScrollEnd);
        // 兜底：浏览器没派发 scrollend（动画被接管 / 时钟异常）时，4 秒后强制落位
        endTimer = window.setTimeout(() => {
            if (!landed) land();
        }, 4000);
    } else {
        watchStillEnd();
    }
}

/** 同页锚点点击（搜索结果 / 目录 / 脚注回跳）：先在 capture 阶段落位，再用平滑滚动跳过去 */
export function handleSamePageHashClick(event: MouseEvent): void {
    if (!isPlainAnchorClick(event)) return;
    const node = event.target instanceof Element ? event.target : null;
    const link = node?.closest<HTMLAnchorElement>('a[href]');
    if (!link) return;

    const hash = resolveSamePageHash(link.href, window.location.href, window.location);
    if (!hash) return;
    settleRevealForHash(hash);
    // 平滑滚动要等默认锚点行为跑完再接管，否则会被原生跳转盖掉
    setTimeout(() => followHash(hash, { smooth: true }), 0);
}

/** 首屏带锚点：原生滚动发生在入场样式生效期间，DOM 就绪后再跟随校正 */
export function settleInitialHash(): void {
    const hash = window.location.hash;
    if (!hash) return;
    settleRevealForHash(hash);
    followHash(hash);
}
