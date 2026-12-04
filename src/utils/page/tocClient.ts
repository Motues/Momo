/**
 * 文章页目录（TOC）的客户端逻辑：显隐迟滞、当前章节高亮、目录内自动滚动、私密文章解锁后重建。
 *
 * 初始化统一走 registerPageInit（首屏 + 每次 swup 换页），状态都收在本次 init 的闭包里；
 * init 开头先调用上一页留下的 window.__momoToc.cleanup()，保证换页不累积监听器 / 观察器。
 */
import { subscribeScroll } from '@utils/client/scrollBus';
import { collectHeadings } from '@utils/page/headings';
import { createTocTracker } from '@utils/page/tocTracker';

interface TocHeading {
  depth: number;
  slug: string;
  text: string;
}

/** 显隐阈值（带迟滞，避免在 200px 附近反复切换） */
const SHOW_AT = 200;
const HIDE_AT = 150;

/** 当前章节两侧各保留多少项参与透明度渐变（更远的项本来就在下限上，不必逐帧写） */
const OPACITY_WINDOW = 4;
const OPACITY_FLOOR = 0.2;
const OPACITY_STEP = 0.2;

/** 目录内自动滚动：去抖时长与「中部安全区」的上下留白比例 */
const AUTO_SCROLL_DELAY = 120;
const AUTO_SCROLL_BAND = 0.2;

const ASIDE_CLASS =
  'fixed top-20 w-[var(--toc-width)] left-[var(--toc-offset-left)] z-10 hidden lg:block text-[var(--text-color)] transition-[opacity,visibility] duration-300 opacity-0 invisible pointer-events-none';
const LIST_CLASS = 'overflow-y-auto space-y-2 pr-4 no-scrollbar';
const LINK_CLASS =
  'block py-1 text-sm transition-colors duration-300 hover:text-[var(--link-color)]';

/** 与当前章节的距离越远越淡（0.2 为下限），两位小数避免写回相同字符串也触发样式计算 */
function opacityFor(index: number, active: number): number {
  const distance = Math.abs(index - active);
  return Math.round(Math.max(OPACITY_FLOOR, 1 - distance * OPACITY_STEP) * 100) / 100;
}

