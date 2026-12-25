/**
 * 归档页的客户端逻辑：分类筛选（含 URL 同步）、按年折叠、FLIP 位移、出入场淡入淡出、
 * 右侧分类栏高度同步、私密文章标题回填。
 *
 * 构建期已经把年份 / 行 / 分类全部渲染出来，这里只改显隐、播动画；
 * 初始化走 registerPageInit（首屏 + 每次 swup 换页），状态收在本次 init 的闭包里。
 */
import { PRIVATE_UNLOCKED_EVENT, readSessionMeta } from '@utils/private/privatePostClient';

/** Svelte `cubicOut` 的等价贝塞尔（ease-out cubic） */
const CUBIC_OUT = 'cubic-bezier(0.33, 1, 0.68, 1)';
const SLIDE_MIN_DURATION = 260;
const SLIDE_MAX_DURATION = 1100;
const SLIDE_MS_PER_PX = 0.28;
const SLIDE_EASING = 'cubic-bezier(0.4, 0, 0.2, 1)';
const FLIP_DURATION = 380;
const FADE_IN_DURATION = 180;
const FADE_OUT_DURATION = 150;
/** 筛选后替换计数的哨兵（构建期写进 data-template） */
const COUNT_TOKEN = '__COUNT__';

export function initArchive(): void {
  const scope = window as Window & { __momoArchive?: { cleanup?: () => void } };
  scope.__momoArchive?.cleanup?.();

  const found = document.getElementById('archive-content');
  if (!found) return;

  // 显式标注类型：闭包里要用它，不能被重新推断成 null
  const root: HTMLElement = found;
  const aside = document.getElementById('category-sidebar');
  const fabCategoryList = document.getElementById('fabCategoryList');
  const categoryRoots = [aside, fabCategoryList].filter(
    (node): node is HTMLElement => node instanceof HTMLElement,
  );
  const countNode = document.getElementById('archive-count');
  const countTemplate = countNode?.dataset.template ?? '';

  const selected = new Set<string>();
  const collapsed = new Set<string>();
  let interacted = false;

  /**
   * 行上的动画（FLIP / 出入场）按行记账。
   */
  const rowAnimations = new Map<HTMLElement, Animation>();
  /** 还在播放的行动画，只用于换页时兜底清理 */
  const running = new Set<Animation>();
  /** 年份折叠动画，按年份正文节点存 */
  const slides = new Map<HTMLElement, Animation>();

  let asideTimer = 0;
  let resizeTimer = 0;
  let mutationObserver: MutationObserver | null = null;

  const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  /** 列表越长动画越久，并设上限避免长年份拖沓 */
  const slideDuration = (height = 0) =>
    reduced()
      ? 0
      : Math.round(
          Math.min(SLIDE_MAX_DURATION, Math.max(SLIDE_MIN_DURATION, height * SLIDE_MS_PER_PX)),
        );

  const rows = () => Array.from(root.querySelectorAll<HTMLElement>('[data-post-row]'));
  const sections = () => Array.from(root.querySelectorAll<HTMLElement>('section[data-year]'));
  const categoryOf = (row: HTMLElement) => row.dataset.category || 'undefined';
  /** 该行在当前筛选下是否应该显示 */
  const wants = (row: HTMLElement) => selected.size === 0 || selected.has(categoryOf(row));

  /** 清掉一行上的瞬时样式（动画位移 / 出场绝对定位 / 淡入淡出） */
  function resetRowStyle(row: HTMLElement): void {
    row.style.removeProperty('position');
    row.style.removeProperty('left');
    row.style.removeProperty('right');
    row.style.removeProperty('top');
    row.style.removeProperty('margin');
    row.style.removeProperty('opacity');
    row.style.removeProperty('pointer-events');
  }

  function track(animation: Animation): void {
    running.add(animation);
    const drop = () => running.delete(animation);
    animation.addEventListener('finish', drop, { once: true });
    animation.addEventListener('cancel', drop, { once: true });
  }

  /** 取消某一行上的行动画：cancel 会把 `fill: 'forwards'` 留下的最终效果一起移除 */
  function stopRowAnimation(row: HTMLElement): void {
    const animation = rowAnimations.get(row);
    if (!animation) return;
    rowAnimations.delete(row);
    running.delete(animation);
    animation.cancel();
  }

  /** 一行同时只保留一条行动画：先收掉上一条，再开新的 */
  function animateRow(
    row: HTMLElement,
    keyframes: Keyframe[],
    options: KeyframeAnimationOptions,
  ): Animation {
    stopRowAnimation(row);
    const animation = row.animate(keyframes, options);
    rowAnimations.set(row, animation);
    track(animation);
    return animation;
  }

  /** 连续点分类时：先把上一轮没播完的行动画收掉，再从干净状态重新算 */
  function settleRowAnimations(): void {
    for (const row of rows()) {
      stopRowAnimation(row);
      resetRowStyle(row);
    }
    // 兜底：没有登记到某一行上的残留动画
    for (const animation of running) animation.cancel();
    running.clear();
  }

  function syncChips(): void {
    for (const categoryRoot of categoryRoots) {
      for (const chip of categoryRoot.querySelectorAll<HTMLButtonElement>('[data-category]')) {
        chip.setAttribute('aria-current', selected.has(chip.dataset.category ?? '') ? 'true' : 'false');
      }
      for (const clear of categoryRoot.querySelectorAll<HTMLButtonElement>('[data-category-clear]')) {
        clear.setAttribute('aria-current', selected.size === 0 ? 'true' : 'false');
      }
    }
  }

  function updateCount(): void {
    if (!countNode || !countTemplate) return;
    const all = rows();
    const count =
      selected.size === 0 ? all.length : all.filter((row) => selected.has(categoryOf(row))).length;
    countNode.textContent = countTemplate.replace(COUNT_TOKEN, String(count));
  }

  function syncAsideHeight(): void {
    if (!aside) return;
    aside.style.height = `${root.offsetHeight}px`;
  }

  /** slide 播放期间高度一直在变，等本次动画结束再量 */
  function scheduleAsideSync(duration = 0): void {
    window.clearTimeout(asideTimer);
    asideTimer = window.setTimeout(syncAsideHeight, duration + 40);
  }

  /**
   * 出场中的行立刻脱离文档流（原位绝对定位）：后面的行才能马上上移并被 FLIP 捕捉。
   */
  function detachRows(outgoing: HTMLElement[], before: Map<HTMLElement, DOMRect>): void {
    if (outgoing.length === 0) return;

    // 同一个年份正文只设置一次定位上下文；parentRect 在改动任何行之前全部量好
    const groups = new Map<HTMLElement, { parentRect: DOMRect; rows: HTMLElement[] }>();
    for (const row of outgoing) {
      const parent = row.parentElement;
      if (!parent) continue;

      let group = groups.get(parent);
      if (!group) {
        if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
        group = { parentRect: parent.getBoundingClientRect(), rows: [] };
        groups.set(parent, group);
      }
      group.rows.push(row);
    }

    for (const { parentRect, rows: groupRows } of groups.values()) {
      for (const row of groupRows) {
        const rowRect = before.get(row) ?? row.getBoundingClientRect();
        row.style.position = 'absolute';
        row.style.left = '0';
        row.style.right = '0';
        row.style.margin = '0';
        row.style.top = `${rowRect.top - parentRect.top}px`;
        row.style.pointerEvents = 'none';
      }
    }
  }

  function fadeRowIn(row: HTMLElement): void {
    if (reduced()) return;
    row.style.opacity = '0';
    const animation = animateRow(row, [{ opacity: 0 }, { opacity: 1 }], {
      duration: FADE_IN_DURATION,
      easing: CUBIC_OUT,
    });
    animation.addEventListener(
      'finish',
      () => {
        // 被新一轮筛选接管时不要动它
        if (rowAnimations.get(row) !== animation) return;
        if (row.style.position !== 'absolute') row.style.removeProperty('opacity');
        stopRowAnimation(row);
      },
      { once: true },
    );
  }

  function fadeRowOut(row: HTMLElement): void {
    if (reduced()) {
      row.hidden = true;
      resetRowStyle(row);
      return;
    }

    const animation = animateRow(row, [{ opacity: 1 }, { opacity: 0 }], {
      duration: FADE_OUT_DURATION,
      easing: 'linear',
      fill: 'forwards',
    });
    animation.addEventListener(
      'finish',
      () => {
        // 被新一轮筛选接管时不要动它（否则会把刚显示出来的行又藏起来）
        if (rowAnimations.get(row) !== animation) return;
        row.hidden = true;
        resetRowStyle(row);
        stopRowAnimation(row);
        syncAsideHeight();
      },
      { once: true },
    );
  }

  function applyFilter(): void {
    settleRowAnimations();
    syncChips();
    updateCount();

    // 1. 记录 before 位置（只记当前可见的行）
    const before = new Map<HTMLElement, DOMRect>();
    for (const row of rows()) {
      if (!row.hidden) before.set(row, row.getBoundingClientRect());
    }

    const fadeIn: HTMLElement[] = [];
    const fadeOut: HTMLElement[] = [];

    // 2. 按年份整块处理：整年没有可见行时整块立刻消失（迁移前就是这样，没有过渡）
    for (const section of sections()) {
      const sectionRows = Array.from(section.querySelectorAll<HTMLElement>('[data-post-row]'));

      if (!sectionRows.some(wants)) {
        section.hidden = true;
        for (const row of sectionRows) {
          row.hidden = true;
          resetRowStyle(row);
        }
        continue;
      }

      section.hidden = false;
      for (const row of sectionRows) {
        const show = wants(row);
        if (show && row.hidden) {
          row.hidden = false;
          fadeIn.push(row);
        } else if (!show && !row.hidden) {
          fadeOut.push(row);
        }
      }
    }

    // 3. 出场行先脱离文档流，再量 after：保留的行才能感知到自己真的移动了
    detachRows(fadeOut, before);

    const after = new Map<HTMLElement, DOMRect>();
    for (const row of before.keys()) {
      if (row.hidden || row.style.position === 'absolute') continue;
      after.set(row, row.getBoundingClientRect());
    }

    // 4. FLIP：位移非零的行从旧位置滑回新位置（和 fade 不写在同一个元素上）
    if (!reduced()) {
      for (const [row, rect] of after) {
        const old = before.get(row);
        if (!old) continue;
        const dx = old.left - rect.left;
        const dy = old.top - rect.top;
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;

        animateRow(
          row,
          [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }],
          { duration: FLIP_DURATION, easing: CUBIC_OUT },
        );
      }
    }

    for (const row of fadeIn) fadeRowIn(row);
    for (const row of fadeOut) fadeRowOut(row);

    syncAsideHeight();
    // 列表高度变化可能让浏览器收回滚动位置；通知 FabMenu 不要把这次布局位移当成用户滑动
    document.dispatchEvent(new CustomEvent('momo:archive-filtered'));
  }

  /** 折叠 / 展开年份正文，返回本次动画的时长（ms），供侧栏高度在结束后对齐 */
  function slideYear(body: HTMLElement, expand: boolean): number {
    slides.get(body)?.cancel();
    slides.delete(body);
    body.style.removeProperty('height');
    body.style.removeProperty('overflow');

    if (expand) body.hidden = false;

    const from = expand ? 0 : body.getBoundingClientRect().height;
    const to = expand ? body.scrollHeight : 0;
    const duration = slideDuration(Math.abs(to - from));

    if (duration === 0) {
      body.hidden = !expand;
      syncAsideHeight();
      return 0;
    }

    if (expand) body.style.height = '0px';
    body.style.overflow = 'hidden';

    const animation = body.animate(
      [{ height: `${from}px` }, { height: `${to}px` }],
      { duration, easing: SLIDE_EASING },
    );
    slides.set(body, animation);
    animation.addEventListener(
      'finish',
      () => {
        slides.delete(body);
        body.style.removeProperty('height');
        body.style.removeProperty('overflow');
        if (!expand) body.hidden = true;
        syncAsideHeight();
      },
      { once: true },
    );
    return duration;
  }

  function toggleYear(year: string, button: HTMLElement): void {
    markInteracted();

    const collapsing = !collapsed.has(year);
    if (collapsing) collapsed.add(year);
    else collapsed.delete(year);
    button.setAttribute('aria-expanded', String(!collapsing));

    const body = document.getElementById(`archive-year-${year}`);
    const duration = body ? slideYear(body, !collapsing) : slideDuration();
    scheduleAsideSync(duration);
  }

  function syncUrl(): void {
    const url = new URL(window.location.href);
    if (selected.size > 0) url.searchParams.set('category', [...selected].join(','));
    else url.searchParams.delete('category');
    window.history.replaceState(
      { ...window.history.state, url: url.pathname + url.search },
      '',
      url,
    );
  }

  /** `?category=undefined` 是特例（只看未分类），`category=null` 忽略 */
  function readFromUrl(): Set<string> {
    const param = new URLSearchParams(window.location.search).get('category');
    if (param === 'undefined') return new Set(['undefined']);
    if (param && param !== 'null') return new Set(param.split(','));
    return new Set();
  }

  function toggleCategory(category: string | null): void {
    markInteracted();

    if (category === null) selected.clear();
    else if (selected.has(category)) selected.delete(category);
    else selected.add(category);

    syncUrl();
    applyFilter();
  }

  /** 首次交互后把 data-reveal 从行 / 年份标题上摘掉：筛掉再显示的旧行不再播入场动画 */
  function markInteracted(): void {
    if (interacted) return;
    interacted = true;
    for (const node of root.querySelectorAll<HTMLElement>('[data-reveal]')) {
      node.removeAttribute('data-reveal');
      node.removeAttribute('data-reveal-delay');
    }
  }

  /** 私密文章解锁后回填真实标题：构建期只能写占位文案，真实标题只存在于会话里 */
  function syncUnlockedTitles(): void {
    for (const row of root.querySelectorAll<HTMLElement>('[data-post-row][data-private="true"]')) {
      const source = row.dataset.source;
      if (!source) continue;

      const meta = readSessionMeta(source);
      if (!meta?.title) continue;

      const titleNode = row.querySelector<HTMLElement>('[data-post-title]');
      if (!titleNode || titleNode.textContent === meta.title) continue;

      // 锁图标也在里面：写 textContent 会一并移除
      titleNode.textContent = meta.title;
    }
  }

  function onCategoryClick(event: MouseEvent): void {
    const target = event.target as Element | null;
    if (target?.closest?.('[data-category-clear]')) {
      toggleCategory(null);
      return;
    }
    const chip = target?.closest?.('[data-category]');
    if (!(chip instanceof HTMLElement)) return;
    toggleCategory(chip.dataset.category ?? null);
  }

  function onYearToggleClick(event: MouseEvent): void {
    const target = event.target as Element | null;
    const button = target?.closest?.('.archive-year-toggle');
    if (!(button instanceof HTMLElement)) return;
    const year = button.dataset.yearToggle;
    if (!year) return;
    toggleYear(year, button);
  }

  function onPopState(): void {
    markInteracted();
    selected.clear();
    for (const category of readFromUrl()) selected.add(category);
    applyFilter();
  }

  function onResize(): void {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(syncAsideHeight, 100);
  }

  // ---- 首帧：按 URL 恢复筛选（与迁移前 onMount 的时机一致），并同步已解锁的私密标题 ----
  for (const category of readFromUrl()) selected.add(category);
  applyFilter();
  syncUnlockedTitles();
  window.setTimeout(syncAsideHeight, 0);

  root.addEventListener('click', onYearToggleClick);
  for (const categoryRoot of categoryRoots) categoryRoot.addEventListener('click', onCategoryClick);
  window.addEventListener('popstate', onPopState);
  window.addEventListener('resize', onResize);
  document.addEventListener(PRIVATE_UNLOCKED_EVENT, syncUnlockedTitles);

  if (typeof MutationObserver !== 'undefined') {
    mutationObserver = new MutationObserver(syncAsideHeight);
    mutationObserver.observe(root, { childList: true, subtree: true });
  }

  scope.__momoArchive = {
    cleanup() {
      root.removeEventListener('click', onYearToggleClick);
      for (const categoryRoot of categoryRoots) categoryRoot.removeEventListener('click', onCategoryClick);
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('resize', onResize);
      document.removeEventListener(PRIVATE_UNLOCKED_EVENT, syncUnlockedTitles);
      mutationObserver?.disconnect();
      mutationObserver = null;
      window.clearTimeout(resizeTimer);
      window.clearTimeout(asideTimer);
      for (const animation of rowAnimations.values()) animation.cancel();
      rowAnimations.clear();
      for (const animation of running) animation.cancel();
      running.clear();
      for (const animation of slides.values()) animation.cancel();
      slides.clear();
      for (const row of rows()) resetRowStyle(row);
    },
  };
}
