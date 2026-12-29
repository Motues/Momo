/**
 * 站内搜索索引生成核心（构建后的 dist 扫描与 dev 中间件共用）。
 * 输入是一页 HTML，输出 v2 索引协议需要的数据：
 * 锚点以渲染产物为准，依赖 `src/plugins/rehype-search-anchor.ts` 输出的标记：
 * `data-search-content`（正文容器）/ `data-search-anchor`（可跳转块）/ `data-search-heading`（标题）/ `data-search-ignore`（整棵跳过）。
 */
import { parse } from 'parse5';
import { pinyin } from 'pinyin-pro';
import { readCache, writeCache } from '../../src/utils/cache/fileCache.ts';

/** 这些子树里的文字不进索引（代码、公式、图标、按钮、模板、加密块的锁条） */
const SKIP_TAGS = new Set(['script', 'style', 'pre', 'svg', 'button', 'template', 'noscript']);
const SKIP_CLASSES = new Set([
    'expressive-code',
    'katex',
    'katex-display',
    'sr-only',
    'newtab-icon',
    'private-block',
]);

/** 一个块最多保留多少字；超过就按句子 / 空格切成多段，共用同一个锚点 */
const BLOCK_MAX = 1200;
const CHUNK_SIZE = 800;

function attr(node, name) {
    return node.attrs?.find((item) => item.name === name)?.value;
}

function hasAttr(node, name) {
    return node.attrs?.some((item) => item.name === name) === true;
}

function classList(node) {
    const value = attr(node, 'class');
    return value ? value.split(/\s+/).filter(Boolean) : [];
}

function isSkipped(node) {
    if (!node.tagName) return false;
    if (SKIP_TAGS.has(node.tagName)) return true;
    if (hasAttr(node, 'data-search-ignore')) return true;
    return classList(node).some((name) => SKIP_CLASSES.has(name));
}

/** 提取块内可读文字，跳过代码块 / 公式 / 图标等子树 */
function textOf(node) {
    if (node.nodeName === '#text') return node.value;
    if (!node.tagName) {
        return (node.childNodes || []).map(textOf).join(' ');
    }
    if (isSkipped(node)) return '';
    return (node.childNodes || []).map(textOf).join(' ');
}

function clean(text) {
    return text.replace(/\s+/g, ' ').trim();
}

function walk(node, visit) {
    visit(node);
    for (const child of node.childNodes || []) walk(child, visit);
}

function findFirst(root, predicate) {
    let hit = null;
    walk(root, (node) => {
        if (!hit && predicate(node)) hit = node;
    });
    return hit;
}

function findSearchRoot(doc) {
    let found = null;
    let ignoredDepth = 0;

    const visit = (node) => {
        if (node.tagName && hasAttr(node, 'data-search-ignore')) ignoredDepth++;
        if (!found && ignoredDepth === 0 && node.tagName && hasAttr(node, 'data-search-content')) {
            found = node;
        }
        for (const child of node.childNodes || []) visit(child);
        if (node.tagName && hasAttr(node, 'data-search-ignore')) ignoredDepth--;
    };

    visit(doc);
    return found;
}

function pageMeta(doc, fallbackUrl) {
    const html = findFirst(doc, (node) => node.tagName === 'html');
    const lang = (attr(html || { attrs: [] }, 'lang') || 'zh-cn').toLowerCase().replace(/_/g, '-');

    const robots = findFirst(
        doc,
        (node) => node.tagName === 'meta' && (attr(node, 'name') || '').toLowerCase() === 'robots',
    );
    if (/noindex/i.test(attr(robots || { attrs: [] }, 'content') || '')) return null;

    const titleNode = findFirst(doc, (node) => node.tagName === 'h1');
    let title = clean(textOf(titleNode || { childNodes: [] }));
    if (!title) {
        const titleTag = findFirst(doc, (node) => node.tagName === 'title');
        title = clean(textOf(titleTag || { childNodes: [] })).split(' - ')[0];
    }

    const descNode = findFirst(
        doc,
        (node) => node.tagName === 'meta' && (attr(node, 'name') || '').toLowerCase() === 'description',
    );
    const description = clean(attr(descNode || { attrs: [] }, 'content') || '');

    // 分类与发布日期来自文章页的 article:* meta（非文章页留空）
    const metaContent = (property) => {
        const node = findFirst(
            doc,
            (item) => item.tagName === 'meta' && (attr(item, 'property') || '').toLowerCase() === property,
        );
        return clean(attr(node || { attrs: [] }, 'content') || '');
    };
    const category = metaContent('article:section');
    const published = metaContent('article:published_time').slice(0, 10);

    const canonicalNode = findFirst(
        doc,
        (node) => node.tagName === 'link' && (attr(node, 'rel') || '').toLowerCase() === 'canonical',
    );
    const canonical = attr(canonicalNode || { attrs: [] }, 'href') || '';

    let url = '';
    if (canonical) {
        try {
            url = new URL(canonical, 'https://search.invalid').pathname;
        } catch {
            url = '';
        }
    }
    if (!url) url = fallbackUrl || '/';
    if (url.endsWith('/index.html')) url = url.slice(0, -'index.html'.length);
    if (!url.endsWith('/')) url += '/';

    return { lang, title, description, url, category, published };
}

