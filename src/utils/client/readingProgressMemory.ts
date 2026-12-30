/**
 * 阅读进度记忆：按文章规范路径在 localStorage 里保存阅读比例（0–1）。
 *
 * 存储结构：{ v, entries: { [path]: { ratio, updatedAt } } }。
 * 路径去掉部署 base、查询串 / hash，并统一去掉 index.html 与补尾斜杠，
 * 保证 canonical 路径、站内地址与刷新后的地址落到同一条目；条目超过上限时按更新时间淘汰最旧的。
 * 本模块顶层不访问 window / document，纯函数可直接在 Node 单测里 import。
 */

export const READING_PROGRESS_STORAGE_KEY = 'momo:reading-progress';
/** 用户点过「不再显示」的文章路径：不再弹出继续阅读提示 */
export const READING_PROGRESS_DISMISSED_KEY = 'momo:reading-progress-dismissed';
export const READING_PROGRESS_VERSION = 1;
/** 最多保留的文章条目数，超出按 updatedAt 淘汰最旧的 */
export const READING_PROGRESS_MAX_ENTRIES = 100;
/** 读到该比例（含）视为读完，直接清除记录 */
export const READING_PROGRESS_COMPLETE_RATIO = 0.95;
/** 小于该比例的轻微滚动不记录，避免误触就出现“继续阅读” */
export const READING_PROGRESS_MIN_RATIO = 0.01;
/** 滚动时写入的节流间隔（毫秒） */
export const READING_PROGRESS_SAVE_THROTTLE = 300;
/** 不再显示列表的上限，超出按最近点选的保留 */
export const READING_PROGRESS_DISMISSED_MAX_ENTRIES = 100;

export interface ReadingProgressEntry {
    ratio: number;
    updatedAt: number;
}

export interface ReadingProgressStore {
    v: number;
    entries: Record<string, ReadingProgressEntry>;
}

export interface ReadingProgressOptions {
    /** 部署 base，例如 `/momo/`；默认 `/` */
    base?: string;
    /** 不传时用 window.localStorage；显式传 null 表示禁用存储 */
    storage?: Storage | null;
    /** 写入时间戳，测试用；默认 Date.now() */
    now?: number;
}

export type ReadingProgressUpdate = 'saved' | 'cleared' | 'ignored';

function emptyStore(): ReadingProgressStore {
    return { v: READING_PROGRESS_VERSION, entries: {} };
}

function normalizeBase(base: string | undefined): string {
    let value = String(base ?? '/').trim();
    if (!value) value = '/';
    value = value.split('?')[0].split('#')[0];
    if (!value.startsWith('/')) value = `/${value}`;
    value = value.replace(/\/{2,}/g, '/');
    if (value !== '/' && !value.endsWith('/')) value += '/';
    return value;
}

/** 把路径 / canonical pathname 规范化成稳定的存储键：去 base、查询串、hash、index.html，目录补尾斜杠 */
export function normalizeProgressPath(pathname: string, base = '/'): string {
    let p = String(pathname ?? '').trim();
    if (!p) p = '/';
    // 也接受完整 URL（canonical 可能是绝对地址）
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(p)) {
        try {
            p = new URL(p, 'http://localhost').pathname;
        } catch {
            /* 解析失败就按普通路径继续处理 */
        }
    }
    p = p.split('#')[0].split('?')[0];
    if (!p.startsWith('/')) p = `/${p}`;
    p = p.replace(/\/{2,}/g, '/');
    p = p.replace(/index\.html$/i, '');

    const normalizedBase = normalizeBase(base);
    if (normalizedBase !== '/') {
        const baseWithoutSlash = normalizedBase.slice(0, -1);
        if (p === baseWithoutSlash) p = '/';
        else if (p.startsWith(normalizedBase)) p = `/${p.slice(normalizedBase.length)}`;
    }

    if (!p.startsWith('/')) p = `/${p}`;
    p = p.replace(/\/{2,}/g, '/');
    if (p === '') p = '/';
    if (p !== '/' && !p.endsWith('/') && !/\.[a-z0-9]+$/i.test(p)) p += '/';
    return p;
}

