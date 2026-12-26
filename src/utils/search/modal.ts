/**
 * 站内搜索弹窗的全部逻辑（渲染 / 键盘 / 索引 / 结果）。
 */
import { registerPageInit } from '@utils/client/pageInit';
import { currentLangFromUrl } from '@utils/site/locale';
import { lockPageScroll, unlockPageScroll } from '@utils/client/scrollLock';
import { trapTabKey } from '@utils/client/dialogFocus';
import { loadSearchIndex, SearchIndexError } from '@utils/search/load';
import { recommendPages, search } from '@utils/search/rank';
import type { PreparedIndex, PreparedPage } from '@utils/search/rank';
import type { SearchHit, SnippetPart } from '@/types/search';

interface SearchTranslations {
  placeholder: string;
  noresult: string;
  error: string;
  label: string;
  hint: string;
  searching: string;
  tip: string;
  devHint: string;
  page: string;
  suggestions: string;
  results: string;
}

const FALLBACK_TRANSLATIONS: SearchTranslations = {
  placeholder: 'Search',
  noresult: 'No results found.',
  error: 'Search failed. Please try again later.',
  label: 'Site search',
  hint: 'Type keywords to search this site',
  searching: 'Searching…',
  tip: '↑↓ select · Enter open · Esc close',
  devHint: 'Search index is not built yet: run pnpm build, then pnpm preview',
  page: 'Article',
  suggestions: 'Try these posts',
  results: '{count} results',
};

let translations: SearchTranslations = FALLBACK_TRANSLATIONS;
// 当前文案 / 查询对应的语言；换语言后清掉旧输入与旧结果
let activeLocale = '';

// 索引按语言缓存；preparedLang 记录当前缓存的语言
let prepared: PreparedIndex | null = null;
let preparedLang = '';
let hits: SearchHit[] = [];
let activeIndex = -1;
// 查询序号：每次输入 / 清空都 +1，异步结果回来时序号不符就丢弃
let searchSeq = 0;
let debounceTimer: ReturnType<typeof setTimeout> | undefined;
// 输入法拼写中（input 里是拼音）不触发搜索，等 compositionend
let composing = false;
let returnFocus: HTMLElement | null = null;
// 已处理过的 ?q= 深链接，避免每次 page-load 重复打开弹窗
let handledDeepLink = '';
// 搜索结果播报：先清空再写入，保证同样文案连续出现时也能被读屏读到
let announceTimer: ReturnType<typeof setTimeout> | undefined;

function el<T extends Element>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

function isOpen(): boolean {
  const modal = el<HTMLElement>('search-modal');
  return Boolean(modal && !modal.classList.contains('opacity-0'));
}

function statusNode(): HTMLElement | null {
  return el<HTMLElement>('search-status');
}

function clearAnnouncement() {
  clearTimeout(announceTimer);
  const status = statusNode();
  if (status) status.textContent = '';
}

function announce(text: string) {
  const status = statusNode();
  if (!status) return;
  clearTimeout(announceTimer);
  status.textContent = '';
  announceTimer = setTimeout(() => {
    if (status.isConnected) status.textContent = text;
  }, 30);
}

/** 开关弹窗时同步 inert：关闭态键盘与读屏都进不去 */
function setModalInert(inert: boolean) {
  const modal = el<HTMLElement>('search-modal');
  if (!modal) return;
  if (inert) modal.setAttribute('inert', '');
  else modal.removeAttribute('inert');
}

function readTranslations(): SearchTranslations | null {
  const modal = el<HTMLElement>('search-modal');
  if (!modal) return null;

  let byLocale: Record<string, SearchTranslations> | null = null;
  try {
    byLocale = JSON.parse(modal.getAttribute('data-i18n-search') || '{}');
  } catch {
    return null;
  }
  if (!byLocale) return null;

  return byLocale[currentLangFromUrl()] || Object.values(byLocale)[0] || null;
}

