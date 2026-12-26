/**
 * 弹窗 / 抽屉 / 灯箱共用的焦点与背景惰性工具。
 */

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[contenteditable="true"]',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

/** 范围内当前可 Tab 到的元素，按 DOM 顺序 */
export function getFocusable(root: ParentNode): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) => element.getClientRects().length > 0,
  );
}

/** 处理 Tab / Shift+Tab：焦点在容器内首尾循环，容器外时拉回第一项 */
export function trapTabKey(event: KeyboardEvent, root: HTMLElement): void {
  if (event.key !== 'Tab') return;
  const items = getFocusable(root);
  if (items.length === 0) {
    event.preventDefault();
    return;
  }
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  if (!root.contains(active)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  } else if (event.shiftKey && active === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
}

/**
 * 打开覆盖层时让同一祖先链上的其他分支惰性化（背景不可聚焦 / 不可被读屏访问），
 * 保持 root 自身及其祖先链可用。返回还原函数，只撤销本次设置过的 inert。
 */
export function inertBackground(root: HTMLElement): () => void {
  const changed: HTMLElement[] = [];
  const skipTags = new Set(['SCRIPT', 'STYLE', 'LINK', 'META', 'TEMPLATE']);
  let node: HTMLElement | null = root;
  while (node && node !== document.body && node.parentElement) {
    const parent: HTMLElement = node.parentElement;
    for (const sibling of Array.from(parent.children)) {
      if (sibling === node || !(sibling instanceof HTMLElement)) continue;
      if (skipTags.has(sibling.tagName) || sibling.hasAttribute('inert')) continue;
      sibling.setAttribute('inert', '');
      changed.push(sibling);
    }
    node = parent;
  }
  let restored = false;
  return () => {
    if (restored) return;
    restored = true;
    for (const element of changed) element.removeAttribute('inert');
  };
}
