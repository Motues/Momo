#!/usr/bin/env node
/**
 * 构建后扫描 dist 里的 HTML，生成站内搜索索引：dist/search-index/<lang>.json + manifest.json。
 * 解析与 v2 载荷生成逻辑在 search-index-core.mjs，与 dev 搜索中间件共用。
 */

import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { c, log } from '../momo/lib.js';
import { msg } from '../momo/i18n.js';
import { ROOT, resolveDist } from './paths.mjs';
import { buildSearchPayloads, parseSearchPage } from './search-index-core.mjs';
import { hashContent, readCache, writeCache } from '../../src/utils/cache/fileCache.ts';

const DIST = resolveDist();
const OUT_DIR = join(DIST, 'search-index');
const PAGE_CACHE_NS = 'search-page-v1';

// 由 script/build.mjs 调用时，步骤标题由它统一打印，这里只输出明细（缩进 4 列）
const STEP_INDENT = process.env.MOMO_BUILD_STEP ? 4 : 2;

async function collectHtmlFiles(dir) {
    const out = [];
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
            if (entry.name === 'search-index' || entry.name === '_astro') continue;
            out.push(...await collectHtmlFiles(full));
        } else if (entry.isFile() && entry.name.endsWith('.html')) {
            out.push(full);
        }
    }
    return out;
}

async function main() {
    if (!process.env.MOMO_BUILD_STEP) log.title(msg('生成搜索索引', 'Build search index'));

    let files;
    try {
        files = await collectHtmlFiles(DIST);
    } catch {
        throw new Error(msg('找不到构建产物目录：{dist}（先执行 astro build）', 'Build output directory not found: {dist} (run astro build first)', { dist: DIST }));
    }

    const pages = [];
    for (const file of files) {
        const html = await readFile(file, 'utf8');
        const rel = relative(DIST, file).split(sep).join('/');
        // 页面 HTML 没变时复用上次的解析结果（parse5 是收尾步骤里最耗时的一段）
        const cacheKey = `${hashContent(`${rel}\n${html}`)}.json`;
        let page;
        const cached = readCache(PAGE_CACHE_NS, cacheKey);
        if (cached !== null) {
            try {
                page = JSON.parse(cached);
            } catch {
                page = undefined;
            }
        }
        if (page === undefined) {
            try {
                page = parseSearchPage(html, `/${rel}`);
            } catch (error) {
                throw new Error(msg('解析失败：{file}：{error}', 'Failed to parse: {file}: {error}', { file: rel, error: error.message }));
            }
            writeCache(PAGE_CACHE_NS, cacheKey, JSON.stringify(page));
        }
        if (page) pages.push(page);
    }

    const { payloads } = buildSearchPayloads(pages, { diskCache: true });
    if (payloads.size === 0) {
        log.warn(msg('没有找到任何带 data-search-content 的页面，索引为空', 'No pages with data-search-content found; index is empty'), { indent: STEP_INDENT });
    }

    // 先清掉上一次的索引：语言被删掉时不会留下孤立的旧文件
    await rm(OUT_DIR, { recursive: true, force: true });
    await mkdir(OUT_DIR, { recursive: true });

    const locales = [];
    const rows = [[
        c.gray(msg('语言', 'Lang')),
        c.gray(msg('页面', 'Pages')),
        c.gray(msg('块', 'Blocks')),
        c.gray(msg('体积', 'Size')),
    ]];
    for (const [lang, entry] of payloads) {
        await writeFile(join(OUT_DIR, `${lang}.json`), entry.json, 'utf8');
        locales.push(lang);

        const kb = (entry.bytes / 1024).toFixed(1);
        rows.push([
            c.cyan(lang),
            msg('{count} 页', '{count} {noun}', { count: entry.pageCount, noun: entry.pageCount === 1 ? 'page' : 'pages' }),
            msg('{count} 块', '{count} {noun}', { count: entry.blockCount, noun: entry.blockCount === 1 ? 'block' : 'blocks' }),
            `${kb} KB`,
        ]);
    }
    if (rows.length > 1) log.table(rows, { indent: STEP_INDENT, aligns: ['left', 'right', 'right', 'right'] });

    const manifest = {
        v: 1,
        generated: new Date().toISOString(),
        locales,
    };
    await writeFile(join(OUT_DIR, 'manifest.json'), JSON.stringify(manifest), 'utf8');
    log.ok(msg('共收录 {count} 个正文页，输出到 {dir}', 'Indexed {count} {noun}; output in {dir}', { count: pages.length, noun: pages.length === 1 ? 'content page' : 'content pages', dir: c.gray(relative(ROOT, OUT_DIR)) }), { indent: STEP_INDENT });
}

try {
    await main();
} catch (error) {
    log.fail(error?.message ?? String(error), { indent: STEP_INDENT });
    process.exit(1);
}
