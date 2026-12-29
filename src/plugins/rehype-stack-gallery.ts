/**
 * :::stack 堆叠轮播图库（指定语法；自动折叠的 stack 样式也复用这里的输出结构）。
 *
 * 用法：正文里用 :::stack 容器包住至少两张 Markdown 图片，图片按出现顺序进入轮播；
 * 显式语法始终生效，不受 imageCollage.enable / style 默认配置影响；
 * 图注不显示在卡片下方（与拼图一致），图片 title 仍由灯箱读取。图片不足两张时退回普通正文。
 * 必须在 customFigurePlugin 之后、rehypeImageCollage 之前运行：先收走 stack 里的图片，自动折叠就不会再排它们。
 * 样式见 src/styles/markdown-special/stack.css，交互见 src/utils/client/stackGalleryCore.ts。
 */
import { h } from 'hastscript';
import { SKIP, visit } from 'unist-util-visit';
import type { Element, ElementContent, Properties, Root } from 'hast';
import type { VFile } from 'vfile';

export interface StackGalleryOptions {
    /** 覆盖界面语言（'zh-cn' / 'en'）；不传时按 Markdown 文件名推断 */
    locale?: string | null;
    /** 卡片宽高比（CSS aspect-ratio），如 '4 / 3' */
    ratio?: string;
    /** 桌面两侧各显示几张（0 - 3） */
    desktopSides?: number;
    /** 移动端两侧各显示几张（0 - 2） */
    mobileSides?: number;
    /** 桌面中间卡片宽度（CSS 长度 / clamp） */
    cardWidth?: string;
    /** 移动端中间卡片宽度（CSS 长度 / clamp） */
    mobileCardWidth?: string;
}

export interface StackGalleryStyle {
    ratio: string;
    desktopSides: number;
    mobileSides: number;
    cardWidth: string;
    mobileCardWidth: string;
}

export type StackGalleryLocale = 'zh-cn' | 'en';

interface Labels {
    carousel: string;
    previous: string;
    next: string;
    slide: (index: number, total: number, alt: string) => string;
}

const LABELS: Record<StackGalleryLocale, Labels> = {
    'zh-cn': {
        carousel: '图片轮播',
        previous: '上一张图片',
        next: '下一张图片',
        slide: (index, total, alt) => `第 ${index} 张图片，共 ${total} 张${alt ? `：${alt}` : ''}`,
    },
    en: {
        carousel: 'Image carousel',
        previous: 'Previous image',
        next: 'Next image',
        slide: (index, total, alt) => `Image ${index} of ${total}${alt ? `: ${alt}` : ''}`,
    },
};

const DEFAULT_STACK_STYLE: StackGalleryStyle = {
    ratio: '4 / 3',
    desktopSides: 2,
    mobileSides: 1,
    cardWidth: 'clamp(190px, 52%, 380px)',
    mobileCardWidth: 'clamp(190px, 64%, 340px)',
};

const RATIO_PATTERN = /^\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)?$/;
const LENGTH_PATTERN = /^[\w\s.,%()+\-*\/]+$/;

function cssValue(value: unknown, fallback: string, pattern: RegExp): string {
    if (typeof value !== 'string') return fallback;
    const text = value.trim();
    return text && pattern.test(text) ? text : fallback;
}

function sideCount(value: unknown, max: number, fallback: number): number {
    const count = typeof value === 'number'
        ? value
        : typeof value === 'string' && value.trim()
            ? Number(value)
            : NaN;
    if (!Number.isFinite(count)) return fallback;
    return Math.min(max, Math.max(0, Math.floor(count)));
}

/** 归一化 stack 样式参数：非法值退回默认，数量限制在合理范围内 */
export function resolveStackGalleryStyle(options: StackGalleryOptions = {}): StackGalleryStyle {
    return {
        ratio: cssValue(options.ratio, DEFAULT_STACK_STYLE.ratio, RATIO_PATTERN),
        desktopSides: sideCount(options.desktopSides, 3, DEFAULT_STACK_STYLE.desktopSides),
        mobileSides: sideCount(options.mobileSides, 2, DEFAULT_STACK_STYLE.mobileSides),
        cardWidth: cssValue(options.cardWidth, DEFAULT_STACK_STYLE.cardWidth, LENGTH_PATTERN),
        mobileCardWidth: cssValue(
            options.mobileCardWidth,
            DEFAULT_STACK_STYLE.mobileCardWidth,
            LENGTH_PATTERN,
        ),
    };
}

/** 正文语言：优先用调用方传入的 locale，否则看文件名（en.md / zh-cn.md） */
export function resolveStackLocale(
    locale: string | null | undefined,
    file: Pick<VFile, 'path'> | null | undefined,
): StackGalleryLocale {
    if (typeof locale === 'string' && locale.trim()) {
        return /^en(?:[-_]|$)/i.test(locale.trim()) ? 'en' : 'zh-cn';
    }
    const path = typeof file?.path === 'string' ? file.path : '';
    const name = path.split(/[\\/]/).pop() ?? '';
    return /^en\.mdx?$/i.test(name) ? 'en' : 'zh-cn';
}

/** 收集容器内的正文图片：链接里的图片不算（不把按钮塞进链接），图注只跟着 img 的 title 走灯箱 */
export function collectImages(node: Element, images: Element[] = []): Element[] {
    for (const child of node.children) {
        if (child.type !== 'element') continue;
        if (child.tagName === 'a' || child.tagName === 'script' || child.tagName === 'style') continue;
        if (child.tagName === 'img') {
            images.push(child);
            continue;
        }
        collectImages(child, images);
    }
    return images;
}