/** 按当前地址重挑文案；语言变了就作废已加载的索引 */
function syncSearchLocale() {
  const next = readTranslations();
  if (!next) return;
  translations = next;

  const lang = currentLangFromUrl();
  const localeChanged = activeLocale !== '' && activeLocale !== lang;
  activeLocale = lang;

  if (localeChanged) {
    prepared = null;
    preparedLang = '';
    hits = [];
    activeIndex = -1;
    const input = el<HTMLInputElement>('search-input');
    if (input) input.value = '';
    // 先恢复空闲态，否则下次打开会闪出旧语言结果
    showIdle();
  }

  const modal = el<HTMLElement>('search-modal');
  modal?.setAttribute('aria-label', translations.label);
  el<HTMLElement>('search-results-list')?.setAttribute('aria-label', translations.label);

  const input = el<HTMLInputElement>('search-input');
  if (input) {
    input.placeholder = `${translations.placeholder}...`;
    input.setAttribute('aria-label', translations.label);
  }

  const tip = document.querySelector('[data-search-tip]');
  if (tip) tip.textContent = translations.tip;

  const current = input?.value.trim() ?? '';
  if (!current) showIdle();
}

function setPageScrollLocked(locked: boolean) {
  const modal = el<HTMLElement>('search-modal');
  if (!modal) return;

  // 滚动锁是计数式的，弹窗不会重建：「是否已上锁」必须记在 DOM 上，否则闭包归零会打穿并存的抽屉 / 灯箱锁
  const state = locked ? '1' : '0';
  if (modal.dataset.scrollLocked === state) return;
  modal.dataset.scrollLocked = state;
  if (locked) lockPageScroll();
  else unlockPageScroll();
}

export function openSearchModal() {
  const modal = el<HTMLElement>('search-modal');
  if (!modal) return;

  const lang = currentLangFromUrl();
  const devInput = el<HTMLInputElement>('search-input');
  if (import.meta.env.DEV) {
    // dev 下重新打开时丢弃旧索引与结果，让内容修改后的索引立即生效
    prepared = null;
    preparedLang = '';
    hits = [];
    activeIndex = -1;
    if (!devInput?.value.trim()) showIdle();
  }
  if (preparedLang && preparedLang !== lang) {
    prepared = null;
    preparedLang = '';
    hits = [];
    activeIndex = -1;
    const input = el<HTMLInputElement>('search-input');
    if (input) input.value = '';
    showIdle();
  }

  const modalEl = modal as HTMLElement & { __closeTimer?: ReturnType<typeof setTimeout> };
  clearTimeout(modalEl.__closeTimer);

  if (document.activeElement instanceof HTMLElement && !modal.contains(document.activeElement)) {
    returnFocus = document.activeElement;
  }

  setModalInert(false);
  modal.classList.remove('opacity-0', 'pointer-events-none');
  modal.offsetHeight;
  requestAnimationFrame(() => {
    modal.firstElementChild?.classList.remove('opacity-0');
    modal.firstElementChild?.classList.add('show');
    const content = modal.querySelector('.search-modal-content');
    content?.classList.remove('scale-90', 'opacity-0');
    content?.classList.add('scale-100');
  });

  const input = el<HTMLInputElement>('search-input');
  input?.setAttribute('aria-expanded', 'true');
  setTimeout(() => input?.focus(), 240);
  setPageScrollLocked(true);

  if (import.meta.env.DEV) {
    const current = input?.value.trim();
    if (current) void runSearch(current);
    else void ensureIndex(false);
  } else {
    void ensureIndex(false);
  }
}

