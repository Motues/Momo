/**
 * Mermaid 图表：把 ```mermaid 代码块换成「图表容器 + 源码」。
 *
 * 渲染发生在浏览器里（见 `src/utils/client/mermaid.ts`）：图表要跟随站点的
 * `data-theme` 切换，构建期烧成 SVG 只能固定一套配色。容器里保留一份源码，
 * 脚本还没跑 / 跑失败时它就是可读的兜底，渲染成功后由 CSS 隐藏。
 *
 * ⚠️ 源码不能再包成 `<pre><code class="language-...">`：Expressive Code 会把任何
 * `pre > code` 当成代码块接管，追加复制按钮与标题栏。这里直接放纯文本 `<pre>`。
 */
import { h } from 'hastscript';
import type { Element, Root, Text } from 'hast';
import { visit } from 'unist-util-visit';

const MERMAID_LANGUAGE = 'language-mermaid';

/** 递归取出节点里的纯文本（代码块只有文本 / 换行，不会有多余结构） */
function textOf(node: Element | Text): string {
    if (node.type === 'text') return node.value;
    if (node.type !== 'element') return '';
    return node.children.map((child) => textOf(child as Element | Text)).join('');
}

/** className 可能是字符串或数组 */
function classList(node: Element): string[] {
    const value = node.properties?.className;
    if (!value) return [];
    return (Array.isArray(value) ? value : [value]).flatMap((item) => String(item).split(/\s+/));
}

/** 从 `<pre>` 里找出 Mermaid 源码：兼容 ```mermaid 与手写 <pre class="mermaid"> */
function readSource(pre: Element): string | null {
    if (classList(pre).includes('mermaid')) return textOf(pre);
    for (const child of pre.children) {
        if (child.type !== 'element' || child.tagName !== 'code') continue;
        if (!classList(child).includes(MERMAID_LANGUAGE)) continue;
        return textOf(child);
    }
    return null;
}

export function rehypeMermaid() {
    return (tree: Root) => {
        visit(tree, 'element', (node, index, parent) => {
            if (node.tagName !== 'pre' || index === undefined || !parent) return;
            const source = readSource(node);
            if (source === null) return;

            const code = source.replace(/^\s*\n/, '').replace(/\s+$/, '');
            if (!code.trim()) return;

            // 结构与 cms/server/preview-mermaid.js 保持一致（改一处要同步另一处）
            parent.children[index] = h(
                'figure.mermaid-diagram',
                { 'data-mermaid': '' },
                [
                    h('div.mermaid-diagram-canvas', { 'data-mermaid-canvas': '' }),
                    h('pre.mermaid-diagram-source', { 'data-mermaid-source': '' }, code),
                ],
            );
            return 'skip';
        });
    };
}
