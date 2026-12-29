/**
 * 构建期磁盘缓存：放在仓库根的 .momo/cache/ 下（已 gitignore，`pnpm momo clean` 会一并清掉）。
 * 只做尽力而为的读写：缓存目录不可写时静默退回重新计算，不能让构建失败。
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CACHE_ROOT = fileURLToPath(new URL('../../../.momo/cache/', import.meta.url));

/** 文本 / 字节内容的 sha256，用作缓存键与产物文件名的一部分 */
export function hashContent(value: string | Uint8Array): string {
    return createHash('sha256').update(value).digest('hex');
}

function cachePath(namespace: string, key: string): string {
    return join(CACHE_ROOT, namespace, key);
}

export function readCache(namespace: string, key: string): string | null {
    try {
        return readFileSync(cachePath(namespace, key), 'utf8');
    } catch {
        return null;
    }
}

export function writeCache(namespace: string, key: string, value: string): void {
    try {
        const file = cachePath(namespace, key);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, value, 'utf8');
    } catch {
        // 缓存不可写时不影响构建
    }
}