/** 滚动位置 / 可滚动总高度，夹到 0–1；页面不可滚动时返回 0 */
export function computeReadingRatio(scrollY: number, scrollHeight: number, clientHeight: number): number {
    const maxScroll = Math.max(0, Number(scrollHeight) - Number(clientHeight));
    if (!(maxScroll > 0) || typeof scrollY !== 'number' || !Number.isFinite(scrollY)) return 0;
    return Math.min(1, Math.max(0, scrollY / maxScroll));
}

/** 提示条里显示的整数百分比：1–99，不向上取整到“已读完”的 100% */
export function formatReadingPercent(ratio: number): number {
    if (typeof ratio !== 'number' || !Number.isFinite(ratio) || ratio <= 0) return 0;
    return Math.min(99, Math.max(1, Math.floor(ratio * 100)));
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}

function pruneEntries(entries: Record<string, ReadingProgressEntry>): Record<string, ReadingProgressEntry> {
    const keys = Object.keys(entries);
    if (keys.length <= READING_PROGRESS_MAX_ENTRIES) return { ...entries };
    const keep = new Set(
        [...keys]
            .sort((a, b) => entries[b].updatedAt - entries[a].updatedAt)
            .slice(0, READING_PROGRESS_MAX_ENTRIES),
    );
    const kept: Record<string, ReadingProgressEntry> = {};
    for (const key of keys) {
        if (keep.has(key)) kept[key] = entries[key];
    }
    return kept;
}

/** 解析 localStorage 里的 JSON；损坏、版本不符或字段非法时丢弃对应条目 / 整体回退为空 */
export function parseReadingProgressStore(raw: string | null | undefined): ReadingProgressStore {
    const fallback = emptyStore();
    if (typeof raw !== 'string' || raw === '') return fallback;
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        return fallback;
    }
    if (!isPlainRecord(parsed) || parsed.v !== READING_PROGRESS_VERSION) return fallback;
    const rawEntries = parsed.entries;
    if (!isPlainRecord(rawEntries)) return fallback;

    const entries: Record<string, ReadingProgressEntry> = {};
    for (const [rawKey, rawEntry] of Object.entries(rawEntries)) {
        if (!isPlainRecord(rawEntry)) continue;
        const ratio = rawEntry.ratio;
        if (
            typeof ratio !== 'number' ||
            !Number.isFinite(ratio) ||
            ratio < READING_PROGRESS_MIN_RATIO ||
            ratio >= READING_PROGRESS_COMPLETE_RATIO
        ) {
            continue;
        }
        const updatedAt = rawEntry.updatedAt;
        const timestamp = typeof updatedAt === 'number' && Number.isFinite(updatedAt) && updatedAt >= 0
            ? updatedAt
            : 0;
        const key = normalizeProgressPath(rawKey);
        const previous = entries[key];
        if (!previous || timestamp > previous.updatedAt) entries[key] = { ratio, updatedAt: timestamp };
    }
    return { v: READING_PROGRESS_VERSION, entries: pruneEntries(entries) };
}

export function serializeReadingProgressStore(store: ReadingProgressStore): string {
    return JSON.stringify({
        v: READING_PROGRESS_VERSION,
        entries: pruneEntries(store.entries ?? {}),
    });
}

function defaultStorage(): Storage | null {
    if (typeof window === 'undefined') return null;
    try {
        return window.localStorage;
    } catch {
        return null;
    }
}

function resolveStorage(storage: Storage | null | undefined): Storage | null {
    return storage === undefined ? defaultStorage() : storage;
}

function readStore(storage: Storage): ReadingProgressStore {
    try {
        return parseReadingProgressStore(storage.getItem(READING_PROGRESS_STORAGE_KEY));
    } catch {
        /* 隐私模式 / 被禁用时 getItem 也会抛错 */
        return emptyStore();
    }
}

function writeStore(storage: Storage, store: ReadingProgressStore): boolean {
    try {
        storage.setItem(READING_PROGRESS_STORAGE_KEY, serializeReadingProgressStore(store));
        return true;
    } catch {
        /* 隐私模式 / 配额不足：只保留当前页面的内存状态 */
        return false;
    }
}

