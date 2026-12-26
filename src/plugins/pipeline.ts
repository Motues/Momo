/**
 * Markdown 管线唯一定义：Astro 站点（astro.config.mjs）与 CMS 预览（cms/server/preview-pipeline.mjs）共用。
 * 插件顺序与选项只在这里维护；两种模式的差异（构建专用 / 预览专用步骤）按 mode 标注。
 * ⚠️ CMS 由 Node 原生类型擦除加载本文件：相对导入必须带 `.ts` 扩展名，不能使用 enum / namespace；
 *    也不能在模块顶层导入 siteConfig 或 Astro 虚拟模块，配置相关值全部由调用方传入。
 */
import remarkMath from 'remark-math';
import remarkDirective from 'remark-directive';
import rehypeKatex from 'rehype-katex';
import rehypeComponents from 'rehype-components';

import { admonition } from './rehype-component-admonition.ts';
import { GithubCardComponent } from './rehype-component-github-card.ts';
import { MusicCardComponent } from './rehype-component-music-card.ts';
import { QuoteComponent } from './rehype-component-quote.ts';
import { customFigurePlugin } from './rehype-figure-plugin.ts';
import { rehypeImageCollage } from './rehype-image-collage.ts';
import { rehypeLinkTarget } from './rehype-link-target.ts';
import { rehypeMermaid } from './rehype-mermaid.ts';
import { rehypePageFeatures } from './rehype-page-features.ts';
import { rehypePrivateEncrypt } from './rehype-private-encrypt.ts';
import type { PrivateBlockMessages } from './rehype-private-encrypt.ts';
import { rehypeSearchAnchor } from './rehype-search-anchor.ts';
import type { RehypeSearchAnchorOptions } from './rehype-search-anchor.ts';
import { rehypeStackGallery } from './rehype-stack-gallery.ts';
import type { StackGalleryOptions } from './rehype-stack-gallery.ts';
import { rehypeVideoEmbed } from './rehype-video-embed.ts';
import { parseDirectiveNode } from './remark-directive-rehype.ts';
import { remarkCombined } from './remark-combined.ts';
import { remarkHasMath } from './remark-has-math.ts';
import { remarkLqip } from './remark-lqip.ts';
import { remarkReadingTime } from './remark-reading-time.ts';
import { remarkTypst } from './remark-typst.ts';

export type PipelineMode = 'site' | 'preview';

/** unified 插件条目（插件或 [插件, 选项]） */
export type PipelinePlugin = (...args: any[]) => any;
export type PipelinePluginEntry = PipelinePlugin | [PipelinePlugin, ...any[]];

export interface ImageCollageSettings {
    enable?: boolean;
    style?: string;
    maxColumns?: number;
    stack?: StackGalleryOptions;
}

/** CMS 预览专用参数与钩子（预览专用步骤只在 mode: 'preview' 时插入） */
export interface PreviewPipelineOptions {
    /** 正文相对目录（文章路径，如 2026/2026-12-25；碎碎念为 ''），供图片路径改写使用 */
    base?: string;
    /** 相对路径图片的绝对基准目录（文章目录 / 碎碎念目录），供 imageCollage 量尺寸 */
    baseDir?: string | null;
    /** 图片内容路由前缀：/blog-content/ 或 /memo-content/ */
    prefix?: string;
    /** 界面语言（Expressive Code / stack 轮播文案） */
    locale?: string | null;
    /** 图片拖拽分组元数据（传给 annotateImages） */
    imageMeta?: unknown;
    /** 预览专用 remark 插件：图片分组标注（排在 remarkCombined 之后、remark-rehype 之前） */
    annotateImages?: PipelinePlugin;
    /** 预览专用 rehype 插件：把图片分组 gid 复制到拼图容器上（排在 imageCollage 之后） */
    tagCollage?: PipelinePlugin;
    /** 预览专用 rehype 插件工厂 `(base, prefix) => plugin`：相对图片地址改写（排在 rehypeComponents 之后） */
    rewriteImages?: (base: string, prefix: string) => PipelinePlugin;
    /** 预览专用 Expressive Code 插件条目（未启用传 null；排在 rewriteImages 之后、searchAnchor 之前） */
    expressiveCode?: PipelinePluginEntry | null;
}

export interface MarkdownPipelineOptions {
    /** site：Astro 构建；preview：CMS 预览 */
    mode: PipelineMode;
    /** site：siteConfig.theme.LQIP（原样作为 remarkLqip 的选项） */
    lqip?: { enable?: boolean };
    /** 构建期是否加密 :::encrypt 块（预览固定 false，直接展开明文） */
    encrypt?: boolean;
    /** :::encrypt 界面文案（按语言） */
    privateMessages?: Record<string, PrivateBlockMessages>;
    /** 默认语言（:::encrypt 语言兜底） */
    defaultLocale?: string;
    /** siteConfig.theme.imageCollage */
    imageCollage?: ImageCollageSettings;
    /** siteConfig.theme.imageCollage.stack */
    stack?: StackGalleryOptions;
    /** public 目录绝对路径（/xxx.png 这类图片定位） */
    publicDir?: string | null;
    /** rehype-components 组件表；缺省用共享的内置组件 */
    components?: Record<string, unknown>;
    /** rehypeSearchAnchor 选项（如排除碎碎念目录）；不传则按默认执行 */
    searchAnchor?: RehypeSearchAnchorOptions;
    /** 预览专用参数与钩子 */
    preview?: PreviewPipelineOptions;
}

