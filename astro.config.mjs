// @ts-check
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';
import { unified } from '@astrojs/markdown-remark';
import tailwindcss from "@tailwindcss/vite";
import icon from 'astro-icon';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import remarkDirective from 'remark-directive';
import rehypeComponents from "rehype-components";
import svelte from "@astrojs/svelte";
import swupIntegration from '@swup/astro';

import { admonition } from "./src/plugins/rehype-component-admonition.ts";
import { parseDirectiveNode } from "./src/plugins/remark-directive-rehype.ts";
import { MusicCardComponent } from "./src/plugins/rehype-component-music-card.ts";
import { GithubCardComponent } from './src/plugins/rehype-component-github-card.ts';
import { QuoteComponent } from "./src/plugins/rehype-component-quote.ts"
import { customFigurePlugin } from "./src/plugins/rehype-figure-plugin.ts";
import { rehypeLinkTarget } from "./src/plugins/rehype-link-target.ts";
import { rehypeImageCollage } from "./src/plugins/rehype-image-collage.ts";
import { rehypeStackGallery } from "./src/plugins/rehype-stack-gallery.ts";
import { remarkCombined } from './src/plugins/remark-combined.ts';
import { remarkTypst } from './src/plugins/remark-typst.ts';
import { remarkReadingTime } from './src/plugins/remark-reading-time.ts';
import { remarkLqip } from './src/plugins/remark-lqip.ts';
import { rehypeSearchAnchor } from './src/plugins/rehype-search-anchor.ts';
import { rehypePageFeatures } from './src/plugins/rehype-page-features.ts';
import { rehypeMermaid } from './src/plugins/rehype-mermaid.ts';
import { remarkHasMath } from './src/plugins/remark-has-math.ts';
import { rehypePrivateEncrypt } from './src/plugins/rehype-private-encrypt.ts';
import { rehypeVideoEmbed } from './src/plugins/rehype-video-embed.ts';
import { devSearchIndex } from './script/dev/search-index.mjs';

import zhCN from './src/i18n/language/zh-cn.ts';
import en from './src/i18n/language/en.ts';

const swup =
  /** @type {(options: Omit<NonNullable<Parameters<typeof swupIntegration>[0]>, 'accessibility' | 'smoothScrolling'> & Record<string, unknown>) => import('astro').AstroIntegration} */
  (swupIntegration);

import { siteConfig, i18nConfig } from './src/config';

import expressiveCode from "astro-expressive-code";
import { ecThemeOptions } from "./ec.config.mjs";

const ecSettings = siteConfig.expressiveCode ?? {};
const ecEnabled = ecSettings.enable !== false;
const collageSettings = siteConfig.theme?.imageCollage ?? {};
const stackSettings = collageSettings.stack ?? {};
const encryptBlocks = process.env.NODE_ENV !== 'development';

// https://astro.build/config
export default defineConfig({
  site: siteConfig.rootSiteUrl || 'https://momo.motues.top', // Root URL of site
  i18n: {
    locales: i18nConfig.supportedLanguages,
    defaultLocale: i18nConfig.defaultLanguage,
    routing: {
      prefixDefaultLocale: false,
      redirectToDefaultLocale: false
    }
  },
  integrations: [devSearchIndex(), icon({
    include: {
      "fa6-brands": ["*"],
      "fa6-solid": ["*"],
      "simple-icons": ["*"],
      "vscode-icons": ["*"],
      "material-symbols": ["*"],
      "fluent": ["*"],
    }
  }), svelte(),
  swup({
    theme: false, 
    animationClass: 'transition-swup-',  // ⚠️ 不能是默认的 transition-（会命中 Tailwind 的 transition-all）
    containers: ['main#swup-container'],
    loadOnIdle: true,
    cache: true,
    preload: true,
    accessibility: {
      announcements: {
        'zh-CN': '已导航至：{title}',
        en: 'Navigated to: {title}',
        '*': 'Navigated to: {title}',
      },
    },
    updateHead: true, 
    updateBodyClass: false, 
    globalInstance: true, 
    smoothScrolling: { animateScroll: false },
    reloadScripts: true, 
    ignore: [
      /\.xml$/i, 
      /\.pdf$/i,
      /^\/cms/, 
      'a[download]',
      '[data-no-swup]',
    ],
  }),
  ...(ecEnabled ? [expressiveCode({
    ...ecThemeOptions(ecSettings),
    getBlockLocale: ({ file }) => {
      const match = /(?:^|[\\/])([a-z]{2}(?:-[a-z]{2})?)\.md$/i.exec(file?.path || '');
      if (!match) return undefined;
      const code = match[1].toLowerCase();
      return code === 'zh-cn' ? 'zh-CN' : code;
    }
  })] : [])],
  markdown: {
    ...(ecEnabled ? {} : { syntaxHighlight: false }),
    processor: unified({
      remarkPlugins: [
        remarkMath,
        remarkHasMath,
        remarkReadingTime,
        remarkDirective,
        remarkTypst,
        parseDirectiveNode,
        remarkCombined,
        [remarkLqip, { enable: siteConfig.theme.LQIP }],
      ],
      rehypePlugins: [
        rehypeKatex,
        customFigurePlugin,
        rehypeMermaid,
        rehypeLinkTarget,
        rehypeVideoEmbed,
        [rehypeStackGallery, {
          ...stackSettings,
        }],
        [rehypeImageCollage, {
          enable: collageSettings.enable !== false,
          style: collageSettings.style === 'stack' ? 'stack' : 'collage',
          maxColumns: collageSettings.maxColumns ?? 4,
          stack: stackSettings,
          publicDir: fileURLToPath(new URL('./public/', import.meta.url))
        }],
        [rehypePrivateEncrypt, {
          encrypt: encryptBlocks,
          defaultLocale: i18nConfig.defaultLanguage,
          messages: { 'zh-cn': zhCN.privateBlock, en: en.privateBlock },
        }],
        [
          rehypeComponents,
          {
            components: {
              github: GithubCardComponent,
              music: MusicCardComponent,
              quote: QuoteComponent,
              note: admonition("note"),
              tip: admonition("tip"),
              important: admonition("important"),
              caution: admonition("caution"),
              warning: admonition("warning"),
            },
          },
        ],
        [
          rehypeSearchAnchor,
          {
            excludeDirs: [fileURLToPath(new URL('./src/content/memos/', import.meta.url))],
          },
        ],
        rehypePageFeatures,
      ]
    })
  },
  vite: {
    plugins: [tailwindcss()],
    build: { chunkSizeWarningLimit: 800 }
  }
});
