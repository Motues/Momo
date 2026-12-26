/**
 * 远程碎碎念（memos-api）的浏览器端渲染。
 *
 * 构建期只输出一个空壳容器（见 `src/pages/[...locale]/memos.astro`），由这里请求
 * Memos 的 `GET /api/v1/memos` 并按本地卡片的 DOM 结构追加，样式与折叠逻辑完全复用。
 *
 * 注意：远程正文只能在前端渲染，因此只支持基础 Markdown / GFM（marked + DOMPurify），
 * 博客自己的扩展语法（KaTeX、Typst、Expressive Code、::github、::music、拼音等）不参与。
 * 需要完整语法时把 provider 换回 `local`（构建期渲染）。
 */
import { registerPageInit } from '@utils/client/pageInit';
import { formatFullDate } from '@utils/content/time';

import { setupMemoCards } from './cards';
import {
    HttpError,
    MemosPager,
    compareMemoDesc,
    createPagerState,
} from './pager';
import type { MemoBatchResult, MemoRecord, MemosPagerState } from './pager';

interface MemoLabels {
    words: string;
    minutes: string;
    readMore: string;
    collapse: string;
    loading: string;
    loadingMore: string;
    loadMore: string;
    empty: string;
    error: string;
    errorHint: string;
    retry: string;
    notConfigured: string;
}

interface MemoOptions {
    apiUrl: string;
    token: string;
    filter: string;
    pageSize: number;
    maxPages: number;
    lang: string;
    aos: boolean;
    labels: MemoLabels;
}

const DEFAULT_PAGE_SIZE = 50;
const DEFAULT_MAX_PAGES = 10;
// 单页请求超时：实例不可达时别让页面一直停在「加载中」
const PAGE_TIMEOUT_MS = 15_000;

const EMPTY_LABELS: MemoLabels = {
    words: '',
    minutes: '',
    readMore: '',
    collapse: '',
    loading: '',
    loadingMore: '',
    loadMore: '',
    empty: '',
    error: '',
    errorHint: '',
    retry: '',
    notConfigured: '',
};

// 每次页面初始化递增：换页 / 重新加载后，旧的请求结果直接丢弃
let generation = 0;

// 当前在途请求的控制器：换页 / 重新开始都立即中止
let activeController: AbortController | null = null;
let visitAbortBound = false;

interface PagerCache {
    key: string;
    state: MemosPagerState;
}

// 会话内的分页缓存：回到 /memos/ 时先渲染已加载的页面，不重复请求
let pagerCache: PagerCache | null = null;

// Markdown 渲染器按需加载：只有真的存在 [data-memos-runtime] 时才下载 marked / DOMPurify
let markdownParser: ((content: string) => string) | null = null;
let sanitizer: ((html: string) => string) | null = null;

async function loadRenderer(): Promise<void> {
    if (markdownParser && sanitizer) return;
    const [purify, markdown] = await Promise.all([import('dompurify'), import('@utils/content/markdown')]);
    markdownParser = markdown.parseMarkdown;
    sanitizer = (html) => String(purify.default.sanitize(html, { USE_PROFILES: { html: true } }));
}

function readOptions(container: HTMLElement): MemoOptions {
    const data = container.dataset;
    let labels = EMPTY_LABELS;
    try {
        labels = { ...EMPTY_LABELS, ...(JSON.parse(data.labels || '{}') as Partial<MemoLabels>) };
    } catch {
        /* 文案解析失败时用空串兜底，不影响内容渲染 */
    }
    return {
        apiUrl: (data.apiUrl || '').trim(),
        token: (data.token || '').trim(),
        filter: (data.filter || '').trim(),
        pageSize: clampNumber(data.pageSize, DEFAULT_PAGE_SIZE, 1, 1000),
        maxPages: clampNumber(data.maxPages, DEFAULT_MAX_PAGES, 1, 100),
        lang: data.lang || 'zh-cn',
        aos: data.aos === '1',
        labels,
    };
}

