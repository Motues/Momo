/**
 * 正文 Mermaid 图表的客户端渲染与缩放。
 */
import type { MermaidConfig } from 'mermaid';
import { currentLangFromUrl } from '@utils/site/locale';
import { lockPageScroll, unlockPageScroll } from './scrollLock';

type MermaidModule = typeof import('mermaid');
type MermaidApi = MermaidModule['default'];

let mermaidPromise: Promise<MermaidApi> | null = null;
let queue: Promise<void> = Promise.resolve();
let renderToken = 0;
let themeKey = '';
let observingTheme = false;
let idSeq = 0;

/* -------------------------------------------------------------------------- */
/* 文案：内联工具条由脚本生成，文案统一读 Layout 里 MermaidViewer 的 data-labels   */
/* -------------------------------------------------------------------------- */

interface Labels {
    viewer: string;
    expand: string;
    close: string;
    zoomIn: string;
    zoomOut: string;
    reset: string;
    codeView: string;
    diagramView: string;
    showCode: string;
    showDiagram: string;
}

const FALLBACK_LABELS: Labels = {
    viewer: '图表查看器',
    expand: '放大图表',
    close: '关闭图表查看器',
    zoomIn: '放大',
    zoomOut: '缩小',
    reset: '恢复默认比例',
    codeView: '代码',
    diagramView: '图表',
    showCode: '查看代码',
    showDiagram: '查看图表',
};

let labels: Labels = FALLBACK_LABELS;

function readLabels(): Labels {
    const root = document.getElementById('momo-mermaid-viewer');
    const raw = root?.dataset.labels;
    if (!raw) return FALLBACK_LABELS;
    try {
        const parsed = JSON.parse(raw) as Labels | Record<string, Partial<Labels>>;
        // 单份文案（旧格式）：直接合并
        if (typeof (parsed as Labels).viewer === 'string') {
            return { ...FALLBACK_LABELS, ...(parsed as Partial<Labels>) };
        }
        // 按语言分组：浮窗在 swup 容器外，换语言后必须按当前地址重新挑一份
        const groups = parsed as Record<string, Partial<Labels>>;
        const current = groups[currentLangFromUrl()] ?? groups[Object.keys(groups)[0]];
        return { ...FALLBACK_LABELS, ...(current ?? {}) };
    } catch {
        return FALLBACK_LABELS;
    }
}

/** 浮窗顶栏是服务端渲染的，换语言后按当前文案重写 aria-label / title */
function applyViewerLabels(root: HTMLElement): void {
    root.setAttribute('aria-label', labels.viewer);
    const apply = (action: string, label: string, suffix: string) => {
        const button = root.querySelector<HTMLButtonElement>(`[data-act="${action}"]`);
        if (!button) return;
        button.setAttribute('aria-label', label);
        button.title = `${label}${suffix}`;
    };
    apply('zoom-out', labels.zoomOut, ' (-)');
    apply('zoom-in', labels.zoomIn, ' (+)');
    apply('reset', labels.reset, ' (0)');
    apply('close', labels.close, ' (Esc)');
}

/* -------------------------------------------------------------------------- */
/* 图标与常量                                                                  */
/* -------------------------------------------------------------------------- */

