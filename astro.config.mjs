// @ts-check
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';
import { unified } from '@astrojs/markdown-remark';
import tailwindcss from "@tailwindcss/vite";
import icon from 'astro-icon';
import svelte from "@astrojs/svelte";
import swupIntegration from '@swup/astro';

import { createMarkdownPipeline } from './src/plugins/pipeline.ts';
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
const { remarkPlugins, rehypePlugins } = createMarkdownPipeline({
  mode: 'site',
  lqip: { enable: siteConfig.theme.LQIP },
  encrypt: encryptBlocks,
  privateMessages: { 'zh-cn': zhCN.privateBlock, en: en.privateBlock },
  defaultLocale: i18nConfig.defaultLanguage,
  imageCollage: collageSettings,
  stack: stackSettings,
  publicDir: fileURLToPath(new URL('./public/', import.meta.url)),
  searchAnchor: {
    excludeDirs: [fileURLToPath(new URL('./src/content/memos/', import.meta.url))],
  },
});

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
    processor: unified({ remarkPlugins, rehypePlugins })
  },
  vite: {
    plugins: [tailwindcss()],
    build: { chunkSizeWarningLimit: 800 }
  }
});
