/**
 * 目录（TOC）的「当前章节」定位器：桌面侧边目录与移动端悬浮目录共用同一套。
 */
import { subscribeScroll } from '@utils/client/scrollBus';

export interface TocAnchor {
  slug: string;
}

export interface TocTrackerOptions {
  entries: () => TocAnchor[];
  onActive: (index: number) => void;
  ratio?: number;
  mediaQuery?: string;
}

export interface TocTracker {
  refresh(): void;
  sync(): void;
  destroy(): void;
}

/** 默认判定线：视口 25% 处。 */
const DEFAULT_RATIO = 0.25;
/** 正文尺寸变化后重新测量的去抖 */
const MEASURE_DELAY = 200;

/** 锚点落位后「钉住」当前章节的时长 / 用户滚动多远就交还给常规计算（视口比例） */
const PIN_TTL = 6000;
const PIN_MOVE_RATIO = 0.25;

/** 元素到文档顶部的偏移：累加 offsetParent，绕开 transform（入场动画会临时位移） */
function documentOffsetTop(element: HTMLElement): number {
  let top = 0;
  let node: HTMLElement | null = element;
  while (node) {
    top += node.offsetTop;
    node = node.offsetParent as HTMLElement | null;
  }
  return top;
}

export function createTocTracker(options: TocTrackerOptions): TocTracker {
  const ratio = options.ratio ?? DEFAULT_RATIO;
  const media = options.mediaQuery ? window.matchMedia(options.mediaQuery) : null;
  let enabled = media ? media.matches : true;

  /** 与 entries() 一一对应的文档偏移；元素不在页面上时是 Infinity（永远不会成为当前章节） */
  let tops: number[] = [];
  let docHeight = 0;
  let active = -1;
  let measureTimer = 0;
  let resizeObserver: ResizeObserver | null = null;
  /** 落位后临时钉住的章节（见 pin） */
  let pinned: { slug: string; index: number; y: number; until: number } | null = null;

  function measure(): void {
    const entries = options.entries();
    const next: number[] = new Array(entries.length);
    for (let i = 0; i < entries.length; i += 1) {
      const element = document.getElementById(entries[i].slug);
      next[i] = element ? documentOffsetTop(element) : Number.POSITIVE_INFINITY;
    }
    tops = next;
    docHeight = document.documentElement.scrollHeight;
  }

  function resolve(scrollY: number): number {
    if (tops.length === 0) return -1;
    // 滚到底：最后一节再短也要能高亮，否则永远停在上一节
    if (docHeight > 0 && scrollY + window.innerHeight >= docHeight - 4) return tops.length - 1;

    const line = scrollY + window.innerHeight * ratio;
    let low = 0;
    let high = tops.length - 1;
    let hit = -1;
    while (low <= high) {
      const mid = (low + high) >> 1;
      if (tops[mid] <= line) {
        hit = mid;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }
    return hit;
  }

  function emit(index: number, force = false): void {
    if (!force && index === active) return;
    active = index;
    options.onActive(index);
  }

  /**
   * 钉住某个章节，直到「用户滚远了 / 标题自己越过判定线 / 超时」为止。
   */
  function pin(slug: string): void {
    if (!enabled || !slug) return;
    const index = options.entries().findIndex((entry) => entry.slug === slug);
    if (index < 0) return;
    pinned = { slug, index, y: window.scrollY, until: performance.now() + PIN_TTL };
    emit(index, true);
  }

  /** 钉住期间的索引；返回 null 表示应该交还给常规计算 */
  function pinnedIndex(): number | null {
    if (!pinned) return null;
    if (performance.now() > pinned.until) {
      pinned = null;
      return null;
    }
    if (Math.abs(window.scrollY - pinned.y) > window.innerHeight * PIN_MOVE_RATIO) {
      pinned = null;
      return null;
    }
    const element = document.getElementById(pinned.slug);
    if (!element) {
      pinned = null;
      return null;
    }
    // 标题已经越过判定线：常规规则会算出同一个索引，不必再钉
    if (documentOffsetTop(element) <= window.scrollY + window.innerHeight * ratio) {
      pinned = null;
      return null;
    }
    return pinned.index;
  }

  function sync(): void {
    if (!enabled) return;
    const held = pinnedIndex();
    if (held !== null) {
      emit(held);
      return;
    }
    emit(resolve(window.scrollY));
  }

  function scheduleMeasure(): void {
    if (!enabled) return;
    window.clearTimeout(measureTimer);
    measureTimer = window.setTimeout(() => {
      measureTimer = 0;
      measure();
      sync();
    }, MEASURE_DELAY);
  }

  const unsubscribeScroll = subscribeScroll(() => sync());

  const onResize = () => scheduleMeasure();
  window.addEventListener('resize', onResize, { passive: true });

  // 正文尺寸变化（图片 / 代码块 / content-visibility 从占位高度换成真实高度）会改变标题偏移
  const content = document.querySelector('.markdown-content');
  if (content && 'ResizeObserver' in window) {
    resizeObserver = new ResizeObserver(scheduleMeasure);
    resizeObserver.observe(content);
  }

  // 字体晚到会改变标题行高，进而改变偏移
  document.fonts?.ready.then(scheduleMeasure).catch(() => {});

  // 断点切换：另一份目录接管，这边立刻清掉高亮并停止计算
  const onMediaChange = () => {
    enabled = media ? media.matches : true;
    if (!enabled) {
      emit(-1, true);
      return;
    }
    measure();
    emit(resolve(window.scrollY), true);
  };
  media?.addEventListener('change', onMediaChange);

  // 锚点落位（Layout 的 followHash 落位时派发）：把落点章节钉住，避免「点 10 号高亮 9 号」
  const onHashTarget = (event: Event) => {
    const id = (event as CustomEvent<{ id?: string }>).detail?.id;
    if (id) pin(id);
  };
  document.addEventListener('momo:hash-target', onHashTarget);

  return {
    refresh() {
      measure();
      if (!enabled) return;
      emit(resolve(window.scrollY), true);
    },
    sync,
    destroy() {
      unsubscribeScroll();
      window.removeEventListener('resize', onResize);
      media?.removeEventListener('change', onMediaChange);
      document.removeEventListener('momo:hash-target', onHashTarget);
      window.clearTimeout(measureTimer);
      resizeObserver?.disconnect();
      resizeObserver = null;
    },
  };
}