function closeModal() {
  const modal = el<HTMLElement>('search-modal');
  if (!modal) return;

  clearAnnouncement();
  el<HTMLInputElement>('search-input')?.setAttribute('aria-expanded', 'false');

  const backdrop = modal.firstElementChild;
  const content = modal.querySelector('.search-modal-content');
  requestAnimationFrame(() => {
    backdrop?.classList.add('opacity-0');
    backdrop?.classList.remove('show');
    content?.classList.add('scale-90', 'opacity-0');
    content?.classList.remove('scale-100');
  });

  const modalEl = modal as HTMLElement & { __closeTimer?: ReturnType<typeof setTimeout> };
  clearTimeout(modalEl.__closeTimer);
  modalEl.__closeTimer = setTimeout(() => {
    modal.classList.add('opacity-0', 'pointer-events-none');
    // inert 要等淡出结束再加，否则关闭动画期间焦点会先掉回 body
    setModalInert(true);
    // 等淡出结束再解锁，否则淡出期间滚轮还能滚到后面的页面
    setPageScrollLocked(false);
    if (returnFocus && document.contains(returnFocus)) {
      returnFocus.focus();
    }
    returnFocus = null;
  }, 240);
}

function setMessage(text: string, hint = false) {
  const list = el<HTMLElement>('search-results-list');
  if (!list) return;

  const box = document.createElement('div');
  box.className = 'p-8 text-center text-[var(--text-color-70)]';
  if (hint) box.setAttribute('data-search-hint', '');
  const paragraph = document.createElement('p');
  paragraph.textContent = text;
  box.append(paragraph);
  list.replaceChildren(box);
}

/** 空闲态：一句提示（不再展示搜索历史） */
function showIdle() {
  searchSeq++;
  clearTimeout(debounceTimer);
  clearAnnouncement();
  hits = [];
  activeIndex = -1;
  el<HTMLInputElement>('search-input')?.removeAttribute('aria-activedescendant');

  setMessage(translations.hint, true);
}

function showIndexError(error: unknown) {
  searchSeq++;
  hits = [];
  activeIndex = -1;
  const message =
    error instanceof SearchIndexError && error.kind === 'missing'
      ? translations.devHint
      : translations.error;
  setMessage(message);
  announce(message);
  el<HTMLInputElement>('search-input')?.removeAttribute('aria-activedescendant');
}

async function ensureIndex(showSearching: boolean): Promise<PreparedIndex | null> {
  const lang = currentLangFromUrl();
  if (prepared && preparedLang === lang) return prepared;

  if (showSearching) {
    setMessage(translations.searching);
    announce(translations.searching);
  }

  try {
    const index = await loadSearchIndex(lang);
    if (currentLangFromUrl() !== lang) return null;
    prepared = index;
    preparedLang = lang;
    return index;
  } catch (error) {
    showIndexError(error);
    return null;
  }
}

async function runSearch(query: string) {
  const seq = ++searchSeq;
  const lang = currentLangFromUrl();

  if (!prepared || preparedLang !== lang) {
    setMessage(translations.searching);
    announce(translations.searching);
    const index = await ensureIndex(false);
    if (!index || seq !== searchSeq) return;
  }

  const current = el<HTMLInputElement>('search-input')?.value.trim() || '';
  if (current !== query || currentLangFromUrl() !== lang || !prepared) return;

  hits = search(prepared, query);
  activeIndex = hits.length > 0 ? 0 : -1;
  renderResults(query);
}

/** 结果渲染：按文章聚合，组头是文章标题（链接到文章顶部），下面是各段落的命中行 */
interface HitGroup {
  page: number;
  title: string;
  url: string;
  hits: SearchHit[];
  /** 组头标题的高亮切片（拼音命中时由命中的行带上来） */
  titleParts?: SnippetPart[];
}

function groupHits(): HitGroup[] {
  const groups: HitGroup[] = [];
  const byPage = new Map<number, HitGroup>();
  for (const hit of hits) {
    let group = byPage.get(hit.page);
    if (!group) {
      group = { page: hit.page, title: hit.title, url: hit.pageUrl, hits: [], titleParts: hit.titleParts };
      byPage.set(hit.page, group);
      groups.push(group);
    }
    if (!group.titleParts?.length && hit.titleParts?.length) group.titleParts = hit.titleParts;
    group.hits.push(hit);
  }
  return groups;
}

