/**
 * 正文特殊样式按功能拆分的键：与 src/styles/markdown-special/<key>.css 一一对应。
 * 判定逻辑在 src/plugins/rehype-page-features.ts；站点按功能按需加载，CMS 预览全部内联。
 */
export const MARKDOWN_SPECIAL_FEATURES = [
  'admonition',
  'collage',
  'encrypt',
  'footnotes',
  'github',
  'inline',
  'lightbox',
  'mermaid',
  'quote',
  'stack',
  'typst',
  'video',
] as const;

export type MarkdownSpecialFeature = (typeof MARKDOWN_SPECIAL_FEATURES)[number];
