/**
 * 文章页目录（TOC）的客户端逻辑：显隐迟滞、当前章节高亮、目录内自动滚动、私密文章解锁后重建。
 *
 * 初始化统一走 registerPageInit（首屏 + 每次 swup 换页），状态都收在本次 init 的闭包里；
 * init 开头先调用上一页留下的 window.__momoToc.cleanup()，保证换页不累积监听器 / 观察器。
 */
import { subscribeScroll } from '@utils/scrollBus';
import { collectHeadings } from '@utils/headings';

interface TocHeading {
  depth: number;
  slug: string;
  text: string;
}

/** 显隐阈值（带迟滞，避免在 200px 附近反复切换） */
const SHOW_AT = 200;
const HIDE_AT = 150;

/** 章节观察器：标题进入视窗顶部 10%~30% 的窄带时算当前章节 */
const OBSERVER_OPTIONS: IntersectionObserverInit = {
  rootMargin: '-10% 0px -70% 0px',
  threshold: 0.1,
};

const ASIDE_CLASS =
  'fixed top-20 w-[var(--toc-width)] left-[var(--toc-offset-left)] z-10 hidden lg:block text-[var(--text-color)] transition-[opacity,visibility] duration-300 opacity-0 invisible pointer-events-none';
const LIST_CLASS = 'overflow-y-auto space-y-2 pr-4 no-scrollbar';
const LINK_CLASS =
  'block py-1 text-sm transition-colors duration-300 hover:text-[var(--link-color)]';

/** 与当前章节的距离越远越淡（0.2 为下限），两位小数避免写回相同字符串也触发样式计算 */
function opacityFor(index: number, active: number): number {
  const distance = Math.abs(index - active);
  return Math.round(Math.max(0.2, 1 - distance * 0.2) * 100) / 100;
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
  let observer: IntersectionObserver | null = null;
  let activeIndex = -1;
  let visible = false;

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

  function autoScroll(index: number): void {
    if (!list) return;
    const items = list.querySelectorAll('a');
    const activeItem = items[index] as HTMLElement | undefined;
    if (!activeItem) return;
    const containerHeight = list.clientHeight;
    const target = activeItem.offsetTop - containerHeight / 2 + activeItem.clientHeight / 2;
    list.scrollTo({ top: target, behavior: 'smooth' });
  }

  function setActive(index: number): void {
    if (index === activeIndex) return;
    activeIndex = index;
    if (!list) return;
    const links = list.querySelectorAll<HTMLAnchorElement>('a');
    links.forEach((link, i) => {
      link.style.opacity = String(opacityFor(i, activeIndex));
      link.classList.toggle('is-active', i === activeIndex);
    });
  }

  function rebuildObserver(items: TocHeading[]): void {
    observer?.disconnect();
    observer = null;

    if (items.length === 0 || !('IntersectionObserver' in window)) return;

    observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const index = items.findIndex((heading) => heading.slug === entry.target.id);
        if (index === -1) continue;
        setActive(index);
        autoScroll(index);
      }
    }, OBSERVER_OPTIONS);

    for (const heading of items) {
      const element = document.getElementById(heading.slug);
      if (element) observer.observe(element);
    }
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

  function handleListClick(event: MouseEvent): void {
    const target = event.target as Element | null;
    const anchor = target?.closest?.('a');
    if (!(anchor instanceof HTMLAnchorElement)) return;

    const href = anchor.getAttribute('href');
    if (!href || !href.startsWith('#')) return;

    event.preventDefault();
    // 与迁移前一致：不加顶部偏移，直接平滑滚到标题
    document.getElementById(href.slice(1))?.scrollIntoView({ behavior: 'smooth' });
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
    ul.style.scrollBehavior = 'smooth';

    box.append(heading, ul);
    node.append(box);
    root.append(node);

    aside = node;
    list = ul;
  }

  /** 按当前目录源重建列表项 + 观察器（构建期列表、解锁后列表走同一条路径） */
  function render(): void {
    const items = filteredHeadings();

    if (items.length === 0) {
      observer?.disconnect();
      observer = null;
      activeIndex = -1;
      if (aside) aside.remove();
      aside = null;
      list = null;
      return;
    }

    ensureAside();
    if (!list) return;

    const minDepth = Math.min(...items.map((heading) => heading.depth));
    const fragment = document.createDocumentFragment();

    items.forEach((heading, index) => {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = `#${heading.slug}`;
      link.className = LINK_CLASS;
      link.style.paddingLeft = `${(heading.depth - minDepth) * 1.2}rem`;
      link.style.opacity = String(opacityFor(index, activeIndex));
      link.classList.toggle('is-active', index === activeIndex);
      link.textContent = heading.text;
      item.append(link);
      fragment.append(item);
    });

    list.replaceChildren(fragment);
    list.onclick = handleListClick;

    // 列表变了（解锁）：按新的标题节点重建观察器
    rebuildObserver(items);
    applyVisibility();
  }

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
  else render();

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
      observer?.disconnect();
      observer = null;
      document.removeEventListener('momo:content-injected', onContentInjected);
      if (list) list.onclick = null;
      aside?.classList.remove('is-visible');
    },
  };
}
