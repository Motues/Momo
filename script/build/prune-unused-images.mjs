#!/usr/bin/env node
/**
 * 构建后清理：删除 dist/_astro 里没有任何产物引用的图片。
 * 判定：所有文本产物（html / css / js / json / xml…）里出现过文件名的就保留——宁可误留，绝不误删。
 * 用法：node script/build/prune-unused-images.mjs [--check]（--check 只报告，有未引用图片时退出码 1）
 */

import { readdir, readFile, stat, unlink } from 'node:fs/promises';
import { basename, extname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { c, formatBytes, log } from '../momo/lib.js';
import { msg } from '../momo/i18n.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const distArg = process.argv.indexOf('--dist');
const DIST = distArg > -1 && process.argv[distArg + 1]
    ? join(ROOT, process.argv[distArg + 1])
    : join(ROOT, 'dist');
const ASSETS_DIR = join(DIST, '_astro');

const checkOnly = process.argv.includes('--check');

// 由 script/build.mjs 调用时，步骤标题由它统一打印，这里只输出明细（缩进 4 列）
const STEP_INDENT = process.env.MOMO_BUILD_STEP ? 4 : 2;

/** 只处理图片；js / css / 字体等不归这个脚本管 */
const IMAGE_EXTS = new Set(['.webp', '.avif', '.jpg', '.jpeg', '.png', '.gif', '.svg', '.ico']);
/** 可能引用图片的文本产物 */
const TEXT_EXTS = new Set([
    '.html', '.htm', '.css', '.js', '.mjs', '.cjs', '.json', '.xml', '.txt', '.webmanifest', '.map',
]);

/** 递归列出目录下的所有文件（目录不存在时返回空数组） */
async function walk(dir) {
    let entries;
    try {
        entries = await readdir(dir, { withFileTypes: true });
    } catch {
        return [];
    }
    const files = [];
    for (const entry of entries) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) files.push(...(await walk(full)));
        else if (entry.isFile()) files.push(full);
    }
    return files;
}

async function main() {
    if (!process.env.MOMO_BUILD_STEP) log.title(msg('清理未引用图片', 'Prune unused images'));

    const all = await walk(DIST);
    if (all.length === 0) {
        log.fail(msg('找不到构建产物：{dist}（先跑 astro build）', 'Build output not found: {dist} (run astro build first)', { dist: DIST }), { indent: STEP_INDENT });
        process.exit(1);
    }

    // 文本产物拼成一个 haystack；私密文章的正文是密文，图片文件名由加密脚本登记到 .momo
    const textParts = [];
    for (const file of all) {
        if (!TEXT_EXTS.has(extname(file).toLowerCase())) continue;
        textParts.push(await readFile(file, 'utf8'));
    }
    const privateAssets = await readFile(join(ROOT, '.momo', 'private-assets.json'), 'utf8').catch(() => '');
    const haystack = textParts.join('\n') + '\n' + privateAssets;

    // 逐个核对 _astro 下图片是否被引用
    const images = [];
    for (const file of all) {
        if (!file.startsWith(ASSETS_DIR + sep)) continue;
        if (!IMAGE_EXTS.has(extname(file).toLowerCase())) continue;
        images.push(file);
    }

    const unused = [];
    let keptBytes = 0;
    for (const file of images) {
        const name = basename(file);
        if (haystack.includes(name)) {
            keptBytes += (await stat(file)).size;
            continue;
        }
        unused.push({ file, size: (await stat(file)).size });
    }

    if (unused.length === 0) {
        log.ok(msg('没有未引用的图片（共 {count} 个，{size}）', 'No unused images ({count} total, {size})', { count: images.length, size: formatBytes(keptBytes) }), { indent: STEP_INDENT });
        return;
    }

    const unusedBytes = unused.reduce((sum, item) => sum + item.size, 0);
    log.info(msg('未引用图片 {count} 个，共 {size}', '{count} {noun}, {size} total', { count: unused.length, noun: unused.length === 1 ? 'unused image' : 'unused images', size: formatBytes(unusedBytes) }), { indent: STEP_INDENT });
    log.table(
        unused.map(({ file, size }) => [c.gray(relative(DIST, file).replace(/\\/g, '/')), formatBytes(size)]),
        { indent: STEP_INDENT + 2, aligns: ['left', 'right'] },
    );

    if (checkOnly) {
        log.warn(msg('--check 模式：文件未删除（有未引用图片时以退出码 1 结束）', '--check mode: files not deleted (exit code 1 when unused images exist)'), { indent: STEP_INDENT });
        process.exit(1);
    }

    for (const { file } of unused) await unlink(file);
    const remaining = images.length - unused.length;
    log.ok(msg('已删除；剩余图片 {count} 个，{size}', 'Deleted; {count} {noun} left, {size}', { count: remaining, noun: remaining === 1 ? 'image' : 'images', size: formatBytes(keptBytes) }), { indent: STEP_INDENT });
}

await main();