/** 把带高亮切片的文本写进节点；没有切片时退回纯文本 */
function setPartsText(container: HTMLElement, text: string, parts?: SnippetPart[]) {
  if (!parts || parts.length === 0) {
    container.textContent = text;
    return;
  }
  for (const part of parts) {
    if (part.hit) {
      const mark = document.createElement('mark');
      mark.textContent = part.text;
      container.append(mark);
    } else {
      container.append(document.createTextNode(part.text));
    }
  }
}

function snippetNode(hit: SearchHit): HTMLElement | null {
  if (hit.parts.length === 0) return null;
  const snippet = document.createElement('p');
  snippet.className = 'search-hit-snippet';
  setPartsText(snippet, '', hit.parts);
  return snippet;
}

/** 一条可聚焦的结果行（role=option，参与 ↑↓ 选择） */
function hitLink(hit: SearchHit, index: number, variant: 'head' | 'child'): HTMLAnchorElement {
  const link = document.createElement('a');
  link.className = variant === 'head' ? 'search-hit search-hit--head' : 'search-hit search-hit--child';
  link.href = hit.url;
  link.id = `search-hit-${index}`;
  link.dataset.searchHit = '1';
  link.setAttribute('role', 'option');
  link.setAttribute('aria-selected', 'false');

  if (variant === 'head') {
    const head = document.createElement('div');
    head.className = 'search-hit-head';
    const title = document.createElement('span');
    title.className = 'search-hit-title';
    setPartsText(title, hit.title, hit.titleParts);
    head.append(title);
    if (!hit.anchor) {
      const trail = document.createElement('span');
      trail.className = 'search-hit-trail';
      trail.textContent = translations.page;
      head.append(trail);
    }
    link.append(head);
  } else {
    const head = document.createElement('div');
    head.className = 'search-hit-head';
    const trail = document.createElement('span');
    trail.className = 'search-hit-trail search-hit-trail--path';
    setPartsText(trail, hit.trail || translations.page, hit.trailParts);
    head.append(trail);
    link.append(head);
  }

  const snippet = snippetNode(hit);
  if (snippet) link.append(snippet);
  return link;
}

/** 分组头：文章标题 + 命中条数（只统计命中段落数） */
function groupHead(group: HitGroup, index: number): HTMLAnchorElement {
  const link = document.createElement('a');
  link.className = 'search-hit search-hit--head search-hit--group';
  link.href = group.url;
  link.id = `search-hit-${index}`;
  link.dataset.searchHit = '1';
  link.setAttribute('role', 'option');
  link.setAttribute('aria-selected', 'false');

  const head = document.createElement('div');
  head.className = 'search-hit-head';
  const title = document.createElement('span');
  title.className = 'search-hit-title';
  setPartsText(title, group.title, group.titleParts);
  head.append(title);
  const count = document.createElement('span');
  count.className = 'search-group-count';
  count.textContent = String(group.hits.length);
  head.append(count);
  link.append(head);
  return link;
}

function renderResults(query: string) {
  const list = el<HTMLElement>('search-results-list');
  if (!list) return;

  if (hits.length === 0) {
    renderEmpty(query);
    return;
  }

  const fragment = document.createDocumentFragment();
  let index = 0;

  for (const group of groupHits()) {
    // 只有页面级命中（正文无命中）时一行就够
    if (group.hits.length === 1 && !group.hits[0].anchor) {
      fragment.append(hitLink(group.hits[0], index++, 'head'));
      continue;
    }
    fragment.append(groupHead(group, index++));
    for (const hit of group.hits) {
      fragment.append(hitLink(hit, index++, 'child'));
    }
  }

  list.replaceChildren(fragment);
  setActive(0);
  announce(translations.results.replace('{count}', String(hits.length)));
}

