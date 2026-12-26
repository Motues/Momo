#!/usr/bin/env node
/**
 * 语法检查：对仓库内所有 .js / .mjs 运行 `node --check`
 * （跳过依赖、构建产物与本地状态目录；跨平台只用当前 Node 可执行文件）。
 */
import { spawnSync } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SKIP_DIRS = new Set(['node_modules', 'dist', '.astro', '.backup', '.momo', '.git']);
const EXTENSIONS = ['.js', '.mjs'];

async function collect(dir, out) {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
        if (entry.isDirectory()) {
            if (SKIP_DIRS.has(entry.name)) continue;
            await collect(join(dir, entry.name), out);
        } else if (entry.isFile() && EXTENSIONS.some((ext) => entry.name.endsWith(ext))) {
            out.push(join(dir, entry.name));
        }
    }
    return out;
}

const files = (await collect(ROOT, [])).sort();
const failures = [];

for (const file of files) {
    // 固定用当前 Node 可执行文件，Windows 下不需要 shell
    const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
    if (result.status !== 0) {
        failures.push({
            file: relative(ROOT, file).split('\\').join('/'),
            message: (result.stderr || result.stdout || result.error?.message || '').trim(),
        });
    }
}

if (failures.length > 0) {
    for (const failure of failures) console.error(`✗ ${failure.file}\n${failure.message}\n`);
    console.error(`语法检查失败：${failures.length}/${files.length} 个文件`);
    process.exit(1);
}

console.log(`✓ 语法检查通过：${files.length} 个 .js/.mjs 文件`);
