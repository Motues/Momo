#!/usr/bin/env node
/**
 * 构建后加密私密文章（在 `astro build` 之后、搜索索引之前运行）。
 *
 * 页面在构建时把正文包在 `<template data-private-body>` 里（template 不显示、不执行脚本），
 * 本脚本读取源 Markdown 的 frontmatter（password / title），把正文 HTML 用
 * PBKDF2-SHA256 + AES-256-GCM 加密，替换 template 为一段 JSON payload；
 * 页面上显示为 xx 的真实字数 / 阅读时间也会从明文属性里摘走、一起写进密文。
 * 同时把正文引用的 `/_astro/*` 图片写进 `.momo/private-assets.json`，避免被 prune 脚本删掉。
 *
 * 任何一步失败都直接退出非 0：宁可构建失败，也不能把明文部署出去。
 *
 * 用法：node script/build/encrypt-private-posts.mjs [--dist <dir>]
 */

import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { createCipheriv, pbkdf2Sync, randomBytes } from 'node:crypto';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import matter from 'gray-matter';
import { c, log } from '../momo/lib.js';
import { msg } from '../momo/i18n.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const distArg = process.argv.indexOf('--dist');
const DIST = distArg > -1 && process.argv[distArg + 1]
    ? resolve(process.argv[distArg + 1])
    : join(ROOT, 'dist');

const BLOG_DIR = join(ROOT, 'src', 'content', 'blog');
const MANIFEST = join(ROOT, '.momo', 'private-assets.json');

// 由 script/build.mjs 调用时，步骤标题由它统一打印，这里只输出明细（缩进 4 列）
const STEP_INDENT = process.env.MOMO_BUILD_STEP ? 4 : 2;

/**
 * PBKDF2-SHA256 迭代次数；客户端按 payload.iter 解密，所以改这里不需要兼容旧产物。
 * 私密内容的安全边界就是密码本身（密文可整页下载、离线爆破，前端「锁定」只是劝阻）。
 */
const ITERATIONS = 600_000;

/** 私密页 root 标签 / template / 源文件路径 */
const ROOT_TAG = /<[a-z][^>]*\bdata-private-post\b[^>]*>/i;
const SOURCE_ATTR = /\bdata-private-source="([^"]*)"/i;
// 页面上字数 / 阅读时间显示的是 xx，真实数字挂在 root 上：这里读走后从明文 HTML 里删掉
const STATS_ATTR = /\bdata-private-(words|minutes)="([^"]*)"/g;
const STATS_STRIP = /\s+data-private-(?:words|minutes)="[^"]*"/g;
const STATS_LEFTOVER = /\bdata-private-(?:words|minutes)="/;
const TEMPLATE_OPEN = /<template\b[^>]*\bdata-private-body\b[^>]*>/i;
const TEMPLATE_CLOSE = '</template>';

/** 正文内加密块（见 src/plugins/rehype-private-encrypt.ts）：<momo-encrypt data-private-block-key="…">…</momo-encrypt> */
const BLOCK_TAG = /<momo-encrypt\b([^>]*)>([\s\S]*?)<\/momo-encrypt>/gi;
const BLOCK_KEY = /\s+data-private-block-key="([^"]*)"/i;
/** 明文占位是自定义元素 + hidden（不能是 <template>，见插件注释） */
const BLOCK_BODY = /<momo-encrypt-body\b[^>]*\bdata-private-block-body\b[^>]*>/i;
const BLOCK_BODY_END = '</momo-encrypt-body>';
/** 处理完还留在 HTML 里的块标记：出现就说明有遗漏，宁可构建失败 */
const BLOCK_LEFTOVER = /data-private-block-(?:key|body)\b/;

const assets = new Set();

function fail(message) {
    log.fail(message, { indent: STEP_INDENT });
    process.exit(1);
}

