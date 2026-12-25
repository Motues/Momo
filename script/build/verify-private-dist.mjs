#!/usr/bin/env node
/**
 * 构建产物私密内容校验（`pnpm build` 的最后一步）。
 *
 * 这里只做一件事：确认 dist 里没有任何该被加密却仍在明文的东西。命中任意一条就以非 0 退出，
 * 宁可构建失败，也不能把私密正文 / 密码 / 真实字数发布出去。
 *
 * 检查项：
 * - `<template data-private-body>`：私密正文没加密（常见原因：只跑了 `astro build`，没跑 script/build.mjs）
 * - `data-private-block-key` / `momo-encrypt-body`：正文内加密块的密码或明文占位还在
 * - `data-private-block-plain`：用开发模式构建的 `:::encrypt`（插件走了明文分支）
 * - `data-private-words="…"` / `data-private-minutes="…"`：真实字数与阅读时间没摘走
 *
 * 密文载荷（`data-private-payload` / `data-private-block-payload`）与解锁脚本用的
 * `data-private-source` / `data-private-title` / `data-private-meta` 都是正常产物，不在此列。
 *
 * 用法：node script/build/verify-private-dist.mjs [--dist <dir>]
 */

import { readdir, readFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { c, log } from '../momo/lib.js';
import { msg } from '../momo/i18n.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const distArg = process.argv.indexOf('--dist');
const DIST = distArg > -1 && process.argv[distArg + 1]
    ? resolve(process.argv[distArg + 1])
    : join(ROOT, 'dist');

// 由 script/build.mjs 调用时，步骤标题由它统一打印，这里只输出明细（缩进 4 列）
const STEP_INDENT = process.env.MOMO_BUILD_STEP ? 4 : 2;

/** 必须一条都不出现的标记：出现即说明有明文 / 密码 / 真实数字漏进了产物 */
const LEAKS = [
    {
        pattern: /<template\b[^>]*\bdata-private-body\b/i,
        reason: msg('私密正文还是明文 template（只跑了 astro build？）', 'Private body is still a plaintext template (ran only astro build?)'),
    },
    {
        pattern: /\bmomo-encrypt-body\b/i,
        reason: msg('正文内加密块还是明文占位', 'Inline encrypted block is still a plaintext placeholder'),
    },
    {
        pattern: /\bdata-private-block-key\b/i,
        reason: msg('正文内加密块的访问密码还在 HTML 里', 'Inline block password is still in the HTML'),
    },
    {
        pattern: /\bdata-private-block-plain\b/i,
        reason: msg('用开发模式构建了 :::encrypt 块（NODE_ENV 应为 production）', ':::encrypt block built in development mode (NODE_ENV should be production)'),
    },
    {
        pattern: /\bdata-private-(?:words|minutes)="/i,
        reason: msg('真实字数 / 阅读时间没摘走', 'Real word count / reading time was not stripped'),
    },
];

async function walkHtml(dir) {
    const out = [];
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
            // 搜索索引目录里没有 HTML；_astro 只有资源
            if (entry.name === 'search-index' || entry.name === '_astro') continue;
            out.push(...await walkHtml(full));
        } else if (entry.isFile() && entry.name.endsWith('.html')) {
            out.push(full);
        }
    }
    return out;
}

async function main() {
    if (!process.env.MOMO_BUILD_STEP) log.title(msg('校验私密产物', 'Verify private output'));

    let files;
    try {
        files = await walkHtml(DIST);
    } catch (error) {
        log.fail(msg('找不到构建产物目录：{dist}（先执行 pnpm build）', 'Build output directory not found: {dist} (run pnpm build first)', { dist: DIST }), { indent: STEP_INDENT });
        process.exit(1);
    }

    const leaks = [];
    for (const file of files) {
        const html = await readFile(file, 'utf8');
        for (const { pattern, reason } of LEAKS) {
            if (pattern.test(html)) {
                leaks.push({ page: relative(DIST, file).replace(/\\/g, '/'), reason });
            }
        }
    }

    if (leaks.length === 0) {
        log.ok(msg('没有发现明文私密内容（检查 {count} 个页面）', 'No plaintext private content found ({count} {noun} checked)', { count: files.length, noun: files.length === 1 ? 'page' : 'pages' }), { indent: STEP_INDENT });
        return;
    }

    log.fail(msg('发现 {count} 处私密内容泄漏', 'Found {count} private content {noun}', { count: leaks.length, noun: leaks.length === 1 ? 'leak' : 'leaks' }), { indent: STEP_INDENT });
    log.table(
        leaks.map(({ page, reason }) => [c.gray(page), reason]),
        { indent: STEP_INDENT + 2, aligns: ['left', 'left'] },
    );
    log.hint(msg('dist/ 是半成品：必须用 pnpm build（astro build 之后还要跑 node script/build.mjs）', 'dist/ is incomplete; use pnpm build (astro build must be followed by node script/build.mjs)'), {
        indent: STEP_INDENT,
    });
    process.exit(1);
}

await main();