function readDismissed(storage: Storage): string[] {
    try {
        const raw = storage.getItem(READING_PROGRESS_DISMISSED_KEY);
        if (!raw) return [];
        const parsed: unknown = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        const seen = new Set<string>();
        const list: string[] = [];
        for (const item of parsed) {
            if (typeof item !== 'string') continue;
            const key = normalizeProgressPath(item);
            if (!key || seen.has(key)) continue;
            seen.add(key);
            list.push(key);
            if (list.length >= READING_PROGRESS_DISMISSED_MAX_ENTRIES) break;
        }
        return list;
    } catch {
        return [];
    }
}

function isDismissedKey(storage: Storage, key: string): boolean {
    return readDismissed(storage).includes(key);
}

/** 这篇文章是否已被用户点过「不再显示」 */
export function isReadingProgressDismissed(pathname: string, options: ReadingProgressOptions = {}): boolean {
    const storage = resolveStorage(options.storage);
    if (!storage) return false;
    return isDismissedKey(storage, normalizeProgressPath(pathname, options.base));
}

/** 不再显示：清除该文章的阅读记录，并把路径加入不再显示列表 */
export function dismissReadingProgress(pathname: string, options: ReadingProgressOptions = {}): boolean {
    const storage = resolveStorage(options.storage);
    if (!storage) return false;
    const key = normalizeProgressPath(pathname, options.base);
    if (!key) return false;
    const store = readStore(storage);
    if (hasOwn(store.entries, key)) {
        delete store.entries[key];
        writeStore(storage, store);
    }
    const list = readDismissed(storage).filter((item) => item !== key);
    list.unshift(key);
    try {
        storage.setItem(
            READING_PROGRESS_DISMISSED_KEY,
            JSON.stringify(list.slice(0, READING_PROGRESS_DISMISSED_MAX_ENTRIES)),
        );
        return true;
    } catch {
        /* 隐私模式 / 配额不足：仅本次页面隐藏，不持久化 */
        return false;
    }
}

function hasOwn(record: object, key: string): boolean {
    return Object.prototype.hasOwnProperty.call(record, key);
}

export function getReadingProgress(pathname: string, options: ReadingProgressOptions = {}): number | null {
    const storage = resolveStorage(options.storage);
    if (!storage) return null;
    const key = normalizeProgressPath(pathname, options.base);
    if (isDismissedKey(storage, key)) return null;
    const store = readStore(storage);
    const entry = store.entries[key];
    return entry ? entry.ratio : null;
}

export function setReadingProgress(
    pathname: string,
    ratio: number,
    options: ReadingProgressOptions = {},
): ReadingProgressUpdate {
    const storage = resolveStorage(options.storage);
    if (!storage) return 'ignored';
    if (typeof ratio !== 'number' || !Number.isFinite(ratio) || ratio <= 0) return 'ignored';
    const key = normalizeProgressPath(pathname, options.base);
    if (!key) return 'ignored';
    if (isDismissedKey(storage, key)) return 'ignored';

    const store = readStore(storage);
    if (ratio >= READING_PROGRESS_COMPLETE_RATIO) {
        // 读完了：清掉记录；条目本来就不存在时也算处理完成
        if (!hasOwn(store.entries, key)) return 'cleared';
        delete store.entries[key];
        return writeStore(storage, store) ? 'cleared' : 'ignored';
    }
    if (ratio < READING_PROGRESS_MIN_RATIO) return 'ignored';

    const now = typeof options.now === 'number' && Number.isFinite(options.now) ? options.now : Date.now();
    store.entries[key] = { ratio, updatedAt: now };
    const next: ReadingProgressStore = { v: READING_PROGRESS_VERSION, entries: pruneEntries(store.entries) };
    return writeStore(storage, next) ? 'saved' : 'ignored';
}

export function clearReadingProgress(pathname: string, options: ReadingProgressOptions = {}): boolean {
    const storage = resolveStorage(options.storage);
    if (!storage) return false;
    const key = normalizeProgressPath(pathname, options.base);
    const store = readStore(storage);
    if (!hasOwn(store.entries, key)) return false;
    delete store.entries[key];
    return writeStore(storage, store);
}