/** 只处理汉字连续段：英文 / 数字留在原索引字段里，拼音字段只为中文服务 */
const HAN_RUN = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+/g;

/** 同一个标题路径会被同一年的每个块重复引用，缓存一下拼音结果 */
const pinyinCache = new Map();

const PINYIN_CACHE_NS = 'pinyin-v1';
const PINYIN_CACHE_FILE = 'map.json';
let diskPinyinCache = null;
let diskPinyinDirty = false;

function loadDiskPinyinCache() {
    if (diskPinyinCache) return diskPinyinCache;
    diskPinyinCache = new Map();
    const raw = readCache(PINYIN_CACHE_NS, PINYIN_CACHE_FILE);
    if (!raw) return diskPinyinCache;
    try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            for (const [key, value] of Object.entries(parsed)) diskPinyinCache.set(key, value);
        }
    } catch {
        // 损坏的缓存当作没有缓存
    }
    return diskPinyinCache;
}

function saveDiskPinyinCache() {
    if (!diskPinyinCache || !diskPinyinDirty) return;
    diskPinyinDirty = false;
    writeCache(PINYIN_CACHE_NS, PINYIN_CACHE_FILE, JSON.stringify(Object.fromEntries(diskPinyinCache)));
}

/**
 * 生成「全拼 + 首字母」：音节之间用空格分隔，首字母同样用空格分隔（查询时再去空格）。
 * 含中文才返回；没有中文的页面不写这两个字段，避免索引白白变大。
 */
function pinyinFields(text, diskCache = false) {
    if (!text) return null;
    const cached = pinyinCache.get(text);
    if (cached !== undefined) return cached;

    if (diskCache) {
        const disk = loadDiskPinyinCache();
        if (disk.has(text)) {
            const value = disk.get(text) ?? null;
            pinyinCache.set(text, value);
            return value;
        }
    }

    const runs = text.match(HAN_RUN);
    if (!runs) {
        pinyinCache.set(text, null);
        if (diskCache) {
            loadDiskPinyinCache().set(text, null);
            diskPinyinDirty = true;
        }
        return null;
    }

    const tokens = [];
    for (const run of runs) {
        for (const token of pinyin(run, { toneType: 'none', type: 'array' })) {
            // ü 统一写成 v（拼音输入法的习惯写法）；带声调的罕见音节直接丢弃
            const normalized = String(token).toLowerCase().replace(/ü/g, 'v');
            if (/^[a-z]+$/.test(normalized)) tokens.push(normalized);
        }
    }
    if (tokens.length === 0) {
        pinyinCache.set(text, null);
        if (diskCache) {
            loadDiskPinyinCache().set(text, null);
            diskPinyinDirty = true;
        }
        return null;
    }

    const fields = {
        full: tokens.join(' '),
        initials: tokens.map((token) => token[0]).join(' '),
    };
    pinyinCache.set(text, fields);
    if (diskCache) {
        loadDiskPinyinCache().set(text, fields);
        diskPinyinDirty = true;
    }
    return fields;
}

/** 长块切分：优先在空格处切；中文没有空格就按固定长度硬切 */
function chunkText(text) {
    if (text.length <= BLOCK_MAX) return [text];

    const chunks = [];
    let rest = text;
    while (rest.length > CHUNK_SIZE) {
        let cut = rest.lastIndexOf(' ', CHUNK_SIZE);
        if (cut < CHUNK_SIZE * 0.5) cut = CHUNK_SIZE;
        chunks.push(rest.slice(0, cut).trim());
        rest = rest.slice(cut).trim();
    }
    if (rest) chunks.push(rest);
    return chunks.filter(Boolean);
}