function clampNumber(raw: string | undefined, fallback: number, min: number, max: number): number {
    const value = Number(raw);
    if (!Number.isFinite(value) || value <= 0) return fallback;
    return Math.min(max, Math.max(min, Math.round(value)));
}

// ---------------- 请求 ----------------

function endpointOf(apiUrl: string): string {
    const base = apiUrl.replace(/\/+$/, '');
    // apiUrl 既可以填实例根地址，也可以填带 /api 的地址
    return `${/\/api$/.test(base) ? base : `${base}/api`}/v1/memos`;
}

async function requestPage(
    options: MemoOptions,
    pageToken: string,
    withFilter: boolean,
    signal?: AbortSignal,
): Promise<{ memos: unknown[]; next: string }> {
    const url = new URL(endpointOf(options.apiUrl));
    url.searchParams.set('pageSize', String(options.pageSize));
    if (pageToken) url.searchParams.set('pageToken', pageToken);
    if (withFilter && options.filter) url.searchParams.set('filter', options.filter);

    const headers: Record<string, string> = { Accept: 'application/json' };
    if (options.token) headers.Authorization = `Bearer ${options.token}`;

    const res = await fetch(url.href, { headers, signal, credentials: 'omit', mode: 'cors' });
    if (!res.ok) throw new HttpError(res.status);

    const data = (await res.json()) as unknown;
    if (Array.isArray(data)) return { memos: data, next: '' };
    const record = data as { memos?: unknown; nextPageToken?: unknown };
    return {
        memos: Array.isArray(record.memos) ? record.memos : [],
        next: typeof record.nextPageToken === 'string' ? record.nextPageToken : '',
    };
}

function pagerKeyOf(options: MemoOptions): string {
    return JSON.stringify([
        options.apiUrl,
        options.token,
        options.filter,
        options.pageSize,
        options.maxPages,
    ]);
}

/** 同一个数据源共用一个 pager 缓存；回到 /memos/ 时复用已加载的页面 */
function pagerOf(options: MemoOptions): MemosPager {
    const key = pagerKeyOf(options);
    if (!pagerCache || pagerCache.key !== key) {
        pagerCache = { key, state: createPagerState({ filter: options.filter }) };
    }
    return new MemosPager({
        request: (pageToken, withFilter, signal) =>
            requestPage(options, pageToken, withFilter, signal),
        maxPages: options.maxPages,
        filter: options.filter,
        state: pagerCache.state,
    });
}

// ---------------- DOM ----------------

function node<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className = '',
    text = '',
): HTMLElementTagNameMap[K] {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
}

