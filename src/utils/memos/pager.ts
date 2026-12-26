/**
 * 远程碎碎念的分页核心逻辑（纯函数 / 纯状态，不依赖 DOM 与站点别名）。
 *
 * 运行时会把它包在模块级缓存里：页面切换后重新进入 /memos/ 时先渲染已缓存的页面，
 * 再由「加载更多」按需请求下一页；这里只负责 token 去重、maxPages、过滤回退、
 * 归一化 / 去重 / 排序这些可以脱离浏览器测试的部分。
 */

export interface MemoRecord {
    id: string;
    content: string;
    created: number;
}

export interface MemoPagePayload {
    memos: unknown[];
    next: string;
}

export type MemoPageRequest = (
    pageToken: string,
    withFilter: boolean,
    signal?: AbortSignal,
) => Promise<MemoPagePayload>;

export interface MemosPagerState {
    /** 已成功加载的每一页（每页内部已去重、按时间倒序，不含其他页里出现过的 id） */
    pages: MemoRecord[][];
    /** 所有已加载页面的并集（去重、按时间倒序） */
    items: MemoRecord[];
    seenIds: string[];
    pageTokens: string[];
    seenTokens: string[];
    nextToken: string;
    started: boolean;
    done: boolean;
    /** 当前请求是否带 filter（旧服务器返回 400 后变为 false） */
    withFilter: boolean;
    /** 退化为不带 filter 拉取后，需要在浏览器里只保留 PUBLIC 条目 */
    clientFilterPublic: boolean;
}

export interface MemosPagerOptions {
    request: MemoPageRequest;
    maxPages: number;
    /** 配置的 filter 文案；非空时第一页会带上 filter 请求 */
    filter?: string;
    /** 复用已有缓存状态（页面切换后回到 /memos/ 时传入） */
    state?: MemosPagerState;
}

export interface MemoBatchResult {
    /** 本次请求新加入的条目 */
    added: MemoRecord[];
    /** 累计条目（去重、按时间倒序） */
    items: MemoRecord[];
    done: boolean;
    pages: number;
}

export class HttpError extends Error {
    status: number;

    constructor(status: number) {
        super(`HTTP ${status}`);
        this.name = 'HttpError';
        this.status = status;
    }
}

export function createPagerState(options: { filter?: string } = {}): MemosPagerState {
    return {
        pages: [],
        items: [],
        seenIds: [],
        pageTokens: [],
        seenTokens: [],
        nextToken: '',
        started: false,
        done: false,
        withFilter: Boolean(options.filter),
        clientFilterPublic: false,
    };
}

/** 按 created 倒序；时间相同按 id 倒序，与旧实现的排序保持一致 */
export function compareMemoDesc(a: MemoRecord, b: MemoRecord): number {
    return b.created - a.created || b.id.localeCompare(a.id);
}

function createdOf(raw: Record<string, unknown>): number {
    const time = raw.createTime ?? raw.create_time ?? raw.createdAt ?? raw.created_at;
    if (typeof time === 'string' && time) {
        const ms = Date.parse(time);
        if (!Number.isNaN(ms)) return ms;
    }
    const seconds = Number(raw.createdTs ?? raw.created_ts);
    if (Number.isFinite(seconds) && seconds > 0) return seconds > 1e12 ? seconds : seconds * 1000;
    return 0;
}

export function normalizeMemo(raw: unknown): MemoRecord | null {
    if (!raw || typeof raw !== 'object') return null;
    const memo = raw as Record<string, unknown>;
    if (memo.state === 'ARCHIVED') return null;
    const content = typeof memo.content === 'string' ? memo.content.trim() : '';
    if (!content) return null;
    const name = typeof memo.name === 'string' ? memo.name : String(memo.id ?? '');
    const id = name.split('/').pop() || String(createdOf(memo));
    const created = createdOf(memo);
    if (!created) return null;
    return { id, content, created };
}

function isPublicMemo(raw: unknown): boolean {
    return (
        Boolean(raw) &&
        typeof raw === 'object' &&
        (raw as { visibility?: unknown }).visibility === 'PUBLIC'
    );
}