function readHeadings(root: HTMLElement): TocHeading[] {
  const raw = root.dataset.tocHeadings;
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as TocHeading[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** 减弱动画的访客：目录内滚动直接落位 */
function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

export function initToc(): void {
  const scope = window as Window & { __momoToc?: { cleanup?: () => void } };
  scope.__momoToc?.cleanup?.();

  const found = document.getElementById('toc-root');
  if (!found) return;

  // 显式标注类型：闭包里要用它，不能被重新推断成 null
  const root: HTMLElement = found;

  const depthLimit = Number(root.dataset.tocDepth) || 2;
  const title = root.dataset.tocTitle ?? '';
  const baseHeadings = readHeadings(root);

  // 私密文章的标题在密文里：构建期 props 是空的，只能等解锁注入正文后按 DOM 采集
  let injected: TocHeading[] = [];
  let aside = root.querySelector<HTMLElement>('#toc-sidebar');
  let list = root.querySelector<HTMLUListElement>('#toc-list');
  let activeIndex = -1;
  let visible = false;
  let autoScrollTimer = 0;

  /** 当前目录源：解锁后采集到的优先，空时回落到构建期 props */
  function sourceHeadings(): TocHeading[] {
    return injected.length > 0 ? injected : baseHeadings;
  }

  /** 过滤规则与构建期一致：minDepth = 最浅标题，maxDepth = minDepth + depth，只留 depth < maxDepth */
  function filteredHeadings(): TocHeading[] {
    const source = sourceHeadings();
    if (source.length === 0) return [];
    const minDepth = Math.min(...source.map((heading) => heading.depth));
    const maxDepth = minDepth + depthLimit;
    return source.filter((heading) => heading.depth < maxDepth);
  }

  function links(): NodeListOf<HTMLAnchorElement> | null {
    return list ? list.querySelectorAll<HTMLAnchorElement>('a') : null;
  }

  /** 只在激活项越出列表中部安全区时滚；连续切换不会把同一次平滑动画反复重启 */
  function scrollIntoBand(index: number): void {
    if (!list) return;
    const item = links()?.[index];
    if (!item) return;

    const height = list.clientHeight;
    if (height === 0) return;

    // 用 rect 换算「相对列表滚动内容的位置」：offsetParent 是谁都行（目录里有标题栏）
    const listRect = list.getBoundingClientRect();
    const itemRect = item.getBoundingClientRect();
    const top = itemRect.top - listRect.top + list.scrollTop;
    const viewTop = list.scrollTop;
    const bandTop = viewTop + height * AUTO_SCROLL_BAND;
    const bandBottom = viewTop + height * (1 - AUTO_SCROLL_BAND);
    const inView = itemRect.bottom > listRect.top && itemRect.top < listRect.bottom;

    // 已经在安全区内：不动（避免每切一次就重启一次滑动）
    if (inView && top >= bandTop && top + itemRect.height <= bandBottom) return;

    const target = Math.max(0, top - height / 2 + itemRect.height / 2);
    // 完全看不见时直接落位：快滚时目录要跟上，而不是拖出一段追不上的动画
    list.scrollTo({
      top: target,
      behavior: !inView || prefersReducedMotion() ? 'auto' : 'smooth',
    });
  }

  function scheduleAutoScroll(index: number): void {
    window.clearTimeout(autoScrollTimer);
    if (index < 0) return;
    autoScrollTimer = window.setTimeout(() => scrollIntoBand(index), AUTO_SCROLL_DELAY);
  }

  function setActive(index: number): void {
    if (index === activeIndex) return;
    const previous = activeIndex;
    activeIndex = index;

    const items = links();
    if (!items || items.length === 0) return;

    // 只写两次激活位置的邻域并集：区间外的项前后值都是 0.2，写不写都一样
    const from = Math.max(0, Math.min(previous, index) - OPACITY_WINDOW);
    const to = Math.min(items.length - 1, Math.max(previous, index) + OPACITY_WINDOW);
    for (let i = from; i <= to; i += 1) {
      const value = String(opacityFor(i, activeIndex));
      const link = items[i];
      if (link.style.opacity !== value) link.style.opacity = value;
    }

    if (previous >= 0 && items[previous]) items[previous].classList.remove('is-active');
    if (activeIndex >= 0 && items[activeIndex]) items[activeIndex].classList.add('is-active');

    scheduleAutoScroll(activeIndex);
  }

  function applyVisibility(): void {
    if (!aside) return;
    aside.classList.toggle('is-visible', visible);
    // 同步 aria-hidden：否则键盘焦点会落到不可见的链接上
    aside.setAttribute('aria-hidden', String(!visible));
  }

  function setVisible(next: boolean): void {
    if (next === visible) return;
    visible = next;
    applyVisibility();
  }

  /** 点击只阻止默认跳转：落位与平滑滚动由 Layout 的全局锚点跟随统一处理 */
  function handleListClick(event: MouseEvent): void {
    const target = event.target as Element | null;
    const anchor = target?.closest?.('a');
    if (!(anchor instanceof HTMLAnchorElement)) return;
    const href = anchor.getAttribute('href');
    if (!href || !href.startsWith('#')) return;
    event.preventDefault();
  }

  function ensureAside(): void {
    if (aside && list) return;

    const node = document.createElement('aside');
    node.id = 'toc-sidebar';
    node.className = ASIDE_CLASS;
    node.setAttribute('aria-hidden', 'true');

    const box = document.createElement('div');
    box.className = 'flex flex-col h-[50vh] bg-transparent';

    const heading = document.createElement('h2');
    heading.id = 'toc-heading';
    heading.className = 'text-lg font-bold mb-2 uppercase tracking-widest';
    heading.textContent = title;

    const ul = document.createElement('ul');
    ul.id = 'toc-list';
    ul.className = LIST_CLASS;
    ul.style.scrollbarWidth = 'none';

    box.append(heading, ul);
    node.append(box);
    root.append(node);

    aside = node;
    list = ul;
  }

  /** SSR 列表与当前目录源完全一致时直接复用：不重建、不闪烁，无 JS 时目录也照样能点 */
  function ssrListMatches(items: TocHeading[]): boolean {
    const current = links();
    if (!current || current.length !== items.length) return false;
    for (let i = 0; i < items.length; i += 1) {
      if (current[i].getAttribute('href') !== `#${items[i].slug}`) return false;
    }
    return true;
  }

  /** 按 DOM 现状重建列表项（解锁后 / SSR 列表与目录源不一致时走这里） */
  function buildList(items: TocHeading[]): void {
    if (!list) return;
    const minDepth = Math.min(...items.map((heading) => heading.depth));
    const fragment = document.createDocumentFragment();

    items.forEach((heading, index) => {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = `#${heading.slug}`;
      link.className = LINK_CLASS;
      link.style.paddingLeft = `${(heading.depth - minDepth) * 1.2}rem`;
      link.style.opacity = String(opacityFor(index, -1));
      link.textContent = heading.text;
      item.append(link);
      fragment.append(item);
    });

    list.replaceChildren(fragment);
    activeIndex = -1;
  }

  /** 按当前目录源对账：重建列表、挂点击、刷新定位器（构建期列表、解锁后列表走同一条路径） */
  function render({ reuseSsr = false } = {}): void {
    const items = filteredHeadings();

    if (items.length === 0) {
      activeIndex = -1;
      if (aside) aside.remove();
      aside = null;
      list = null;
      tracker.refresh();
      return;
    }

    ensureAside();
    if (!list) return;

    if (!(reuseSsr && ssrListMatches(items))) buildList(items);
    else activeIndex = -1;

    list.onclick = handleListClick;
    tracker.refresh();
    applyVisibility();
  }

  const tracker = createTocTracker({
    entries: filteredHeadings,
    onActive: setActive,
    // 与 #toc-sidebar 的 lg:block 同一个断点：移动端由 FabMenu 的目录接管
    mediaQuery: '(min-width: 1024px)',
  });

  function refreshFromContainer(container: ParentNode | null | undefined): void {
    const collected = collectHeadings(container);
    if (collected.length === 0) return;
    injected = collected;
    render();
  }

  function onContentInjected(event: Event): void {
    const detail = (event as CustomEvent<{ container?: ParentNode }>).detail;
    if (!detail?.container) return;
    refreshFromContainer(detail.container);
  }

  // ---- 私密文章：本组件不在首屏同步执行，解锁可能早于初始化，所以先主动扫一次正文 ----
  if (sourceHeadings().length === 0) refreshFromContainer(document.querySelector('.markdown-content'));
  else render({ reuseSsr: true });

  document.addEventListener('momo:content-injected', onContentInjected);

  // ---- 滚动：全局调度器 + 迟滞（SHOW_AT / HIDE_AT）----
  const unsubscribeScroll = subscribeScroll((scrollY) => {
    if (!visible && scrollY > SHOW_AT) setVisible(true);
    else if (visible && scrollY < HIDE_AT) setVisible(false);
  });
  setVisible((window.scrollY || window.pageYOffset || 0) > SHOW_AT);

  scope.__momoToc = {
    cleanup() {
      unsubscribeScroll();
      window.clearTimeout(autoScrollTimer);
      tracker.destroy();
      document.removeEventListener('momo:content-injected', onContentInjected);
      if (list) list.onclick = null;
      aside?.classList.remove('is-visible');
    },
  };
}