/** 没有结果：按语义相似度推荐相关文章，完全无关时回退到最近发布 */
function renderEmpty(query: string) {
  const list = el<HTMLElement>('search-results-list');
  if (!list) return;

  const wrap = document.createElement('div');
  wrap.className = 'search-empty';

  const message = document.createElement('p');
  message.className = 'search-empty-title';
  message.textContent = translations.noresult;
  wrap.append(message);

  const suggestions: PreparedPage[] = prepared ? recommendPages(prepared, query, 4) : [];
  if (suggestions.length > 0) {
    const title = document.createElement('p');
    title.className = 'search-section-title';
    title.textContent = translations.suggestions;

    const items = document.createElement('ul');
    items.className = 'search-suggestions';
    for (const page of suggestions) {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.className = 'search-suggestion';
      link.href = page.url;
      link.textContent = page.title;
      item.append(link);
      items.append(item);
    }
    wrap.append(title, items);
  }

  list.replaceChildren(wrap);
  announce(translations.noresult);
  el<HTMLInputElement>('search-input')?.removeAttribute('aria-activedescendant');
}

function hitElements(): HTMLAnchorElement[] {
  const list = el<HTMLElement>('search-results-list');
  return list ? Array.from(list.querySelectorAll<HTMLAnchorElement>('a[data-search-hit]')) : [];
}

function setActive(index: number) {
  const items = hitElements();
  const input = el<HTMLInputElement>('search-input');
  if (items.length === 0) {
    activeIndex = -1;
    input?.removeAttribute('aria-activedescendant');
    return;
  }

  activeIndex = ((index % items.length) + items.length) % items.length;
  items.forEach((item, i) => {
    const active = i === activeIndex;
    item.classList.toggle('is-active', active);
    item.setAttribute('aria-selected', active ? 'true' : 'false');
  });

  const active = items[activeIndex];
  input?.setAttribute('aria-activedescendant', active.id);
  // 结果列表由 OverlayScrollbars 接管，scrollIntoView 会找最近的滚动祖先
  active.scrollIntoView({ block: 'nearest' });
}

function handleInput() {
  if (composing) return;

  const input = el<HTMLInputElement>('search-input');
  if (!input) return;

  const query = input.value.trim();
  clearTimeout(debounceTimer);

  if (!query) {
    showIdle();
    return;
  }

  debounceTimer = setTimeout(() => {
    void runSearch(query);
  }, 140);
}

function onInputKeyDown(event: KeyboardEvent) {
  if (!isOpen() || event.isComposing) return;

  if (event.key === 'ArrowDown') {
    event.preventDefault();
    setActive(activeIndex + 1);
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    setActive(activeIndex - 1);
  } else if (event.key === 'Enter' && activeIndex >= 0) {
    const active = hitElements()[activeIndex];
    if (active) {
      event.preventDefault();
      active.click();
    }
  }
}

function bindSearchInput() {
  const input = el<HTMLInputElement>('search-input');
  if (!input || input.dataset.bound === 'true') return;
  input.dataset.bound = 'true';
  input.addEventListener('input', handleInput);
  input.addEventListener('keydown', onInputKeyDown);
  input.addEventListener('compositionstart', () => {
    composing = true;
  });
  input.addEventListener('compositionend', () => {
    composing = false;
    handleInput();
  });
}

function bindResultClicks() {
  const list = el<HTMLElement>('search-results-list');
  if (!list || list.dataset.bound === 'true') return;
  list.dataset.bound = 'true';

  // 结果链接走事件委托
  list.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    // 同页 #锚点 不会派发 swup:visit:start，必须在这里主动收起弹窗；中键 / Ctrl 是新标签页
    const link = target.closest('a[data-search-hit]');
    if (!link) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    closeModal();
  });
}