/** 归一化一页原始数据：按可见性过滤（仅在回退模式）、按 id 去重、按时间倒序 */
export function normalizeMemoBatch(
    rawMemos: unknown[],
    options: { clientFilterPublic?: boolean; seenIds?: Iterable<string> } = {},
): MemoRecord[] {
    const seen = new Set<string>(options.seenIds ?? []);
    const batch: MemoRecord[] = [];
    for (const raw of rawMemos) {
        if (options.clientFilterPublic && !isPublicMemo(raw)) continue;
        const memo = normalizeMemo(raw);
        if (!memo || seen.has(memo.id)) continue;
        seen.add(memo.id);
        batch.push(memo);
    }
    return batch.sort(compareMemoDesc);
}

function abortError(): Error {
    const error = new Error('The operation was aborted');
    error.name = 'AbortError';
    return error;
}

function throwIfAborted(signal?: AbortSignal): void {
    if (signal?.aborted) throw abortError();
}

/**
 * 一次只加载一页的 pager。
 * 带 filter 的请求在旧版服务器上会返回 400，此时退化成不带 filter 再试同一页，
 * 并在本地只保留 visibility === "PUBLIC" 的条目（避免把私密碎碎念发到公开页面）。
 */
export class MemosPager {
    request: MemoPageRequest;
    maxPages: number;
    state: MemosPagerState;
    loading = false;

    constructor(options: MemosPagerOptions) {
        this.request = options.request;
        this.maxPages = Math.max(1, Math.floor(options.maxPages) || 1);
        this.state = options.state ?? createPagerState({ filter: options.filter });
    }

    /** 已成功加载、可以直接渲染的页面 */
    cachedPages(): MemoRecord[][] {
        return this.state.pages.slice();
    }

    get items(): MemoRecord[] {
        return this.state.items;
    }

    get started(): boolean {
        return this.state.started;
    }

    get done(): boolean {
        return this.state.done;
    }

    get clientFilterPublic(): boolean {
        return this.state.clientFilterPublic;
    }

    get canLoadMore(): boolean {
        if (this.state.done) return false;
        return this.state.pages.length < this.maxPages;
    }

    /**
     * 加载下一页；已经缓存完 / 到达 maxPages / token 重复时不再发请求。
     * 请求失败（含 abort）不会推进 token 或页数，可以直接重试同一页。
     */
    async loadNext(signal?: AbortSignal): Promise<MemoBatchResult> {
        const state = this.state;
        if (!this.canLoadMore) {
            return { added: [], items: state.items, done: true, pages: state.pages.length };
        }
        if (this.loading) {
            throw new Error('Memos pager is already loading');
        }
        this.loading = true;
        try {
            throwIfAborted(signal);
            const token = state.started ? state.nextToken : '';
            if (state.started && !token) {
                state.done = true;
                return { added: [], items: state.items, done: true, pages: state.pages.length };
            }

            let payload: MemoPagePayload;
            try {
                payload = await this.request(token, state.withFilter, signal);
            } catch (error) {
                throwIfAborted(signal);
                if (!(state.withFilter && error instanceof HttpError && error.status === 400)) {
                    throw error;
                }
                state.withFilter = false;
                state.clientFilterPublic = true;
                payload = await this.request(token, false, signal);
            }
            throwIfAborted(signal);

            const batch = normalizeMemoBatch(payload.memos, {
                clientFilterPublic: state.clientFilterPublic,
                seenIds: state.seenIds,
            });
            for (const memo of batch) state.seenIds.push(memo.id);
            state.pages.push(batch);
            state.pageTokens.push(token);
            state.items = [...state.items, ...batch].sort(compareMemoDesc);
            state.started = true;

            const next = payload.next;
            const reachedMax = state.pages.length >= this.maxPages;
            if (!next || reachedMax || state.seenTokens.includes(next)) {
                state.done = true;
                state.nextToken = '';
            } else {
                state.seenTokens.push(next);
                state.nextToken = next;
            }
            return {
                added: batch,
                items: state.items,
                done: state.done,
                pages: state.pages.length,
            };
        } finally {
            this.loading = false;
        }
    }
}
