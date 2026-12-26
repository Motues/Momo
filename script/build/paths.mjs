#!/usr/bin/env node
/**
 * 构建步骤共用的路径解析：仓库根目录与 --dist 参数。
 * --dist 的相对路径按当前工作目录解析，与其它构建命令的约定一致。
 */
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../..', import.meta.url));

/** 解析 --dist <dir>；未传时固定为仓库下的 dist。 */
export function resolveDist(argv = process.argv.slice(2)) {
    const index = argv.indexOf('--dist');
    const value = index > -1 ? argv[index + 1] : '';
    return value ? resolve(value) : join(ROOT, 'dist');
}
