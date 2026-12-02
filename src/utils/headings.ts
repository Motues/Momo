/**
 * 从已注入的正文 DOM 采集标题，结构与 Astro `render()` 返回的 `MarkdownHeading` 一致。
 *
 * 只服务于私密文章：标题文字与锚点都在密文里，构建期拿不到 `headings`，
 * 解锁注入正文后按实际 DOM 重建目录（见 TOC.svelte / FabMenu.astro）。
 */

export interface CollectedHeading {
  depth: number;
  slug: string;
  text: string;
}

/** 搜索锚点插件也会给普通块写 id，所以必须按标签名挑 */
const HEADING_SELECTOR = 'h1[id], h2[id], h3[id], h4[id], h5[id], h6[id]';

export function collectHeadings(
  scope: ParentNode | null | undefined,
  minDepth = 1,
  maxDepth = 6,
): CollectedHeading[] {
  if (!scope) return [];

  const collected: CollectedHeading[] = [];
  for (const node of scope.querySelectorAll<HTMLElement>(HEADING_SELECTOR)) {
    const depth = Number(node.tagName.charAt(1));
    if (depth < minDepth || depth > maxDepth) continue;
    const text = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    collected.push({ depth, slug: node.id, text });
  }
  return collected;
}
