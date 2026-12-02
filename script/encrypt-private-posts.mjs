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
 * 用法：node script/encrypt-private-posts.mjs [--dist <dir>]
 */

import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { createCipheriv, pbkdf2Sync, randomBytes } from 'node:crypto';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import matter from 'gray-matter';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const distArg = process.argv.indexOf('--dist');
const DIST = distArg > -1 && process.argv[distArg + 1]
    ? resolve(process.argv[distArg + 1])
    : join(ROOT, 'dist');

const BLOG_DIR = join(ROOT, 'src', 'content', 'blog');
const MANIFEST = join(ROOT, '.momo', 'private-assets.json');

/** 必须与 src/utils/privatePostClient.ts 保持一致 */
const ITERATIONS = 310_000;

/** 私密页 root 标签 / template / 源文件路径 */
const ROOT_TAG = /<[a-z][^>]*\bdata-private-post\b[^>]*>/i;
const SOURCE_ATTR = /\bdata-private-source="([^"]*)"/i;
// 页面上字数 / 阅读时间显示的是 xx，真实数字挂在 root 上：这里读走后从明文 HTML 里删掉
const STATS_ATTR = /\bdata-private-(words|minutes)="([^"]*)"/g;
const STATS_STRIP = /\s+data-private-(?:words|minutes)="[^"]*"/g;
const STATS_LEFTOVER = /\bdata-private-(?:words|minutes)="/;
const TEMPLATE_OPEN = /<template\b[^>]*\bdata-private-body\b[^>]*>/i;
const TEMPLATE_CLOSE = '</template>';

const assets = new Set();

function fail(message) {
    console.error(`[private-posts] ${message}`);
    process.exit(1);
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
    if (!source) fail('页面缺少 data-private-source');
    const abs = isAbsolute(source) ? source : resolve(ROOT, source);
    const normalized = resolve(abs);
    if (!normalized.startsWith(BLOG_DIR + sep) || !normalized.endsWith('.md')) {
        fail(`源文件路径不在 src/content/blog 下：${source}`);
    }
    return normalized;
}

/** 读取 root 上的真实字数 / 阅读时间（页面显示的是 xx） */
function readStats(tag) {
    const stats = {};
    for (const match of tag.matchAll(STATS_ATTR)) {
        const value = Number(match[2]);
        if (!Number.isFinite(value) || value < 0) {
            fail(`data-private-${match[1]} 不是有效数字：${match[2]}`);
        }
        stats[match[1]] = value;
    }
    if (stats.words === undefined || stats.minutes === undefined) {
        fail('私密页 root 缺少 data-private-words / data-private-minutes，无法加密真实字数与阅读时间');
    }
    return stats;
}

async function processPage(file) {
    let html = await readFile(file, 'utf8');
    const rootTag = html.match(ROOT_TAG);
    // 公开页面既没有根节点也没有 template，直接跳过（正文里恰好提到这些字符串也不会误伤）
    if (!rootTag && !TEMPLATE_OPEN.test(html)) return false;
    if (!rootTag) fail(`私密正文缺少根节点：${relative(DIST, file)}`);
    if (!TEMPLATE_OPEN.test(html)) fail(`找不到 data-private-body template：${relative(DIST, file)}`);

    const sourceMatch = rootTag[0].match(SOURCE_ATTR);
    const source = resolveSource(sourceMatch?.[1]);

    const stats = readStats(rootTag[0]);
    // 把 true 字数从明文里摘掉（否则解锁前就能从属性里读到），随后写进密文
    const cleanedRoot = rootTag[0].replace(STATS_STRIP, '');
    html = html.slice(0, rootTag.index) + cleanedRoot + html.slice(rootTag.index + rootTag[0].length);

    // 根节点去掉属性后重新定位 template，后面的字符偏移都以新 HTML 为准
    const templateOpen = html.match(TEMPLATE_OPEN);
    if (!templateOpen) fail(`找不到 data-private-body template：${relative(DIST, file)}`);

    const bodyStart = templateOpen.index + templateOpen[0].length;
    const bodyEnd = html.indexOf(TEMPLATE_CLOSE, bodyStart);
    if (bodyEnd === -1) fail(`template 未闭合：${relative(DIST, file)}`);

    const body = html.slice(bodyStart, bodyEnd);

    const raw = await readFile(source, 'utf8');
    const { data } = matter(raw);
    const password = String(data.password ?? '');
    if (!password) fail(`frontmatter 没有 password：${relative(ROOT, source)}`);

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
        fail(`页面仍有未处理的 data-private-body：${relative(DIST, file)}`);
    }
    if (STATS_LEFTOVER.test(html)) {
        fail(`页面仍残留 data-private-words / data-private-minutes：${relative(DIST, file)}`);
    }

    collectAssets(body);
    await writeFile(file, html, 'utf8');
    console.log(`[private-posts] 已加密：${relative(DIST, file)}（${(body.length / 1024).toFixed(1)} KB）`);
    return true;
}

async function main() {
    let files;
    try {
        files = await walkHtml(DIST);
    } catch (error) {
        fail(`找不到构建产物目录：${DIST}\n${error.message}`);
    }

    let count = 0;
    for (const file of files) {
        if (await processPage(file)) count += 1;
    }

    await mkdir(join(ROOT, '.momo'), { recursive: true });
    await writeFile(MANIFEST, JSON.stringify({ assets: [...assets].sort() }, null, 2), 'utf8');

    if (count === 0) {
        console.log('[private-posts] 没有私密文章，跳过加密');
    } else {
        console.log(`[private-posts] 共加密 ${count} 个页面，登记 ${assets.size} 个图片资源`);
    }
}

await main();
