#!/usr/bin/env node
/**
 * 构建后清理产物注释：删掉页面、样式、脚本里不再需要的注释，减小 dist 体积。
 *
 * 处理范围：
 * - .html / .htm：HTML 注释（保留 Astro / Svelte 运行时标记）、<style> 内 CSS 注释、
 *   内联 JS 的注释；JSON-LD / importmap 等非 JS 脚本原样跳过。
 * - .css：CSS 注释（保留 /*! 与 @license / @preserve 这类许可注释）。
 * - .js / .mjs / .cjs：JS 注释（同样保留许可注释）。
 *
 * JS 注释用 TypeScript 自带的解析器定位（typescript 已是项目 devDependency），
 * 不靠正则：字符串、模板字符串、正则字面量里的 `//` / `/*` 不会被误删。
 * HTML 解析同样跳过引号属性与 script / style / textarea 等原始文本元素。
 *
 * 用法：node script/build/strip-comments.mjs [--dist <dir>]
 */

import { readdir, readFile, writeFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { formatBytes, log } from '../momo/lib.js';
import { msg } from '../momo/i18n.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const distArg = process.argv.indexOf('--dist');
const DIST = distArg > -1 && process.argv[distArg + 1]
    ? resolve(process.argv[distArg + 1])
    : join(ROOT, 'dist');

// 由 script/build.mjs 调用时，步骤标题由它统一打印，这里只输出明细（缩进 4 列）
const STEP_INDENT = process.env.MOMO_BUILD_STEP ? 4 : 2;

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

/** 许可注释保留原样（/*! 开头，或 @license / @preserve） */
function isLicenseComment(comment) {
    const body = comment.slice(2, -2);
    return body.startsWith('!') || /^\s*@(?:license|preserve)\b/i.test(body);
}

// ---------------- CSS ----------------

/** 删掉 CSS 注释；字符串、引号 / 非引号 url(...) 里不当作注释 */
function stripCss(text) {
    if (!text.includes('/*')) return { text, removed: 0 };
    let out = '';
    let removed = 0;
    let i = 0;
    const n = text.length;
    while (i < n) {
        const ch = text[i];
        // 字符串原样复制（处理转义）
        if (ch === '"' || ch === "'") {
            let j = i + 1;
            while (j < n) {
                if (text[j] === '\\') j += 2;
                else if (text[j] === ch) { j++; break; }
                else j++;
            }
            out += text.slice(i, j);
            i = j;
            continue;
        }
        // 非引号 url(...) 里的内容按 URL token 处理
        if ((ch === 'u' || ch === 'U') && text.slice(i, i + 4).toLowerCase() === 'url(') {
            let j = i + 4;
            while (j < n) {
                if (text[j] === '\\') j += 2;
                else if (text[j] === ')') { j++; break; }
                else j++;
            }
            out += text.slice(i, j);
            i = j;
            continue;
        }
        if (ch === '/' && text[i + 1] === '*') {
            const end = text.indexOf('*/', i + 2);
            if (end === -1) {
                out += text.slice(i);
                break;
            }
            const comment = text.slice(i, end + 2);
            if (isLicenseComment(comment)) out += comment;
            else removed++;
            i = end + 2;
            continue;
        }
        out += ch;
        i++;
    }
    return { text: out, removed };
}

// ---------------- JS ----------------

/**
 * 用 TypeScript 的 AST 收集注释区间：遍历到每个 token 的 leading / trailing trivia，
 * 字符串、模板字符串、正则字面量里的内容不会被误判。
 */
function collectJsComments(text) {
    const sourceFile = ts.createSourceFile('inline.js', text, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
    const ranges = new Map();
    const add = (list) => {
        for (const range of list || []) ranges.set(range.pos, range.end);
    };
    const visit = (node) => {
        add(ts.getLeadingCommentRanges(text, node.pos));
        add(ts.getTrailingCommentRanges(text, node.end));
        for (const child of node.getChildren(sourceFile)) visit(child);
    };
    visit(sourceFile);
    return [...ranges.entries()].sort((a, b) => a[0] - b[0]);
}

/** 删掉 JS 注释；注释替换成空格 / 换行，避免把相邻 token 粘在一起或丢掉 ASI 换行 */
function stripJs(text) {
    if (!text.includes('//') && !text.includes('/*')) return { text, removed: 0 };
    const ranges = collectJsComments(text);
    if (ranges.length === 0) return { text, removed: 0 };
    let out = '';
    let last = 0;
    let removed = 0;
    for (const [start, end] of ranges) {
        if (start < last) continue;
        const comment = text.slice(start, end);
        out += text.slice(last, start);
        if (isLicenseComment(comment)) {
            out += comment;
        } else {
            removed++;
            if (comment.startsWith('/*')) out += comment.includes('\n') ? '\n' : ' ';
            // 单行注释后面的换行本来就在区间之外，不需要补
        }
        last = end;
    }
    out += text.slice(last);
    return { text: out, removed };
}

// ---------------- HTML ----------------

/** Astro / Svelte 等运行时依赖的注释标记，不能删 */
function isRuntimeComment(body) {
    const value = body.trim();
    return /^(?:\[[-\d!]*\]?|\]|astro:[^\s>]+|astro-csp-meta-[^\s>]+)$/.test(value);
}

/** 找到标签结束的 `>`（跳过引号属性里的 `>`），返回其下标；找不到返回 -1 */
function findTagEnd(html, start) {
    let quote = '';
    for (let i = start; i < html.length; i++) {
        const ch = html[i];
        if (quote) {
            if (ch === quote) quote = '';
        } else if (ch === '"' || ch === "'") {
            quote = ch;
        } else if (ch === '>') {
            return i;
        }
    }
    return -1;
}

function getTagName(tag) {
    const match = /^<\s*([a-zA-Z][^\s/>]*)/.exec(tag);
    return match ? match[1].toLowerCase() : '';
}

function findClosingTagStart(html, from, tagName) {
    const re = new RegExp(`</${tagName}(?=[\\s/>])`, 'gi');
    re.lastIndex = from;
    const match = re.exec(html);
    return match ? match.index : -1;
}

/** 普通 / RCDATA 原始文本元素：内容原样保留，不把里面的 <!-- 当注释 */
const RAW_TEXT_TAGS = new Set([
    'textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes', 'plaintext',
]);

/** 内联脚本的 type 是否属于可执行的 JavaScript */
function isJavaScriptType(tag) {
    const match = /(?:^|[\s])type\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
    if (!match) return true;
    const type = (match[1] ?? match[2] ?? match[3] ?? '').trim().toLowerCase();
    if (type === '' || type === 'module') return true;
    const base = type.split(';')[0].trim();
    return /^(?:text|application)\/(?:x-)?(?:java|ecma)script(?:\d+(?:\.\d+)*)?$/.test(base)
        || base === 'text/jscript' || base === 'text/livescript';
}

/** 清理 HTML 注释、内联 style / script 中的注释 */
function stripHtml(html) {
    let out = '';
    let removed = 0;
    let i = 0;
    const n = html.length;
    while (i < n) {
        const lt = html.indexOf('<', i);
        if (lt === -1) {
            out += html.slice(i);
            break;
        }
        out += html.slice(i, lt);
        i = lt;

        // HTML 注释：运行时标记保留，其余删除
        if (html.startsWith('<!--', i)) {
            const end = html.indexOf('-->', i + 4);
            if (end === -1) {
                out += html.slice(i);
                break;
            }
            const comment = html.slice(i, end + 3);
            if (isRuntimeComment(html.slice(i + 4, end))) out += comment;
            else removed++;
            i = end + 3;
            continue;
        }

        // CDATA / 声明 / 处理指令原样复制到 `>`
        if (html.startsWith('<![CDATA[', i)) {
            const end = html.indexOf(']]>', i + 9);
            const stop = end === -1 ? n : end + 3;
            out += html.slice(i, stop);
            i = stop;
            continue;
        }
        if (html.startsWith('<!', i) || html.startsWith('<?', i)) {
            const end = html.indexOf('>', i + 2);
            const stop = end === -1 ? n : end + 1;
            out += html.slice(i, stop);
            i = stop;
            continue;
        }

        // 结束标签原样复制
        if (html[i + 1] === '/') {
            const end = findTagEnd(html, i + 1);
            if (end === -1) {
                out += html.slice(i);
                break;
            }
            out += html.slice(i, end + 1);
            i = end + 1;
            continue;
        }

        // 开始标签：复制标签本身，再按需处理其原始文本内容
        if (/[a-zA-Z]/.test(html[i + 1] || '')) {
            const end = findTagEnd(html, i + 1);
            if (end === -1) {
                out += html.slice(i);
                break;
            }
            const tag = html.slice(i, end + 1);
            const tagName = getTagName(tag);
            out += tag;
            i = end + 1;
            if (tagName === 'script' || tagName === 'style' || RAW_TEXT_TAGS.has(tagName)) {
                const close = findClosingTagStart(html, i, tagName);
                const contentEnd = close === -1 ? n : close;
                const content = html.slice(i, contentEnd);
                if (tagName === 'script' && isJavaScriptType(tag)) {
                    const result = stripJs(content);
                    out += result.text;
                    removed += result.removed;
                } else if (tagName === 'style') {
                    const result = stripCss(content);
                    out += result.text;
                    removed += result.removed;
                } else {
                    out += content;
                }
                i = contentEnd;
            }
            continue;
        }

        // 孤立的 `<` 当普通文本
        out += '<';
        i++;
    }
    return { text: out, removed };
}

const STRIPPERS = new Map([
    ['.html', stripHtml],
    ['.htm', stripHtml],
    ['.css', stripCss],
    ['.js', stripJs],
    ['.mjs', stripJs],
    ['.cjs', stripJs],
]);

async function main() {
    if (!process.env.MOMO_BUILD_STEP) log.title(msg('清理产物注释', 'Strip output comments'));

    const all = await walk(DIST);
    if (all.length === 0) {
        log.fail(msg('找不到构建产物：{dist}（先跑 astro build）', 'Build output not found: {dist} (run astro build first)', { dist: DIST }), { indent: STEP_INDENT });
        process.exit(1);
    }

    let filesChanged = 0;
    let commentsRemoved = 0;
    let bytesSaved = 0;
    for (const file of all) {
        const strip = STRIPPERS.get(extname(file).toLowerCase());
        if (!strip) continue;
        const original = await readFile(file, 'utf8');
        const result = strip(original);
        if (result.removed === 0 || result.text === original) continue;
        await writeFile(file, result.text);
        filesChanged++;
        commentsRemoved += result.removed;
        bytesSaved += Buffer.byteLength(original) - Buffer.byteLength(result.text);
    }

    if (commentsRemoved === 0) {
        log.ok(msg('没有可删除的注释', 'No comments to remove'), { indent: STEP_INDENT });
        return;
    }
    log.ok(msg('已删除 {comments} 条注释，节省 {size}（{files} 个文件）', 'Removed {comments} {commentNoun}, saved {size} ({files} {fileNoun})', { comments: commentsRemoved, commentNoun: commentsRemoved === 1 ? 'comment' : 'comments', size: formatBytes(bytesSaved), files: filesChanged, fileNoun: filesChanged === 1 ? 'file' : 'files' }), {
        indent: STEP_INDENT,
    });
}

await main();
