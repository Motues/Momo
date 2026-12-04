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

interface MemoLabels {
    words: string;
    minutes: string;
    readMore: string;
    collapse: string;
    loading: string;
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

interface RemoteMemo {
    id: string;
    content: string;
    created: number;
}

const DEFAULT_PAGE_SIZE = 50;
const DEFAULT_MAX_PAGES = 10;

const EMPTY_LABELS: MemoLabels = {
    words: '',
    minutes: '',
    readMore: '',
    collapse: '',
    loading: '',
    empty: '',
    error: '',
    errorHint: '',
    retry: '',
    notConfigured: '',
};

// 每次页面初始化递增：换页 / 重新加载后，旧的请求结果直接丢弃
let generation = 0;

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

class HttpError extends Error {
    status: number;

    constructor(status: number) {
        super(`HTTP ${status}`);
        this.status = status;
    }
}

async function requestPage(
    options: MemoOptions,
    pageToken: string,
    withFilter: boolean,
    signal: AbortSignal,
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

function normalizeMemo(raw: unknown): RemoteMemo | null {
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

/**
 * 逐页拉取；带 filter 的请求在旧版服务器上会返回 400，此时退化成不带 filter 再试一次，
 * 并在本地只保留 visibility === "PUBLIC" 的条目（避免把私密碎碎念发到公开页面）。
 */
async function fetchMemos(options: MemoOptions, signal: AbortSignal): Promise<RemoteMemo[]> {
    let withFilter = Boolean(options.filter);
    let clientFilterPublic = false;
    let pageToken = '';
    const seenTokens = new Set<string>();
    const out: RemoteMemo[] = [];

    for (let page = 0; page < options.maxPages; page++) {
        let result: { memos: unknown[]; next: string };
        try {
            result = await requestPage(options, pageToken, withFilter, signal);
        } catch (error) {
            if (withFilter && error instanceof HttpError && error.status === 400) {
                withFilter = false;
                clientFilterPublic = true;
                result = await requestPage(options, pageToken, false, signal);
            } else {
                throw error;
            }
        }

        for (const raw of result.memos) {
            if (clientFilterPublic && (raw as { visibility?: unknown })?.visibility !== 'PUBLIC') {
                continue;
            }
            const memo = normalizeMemo(raw);
            if (memo) out.push(memo);
        }

        if (!result.next || seenTokens.has(result.next)) break;
        seenTokens.add(result.next);
        pageToken = result.next;
    }

    return out.sort((a, b) => b.created - a.created || b.id.localeCompare(a.id));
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

function createCard(memo: RemoteMemo, index: number, options: MemoOptions): HTMLElement | null {
    const date = new Date(memo.created);
    if (Number.isNaN(date.getTime())) return null;

    const anchor = `memo-${memo.id.replace(/[^\w-]+/g, '-')}`;
    const card = node('article', 'memo-card momo-card p-6 mb-6 text-[var(--text-color)]');
    card.id = anchor;
    card.dataset.memoCard = '';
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

// ---------------- 入口 ----------------

function isCurrent(container: HTMLElement, gen: number): boolean {
    return gen === generation && container.isConnected;
}

async function run(container: HTMLElement, gen: number): Promise<void> {
    const options = readOptions(container);
    const labels = options.labels;

    if (!options.apiUrl) {
        setStatus(container, labels.notConfigured);
        return;
    }

    setStatus(container, labels.loading);
    const controller = new AbortController();
    // 实例不可达时别让页面一直停在「加载中」
    const timeout = window.setTimeout(() => controller.abort(), 15_000);
    try {
        const memos = await fetchMemos(options, controller.signal);
        if (!isCurrent(container, gen)) return;
        if (!memos.length) {
            setStatus(container, labels.empty);
            return;
        }

        await loadRenderer();
        if (!isCurrent(container, gen)) return;

        const list = container.querySelector<HTMLElement>('[data-memos-list]');
        if (!list) return;
        list.textContent = '';
        memos.forEach((memo, index) => {
            const card = createCard(memo, index, options);
            if (card) list.append(card);
        });

        const status = statusOf(container);
        if (status) {
            status.hidden = true;
            status.textContent = '';
        }

        setupMemoCards(container);
        // 让图片灯箱重新收集这一批新图片（组件监听这个事件）
        document.dispatchEvent(
            new CustomEvent('momo:content-injected', { detail: { container } }),
        );
    } catch (error) {
        if (!isCurrent(container, gen)) return;
        const status = error instanceof HttpError ? `HTTP ${error.status}` : '';
        setStatus(
            container,
            [labels.error, status].filter(Boolean).join(' · '),
            labels.errorHint,
            () => void run(container, gen),
        );
    } finally {
        window.clearTimeout(timeout);
    }
}

function init(): void {
    const container = document.querySelector<HTMLElement>('[data-memos-runtime]');
    if (!container || container.dataset.memosInit === '1') return;
    container.dataset.memosInit = '1';
    const gen = ++generation;
    void run(container, gen);
}

// 首屏 + 每次换页都跑一遍：swup 换页后是新的空壳容器
registerPageInit(init);
