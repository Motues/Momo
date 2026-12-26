/**
 * 深浅色切换的「从按钮位置向外扩散」圆形揭示（View Transitions API）。
 *
 * 只在用户点击主题按钮时调用：首屏初始化、跟随系统的主题自动变化、站内换页都不播。
 * 浏览器不支持 `document.startViewTransition`（Firefox < 144、Safari < 18）或用户要求减弱
 * 动画时直接切换，不做动画；连点也不排队——VT 不允许并发，第二次直接切。
 */

type RevealOrigin = { x: number; y: number };

/** 圆心 / 半径写在 <html> 的内联变量上，供调试与降级排查用（动画本身走 WAAPI） */
const X_PROP = '--momo-vt-x';
const Y_PROP = '--momo-vt-y';
const R_PROP = '--momo-vt-r';

/** 正在跑的过渡：VT 不允许并发（新的一次会让旧的一次被跳过），连点直接切以免抖动 */
let running: ViewTransition | null = null;

function prefersReducedMotion(): boolean {
    return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/** 时长与曲线仍以 variables.css 的 token 为准，这里只读不抄 */
function readToken(name: string, fallback: string): string {
    const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return value || fallback;
}

/**
 * 读时间 token 并换算成毫秒。
 * ⚠️ 不能直接 parseFloat：构建后 Lightning CSS 会把 560ms 压成 `.56s`，parseFloat 得到 0.56，
 * 当成毫秒传给 WAAPI 就是「一帧播完」——构建产物里动画看起来完全没生效，dev 下却正常。
 */
function readDurationMs(name: string, fallback: number): number {
    const raw = readToken(name, '');
    const value = parseFloat(raw);
    if (!Number.isFinite(value)) return fallback;
    const ms = /ms\s*$/i.test(raw) ? value : value * 1000;
    return ms > 0 ? ms : fallback;
}

/**
 * 应用一次主题切换，能播放动画就播。
 * @returns 动画（或直接切换）结束的 Promise，调用方可据此延后 toast。
 */
export function runThemeReveal(apply: () => void, origin: RevealOrigin): Promise<void> {
    const canAnimate =
        typeof document.startViewTransition === 'function' && !prefersReducedMotion();

    if (!canAnimate || running) {
        apply();
        return Promise.resolve();
    }

    const root = document.documentElement;
    const { x, y } = origin;
    // 圆心到最远角的距离：扩散结束时必须铺满整个视口，否则会露出旧画面的一角
    const radius = Math.hypot(
        Math.max(x, window.innerWidth - x),
        Math.max(y, window.innerHeight - y),
    );

    root.style.setProperty(X_PROP, `${x}px`);
    root.style.setProperty(Y_PROP, `${y}px`);
    root.style.setProperty(R_PROP, `${radius}px`);

    const duration = readDurationMs('--momo-t-theme', 560);
    const easing = readToken('--momo-ease-reveal', 'cubic-bezier(0.42, 0, 0.58, 1)');

    const cleanup = () => {
        running = null;
        root.style.removeProperty(X_PROP);
        root.style.removeProperty(Y_PROP);
        root.style.removeProperty(R_PROP);
    };

    let transition: ViewTransition;
    try {
        // 回调里只改 <html> 的 data-theme / class：DOM 只变一次，不会重复触发
        // Mermaid 重绘或 OverlayScrollbars 重新测量（它们本来就在等属性变化）
        transition = document.startViewTransition(apply);
    } catch {
        cleanup();
        apply();
        return Promise.resolve();
    }
    running = transition;

    // 扩散动画自己也要等：VT 的 finished 不一定涵盖加在伪元素上的 WAAPI 动画，
    // 只等它会提前清理内联变量、提前弹 toast
    let revealAnimation: Promise<void> = Promise.resolve();

    transition.ready
        .then(() => {
            // 只给「新」快照裁圆：旧画面原地不动，新主题从圆心向外铺开。
            // 默认的交叉淡入在 global.css 里已关掉，否则两张快照会叠在一起发灰。
            const animation = root.animate(
                [
                    { clipPath: `circle(0px at ${x}px ${y}px)` },
                    { clipPath: `circle(${radius}px at ${x}px ${y}px)` },
                ],
                {
                    duration,
                    easing,
                    fill: 'both',
                    pseudoElement: '::view-transition-new(root)',
                },
            );
            revealAnimation = animation.finished.then(
                () => {},
                () => {},
            );
        })
        // 过渡被浏览器跳过（例如上一次还没结束）时 ready 会 reject：不播动画即可
        .catch(() => {});

    return transition.finished
        .catch(() => {})
        .then(() => revealAnimation)
        .then(cleanup);
}
