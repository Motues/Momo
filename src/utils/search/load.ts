/**
 * 按语言加载搜索索引：同一语言一个会话只请求一次，失败时清缓存以便下次重试
 */

import type { SearchIndexFile } from '@/types/search';
import { baseUrl } from '@utils/site/urlUtils';
import { prepareIndex, type PreparedIndex } from './rank';

export type SearchIndexErrorKind = 'missing' | 'network' | 'invalid';

export class SearchIndexError extends Error {
    readonly kind: SearchIndexErrorKind;

    constructor(kind: SearchIndexErrorKind, message: string) {
        super(message);
        this.name = 'SearchIndexError';
        this.kind = kind;
    }
}

const cache = new Map<string, Promise<PreparedIndex>>();

/** 加载并预处理指定语言的索引（同一语言并发调用会复用同一个 Promise） */
export function loadSearchIndex(lang: string): Promise<PreparedIndex> {
    // dev 下内容随时可能变化：不缓存请求，每次重新取中间件生成的结果
    if (import.meta.env.DEV) return fetchIndex(lang);
    const cached = cache.get(lang);
    if (cached) return cached;

    const task = fetchIndex(lang);
    cache.set(lang, task);
    task.catch(() => {
        if (cache.get(lang) === task) cache.delete(lang);
    });
    return task;
}

async function fetchIndex(lang: string): Promise<PreparedIndex> {
    let response: Response;
    try {
        response = await fetch(baseUrl(`/search-index/${encodeURIComponent(lang)}.json`), {
            headers: { Accept: 'application/json' },
            credentials: 'same-origin',
            cache: import.meta.env.DEV ? 'no-store' : 'default',
        });
    } catch (error) {
        throw new SearchIndexError('network', `搜索索引请求失败：${String(error)}`);
    }

    if (response.status === 404) {
        throw new SearchIndexError('missing', `缺少 ${lang} 的搜索索引`);
    }
    if (!response.ok) {
        throw new SearchIndexError('network', `搜索索引返回 ${response.status}`);
    }

    let data: SearchIndexFile;
    try {
        data = (await response.json()) as SearchIndexFile;
    } catch {
        throw new SearchIndexError('invalid', '搜索索引不是合法的 JSON');
    }

    if (
        !data ||
        (data.v !== 1 && data.v !== 2) ||
        typeof data.lang !== 'string' ||
        !Array.isArray(data.pages) ||
        !Array.isArray(data.blocks)
    ) {
        throw new SearchIndexError('invalid', '搜索索引格式不匹配');
    }

    return prepareIndex(data);
}
