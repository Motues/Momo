/**
 * 按页特性标记：把「这一页的正文里有没有引用块 / 图片 / 加密块」写进 frontmatter，
 * 页面据此决定是否挂霞鹜文楷样式表、图片灯箱与 :::encrypt 解锁脚本。
 */
import { visit } from 'unist-util-visit';
import type { Root } from 'hast';
import type { VFile } from 'vfile';

/** Astro 注入到 vfile.data 上的结构 */
interface AstroFileData {
    astro: {
        frontmatter: {
            hasQuote?: boolean;
            hasImage?: boolean;
            hasEncrypt?: boolean;
        };
    };
}

/** .quote 组件的类名（markdown.css 里用霞鹜文楷渲染的那一档） */
const QUOTE_CLASS = 'quote';

/** 元素上是否带某个类名（hast 的 className 可能是字符串或数组） */
function hasClass(node: { properties?: Record<string, unknown> }, name: string): boolean {
    const value = node.properties?.className;
    if (!value) return false;
    const list = Array.isArray(value) ? value : [value];
    return list.some((item) => String(item).split(/\s+/).includes(name));
}

export function rehypePageFeatures() {
    return (tree: Root, file: VFile) => {
        let hasQuote = false;
        let hasImage = false;
        let hasEncrypt = false;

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
            return undefined;
        });

        const data = file.data as unknown as AstroFileData | undefined;
        if (!data?.astro?.frontmatter) return;
        data.astro.frontmatter.hasQuote = hasQuote;
        data.astro.frontmatter.hasImage = hasImage;
        data.astro.frontmatter.hasEncrypt = hasEncrypt;
    };
}
