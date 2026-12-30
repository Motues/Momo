/**
 * 按页特性标记：把「这一页的正文里有没有引用块 / 图片 / 加密块 / 特殊功能」写进 frontmatter，
 * 页面据此决定是否挂霞鹜文楷样式表、图片灯箱、:::encrypt 解锁脚本与 markdown-special/<功能>.css。
 */
import { visit } from 'unist-util-visit';
import type { Root } from 'hast';
import type { VFile } from 'vfile';
import { MARKDOWN_SPECIAL_FEATURES } from '../utils/content/markdownFeatures.ts';
import type { MarkdownSpecialFeature } from '../utils/content/markdownFeatures.ts';

/** Astro 注入到 vfile.data 上的结构 */
interface AstroFileData {
    astro: {
        frontmatter: {
            hasQuote?: boolean;
            hasImage?: boolean;
            hasEncrypt?: boolean;
            specialFeatures?: MarkdownSpecialFeature[];
        };
    };
}

/** .quote 组件的类名（markdown-special/quote.css 里用霞鹜文楷渲染的那一档） */
const QUOTE_CLASS = 'quote';

/** 特殊元素类名 → 需要加载的样式功能，与 src/styles/markdown-special/<功能>.css 对应 */
const CLASS_FEATURES: Record<string, MarkdownSpecialFeature> = {
    quote: 'quote',
    note: 'admonition',
    tip: 'admonition',
    important: 'admonition',
    warning: 'admonition',
    caution: 'admonition',
    'admonition-title': 'admonition',
    'fetch-error': 'github',
    'card-github': 'github',
    'video-embed': 'video',
    'video-embed-fallback': 'video',
    'image-collage': 'collage',
    'stack-gallery': 'stack',
    spoiler: 'inline',
    'rainbow-text': 'inline',
    'underline-text': 'inline',
    'highlight-text': 'inline',
    'newtab-icon': 'inline',
    'typst-render': 'typst',
    'mermaid-diagram': 'mermaid',
    'private-block': 'encrypt',
    'private-block-plain': 'encrypt',
    'private-card': 'encrypt',
};

/** 特殊标签 → 需要加载的样式功能（没有类名可判定的语法） */
const TAG_FEATURES: Record<string, MarkdownSpecialFeature> = {
    ruby: 'inline',
    rt: 'inline',
    video: 'video',
    'momo-encrypt': 'encrypt',
};

/** hast 属性名 → 需要加载的样式功能（脚注 / 加密块占位属性） */
const PROPERTY_FEATURES: Record<string, MarkdownSpecialFeature> = {
    dataFootnotes: 'footnotes',
    dataFootnoteRef: 'footnotes',
    dataFootnoteBackref: 'footnotes',
    dataPrivateBlock: 'encrypt',
    dataPrivateBlockPlain: 'encrypt',
};

/** raw HTML 里的 data-* 写法（元素属性在 hast 里会被转成驼峰） */
const RAW_ATTRS: Partial<Record<MarkdownSpecialFeature, string[]>> = {
    footnotes: ['data-footnotes', 'data-footnote-ref', 'data-footnote-backref'],
    encrypt: ['data-private-block', 'data-private-block-plain'],
};

function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 行内语法（ruby / 彩虹文字 / 下划线 / 高亮 / 折叠 / 新标签页箭头）和 Typst 输出的是 raw HTML，
 * 在 rehype-raw 之前还是 `raw` 节点，这里用与类名 / 标签 / 属性对应的正则兜底检测。
 */
const RAW_FEATURE_PATTERNS = MARKDOWN_SPECIAL_FEATURES.flatMap((feature) => {
    const classes = Object.entries(CLASS_FEATURES)
        .filter(([, value]) => value === feature)
        .map(([name]) => escapeRegExp(name));
    const tags = Object.entries(TAG_FEATURES)
        .filter(([, value]) => value === feature)
        .map(([name]) => escapeRegExp(name));
    const attrs = (RAW_ATTRS[feature] ?? []).map(escapeRegExp);
    const parts: string[] = [];
    if (tags.length > 0) parts.push(`<(${tags.join('|')})\\b`);
    if (classes.length > 0) parts.push(`class\\s*=\\s*["'][^"']*\\b(?:${classes.join('|')})\\b`);
    if (attrs.length > 0) parts.push(`\\b(?:${attrs.join('|')})\\b`);
    // lightbox 等由页面根据组件是否渲染单独决定，不参与正文节点识别
    if (parts.length === 0) return [];
    return [[feature, new RegExp(parts.join('|'), 'i')] as const];
});

/** 元素上是否带某个类名（hast 的 className 可能是字符串或数组） */
function hasClass(node: { properties?: Record<string, unknown> }, name: string): boolean {
    const value = node.properties?.className;
    if (!value) return false;
    const list = Array.isArray(value) ? value : [value];
    return list.some((item) => String(item).split(/\s+/).includes(name));
}

/** 收集一个元素对应的全部特殊样式功能 */
function addElementFeatures(
    node: { tagName: string; properties?: Record<string, unknown> },
    found: Set<MarkdownSpecialFeature>,
) {
    const tagFeature = TAG_FEATURES[node.tagName];
    if (tagFeature) found.add(tagFeature);

    const value = node.properties?.className;
    if (value) {
        const list = Array.isArray(value) ? value : [value];
        for (const item of list) {
            for (const name of String(item).split(/\s+/)) {
                const feature = CLASS_FEATURES[name];
                if (feature) found.add(feature);
            }
        }
    }

    const props = node.properties;
    if (props) {
        for (const [key, feature] of Object.entries(PROPERTY_FEATURES)) {
            if (props[key] !== undefined) found.add(feature);
        }
    }
}

export function rehypePageFeatures() {
    return (tree: Root, file: VFile) => {
        let hasQuote = false;
        let hasImage = false;
        let hasEncrypt = false;
        const foundFeatures = new Set<MarkdownSpecialFeature>();

        visit(tree, 'element', (node) => {
            if (node.tagName === 'blockquote' || hasClass(node, QUOTE_CLASS)) hasQuote = true;
            if (node.tagName === 'img') hasImage = true;
            // 构建期加密块的占位元素；开发 / 预览是 div.private-block-plain，同样要标记
            if (
                node.tagName === 'momo-encrypt' ||
                node.properties?.dataPrivateBlock !== undefined ||
                node.properties?.dataPrivateBlockPlain !== undefined
            ) {
                hasEncrypt = true;
            }
            addElementFeatures(node, foundFeatures);
            return undefined;
        });

        visit(tree, (node) => {
            const raw = node as unknown as { type: string; value?: unknown };
            if (raw.type !== 'raw' || typeof raw.value !== 'string') return undefined;
            for (const [feature, pattern] of RAW_FEATURE_PATTERNS) {
                if (!foundFeatures.has(feature) && pattern.test(raw.value)) {
                    foundFeatures.add(feature);
                }
            }
            return undefined;
        });

        const specialFeatures = MARKDOWN_SPECIAL_FEATURES.filter((feature) =>
            foundFeatures.has(feature),
        );

        const data = file.data as unknown as AstroFileData | undefined;
        if (!data?.astro?.frontmatter) return;
        data.astro.frontmatter.hasQuote = hasQuote;
        data.astro.frontmatter.hasImage = hasImage;
        data.astro.frontmatter.hasEncrypt = hasEncrypt;
        data.astro.frontmatter.specialFeatures = specialFeatures;
    };
}