/** 环形偏移：最多保留 ±3 轨道，更远的收进隐藏的 ±4（CSS 按配置控制显隐） */
function slotOf(index: number, active: number, total: number): number {
    let diff = (index - active + total) % total;
    if (diff > total / 2) diff -= total;
    if (diff > 3) return 4;
    if (diff < -3) return -4;
    return diff;
}

function arrowButton(direction: 'prev' | 'next', label: string): Element {
    const points = direction === 'prev' ? '15 18 9 12 15 6' : '9 18 15 12 9 6';
    return h(
        'button',
        {
            type: 'button',
            className: ['stack-gallery-arrow', `stack-gallery-${direction}`],
            [`data-stack-${direction}`]: '',
            'aria-label': label,
        },
        [
            h(
                'svg',
                {
                    viewBox: '0 0 24 24',
                    width: '20',
                    height: '20',
                    fill: 'none',
                    stroke: 'currentColor',
                    strokeWidth: '2',
                    strokeLinecap: 'round',
                    strokeLinejoin: 'round',
                    'aria-hidden': 'true',
                },
                [h('polyline', { points })],
            ),
        ],
    );
}

function createGallery(images: Element[], labels: Labels, style: StackGalleryStyle): Element {
    const total = images.length;
    const maxSides = Math.max(style.desktopSides, style.mobileSides);
    const slides = images.map((img, index) => {
        const slot = slotOf(index, 0, total);
        const alt = typeof img.properties?.alt === 'string'
            ? img.properties.alt.replace(/\s+/g, ' ').trim()
            : '';
        // 卡片本身是按钮：中间图点开灯箱，两侧图点击切换；禁止图片原生拖拽干扰滑动手势。
        // 去掉 CMS 预览的拼图拖拽标注（这一组不参与拖拽排序，保留还会让预览按 gid 重绘节点、丢失轮播位置）
        const imgProps: Properties = { ...(img.properties ?? {}), draggable: 'false' };
        delete imgProps['data-cms-gid'];
        delete imgProps['data-cms-idx'];
        img.properties = imgProps;
        return h(
            'button',
            {
                type: 'button',
                className: ['stack-gallery-slide'],
                'data-stack-slide': '',
                'data-index': String(index),
                'data-slot': String(slot),
                'aria-label': labels.slide(index + 1, total, alt),
                tabIndex: index === 0 ? 0 : -1,
                ...(index === 0 ? { 'aria-current': 'true' } : {}),
                ...(Math.abs(slot) > maxSides ? { 'aria-hidden': 'true' } : {}),
            },
            [img],
        );
    });

    return h(
        'div',
        {
            className: ['stack-gallery'],
            'data-stack-gallery': '',
            'data-active': '0',
            'data-stack-sides': String(style.desktopSides),
            'data-stack-mobile-sides': String(style.mobileSides),
            style: [
                `--stack-card-width-base: ${style.cardWidth};`,
                `--stack-card-mobile-width: ${style.mobileCardWidth};`,
                `--stack-card-ratio: ${style.ratio};`,
            ].join(' '),
            role: 'region',
            'aria-roledescription': 'carousel',
            'aria-label': labels.carousel,
        },
        [
            h('div', { className: ['stack-gallery-viewport'], 'data-stack-viewport': '' }, [
                h('div', { className: ['stack-gallery-stage'], 'data-stack-stage': '' }, slides),
            ]),
            h('div', { className: ['stack-gallery-controls'] }, [
                arrowButton('prev', labels.previous),
                h(
                    'span',
                    {
                        className: ['stack-gallery-counter'],
                        'data-stack-counter': '',
                        'aria-live': 'polite',
                        'aria-atomic': 'true',
                    },
                    `1 / ${total}`,
                ),
                arrowButton('next', labels.next),
            ]),
        ],
    );
}

/** 供自动折叠复用：按已解析的语言与样式参数生成同一套堆叠轮播结构 */
export function createStackGallery(
    images: Element[],
    locale: StackGalleryLocale,
    options: StackGalleryOptions = {},
): Element {
    return createGallery(images, LABELS[locale], resolveStackGalleryStyle(options));
}

export function rehypeStackGallery(options: StackGalleryOptions = {}) {
    return (tree: Root, file: VFile) => {
        const labels = LABELS[resolveStackLocale(options.locale, file)];
        const style = resolveStackGalleryStyle(options);
        const targets: { node: Element; index: number; parent: { children: ElementContent[] } }[] = [];

        visit(tree, 'element', (node, index, parent) => {
            if (node.tagName !== 'stack' || index === undefined || !parent) return;
            targets.push({ node, index, parent: parent as unknown as { children: ElementContent[] } });
            return SKIP;
        });

        // 倒序替换：同一个父节点里有多个 :::stack 时，先处理后面的下标才不会错位
        for (let i = targets.length - 1; i >= 0; i--) {
            const { node, index, parent } = targets[i];
            const images = collectImages(node);
            if (images.length < 2) {
                // 不足两张：退回普通正文（单张图片仍按原样显示，不会变成残缺的轮播）
                parent.children.splice(index, 1, ...node.children);
                continue;
            }
            parent.children[index] = createGallery(images, labels, style);
        }
    };
}