/** 索引预取（悬停 / 聚焦搜索按钮时由 Search.astro 的引导脚本调用） */
export function prefetchIndex() {
  const lang = currentLangFromUrl();
  const flag = `__momoSearchPrefetch_${lang}`;
  const scope = window as unknown as Window & Record<string, unknown>;
  if (scope[flag]) return;

  const connection = (navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  }).connection;
  if (connection?.saveData) return;
  if (connection?.effectiveType && /(^|-)2g$/.test(connection.effectiveType)) return;

  // 确认真要预取后再置位
  scope[flag] = true;

  const run = () => {
    loadSearchIndex(lang)
      .then(() => {
        if (isOpen()) void ensureIndex(false);
      })
      .catch(() => {
      });
  };

  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(run, { timeout: 3000 });
  } else {
    setTimeout(run, 1200);
  }
}

/** 打开带 `?q=` 的地址时直接进入搜索（也是 SearchAction 结构化数据指向的地址） */
function openFromDeepLink() {
  const query = new URLSearchParams(window.location.search).get('q')?.trim() || '';
  if (!query) return;
  if (`${window.location.pathname}?q=${query}` === handledDeepLink) return;
  handledDeepLink = `${window.location.pathname}?q=${query}`;

  openSearchModal();
  const input = el<HTMLInputElement>('search-input');
  if (input) input.value = query;
  void runSearch(query);
}

function initSearchModal() {
  const searchButton = el<HTMLButtonElement>('search-button');
  const searchModal = el<HTMLElement>('search-modal');
  const closeSearch = el<HTMLButtonElement>('close-search');
  const searchInput = el<HTMLInputElement>('search-input');

  if (!searchButton || !searchModal) return;

  // 换页时脚本重新执行，先解绑上次挂在 document 上的 keydown
  (window as Window & { __momoSearchModal?: { cleanup?: () => void } }).__momoSearchModal?.cleanup?.();

  const onKeyDown = (event: KeyboardEvent) => {
    const open = isOpen();

    if (event.key === 'Escape' && open) {
      event.preventDefault();
      closeModal();
      return;
    }

    // 焦点陷阱：Tab 在弹窗内首尾循环
    if (event.key === 'Tab' && open) {
      const content = searchModal.querySelector<HTMLElement>('.search-modal-content');
      if (content) trapTabKey(event, content);
      return;
    }

    // 全站快捷键：Ctrl/Cmd + K 或 `/` 打开搜索
    if (!open && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      openSearchModal();
      return;
    }
    if (!open && event.key === '/' && !event.metaKey && !event.ctrlKey && !event.altKey) {
      const target = event.target;
      const typing =
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (typing) return;
      event.preventDefault();
      openSearchModal();
    }
  };

  const onVisitStart = () => closeModal();

  searchButton.onclick = openSearchModal;
  if (closeSearch) closeSearch.onclick = closeModal;
  searchModal.onclick = (event) => {
    const content = searchModal.querySelector('.search-modal-content');
    if (!content?.contains(event.target as Node)) closeModal();
  };

  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('swup:visit:start', onVisitStart);

  bindSearchInput();
  bindResultClicks();

  (window as Window & { __momoSearchModal?: { cleanup?: () => void } }).__momoSearchModal = {
    cleanup() {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('swup:visit:start', onVisitStart);
    },
  };

  // 首屏 / 换页都确保输入框已绑定（dataset 保证只绑一次）
  bindSearchInput();
  if (searchInput) searchInput.placeholder = `${translations.placeholder}...`;
  openFromDeepLink();
}

let installed = false;

/**
 * 装搜索弹窗：绑定按钮 / 键盘 / 输入框，并注册换页同步。
 * 由 Search.astro 的引导脚本在首次需要时调用；重复调用只装一次。
 */
export function installSearchModal(): void {
  if (installed) return;
  installed = true;
  registerPageInit(syncSearchLocale);
  registerPageInit(initSearchModal);
}