/** 与浏览器解析 HTML 文本节点时一致的转义，用来比对「真实的标题」 */
function escapeHtml(value) {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

/**
 * 真实标题只可能出现在这四个位置（<title> / og:title / JSON-LD headline / 页头 h1）。
 * 不走「整页 contains」：正文里随便一个词（latest 里的 test）都会误报。
 */
const TITLE_SLOTS = [
    /<title>([\s\S]*?)<\/title>/i,
    /<meta[^>]*\bproperty=["']og:title["'][^>]*\bcontent=["']([^"']*)["']/i,
    /"headline"\s*:\s*"([^"]*)"/i,
    /<h1\b[^>]*>([\s\S]*?)<\/h1>/i,
];

/** 标题是否仍以明文留在产物里（太短的标题不做判定，避免误伤站点名） */
function titleLeaked(html, title) {
    if (title.trim().length < 4) return false;
    const escaped = escapeHtml(title);
    return TITLE_SLOTS.some((pattern) => {
        const value = html.match(pattern)?.[1] ?? '';
        return value.includes(title) || value.includes(escaped);
    });
}

function escapeJsonForScript(json) {
    // 只有 `</script>` 能提前闭合标签；JSON 里再转义一遍 `<` 最省心
    return json.replace(/</g, '\\u003c');
}

function encrypt(plain, password) {
    const salt = randomBytes(16);
    const iv = randomBytes(12);
    const key = pbkdf2Sync(password.normalize('NFC'), salt, ITERATIONS, 32, 'sha256');
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const ciphertext = Buffer.concat([
        cipher.update(plain, 'utf8'),
        cipher.final(),
        // Web Crypto 的 AES-GCM 期望 tag 直接拼在密文末尾
        cipher.getAuthTag(),
    ]);
    return {
        v: 1,
        iter: ITERATIONS,
        salt: salt.toString('base64'),
        iv: iv.toString('base64'),
        ct: ciphertext.toString('base64'),
    };
}

/** 正文里的所有构建产物图片（含 srcset 里的多档），供 prune 脚本保留 */
function collectAssets(html) {
    for (const match of html.matchAll(/\/_astro\/[^\s"'()<>]+/g)) {
        if (/\.(?:avif|webp|jpe?g|png|gif|svg|ico)$/i.test(match[0])) {
            assets.add(match[0]);
        }
    }
}

async function walkHtml(dir) {
    const out = [];
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
            out.push(...await walkHtml(full));
        } else if (entry.isFile() && entry.name.endsWith('.html')) {
            out.push(full);
        }
    }
    return out;
}

function resolveSource(source) {
    if (!source) fail(msg('页面缺少 data-private-source', 'Page is missing data-private-source'));
    const abs = isAbsolute(source) ? source : resolve(ROOT, source);
    const normalized = resolve(abs);
    if (!normalized.startsWith(BLOG_DIR + sep) || !normalized.endsWith('.md')) {
        fail(msg('源文件路径不在 src/content/blog 下：{source}', 'Source path is not under src/content/blog: {source}', { source }));
    }
    return normalized;
}

/** 读取 root 上的真实字数 / 阅读时间（页面显示的是 xx） */
function readStats(tag) {
    const stats = {};
    for (const match of tag.matchAll(STATS_ATTR)) {
        const value = Number(match[2]);
        if (!Number.isFinite(value) || value < 0) {
            fail(msg('data-private-{name} 不是有效数字：{value}', 'data-private-{name} is not a valid number: {value}', { name: match[1], value: match[2] }));
        }
        stats[match[1]] = value;
    }
    if (stats.words === undefined || stats.minutes === undefined) {
        fail(msg('私密页 root 缺少 data-private-words / data-private-minutes，无法加密真实字数与阅读时间', 'Private page root is missing data-private-words / data-private-minutes; cannot encrypt word count and reading time'));
    }
    return stats;
}

/** 处理完之后不允许再出现块的密码 / 明文占位标记 */
function assertNoPlainBlocks(html, page) {
    if (BLOCK_LEFTOVER.test(html)) {
        fail(msg('正文块处理不完整（仍残留 data-private-block-key / data-private-block-body）：{page}', 'Inline block processing incomplete (data-private-block-key / data-private-block-body remain): {page}', { page }));
    }
}

/**
 * 把页面里的正文内加密块换成密文：读走 data-private-block-key（base64 密码）加密 momo-encrypt-body 里的正文，
 * 再用 JSON payload 替换占位元素；密码与明文都不会留在产物里。
 * ⚠️ 必须在私密文章的外层加密之前跑：私密文章里的块会先变成密文，随后整段再进外层密文。
 */
function encryptBlocks(html, page) {
    const re = new RegExp(BLOCK_TAG.source, 'gi');
    const output = [];
    let cursor = 0;
    let count = 0;
    let match;

    while ((match = re.exec(html))) {
        const [full, attrs, inner] = match;
        // ⚠️ 匹配 <momo-encrypt …> 而不是 <momo-encrypt-body>：后者是正文占位，不算嵌套
        if (/<momo-encrypt[\s>]/.test(inner)) fail(msg('正文块不支持嵌套：{page}', 'Inline blocks cannot be nested: {page}', { page }));

        const key = attrs.match(BLOCK_KEY);
        if (!key) fail(msg('正文块缺少 data-private-block-key：{page}', 'Inline block is missing data-private-block-key: {page}', { page }));
        const password = Buffer.from(key[1], 'base64').toString('utf8');
        if (!password) fail(msg('正文块的访问密码为空：{page}', 'Inline block password is empty: {page}', { page }));

        const bodyOpen = inner.match(BLOCK_BODY);
        if (!bodyOpen) fail(msg('正文块找不到 data-private-block-body：{page}', 'Inline block is missing data-private-block-body: {page}', { page }));
        const bodyStart = bodyOpen.index + bodyOpen[0].length;
        const bodyEnd = inner.lastIndexOf(BLOCK_BODY_END);
        if (bodyEnd < bodyStart) fail(msg('正文块的 momo-encrypt-body 未闭合：{page}', 'Inline block momo-encrypt-body is not closed: {page}', { page }));

        const body = inner.slice(bodyStart, bodyEnd);
        // 只在开标签里删密码属性：后面的密码框 / 提示文案保持原样
        const openTag = full.slice(0, full.indexOf('>') + 1).replace(BLOCK_KEY, '');
        const payloadTag =
            `<script type="application/json" data-private-block-payload>` +
            `${escapeJsonForScript(JSON.stringify(encrypt(body, password)))}</script>`;

        output.push(
            html.slice(cursor, match.index),
            openTag,
            inner.slice(0, bodyOpen.index),
            payloadTag,
            inner.slice(bodyEnd + BLOCK_BODY_END.length),
            '</momo-encrypt>',
        );
        cursor = match.index + full.length;
        // 块里的图片同样要登记：正文变密文后 prune 脚本扫不到它们
        collectAssets(body);
        count += 1;
    }

    // 有开标签却没配对的闭合标签：不能放过，否则密码与明文会原样留在产物里
    const opens = (html.match(/<momo-encrypt[\s>]/gi) || []).length;
    if (opens !== count) fail(msg('正文块标签不配对（{opens} 个 <momo-encrypt> / {count} 个闭合）：{page}', 'Inline block tags are unbalanced ({opens} <momo-encrypt> / {count} closing): {page}', { opens, count, page }));
    if (!count) return null;
    output.push(html.slice(cursor));
    return { html: output.join(''), count };
}

async function processPage(file) {
    let html = await readFile(file, 'utf8');
    const page = relative(DIST, file).replace(/\\/g, '/');

    // 明文块标记 = 构建时插件走了「开发模式」分支：构建配置被改成 development 了，
    // 这种产物会把加密内容原样发布，必须当场失败（见 astro.config.mjs 的 encryptBlocks）
    if (html.includes('data-private-block-plain')) {
        fail(msg('产物里有未加密的 :::encrypt 块（检查 NODE_ENV，构建应为 production）：{page}', 'Output contains an unencrypted :::encrypt block (check NODE_ENV; build should be production): {page}', { page }));
    }

    // ① 先处理正文内加密块（公开文章与私密文章里都可能出现）
    let blocks = 0;
    if (html.includes('<momo-encrypt')) {
        const result = encryptBlocks(html, page);
        if (result) {
            html = result.html;
            blocks = result.count;
        }
    }

    const rootTag = html.match(ROOT_TAG);
    // 公开页面既没有根节点也没有 template：只写回加密块的处理结果（正文里恰好提到这些字符串也不会误伤）
    if (!rootTag && !TEMPLATE_OPEN.test(html)) {
        if (blocks) {
            assertNoPlainBlocks(html, page);
            await writeFile(file, html, 'utf8');
            log.info(msg('已加密 {blocks} 个正文块  {page}', 'Encrypted {blocks} {noun}  {page}', { blocks, noun: blocks === 1 ? 'inline block' : 'inline blocks', page: c.gray(page) }), { indent: STEP_INDENT });
        }
        return { page: false, blocks };
    }
    if (!rootTag) fail(msg('私密正文缺少根节点：{page}', 'Private body is missing its root element: {page}', { page }));
    if (!TEMPLATE_OPEN.test(html)) fail(msg('找不到 data-private-body template：{page}', 'data-private-body template not found: {page}', { page }));

    const sourceMatch = rootTag[0].match(SOURCE_ATTR);
    const source = resolveSource(sourceMatch?.[1]);

    const stats = readStats(rootTag[0]);
    // 把 true 字数从明文里摘掉（否则解锁前就能从属性里读到），随后写进密文
    const cleanedRoot = rootTag[0].replace(STATS_STRIP, '');
    html = html.slice(0, rootTag.index) + cleanedRoot + html.slice(rootTag.index + rootTag[0].length);

    // 根节点去掉属性后重新定位 template，后面的字符偏移都以新 HTML 为准
    const templateOpen = html.match(TEMPLATE_OPEN);
    if (!templateOpen) fail(msg('找不到 data-private-body template：{page}', 'data-private-body template not found: {page}', { page }));

    const bodyStart = templateOpen.index + templateOpen[0].length;
    const bodyEnd = html.indexOf(TEMPLATE_CLOSE, bodyStart);
    if (bodyEnd === -1) fail(msg('template 未闭合：{page}', 'template is not closed: {page}', { page }));

    const body = html.slice(bodyStart, bodyEnd);

    const raw = await readFile(source, 'utf8');
    const { data } = matter(raw);
    const password = String(data.password ?? '').trim();
    if (!password) fail(msg('frontmatter 没有 password（空白也算空）：{source}', 'frontmatter has no password (blank counts as empty): {source}', { source: relative(ROOT, source) }));

    const title = String(data.title ?? '');
    const description = String(data.description ?? '');
    // description / 字数 / 阅读时间也进密文：解锁后页面与卡片要还原真实信息
    const payload = encrypt(
        JSON.stringify({ title, description, words: stats.words, minutes: stats.minutes, html: body }),
        password,
    );
    const payloadTag = `<script type="application/json" data-private-payload>${escapeJsonForScript(JSON.stringify(payload))}</script>`;

    html = html.slice(0, templateOpen.index) + payloadTag + html.slice(bodyEnd + TEMPLATE_CLOSE.length);
    if (TEMPLATE_OPEN.test(html)) {
        fail(msg('页面仍有未处理的 data-private-body：{page}', 'Page still contains an unprocessed data-private-body: {page}', { page }));
    }
    if (STATS_LEFTOVER.test(html)) {
        fail(msg('页面仍残留 data-private-words / data-private-minutes：{page}', 'Page still has data-private-words / data-private-minutes: {page}', { page }));
    }
    assertNoPlainBlocks(html, page);

    // 标题 / 摘要在构建期就被打码（见 pages/[...locale]/blog/[...id].astro 的 masked）。
    // 万一构建模式不对（如 astro build --mode development），真实标题会留在 <title> / h1 / JSON-LD 里：
    // 正文已经进密文，这几个位置就不该再有它——命中就当场失败，不能带着泄漏发布。
    if (titleLeaked(html, title)) {
        fail(msg('私密文章的真实标题仍留在产物里（检查构建模式）：{page}', 'Real title of the private post is still in the output (check build mode): {page}', { page }));
    }

    collectAssets(body);
    await writeFile(file, html, 'utf8');
    log.info(msg('已加密 {page}  {size}', 'Encrypted {page}  {size}', { page: c.gray(page), size: c.dim(`${(body.length / 1024).toFixed(1)} KB`) }), { indent: STEP_INDENT });
    return { page: true, blocks };
}

async function main() {
    if (!process.env.MOMO_BUILD_STEP) log.title(msg('加密私密文章', 'Encrypt private posts'));

    let files;
    try {
        files = await walkHtml(DIST);
    } catch (error) {
        fail(msg('找不到构建产物目录：{dist}\n{error}', 'Build output directory not found: {dist}\n{error}', { dist: DIST, error: error.message }));
    }

    let pages = 0;
    let blocks = 0;
    for (const file of files) {
        const result = await processPage(file);
        if (result.page) pages += 1;
        blocks += result.blocks;
    }

    await mkdir(join(ROOT, '.momo'), { recursive: true });
    await writeFile(MANIFEST, JSON.stringify({ assets: [...assets].sort() }, null, 2), 'utf8');

    if (pages === 0 && blocks === 0) {
        log.info(msg('没有私密文章或正文加密块，跳过加密', 'No private posts or inline encrypted blocks; skipping encryption'), { indent: STEP_INDENT });
    } else {
        log.ok(msg('共加密 {pages} 个页面、{blocks} 个正文块，登记 {assets} 个图片资源', 'Encrypted {pages} {pageNoun}, {blocks} {blockNoun}; registered {assets} {assetNoun}', {
            pages,
            blocks,
            assets: assets.size,
            pageNoun: pages === 1 ? 'page' : 'pages',
            blockNoun: blocks === 1 ? 'inline block' : 'inline blocks',
            assetNoun: assets.size === 1 ? 'image asset' : 'image assets',
        }), { indent: STEP_INDENT });
    }
}

await main();