function wordStats(content: string): { words: number; minutes: number } {
    const body = content.replace(/```[\s\S]*?```/g, '').replace(/`[^`]*`/g, '');
    const cjk = (body.match(/[\u4e00-\u9fff]/g) || []).length;
    const latin = (body.match(/[A-Za-z0-9]+/g) || []).length;
    const words = cjk + latin;
    return { words, minutes: words > 0 ? Math.max(1, Math.ceil(words / 300)) : 0 };
}

function isoDate(date: Date): string {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** 把 Memos 返回的相对图片 / 链接改成实例的绝对地址 */
function absolutize(scope: ParentNode, apiUrl: string): void {
    const base = apiUrl.endsWith('/') ? apiUrl : `${apiUrl}/`;
    const rewrite = (value: string): string => {
        if (!value || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(value)) return value;
        try {
            return new URL(value, base).href;
        } catch {
            return value;
        }
    };

    scope.querySelectorAll<HTMLImageElement>('img[src]').forEach((img) => {
        const src = img.getAttribute('src') || '';
        const fixed = rewrite(src);
        if (fixed !== src) img.setAttribute('src', fixed);
        img.loading = 'lazy';
        img.decoding = 'async';
    });
    scope.querySelectorAll<HTMLAnchorElement>('a[href]').forEach((link) => {
        const href = link.getAttribute('href') || '';
        const fixed = rewrite(href);
        if (fixed !== href) link.setAttribute('href', fixed);
    });
}

function renderBody(content: string): string {
    // 渲染器按需加载（见 loadRenderer）：本地 provider 访问 /memos/ 时不会下载 marked / DOMPurify
    if (!markdownParser || !sanitizer) return '';
    // parseMarkdown 与评论预览共用：marked 会转义原始 HTML，DOMPurify 再兜一层
    return sanitizer(markdownParser(content));
}

function createCard(memo: MemoRecord, index: number, options: MemoOptions): HTMLElement | null {
    const date = new Date(memo.created);
    if (Number.isNaN(date.getTime())) return null;

    const anchor = `memo-${memo.id.replace(/[^\w-]+/g, '-')}`;
    const card = node('article', 'memo-card momo-card p-6 mb-6 text-[var(--text-color)]');
    card.id = anchor;
    card.dataset.memoCard = '';
    card.dataset.memoId = memo.id;
    card.dataset.memoCreated = String(memo.created);
    card.dataset.moreLabel = options.labels.readMore;
    card.dataset.lessLabel = options.labels.collapse;
    if (options.aos) {
        card.dataset.reveal = 'pop';
        card.dataset.revealDelay = String(Math.min(index, 5) * 50);
    }

    const header = node('header', 'flex flex-wrap items-center justify-between gap-x-4 gap-y-1 mb-4');
    const time = node('time', 'font-bold text-lg', formatFullDate(date, options.lang));
    time.dateTime = isoDate(date);
    header.append(time);

    const stats = wordStats(memo.content);
    if (stats.words > 0) {
        header.append(
            node(
                'span',
                'text-sm text-[var(--text-color-70)]',
                `${stats.words} ${options.labels.words} · ${stats.minutes} ${options.labels.minutes}`,
            ),
        );
    }
    card.append(header);

    const body = node('div', 'memo-card-body');
    body.dataset.memoBody = '';
    const content = node('div', 'markdown-content memo-card-content');
    content.dataset.noReveal = '';
    content.innerHTML = renderBody(memo.content);
    absolutize(content, options.apiUrl);
    body.append(content, node('div', 'memo-card-fade'));
    card.append(body);

    const toggleWrap = node('div', 'memo-card-toggle-wrap');
    const toggle = node('button', 'momo-btn momo-btn--ghost momo-btn--sm', options.labels.readMore);
    toggle.type = 'button';
    toggle.dataset.memoToggle = '';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-controls', `${anchor}-body`);
    body.id = `${anchor}-body`;
    toggleWrap.append(toggle);
    card.append(toggleWrap);

    return card;
}

// ---------------- 状态 ----------------

function statusOf(container: HTMLElement): HTMLElement | null {
    return container.querySelector<HTMLElement>('[data-memos-status]');
}

function setStatus(container: HTMLElement, text: string, hint = '', retry?: () => void): void {
    const status = statusOf(container);
    if (!status) return;
    status.hidden = false;
    status.textContent = '';

    status.append(document.createTextNode(text));
    if (hint) {
        const line = node('span', '', hint);
        line.style.display = 'block';
        line.style.marginTop = '6px';
        line.style.fontSize = '12px';
        line.style.opacity = '0.75';
        status.append(line);
    }
    if (retry) {
        const button = node('button', 'momo-btn momo-btn--ghost momo-btn--sm', '');
        button.type = 'button';
        button.textContent = readOptions(container).labels.retry;
        button.style.marginTop = '14px';
        button.addEventListener('click', retry);
        status.append(button);
    }
}

function clearStatus(container: HTMLElement): void {
    const status = statusOf(container);
    if (!status) return;
    status.hidden = true;
    status.textContent = '';
}

function moreButtonOf(container: HTMLElement): HTMLButtonElement | null {
    return container.querySelector<HTMLButtonElement>('[data-memos-more]');
}

function hideMoreButton(container: HTMLElement): void {
    const button = moreButtonOf(container);
    if (!button) return;
    button.hidden = true;
    button.disabled = false;
}

function updateMoreButton(
    container: HTMLElement,
    labels: MemoLabels,
    pager: MemosPager,
    loading: boolean,
): void {
    const button = moreButtonOf(container);
    if (!button) return;
    if (!pager.started || !pager.canLoadMore) {
        button.hidden = true;
        button.disabled = false;
        return;
    }
    button.hidden = false;
    button.disabled = loading;
    button.textContent = loading ? labels.loadingMore : labels.loadMore;
}

/** 一批成功渲染后的状态：没有卡片且没有更多页时显示空状态，否则收起状态文本 */
function syncIdleUi(container: HTMLElement, labels: MemoLabels, pager: MemosPager): void {
    if (pager.items.length === 0) {
        if (!pager.canLoadMore) setStatus(container, labels.empty);
        else clearStatus(container);
    } else {
        clearStatus(container);
    }
    updateMoreButton(container, labels, pager, false);
}

function errorStatus(error: unknown): string {
    return error instanceof HttpError ? `HTTP ${error.status}` : '';
}

/** 新卡片按时间倒序插入到正确位置（防分页乱序） */
function insertCard(list: HTMLElement, card: HTMLElement, memo: MemoRecord): void {
    const cards = list.querySelectorAll<HTMLElement>('[data-memo-card]');
    for (const existing of cards) {
        const created = Number(existing.dataset.memoCreated || 0);
        const id = existing.dataset.memoId || '';
        const before =
            memo.created > created || (memo.created === created && memo.id.localeCompare(id) > 0);
        if (before) {
            list.insertBefore(card, existing);
            return;
        }
    }
    list.append(card);
}

/** 把缓存里尚未渲染的页面补进列表，返回新增卡片数 */
function renderCached(container: HTMLElement, options: MemoOptions, pager: MemosPager): number {
    const list = container.querySelector<HTMLElement>('[data-memos-list]');
    if (!list) return 0;

    const existing = new Set<string>();
    list.querySelectorAll<HTMLElement>('[data-memo-card]').forEach((card) => {
        if (card.dataset.memoId) existing.add(card.dataset.memoId);
    });

    const missing: MemoRecord[] = [];
    for (const page of pager.cachedPages()) {
        for (const memo of page) {
            if (existing.has(memo.id)) continue;
            existing.add(memo.id);
            missing.push(memo);
        }
    }
    missing.sort(compareMemoDesc);

    let rendered = 0;
    for (const memo of missing) {
        const index = list.querySelectorAll('[data-memo-card]').length;
        const card = createCard(memo, index, options);
        if (!card) continue;
        insertCard(list, card, memo);
        rendered++;
    }
    return rendered;
}

function dispatchContentInjected(container: HTMLElement): void {
    // 让图片灯箱重新收集这一批新图片（组件监听这个事件）
    document.dispatchEvent(new CustomEvent('momo:content-injected', { detail: { container } }));
}

/** 每次只发起一页请求，并给它单独的 AbortController 与 15s 超时 */
async function loadPage(pager: MemosPager): Promise<MemoBatchResult> {
    const controller = new AbortController();
    activeController = controller;
    const timeout = window.setTimeout(() => controller.abort(), PAGE_TIMEOUT_MS);
    try {
        return await pager.loadNext(controller.signal);
    } finally {
        window.clearTimeout(timeout);
        if (activeController === controller) activeController = null;
    }
}

// ---------------- 入口 ----------------

function isCurrent(container: HTMLElement, gen: number): boolean {
    return gen === generation && container.isConnected;
}

function abortActive(): void {
    activeController?.abort();
    activeController = null;
}

function bindVisitAbort(): void {
    if (visitAbortBound || typeof document === 'undefined') return;
    visitAbortBound = true;
    document.addEventListener('swup:visit:start', () => {
        // 换页时中止在途请求，并让旧结果无法通过 isCurrent 校验
        generation++;
        abortActive();
    });
}

/** 开始一轮新的加载：旧请求全部作废 */
function start(container: HTMLElement): void {
    const gen = ++generation;
    abortActive();
    void run(container, gen);
}

async function run(container: HTMLElement, gen: number): Promise<void> {
    const options = readOptions(container);
    const labels = options.labels;

    if (!options.apiUrl) {
        setStatus(container, labels.notConfigured);
        hideMoreButton(container);
        return;
    }

    const pager = pagerOf(options);
    let loadingMore = false;

    const moreButton = moreButtonOf(container);
    if (moreButton) {
        moreButton.onclick = () => {
            void loadMore();
        };
    }

    /** 加载更多失败后的重试：先补渲染已缓存但没渲染出来的页面，再继续下一页 */
    async function retryLoadMore(): Promise<void> {
        if (loadingMore || !isCurrent(container, gen)) return;
        loadingMore = true;
        try {
            await loadRenderer();
            if (!isCurrent(container, gen)) return;
            renderCached(container, options, pager);
            syncIdleUi(container, labels, pager);
            setupMemoCards(container);
            dispatchContentInjected(container);
        } catch (error) {
            if (!isCurrent(container, gen)) return;
            setStatus(
                container,
                [labels.error, errorStatus(error)].filter(Boolean).join(' · '),
                labels.errorHint,
                () => void retryLoadMore(),
            );
            updateMoreButton(container, labels, pager, false);
            return;
        } finally {
            loadingMore = false;
        }
        if (pager.canLoadMore) await loadMore();
    }

    /** 一次只请求下一页；失败时保留已有卡片，可重试或继续 */
    async function loadMore(): Promise<void> {
        if (loadingMore || !pager.canLoadMore || !isCurrent(container, gen)) return;
        loadingMore = true;
        updateMoreButton(container, labels, pager, true);
        setStatus(container, labels.loadingMore);
        try {
            await loadPage(pager);
            if (!isCurrent(container, gen)) return;
            await loadRenderer();
            if (!isCurrent(container, gen)) return;
            renderCached(container, options, pager);
            syncIdleUi(container, labels, pager);
            setupMemoCards(container);
            dispatchContentInjected(container);
        } catch (error) {
            if (!isCurrent(container, gen)) return;
            setStatus(
                container,
                [labels.error, errorStatus(error)].filter(Boolean).join(' · '),
                labels.errorHint,
                () => void retryLoadMore(),
            );
            updateMoreButton(container, labels, pager, false);
        } finally {
            loadingMore = false;
        }
    }

    if (pager.cachedPages().length > 0) {
        // 回到 /memos/：先用会话内已缓存的页面渲染，不重复请求
        setStatus(container, labels.loading);
        try {
            await loadRenderer();
            if (!isCurrent(container, gen)) return;
            renderCached(container, options, pager);
            syncIdleUi(container, labels, pager);
            setupMemoCards(container);
            dispatchContentInjected(container);
        } catch (error) {
            if (!isCurrent(container, gen)) return;
            setStatus(
                container,
                [labels.error, errorStatus(error)].filter(Boolean).join(' · '),
                labels.errorHint,
                () => start(container),
            );
            hideMoreButton(container);
        }
        return;
    }

    if (!pager.canLoadMore) {
        syncIdleUi(container, labels, pager);
        return;
    }

    // 首次只取第一页；后续页面由「加载更多」按需请求
    setStatus(container, labels.loading);
    hideMoreButton(container);
    try {
        await loadPage(pager);
        if (!isCurrent(container, gen)) return;
        await loadRenderer();
        if (!isCurrent(container, gen)) return;
        renderCached(container, options, pager);
        syncIdleUi(container, labels, pager);
        setupMemoCards(container);
        dispatchContentInjected(container);
    } catch (error) {
        if (!isCurrent(container, gen)) return;
        setStatus(
            container,
            [labels.error, errorStatus(error)].filter(Boolean).join(' · '),
            labels.errorHint,
            () => start(container),
        );
        hideMoreButton(container);
    }
}

function init(): void {
    const container = document.querySelector<HTMLElement>('[data-memos-runtime]');
    if (!container || container.dataset.memosInit === '1') return;
    container.dataset.memosInit = '1';
    start(container);
}

bindVisitAbort();
// 首屏 + 每次换页都跑一遍：swup 换页后是新的空壳容器
registerPageInit(init);