/** 把正文里的锚点按文档顺序拆成 blocks，同时维护标题路径 */
function collectBlocks(root) {
    const blocks = [];
    let trail = [];

    const anchors = [];
    walk(root, (node) => {
        if (node.tagName && hasAttr(node, 'data-search-anchor') && !isSkipped(node)) anchors.push(node);
    });

    for (const node of anchors) {
        const id = attr(node, 'id') || '';
        const text = clean(textOf(node));
        if (!text) continue;

        if (/^h[1-6]$/.test(node.tagName)) {
            const level = Number(node.tagName[1]);
            // 标题自身作为结果时，路径展示它的上级标题，避免「第一节 › 第一节」
            const parentPath = trail.filter(Boolean).join(' › ');
            trail[level - 1] = text;
            trail.length = level;
            if (id) blocks.push({ a: id, h: parentPath, x: text });
            continue;
        }

        if (!id) continue;
        const path = trail.filter(Boolean).join(' › ');
        for (const chunk of chunkText(text)) blocks.push({ a: id, h: path, x: chunk });
    }

    return blocks;
}

/** 解析一页 HTML；不是可搜索页面（noindex / 无正文 / 无内容块）时返回 null */
export function parseSearchPage(html, fallbackUrl = '/') {
    const doc = parse(html);
    const root = findSearchRoot(doc);
    if (!root) return null;
    const meta = pageMeta(doc, fallbackUrl);
    if (!meta || !meta.title) return null;
    const blocks = collectBlocks(root);
    if (blocks.length === 0) return null;
    return {
        lang: meta.lang,
        url: meta.url,
        title: meta.title,
        description: meta.description,
        category: meta.category,
        published: meta.published,
        blocks,
    };
}

/**
 * 把各语言页面整理成完整索引载荷：
 * 返回 { payloads: Map<lang, { payload, json, pageCount, blockCount, bytes }>, contentPages }。
 */
export function buildSearchPayloads(pages, options = {}) {
    const diskCache = options.diskCache === true;
    const byLang = new Map();
    for (const page of pages) {
        if (!byLang.has(page.lang)) byLang.set(page.lang, []);
        byLang.get(page.lang).push(page);
    }

    const payloads = new Map();
    for (const [lang, langPages] of [...byLang.entries()].sort(([a], [b]) => a.localeCompare(b))) {
        const sorted = [...langPages].sort((a, b) => a.url.localeCompare(b.url));
        const outputPages = [];
        const outputBlocks = [];

        sorted.forEach((page, index) => {
            const titlePy = pinyinFields(page.title, diskCache);
            const descPy = pinyinFields(page.description, diskCache);
            // c / p 只有文章页才有（分类与发布日期），别的页面省略字段以省体积
            outputPages.push({
                u: page.url,
                t: page.title,
                d: page.description,
                ...(page.category ? { c: page.category } : {}),
                ...(page.published ? { p: page.published } : {}),
                ...(titlePy ? { pt: titlePy.full, pi: titlePy.initials } : {}),
                ...(descPy ? { pd: descPy.full, di: descPy.initials } : {}),
            });
            for (const block of page.blocks) {
                const trailPy = pinyinFields(block.h, diskCache);
                const bodyPy = pinyinFields(block.x, diskCache);
                outputBlocks.push({
                    p: index,
                    a: block.a,
                    h: block.h,
                    x: block.x,
                    ...(trailPy ? { ph: trailPy.full, hi: trailPy.initials } : {}),
                    ...(bodyPy ? { px: bodyPy.full, xi: bodyPy.initials } : {}),
                });
            }
        });

        const payload = { v: 2, lang, pages: outputPages, blocks: outputBlocks };
        const json = JSON.stringify(payload);
        payloads.set(lang, {
            payload,
            json,
            pageCount: outputPages.length,
            blockCount: outputBlocks.length,
            bytes: Buffer.byteLength(json, 'utf8'),
        });
    }

    if (diskCache) saveDiskPinyinCache();

    return { payloads, contentPages: pages.length };
}