export interface MarkdownPipeline {
    /** remark 阶段插件（按执行顺序；预览由调用方在其后接 remark-rehype） */
    remarkPlugins: PipelinePluginEntry[];
    /** rehype 阶段插件（按执行顺序） */
    rehypePlugins: PipelinePluginEntry[];
}

/** 站点与预览共用的 rehype-components 组件表 */
export function createPipelineComponents(): Record<string, unknown> {
    return {
        github: GithubCardComponent,
        music: MusicCardComponent,
        quote: QuoteComponent,
        note: admonition('note'),
        tip: admonition('tip'),
        important: admonition('important'),
        caution: admonition('caution'),
        warning: admonition('warning'),
    };
}

/**
 * 生成指定模式的 remark / rehype 插件列表。
 * 两种模式共用同一份顺序定义；仅构建 / 仅预览步骤在这里显式区分，避免两处插件链各自漂移。
 */
export function createMarkdownPipeline(options: MarkdownPipelineOptions): MarkdownPipeline {
    const mode = options.mode;
    if (mode !== 'site' && mode !== 'preview') {
        throw new Error(`[markdown-pipeline] 未知的 mode：${String(mode)}`);
    }

    const preview = options.preview ?? {};
    const lqipEnable = options.lqip?.enable ?? true;
    const encrypt = Boolean(options.encrypt);
    const privateMessages = options.privateMessages ?? {};
    const defaultLocale = options.defaultLocale ?? 'zh-cn';
    const collageConfig = options.imageCollage ?? {};
    const stack = options.stack ?? collageConfig.stack ?? {};
    const publicDir = options.publicDir ?? null;
    const components = options.components ?? createPipelineComponents();
    const isSite = mode === 'site';
    const isPreview = mode === 'preview';

    const remarkPlugins: PipelinePluginEntry[] = [];
    const rehypePlugins: PipelinePluginEntry[] = [];

    // ---------- remark：共用转换插件 + 模式专用步骤 ----------
    remarkPlugins.push(remarkMath);
    if (isSite) remarkPlugins.push(remarkHasMath);
    if (isSite) remarkPlugins.push(remarkReadingTime);
    remarkPlugins.push(remarkDirective);
    remarkPlugins.push(remarkTypst);
    remarkPlugins.push(parseDirectiveNode);
    remarkPlugins.push(remarkCombined);
    if (isSite) {
        remarkPlugins.push([remarkLqip, { enable: lqipEnable }]);
    } else if (preview.annotateImages) {
        // 预览：图片分组标注必须在 remark-rehype 之前（预览处理器在其后接 remarkRehype）
        remarkPlugins.push(
            preview.imageMeta === undefined
                ? preview.annotateImages
                : [preview.annotateImages, preview.imageMeta],
        );
    }

    // ---------- rehype：共用顺序 + 预览专用插槽 ----------
    rehypePlugins.push(rehypeKatex);
    rehypePlugins.push(customFigurePlugin);
    rehypePlugins.push(rehypeMermaid);
    rehypePlugins.push(rehypeLinkTarget);
    rehypePlugins.push(rehypeVideoEmbed);
    // :::stack 指定语法必须在拼图之前收走图片；预览额外传入界面语言
    rehypePlugins.push([
        rehypeStackGallery,
        isPreview ? { ...stack, locale: preview.locale } : { ...stack },
    ]);
    // 连续图片自动折叠 / 显式拼图；预览按文章目录与内容前缀量尺寸
    rehypePlugins.push([
        rehypeImageCollage,
        {
            enable: collageConfig.enable !== false,
            style: collageConfig.style === 'stack' ? 'stack' : 'collage',
            maxColumns: collageConfig.maxColumns ?? 4,
            stack,
            ...(isPreview
                ? { locale: preview.locale, baseDir: preview.baseDir ?? null }
                : {}),
            publicDir,
        },
    ]);
    if (isPreview && preview.tagCollage) {
        // 把 gid 复制到拼图容器上：预览脚本据此找到可拖拽排序的组
        rehypePlugins.push(preview.tagCollage);
    }
    // 正文内加密块：构建期输出锁条占位，开发 / 预览直接展开明文
    rehypePlugins.push([
        rehypePrivateEncrypt,
        { encrypt, defaultLocale, messages: privateMessages },
    ]);
    rehypePlugins.push([rehypeComponents, { components }]);
    if (isPreview && preview.rewriteImages) {
        // 预览：相对图片路径改写（排在 rehypeComponents 之后）
        const plugin = preview.rewriteImages(
            preview.base ?? '',
            preview.prefix ?? '/blog-content/',
        );
        rehypePlugins.push(plugin);
    }
    if (isPreview && preview.expressiveCode) {
        // 预览：Expressive Code 可选，关闭时退化为纯文本代码块
        rehypePlugins.push(preview.expressiveCode);
    }
    rehypePlugins.push(
        options.searchAnchor
            ? [rehypeSearchAnchor, options.searchAnchor]
            : rehypeSearchAnchor,
    );
    rehypePlugins.push(rehypePageFeatures);

    return { remarkPlugins, rehypePlugins };
}