function icon(markup: string): string {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${markup}</svg>`;
}

const ICONS = {
    zoomOut: icon('<circle cx="11" cy="11" r="7"></circle><line x1="20" y1="20" x2="16.2" y2="16.2"></line><line x1="8" y1="11" x2="14" y2="11"></line>'),
    zoomIn: icon('<circle cx="11" cy="11" r="7"></circle><line x1="20" y1="20" x2="16.2" y2="16.2"></line><line x1="8" y1="11" x2="14" y2="11"></line><line x1="11" y1="8" x2="11" y2="14"></line>'),
    expand: icon('<polyline points="15 3 21 3 21 9"></polyline><polyline points="9 21 3 21 3 15"></polyline><line x1="21" y1="3" x2="14" y2="10"></line><line x1="3" y1="21" x2="10" y2="14"></line>'),
};

/** 内联图表的缩放范围：1 = 适应容器宽度，不允许缩得比这更小 */
const INLINE_MIN_ZOOM = 1;
const INLINE_MAX_ZOOM = 6;
const INLINE_STEP = 1.5;
/** 视口窄于这个值时，宽图不再缩到屏宽（见 syncDiagramWidth） */
const WIDE_VIEWPORT = '(max-width: 776px)';
const wideViewport = window.matchMedia(WIDE_VIEWPORT);
/** 浮窗的缩放范围：1 = 适应屏幕（即开启时的比例） */
const VIEWER_MIN_ZOOM = 0.5;
const VIEWER_MAX_ZOOM = 8;
const VIEWER_STEP = 1.6;
/** 浮窗最多放大到适应屏幕的几倍，避免小图被拉到铺满整屏 */
const VIEWER_MAX_FIT = 4;
const EPSILON = 0.001;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

const prefersReducedMotion = () =>
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* -------------------------------------------------------------------------- */
/* Mermaid 本体                                                                */
/* -------------------------------------------------------------------------- */

function loadMermaid(): Promise<MermaidApi> {
    mermaidPromise ??= import('mermaid').then((module) => module.default);
    return mermaidPromise;
}

/**
 * 浮窗样式按需加载：浮窗 DOM 全站都在（要留在 swup 容器外），但只有带图表的页面才用得到，
 * 首页 / 归档 / 404 不必为它多下一份 CSS。
 * 用 `?inline` 把处理好的 CSS 当字符串异步取回来再插 <style>：直接动态 import CSS 文件会依赖
 * Vite 生成异步 CSS 资源，Astro 的产物里那条链路不落地（chunk 里只剩一个 404 的引用）。
 */
let viewerStylesPromise: Promise<unknown> | null = null;
function loadViewerStyles(): void {
    viewerStylesPromise ??= import('@styles/markdown-special/mermaid-viewer.css?inline')
        .then((module) => {
            if (document.querySelector('style[data-mermaid-viewer-style]')) return;
            const style = document.createElement('style');
            style.dataset.mermaidViewerStyle = '';
            style.textContent = module.default;
            document.head.append(style);
        })
        .catch((error) => {
            console.error('[mermaid] 浮窗样式加载失败', error);
        });
}

function cssVar(name: string, fallback: string): string {
    const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return value || fallback;
}

function isDark(): boolean {
    return document.documentElement.getAttribute('data-theme') === 'dark';
}

/** 主题指纹：data-theme + 系统主题模式，避免顶栏等无关 class 变化触发重画 */
function readThemeKey(): string {
    const system = document.documentElement.classList.contains('system-theme') ? 'system' : 'manual';
    return `${isDark() ? 'dark' : 'light'}:${system}`;
}

function buildConfig(): MermaidConfig {
    const dark = isDark();
    const text = cssVar('--text-color', dark ? '#ffffff' : '#000000');
    const textMuted = cssVar('--text-color-70', dark ? '#b5b5b5' : '#4c4c4c');
    const bg = cssVar('--bg-color', dark ? '#0a0a0a' : '#fbfbfb');
    const surface = cssVar('--surface-color', dark ? '#141414' : '#ffffff');
    const surfaceHover = cssVar('--surface-color-hover', dark ? '#262626' : '#eeeeee');
    const border = cssVar('--border-color', dark ? '#3d3d3d' : '#d6d6d6');
    const borderStrong = cssVar('--border-color-strong', dark ? '#5a5a5a' : '#b5b5b5');
    const accent = cssVar('--link-color', dark ? '#57ace7' : '#10558c');
    const accentSoft = cssVar('--accent-soft', dark ? 'rgba(87, 172, 231, 0.12)' : 'rgba(16, 85, 140, 0.08)');
    const fontFamily = cssVar('--momo-font-sans', 'ui-sans-serif, system-ui, sans-serif');

    return {
        startOnLoad: false,
        securityLevel: 'strict',
        theme: 'base',
        fontFamily,
        themeVariables: {
            darkMode: dark,
            background: 'transparent',
            fontFamily,
            fontSize: '15px',
            primaryColor: accentSoft,
            primaryTextColor: text,
            primaryBorderColor: accent,
            secondaryColor: surfaceHover,
            tertiaryColor: bg,
            lineColor: textMuted,
            textColor: text,
            mainBkg: surface,
            nodeBorder: borderStrong,
            clusterBkg: surface,
            clusterBorder: border,
            edgeLabelBackground: bg,
            titleColor: text,
            actorBkg: surface,
            actorBorder: borderStrong,
            actorTextColor: text,
            actorLineColor: border,
            signalColor: textMuted,
            signalTextColor: text,
            labelBoxBkgColor: surface,
            labelBoxBorderColor: border,
            labelTextColor: text,
            loopTextColor: text,
            noteBkgColor: surfaceHover,
            noteTextColor: text,
            noteBorderColor: border,
            activationBkgColor: surfaceHover,
            activationBorderColor: borderStrong,
            sectionBkgColor: surface,
            altSectionBkgColor: bg,
            sectionBkgColor2: surfaceHover,
            taskBkgColor: accentSoft,
            taskBorderColor: accent,
            taskTextColor: text,
            taskTextLightColor: text,
            taskTextDarkColor: text,
            taskTextOutsideColor: text,
            taskTextClickableColor: accent,
            gridColor: border,
            doneTaskBkgColor: surfaceHover,
            doneTaskBorderColor: borderStrong,
        },
        flowchart: { htmlLabels: true, useMaxWidth: true },
        sequence: { useMaxWidth: true },
        gantt: { useMaxWidth: true },
        journey: { useMaxWidth: true },
        timeline: { useMaxWidth: true },
    };
}

/* -------------------------------------------------------------------------- */
/* 内联缩放：1 = 适应容器，Ctrl/⌘ + 滚轮 / 工具条 / 双指捏合                    */
/* -------------------------------------------------------------------------- */

interface ZoomState {
    scale: number;
    x: number;
    y: number;
}

const zoomStates = new WeakMap<HTMLElement, ZoomState>();
const zoomTimers = new WeakMap<HTMLElement, number>();

function stateOf(figure: HTMLElement): ZoomState {
    let state = zoomStates.get(figure);
    if (!state) {
        state = { scale: 1, x: 0, y: 0 };
        zoomStates.set(figure, state);
    }
    return state;
}

function canvasOf(figure: HTMLElement): HTMLElement | null {
    return figure.querySelector<HTMLElement>('[data-mermaid-canvas]');
}

function svgOf(figure: HTMLElement): SVGSVGElement | null {
    return canvasOf(figure)?.querySelector<SVGSVGElement>('svg') ?? null;
}

/**
 * 窄屏宽图：Mermaid 会把整张图缩到容器宽度，流程图 / 甘特图在手机上因此被压得看不清。
 * 这里保留 Mermaid 算出的设计宽度（max-width），超出时在卡片内横向滑动，而不是继续等比缩小。
 */
function syncDiagramWidth(figure: HTMLElement): void {
    const canvas = canvasOf(figure);
    const svg = svgOf(figure);
    if (!canvas || !svg) return;
    const natural = parseFloat(svg.style.maxWidth) || svg.viewBox?.baseVal.width || 0;
    if (!natural) return;
    const style = getComputedStyle(canvas);
    const available = Math.max(
        1,
        figure.clientWidth -
            (parseFloat(style.paddingLeft) || 0) -
            (parseFloat(style.paddingRight) || 0),
    );
    const wide = wideViewport.matches && natural > available + 1;
    figure.classList.toggle('is-wide', wide);
    // 锁住设计宽度；回到桌面或窄图时清掉内联宽度，交还给 width="100%" + max-width
    svg.style.width = wide ? `${natural}px` : '';
}

/** 让工具条按钮的缩放动画走 CSS 过渡；滚轮 / 拖动时不能有延迟 */
function flashZooming(figure: HTMLElement): void {
    figure.classList.add('is-zooming');
    const previous = zoomTimers.get(figure);
    if (previous) window.clearTimeout(previous);
    zoomTimers.set(
        figure,
        window.setTimeout(() => figure.classList.remove('is-zooming'), 260),
    );
}

function applyInlineTransform(figure: HTMLElement): void {
    const svg = svgOf(figure);
    if (!svg) return;
    const state = stateOf(figure);
    svg.style.transform =
        state.scale > 1 + EPSILON || state.x !== 0 || state.y !== 0
            ? `translate3d(${state.x}px, ${state.y}px, 0) scale(${state.scale})`
            : '';
}

/**
 * 夹紧内联平移。必须先应用 transform 再量：放大后的 boundingRect 才是缩放后的尺寸，
 * 除以当前 scale 才能反推出布局尺寸（SVG 的 clientWidth 在不同浏览器上不可靠）。
 */
function clampInlinePan(figure: HTMLElement): void {
    const canvas = canvasOf(figure);
    const svg = svgOf(figure);
    if (!canvas || !svg) return;
    const state = stateOf(figure);
    const rect = svg.getBoundingClientRect();
    const width = rect.width / state.scale;
    const height = rect.height / state.scale;
    const maxX = Math.max(0, (width * state.scale - canvas.clientWidth) / 2);
    const maxY = Math.max(0, (height * state.scale - canvas.clientHeight) / 2);
    state.x = clamp(state.x, -maxX, maxX);
    state.y = clamp(state.y, -maxY, maxY);
}

function syncInlineControls(figure: HTMLElement): void {
    const state = stateOf(figure);
    figure.classList.toggle('is-zoomed', state.scale > INLINE_MIN_ZOOM + EPSILON);
    const label = figure.querySelector<HTMLElement>('[data-mermaid-zoom-label]');
    if (label) label.textContent = `${Math.round(state.scale * 100)}%`;
    const zoomOut = figure.querySelector<HTMLButtonElement>('[data-mermaid-act="zoom-out"]');
    if (zoomOut) zoomOut.disabled = state.scale <= INLINE_MIN_ZOOM + EPSILON;
    const zoomIn = figure.querySelector<HTMLButtonElement>('[data-mermaid-act="zoom-in"]');
    if (zoomIn) zoomIn.disabled = state.scale >= INLINE_MAX_ZOOM - EPSILON;
}

function renderInline(figure: HTMLElement, animate: boolean): void {
    const svg = svgOf(figure);
    if (!svg) return;
    const state = stateOf(figure);
    if (state.scale <= INLINE_MIN_ZOOM + EPSILON) {
        // 回到 100% 就不再保留位移，避免「看起来没放大却还能拖动」
        state.scale = INLINE_MIN_ZOOM;
        state.x = 0;
        state.y = 0;
    }
    if (animate) flashZooming(figure);
    applyInlineTransform(figure);
    clampInlinePan(figure);
    applyInlineTransform(figure);
    syncInlineControls(figure);
}

/** 以 (originX, originY)（相对画布中心）为锚点缩放 */
function zoomInline(
    figure: HTMLElement,
    next: number,
    originX: number,
    originY: number,
    animate: boolean,
): void {
    const state = stateOf(figure);
    const target = clamp(next, INLINE_MIN_ZOOM, INLINE_MAX_ZOOM);
    if (Math.abs(target - state.scale) < EPSILON) return;
    const ratio = target / state.scale;
    state.x = originX - (originX - state.x) * ratio;
    state.y = originY - (originY - state.y) * ratio;
    state.scale = target;
    renderInline(figure, animate);
}

function runInlineAction(figure: HTMLElement, action: string): void {
    const state = stateOf(figure);
    if (action === 'zoom-in') zoomInline(figure, state.scale * INLINE_STEP, 0, 0, true);
    else if (action === 'zoom-out') zoomInline(figure, state.scale / INLINE_STEP, 0, 0, true);
    else if (action === 'reset') {
        state.scale = INLINE_MIN_ZOOM;
        state.x = 0;
        state.y = 0;
        renderInline(figure, true);
    } else if (action === 'expand') openViewer(figure);
}

function createToolButton(
    action: string,
    label: string,
    title: string,
    iconMarkup: string,
): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'mermaid-diagram-tool';
    button.dataset.mermaidAct = action;
    button.setAttribute('aria-label', label);
    button.title = title;
    button.innerHTML = iconMarkup;
    return button;
}

/** 悬停 / 聚焦时出现的小工具条；每张图只建一次 */
function ensureTools(figure: HTMLElement): void {
    if (figure.querySelector('[data-mermaid-tools]')) return;

    const tools = document.createElement('div');
    tools.className = 'mermaid-diagram-tools mermaid-diagram-tools-right';
    tools.dataset.mermaidTools = '';

    const zoomOut = createToolButton(
        'zoom-out',
        labels.zoomOut,
        `${labels.zoomOut} (-)`,
        ICONS.zoomOut,
    );
    const zoomLabel = document.createElement('button');
    zoomLabel.type = 'button';
    zoomLabel.className = 'mermaid-diagram-zoom';
    zoomLabel.dataset.mermaidAct = 'reset';
    zoomLabel.dataset.mermaidZoomLabel = '';
    zoomLabel.textContent = '100%';
    zoomLabel.setAttribute('aria-label', labels.reset);
    zoomLabel.title = `${labels.reset} (0)`;
    const zoomIn = createToolButton(
        'zoom-in',
        labels.zoomIn,
        `${labels.zoomIn} (+)`,
        ICONS.zoomIn,
    );
    const expand = createToolButton(
        'expand',
        labels.expand,
        labels.expand,
        ICONS.expand,
    );
    expand.classList.add('mermaid-diagram-expand');

    tools.append(zoomOut, zoomLabel, zoomIn, expand);
    figure.append(tools);

    tools.addEventListener('click', (event) => {
        // 工具条在 figure 内部，别让点击冒泡成「打开浮窗」
        event.stopPropagation();
        const button = (event.target as Element).closest<HTMLButtonElement>('button[data-mermaid-act]');
        if (!button || button.disabled) return;
        runInlineAction(figure, button.dataset.mermaidAct || '');
    });
}

/* -------------------------------------------------------------------------- */
/* 代码 / 图表切换：源码本来就留在 DOM 里，切换只改显隐                          */
/* -------------------------------------------------------------------------- */

const MODE_SOURCE = 'source';
const MODE_DIAGRAM = 'diagram';

/** 两个按钮同时显示，当前视图高亮；图表态高亮「图表」，代码态高亮「代码」 */
function syncCodeToggle(figure: HTMLElement): void {
    const showingSource = figure.classList.contains('is-source');
    figure.querySelectorAll<HTMLButtonElement>('[data-mermaid-mode]').forEach((button) => {
        const active = (button.dataset.mermaidMode === MODE_SOURCE) === showingSource;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-pressed', String(active));
    });
}

function setSourceMode(figure: HTMLElement, showSource: boolean): void {
    figure.classList.toggle('is-source', showSource);
    syncCodeToggle(figure);
}

function createModeButton(mode: string, label: string, title: string): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'mermaid-diagram-mode';
    button.dataset.mermaidMode = mode;
    button.textContent = label;
    button.setAttribute('aria-label', title);
    button.title = title;
    return button;
}

/** 左上角工具条：图表渲染成功后才出现，与右上角缩放工具一样悬停 / 聚焦淡入 */
function ensureCodeToggle(figure: HTMLElement): void {
    if (figure.querySelector('[data-mermaid-code-tools]')) return;

    const tools = document.createElement('div');
    tools.className = 'mermaid-diagram-tools mermaid-diagram-tools-left';
    tools.dataset.mermaidCodeTools = '';

    tools.append(
        createModeButton(MODE_SOURCE, labels.codeView, labels.showCode),
        createModeButton(MODE_DIAGRAM, labels.diagramView, labels.showDiagram),
    );
    figure.append(tools);
    syncCodeToggle(figure);

    tools.addEventListener('click', (event) => {
        // 工具条在 figure 内部，别让点击冒泡成「打开浮窗」
        event.stopPropagation();
        const button = (event.target as Element).closest<HTMLButtonElement>('button[data-mermaid-mode]');
        if (!button) return;
        setSourceMode(figure, button.dataset.mermaidMode === MODE_SOURCE);
    });
}

interface PinchState {
    distance: number;
    scale: number;
}

/** 内联的指针手势：放大后单指拖动平移，双指捏合缩放；未放大时单指仍交给页面滚动 */
function bindInline(figure: HTMLElement): void {
    if (figure.dataset.mermaidZoomBound === '1') return;
    const canvas = canvasOf(figure);
    if (!canvas) return;
    figure.dataset.mermaidZoomBound = '1';

    const pointers = new Map<number, { x: number; y: number }>();
    let pinch: PinchState | null = null;
    let dragging = false;
    let moved = false;
    let startX = 0;
    let startY = 0;
    let lastX = 0;
    let lastY = 0;

    const originOf = (clientX: number, clientY: number) => {
        const rect = canvas.getBoundingClientRect();
        return { x: clientX - rect.left - rect.width / 2, y: clientY - rect.top - rect.height / 2 };
    };

    const pinchDistance = () => {
        const [a, b] = [...pointers.values()];
        return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };

    const pinchOrigin = () => {
        const [a, b] = [...pointers.values()];
        return a && b ? originOf((a.x + b.x) / 2, (a.y + b.y) / 2) : { x: 0, y: 0 };
    };

    canvas.addEventListener('pointerdown', (event) => {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

        if (pointers.size === 2) {
            // 双指一落下，这一轮就不再是点击
            pinch = { distance: pinchDistance(), scale: stateOf(figure).scale };
            dragging = false;
            moved = true;
            figure.classList.remove('is-dragging');
            return;
        }
        if (pointers.size > 2) return;

        moved = false;
        startX = event.clientX;
        startY = event.clientY;
        dragging = stateOf(figure).scale > INLINE_MIN_ZOOM + EPSILON;
        if (!dragging) return;
        lastX = event.clientX;
        lastY = event.clientY;
        canvas.setPointerCapture(event.pointerId);
        figure.classList.add('is-dragging');
    });

    canvas.addEventListener('pointermove', (event) => {
        const pointer = pointers.get(event.pointerId);
        if (!pointer) return;
        pointer.x = event.clientX;
        pointer.y = event.clientY;

        if (pointers.size >= 2) {
            if (!pinch || pinch.distance <= 0) return;
            const distance = pinchDistance();
            if (distance <= 0) return;
            const origin = pinchOrigin();
            zoomInline(figure, pinch.scale * (distance / pinch.distance), origin.x, origin.y, false);
            return;
        }

        if (!dragging) return;
        if (Math.abs(event.clientX - startX) > 4 || Math.abs(event.clientY - startY) > 4) moved = true;
        const state = stateOf(figure);
        state.x += event.clientX - lastX;
        state.y += event.clientY - lastY;
        lastX = event.clientX;
        lastY = event.clientY;
        renderInline(figure, false);
    });

    const endPointer = (event: PointerEvent) => {
        pointers.delete(event.pointerId);
        if (pointers.size === 2) {
            pinch = { distance: pinchDistance(), scale: stateOf(figure).scale };
        } else if (pointers.size < 2) {
            pinch = null;
        }
        if (pointers.size > 0) return;
        if (dragging) {
            dragging = false;
            figure.classList.remove('is-dragging');
        }
        if (canvas.hasPointerCapture?.(event.pointerId)) {
            canvas.releasePointerCapture(event.pointerId);
        }
    };

    canvas.addEventListener('pointerup', endPointer);
    canvas.addEventListener('pointercancel', (event) => {
        endPointer(event);
        // 系统抢走指针（开始滚页）时不会有 click，别把 moved 留到下一次点击
        moved = false;
    });

    canvas.addEventListener('click', (event) => {
        if (moved) {
            moved = false;
            return;
        }
        if (event.ctrlKey || event.metaKey) return;
        if ((event.target as Element).closest('a')) return;
        openViewer(figure);
    });

    // 只有按住 Ctrl/⌘ 才拦截滚轮：普通滚轮照常翻页，不会在读到图表时把页面卡住
    canvas.addEventListener(
        'wheel',
        (event) => {
            if (!event.ctrlKey && !event.metaKey) return;
            event.preventDefault();
            const origin = originOf(event.clientX, event.clientY);
            zoomInline(
                figure,
                stateOf(figure).scale * Math.exp(-event.deltaY * 0.002),
                origin.x,
                origin.y,
                false,
            );
        },
        { passive: false },
    );
}

/** 渲染完成后补上工具条与交互；主题重画时会在新 SVG 上重新套用缩放状态 */
function enhanceFigure(figure: HTMLElement): void {
    if (!svgOf(figure)) return;
    ensureTools(figure);
    ensureCodeToggle(figure);
    bindInline(figure);
    syncDiagramWidth(figure);
    renderInline(figure, false);
}

/* -------------------------------------------------------------------------- */
/* 放大浮窗                                                                     */
/* -------------------------------------------------------------------------- */

let viewer: HTMLElement | null = null;
let viewerStage: HTMLElement | null = null;
let viewerContent: HTMLElement | null = null;
let viewerZoomLabel: HTMLElement | null = null;
let viewerAvail = { width: 1, height: 1 };
let viewerBase = { width: 1, height: 1 };
let viewerFit = 1;
let viewerZoom = 1;
let viewerX = 0;
let viewerY = 0;
let viewerOpen = false;
let activeFigure: HTMLElement | null = null;
let viewerSeq = 0;
let lastFocus: HTMLElement | null = null;
/** 打开时内联图表的屏幕位置：收起动画要飞回这里 */
let sourceRect: DOMRect | null = null;
/** 图表被搬进浮窗期间给 figure 保高，避免背后的页面塌陷、关闭时跳动 */
let liftedFigure: HTMLElement | null = null;
let liftedMinHeight = '';
const savedSvgStyles = new WeakMap<SVGSVGElement, string | null>();

function ensureViewer(): HTMLElement | null {
    if (viewer?.isConnected) return viewer;
    viewer = document.getElementById('momo-mermaid-viewer');
    if (!viewer) return null;
    if (viewer.dataset.viewerBound !== '1') {
        viewer.dataset.viewerBound = '1';
        bindViewer(viewer);
    }
    return viewer;
}

/** 浮窗内容的布局中心（未加 transform 时）；缩放锚点与 FLIP 动画都以它为准 */
function viewerLayoutCenter(): { x: number; y: number } {
    if (!viewerStage) return { x: 0, y: 0 };
    const rect = viewerStage.getBoundingClientRect();
    const style = getComputedStyle(viewerStage);
    const left = rect.left + (parseFloat(style.paddingLeft) || 0);
    const right = rect.right - (parseFloat(style.paddingRight) || 0);
    const top = rect.top + (parseFloat(style.paddingTop) || 0);
    const bottom = rect.bottom - (parseFloat(style.paddingBottom) || 0);
    return { x: (left + right) / 2, y: (top + bottom) / 2 };
}

function stageOrigin(clientX: number, clientY: number) {
    const center = viewerLayoutCenter();
    return { x: clientX - center.x, y: clientY - center.y };
}

function cancelViewerAnimations(): void {
    viewer?.getAnimations().forEach((animation) => animation.cancel());
    viewerContent?.getAnimations().forEach((animation) => animation.cancel());
}

/** 用户开始缩放 / 拖动时停掉入场动画，避免内联 transform 被动画覆盖 */
function stopViewerContentMotion(): void {
    viewerContent?.getAnimations().forEach((animation) => animation.cancel());
}

function releaseLiftedFigure(): void {
    if (!liftedFigure) return;
    liftedFigure.style.minHeight = liftedMinHeight;
    liftedFigure = null;
    liftedMinHeight = '';
}

/**
 * 浮窗内容的基础 transform（缩放 / 平移）。FLIP 的起止帧都必须保持
 * 「translate + scale」两个函数，浏览器才会逐项插值，而不是退化成矩阵分解。
 */
function viewerBaseTransform(): string {
    return `translate3d(${viewerX}px, ${viewerY}px, 0) scale(${viewerFit * viewerZoom})`;
}

/** 把内容映射到 source 位置：translate 让中心对齐，scale 让宽度等于 source 宽度 */
function viewerTargetTransform(source: DOMRect): string | null {
    const center = viewerLayoutCenter();
    if (!viewerBase.width || !source.width) return null;
    const ratio = source.width / viewerBase.width;
    if (!Number.isFinite(ratio) || ratio <= 0) return null;
    const dx = source.left + source.width / 2 - center.x;
    const dy = source.top + source.height / 2 - center.y;
    return `translate3d(${dx}px, ${dy}px, 0) scale(${ratio})`;
}

function clampViewerPan(): void {
    const scale = viewerFit * viewerZoom;
    const maxX = Math.max(0, (viewerBase.width * scale - viewerAvail.width) / 2);
    const maxY = Math.max(0, (viewerBase.height * scale - viewerAvail.height) / 2);
    viewerX = clamp(viewerX, -maxX, maxX);
    viewerY = clamp(viewerY, -maxY, maxY);
}

function syncViewerControls(): void {
    if (viewerZoomLabel) viewerZoomLabel.textContent = `${Math.round(viewerZoom * 100)}%`;
    const zoomOut = viewer?.querySelector<HTMLButtonElement>('[data-act="zoom-out"]');
    if (zoomOut) zoomOut.disabled = viewerZoom <= VIEWER_MIN_ZOOM + EPSILON;
    const zoomIn = viewer?.querySelector<HTMLButtonElement>('[data-act="zoom-in"]');
    if (zoomIn) zoomIn.disabled = viewerZoom >= VIEWER_MAX_ZOOM - EPSILON;
    const reset = viewer?.querySelector<HTMLButtonElement>('[data-act="reset"]');
    if (reset) {
        reset.disabled =
            Math.abs(viewerZoom - 1) < EPSILON && Math.abs(viewerX) < 0.5 && Math.abs(viewerY) < 0.5;
    }
}

function applyViewerTransform(animate: boolean): void {
    if (!viewerContent) return;
    if (animate) {
        viewerContent.classList.add('is-animating');
        window.setTimeout(() => viewerContent?.classList.remove('is-animating'), 260);
    }
    viewerContent.style.transform = viewerBaseTransform();
    syncViewerControls();
}

/** 按 viewBox 固定浮窗内容的尺寸，缩放只动 transform；reset 为真时回到「适应屏幕」 */
function layoutViewer(reset: boolean): void {
    const svg = viewerContent?.querySelector<SVGSVGElement>('svg');
    if (!svg || !viewerContent || !viewerStage) return;
    // 布局变化（打开 / 主题重画 / 视口缩放）会改写基础 transform，先停掉正在跑的 FLIP
    stopViewerContentMotion();

    const box = svg.viewBox?.baseVal;
    let width = box && box.width > 0 ? box.width : 0;
    let height = box && box.height > 0 ? box.height : 0;
    if (!width || !height) {
        const rect = svg.getBoundingClientRect();
        width = rect.width || 1;
        height = rect.height || 1;
    }

    viewerContent.style.width = `${width}px`;
    viewerContent.style.height = `${height}px`;
    svg.style.maxWidth = 'none';
    svg.style.width = '100%';
    svg.style.height = '100%';

    const style = getComputedStyle(viewerStage);
    const availWidth = Math.max(
        1,
        viewerStage.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0),
    );
    const availHeight = Math.max(
        1,
        viewerStage.clientHeight - (parseFloat(style.paddingTop) || 0) - (parseFloat(style.paddingBottom) || 0),
    );
    viewerAvail = { width: availWidth, height: availHeight };
    viewerBase = { width, height };

    const fit = Math.min(availWidth / width, availHeight / height, VIEWER_MAX_FIT);
    viewerFit = Number.isFinite(fit) && fit > 0 ? fit : 1;

    if (reset) {
        viewerZoom = 1;
        viewerX = 0;
        viewerY = 0;
    } else {
        clampViewerPan();
    }
    applyViewerTransform(false);
}

function zoomViewer(next: number, originX: number, originY: number, animate: boolean): void {
    stopViewerContentMotion();
    const target = clamp(next, VIEWER_MIN_ZOOM, VIEWER_MAX_ZOOM);
    if (Math.abs(target - viewerZoom) < EPSILON) return;
    const ratio = target / viewerZoom;
    viewerX = originX - (originX - viewerX) * ratio;
    viewerY = originY - (originY - viewerY) * ratio;
    viewerZoom = target;
    clampViewerPan();
    applyViewerTransform(animate);
}

function resetViewerZoom(animate: boolean): void {
    stopViewerContentMotion();
    viewerZoom = 1;
    viewerX = 0;
    viewerY = 0;
    clampViewerPan();
    applyViewerTransform(animate);
}

/** 把浮窗里的 SVG 还回正文原位（还原被浮窗改写的内联样式） */
function returnSvg(svg: SVGSVGElement, figure: HTMLElement | null): void {
    if (!figure?.isConnected) return;
    const canvas = canvasOf(figure);
    if (!canvas) return;
    const original = savedSvgStyles.get(svg);
    if (original === null || original === undefined) svg.removeAttribute('style');
    else svg.setAttribute('style', original);
    canvas.replaceChildren(svg);
    renderInline(figure, false);
}

function openViewer(figure: HTMLElement): void {
    const svg = svgOf(figure);
    if (!svg) return;
    loadViewerStyles();
    const root = ensureViewer();
    if (!root || !viewerContent) return;

    // 关闭动画还没结束就又打开了（或切换了图表）：先把上一张还回原位，别让它丢节点
    const previousFigure = activeFigure;
    const previousSvg = viewerContent.querySelector<SVGSVGElement>('svg');
    if (previousSvg && previousSvg !== svg) returnSvg(previousSvg, previousFigure);

    const openedNow = !viewerOpen;
    if (openedNow) {
        lastFocus = document.activeElement as HTMLElement | null;
        viewerOpen = true;
        root.hidden = false;
        root.setAttribute('aria-hidden', 'false');
        lockPageScroll();
        cancelViewerAnimations();
        if (!prefersReducedMotion()) {
            root.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' });
        }
    }

    activeFigure = figure;

    // 内联缩放复位：浮窗里按自己的「适应屏幕」比例显示，关闭后内联也回到 100%
    const state = stateOf(figure);
    state.scale = INLINE_MIN_ZOOM;
    state.x = 0;
    state.y = 0;
    svg.style.transform = '';
    figure.classList.remove('is-zoomed', 'is-zooming');
    syncInlineControls(figure);

    // 飞行起点：复位后的内联位置
    const fromRect = svg.getBoundingClientRect();
    if (liftedFigure !== figure) {
        releaseLiftedFigure();
        liftedFigure = figure;
        liftedMinHeight = figure.style.minHeight;
        figure.style.minHeight = `${figure.offsetHeight}px`;
    }

    savedSvgStyles.set(svg, svg.getAttribute('style'));
    viewerContent.replaceChildren(svg);
    sourceRect = fromRect;
    layoutViewer(true);

    // 从正文里的位置放大到全屏（FLIP），与图片灯箱的打开手感一致
    if (openedNow && !prefersReducedMotion()) {
        const from = viewerTargetTransform(fromRect);
        const to = viewerContent.style.transform;
        if (from && to) {
            viewerContent.animate(
                [
                    { transform: from, opacity: 0.55 },
                    { transform: to, opacity: 1 },
                ],
                { duration: 360, easing: 'cubic-bezier(0.22, 0.61, 0.36, 1)' },
            );
        }
    }

    root.querySelector<HTMLElement>('[data-act="close"]')?.focus({ preventScroll: true });
}

function closeViewer(options: { immediate?: boolean; restoreFocus?: boolean } = {}): void {
    if (!viewerOpen) return;
    const root = viewer;
    if (!root) return;

    viewerOpen = false;
    const figure = activeFigure;
    activeFigure = null;
    const content = viewerContent;
    const svg = content?.querySelector<SVGSVGElement>('svg') ?? null;
    const seq = ++viewerSeq;
    const reduced = prefersReducedMotion();

    // 打开动画还没跑完就收起：先停掉，接下来以当前基础 transform 为准
    cancelViewerAnimations();

    const finish = () => {
        if (seq !== viewerSeq || viewerOpen) return;
        root.setAttribute('aria-hidden', 'true');
        root.hidden = true;
        cancelViewerAnimations();

        if (svg) returnSvg(svg, figure);
        releaseLiftedFigure();
        content?.replaceChildren();
        sourceRect = null;
        unlockPageScroll();
        if (options.restoreFocus !== false) lastFocus?.focus?.({ preventScroll: true });
        lastFocus = null;
    };

    if (options.immediate || reduced || !content) {
        finish();
        return;
    }

    const animations: Animation[] = [];
    const source = sourceRect;
    if (source) {
        const from = content.style.transform;
        const to = viewerTargetTransform(source);
        if (from && to) {
            animations.push(
                content.animate(
                    [
                        { transform: from, opacity: 1 },
                        { transform: to, opacity: 0.35 },
                    ],
                    { duration: 300, easing: 'cubic-bezier(0.32, 0.72, 0, 1)', fill: 'forwards' },
                ),
            );
        }
    }
    animations.push(
        root.animate([{ opacity: 1 }, { opacity: 0 }], {
            duration: 280,
            easing: 'ease-in',
            fill: 'forwards',
        }),
    );
    // 两个动画时长不同，等全部结束再隐藏 / 还节点
    Promise.allSettled(animations.map((animation) => animation.finished)).then(finish);
}

/** 主题切换重画后，把新的 SVG 节点重新搬进浮窗（旧节点已被替换） */
function mountActiveSvg(): void {
    if (!viewerOpen || !viewerContent || !activeFigure) return;
    const svg = svgOf(activeFigure);
    if (!svg) return;
    svg.style.transform = '';
    savedSvgStyles.set(svg, svg.getAttribute('style'));
    viewerContent.replaceChildren(svg);
    layoutViewer(false);
}

function bindViewer(root: HTMLElement): void {
    viewer = root;
    viewerStage = root.querySelector<HTMLElement>('[data-mermaid-viewer-stage]');
    viewerContent = root.querySelector<HTMLElement>('[data-mermaid-viewer-content]');
    viewerZoomLabel = root.querySelector<HTMLElement>('[data-mermaid-viewer-zoom]');

    root.querySelectorAll<HTMLElement>('[data-act]').forEach((element) => {
        element.addEventListener('click', () => {
            const action = element.dataset.act;
            if (action === 'close') closeViewer();
            else if (action === 'zoom-in') zoomViewer(viewerZoom * VIEWER_STEP, 0, 0, true);
            else if (action === 'zoom-out') zoomViewer(viewerZoom / VIEWER_STEP, 0, 0, true);
            else if (action === 'reset') resetViewerZoom(true);
        });
    });

    if (viewerStage) bindViewerStage(viewerStage);
    document.addEventListener('keydown', onViewerKey);
    window.addEventListener('resize', onViewerResize);
    document.addEventListener('astro:before-swap', onBeforeSwap);
}

/** 浮窗舞台：滚轮 / 拖动 / 双指缩放，点空白处关闭 */
function bindViewerStage(stage: HTMLElement): void {
    const pointers = new Map<number, { x: number; y: number }>();
    let pinch: PinchState | null = null;
    let dragging = false;
    let moved = false;
    let lastX = 0;
    let lastY = 0;
    /** pointerdown 的原始目标：捕获指针后 click 会被重定向到舞台，只能靠它判断点的是图还是空白 */
    let downTarget: EventTarget | null = null;

    stage.addEventListener(
        'wheel',
        (event) => {
            if (!viewerOpen) return;
            event.preventDefault();
            const origin = stageOrigin(event.clientX, event.clientY);
            zoomViewer(
                viewerZoom * Math.exp(-event.deltaY * 0.0015),
                origin.x,
                origin.y,
                false,
            );
        },
        { passive: false },
    );

    const distance = () => {
        const [a, b] = [...pointers.values()];
        return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };

    stage.addEventListener('pointerdown', (event) => {
        if (!viewerOpen) return;
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        stopViewerContentMotion();
        pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (pointers.size === 2) {
            pinch = { distance: distance(), scale: viewerZoom };
            dragging = false;
            moved = true;
            stage.classList.remove('is-dragging');
            return;
        }
        if (pointers.size > 2) return;
        downTarget = event.target;
        moved = false;
        dragging = true;
        lastX = event.clientX;
        lastY = event.clientY;
        stage.setPointerCapture(event.pointerId);
        stage.classList.add('is-dragging');
    });

    stage.addEventListener('pointermove', (event) => {
        const pointer = pointers.get(event.pointerId);
        if (!pointer) return;
        pointer.x = event.clientX;
        pointer.y = event.clientY;

        if (pointers.size >= 2) {
            if (!pinch || pinch.distance <= 0) return;
            const current = distance();
            if (current <= 0) return;
            const [a, b] = [...pointers.values()];
            const origin = a && b ? stageOrigin((a.x + b.x) / 2, (a.y + b.y) / 2) : { x: 0, y: 0 };
            zoomViewer(pinch.scale * (current / pinch.distance), origin.x, origin.y, false);
            return;
        }

        if (!dragging) return;
        if (Math.abs(event.clientX - lastX) > 1 || Math.abs(event.clientY - lastY) > 1) moved = true;
        viewerX += event.clientX - lastX;
        viewerY += event.clientY - lastY;
        lastX = event.clientX;
        lastY = event.clientY;
        clampViewerPan();
        applyViewerTransform(false);
    });

    const endPointer = (event: PointerEvent) => {
        pointers.delete(event.pointerId);
        if (pointers.size === 2) {
            pinch = { distance: distance(), scale: viewerZoom };
        } else if (pointers.size < 2) {
            pinch = null;
        }
        if (pointers.size > 0) return;
        dragging = false;
        stage.classList.remove('is-dragging');
        if (stage.hasPointerCapture?.(event.pointerId)) stage.releasePointerCapture(event.pointerId);
    };

    stage.addEventListener('pointerup', (event) => {
        // 点空白处关闭；点图表本体不算（拖动 / 双击缩放的范围）
        const tappedStage = pointers.size === 1 && !pinch && !moved && downTarget === stage;
        endPointer(event);
        if (tappedStage) closeViewer();
    });
    stage.addEventListener('pointercancel', (event) => {
        endPointer(event);
        moved = false;
    });

    stage.addEventListener('dblclick', (event) => {
        if (!viewerOpen) return;
        // 捕获指针后 dblclick 的 target 是舞台，按坐标判断是否落在图上
        const rect = viewerContent?.getBoundingClientRect();
        if (
            !rect ||
            event.clientX < rect.left ||
            event.clientX > rect.right ||
            event.clientY < rect.top ||
            event.clientY > rect.bottom
        ) {
            return;
        }
        if (viewerZoom > 1 + EPSILON) {
            resetViewerZoom(true);
        } else {
            const origin = stageOrigin(event.clientX, event.clientY);
            zoomViewer(2, origin.x, origin.y, true);
        }
    });
}

function onViewerKey(event: KeyboardEvent): void {
    if (!viewerOpen) return;
    switch (event.key) {
        case 'Escape':
            closeViewer();
            break;
        case '+':
        case '=':
            zoomViewer(viewerZoom * VIEWER_STEP, 0, 0, true);
            break;
        case '-':
        case '_':
            zoomViewer(viewerZoom / VIEWER_STEP, 0, 0, true);
            break;
        case '0':
            resetViewerZoom(true);
            break;
        default:
            return;
    }
    event.preventDefault();
}

function onViewerResize(): void {
    if (viewerOpen) layoutViewer(false);
}

/** swup 换页：立即收起浮窗并把滚动锁还回去（不等待关闭动画） */
function onBeforeSwap(): void {
    if (viewerOpen) closeViewer({ immediate: true, restoreFocus: false });
}

/* -------------------------------------------------------------------------- */
/* 渲染主流程                                                                   */
/* -------------------------------------------------------------------------- */

/** 渲染当前页面的全部图表；force 为真时从源码重画（主题变化 / 换页回来） */
async function renderAll(force: boolean): Promise<void> {
    const figures = Array.from(document.querySelectorAll<HTMLElement>('[data-mermaid]'));
    if (figures.length === 0) return;

    const token = ++renderToken;
    const theme = readThemeKey();
    themeKey = theme;

    let mermaid: MermaidApi;
    try {
        mermaid = await loadMermaid();
    } catch (error) {
        console.error('[mermaid] 加载失败', error);
        return;
    }
    if (token !== renderToken) return;

    mermaid.initialize(buildConfig());

    for (const figure of figures) {
        if (token !== renderToken) return;

        const source = figure.querySelector<HTMLElement>('[data-mermaid-source]')?.textContent?.trim();
        const canvas = figure.querySelector<HTMLElement>('[data-mermaid-canvas]');
        if (!source || !canvas) continue;
        if (!force && figure.classList.contains('is-rendered')) continue;

        canvas.replaceChildren();
        figure.classList.remove('is-rendered', 'is-error');
        try {
            const { svg } = await mermaid.render(`momo-mermaid-${idSeq++}`, source);
            if (token !== renderToken) return;
            canvas.innerHTML = svg;
            figure.classList.add('is-rendered');
            // 正在浮窗里查看的图表：新的 SVG 节点直接搬过去，旧节点随重绘丢弃
            if (figure === activeFigure) mountActiveSvg();
            else enhanceFigure(figure);
        } catch (error) {
            // 语法错误：保留源码作为兜底，控制台留下原因方便作者排查
            console.error('[mermaid] 图表渲染失败', error);
            figure.classList.add('is-error');
        }
    }
}

function schedule(force: boolean): void {
    queue = queue
        .then(() => renderAll(force))
        .catch((error) => console.error('[mermaid]', error));
}

/** 主题切换时重画：站点通过 html[data-theme] / system-theme 表达深浅色 */
function observeTheme(): void {
    if (observingTheme) return;
    observingTheme = true;
    themeKey = readThemeKey();

    new MutationObserver(() => {
        const next = readThemeKey();
        if (next === themeKey) return;
        themeKey = next;
        schedule(true);
    }).observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme', 'class'],
    });
}

/** 视口宽度变化会改变 SVG 的布局尺寸，放大中的图表需要重新夹紧平移 */
let observingResize = false;
function observeResize(): void {
    if (observingResize) return;
    observingResize = true;
    window.addEventListener('resize', () => {
        document.querySelectorAll<HTMLElement>('[data-mermaid]').forEach((figure) => {
            syncDiagramWidth(figure);
            if (figure.classList.contains('is-zoomed')) renderInline(figure, false);
        });
    });
}

/** 首屏与每次 swup 换页都会调用；没有图表时立即返回，不加载 mermaid 与浮窗样式 */
export function initMermaid(): void {
    if (!document.querySelector('[data-mermaid]')) return;
    loadViewerStyles();
    labels = readLabels();
    const root = ensureViewer();
    if (root) applyViewerLabels(root);
    observeTheme();
    observeResize();
    schedule(true);
}
