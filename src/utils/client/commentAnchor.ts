/**
 * 评论锚点相关的小工具：URL hash（`#comment-123`）解析、定位滚动与高亮。
 * 高亮只闪作者/时间那一行（`[data-comment-head]`），与父评论跳转保持同一套样式契约。
 */

const COMMENT_HASH_PATTERN = /^#comment-(.+)$/;

/** 从 URL hash 中解析评论 id（`#comment-123` → `'123'`） */
export function readCommentHashId(hash?: string): string | null {
  const raw = typeof hash === 'string' ? hash : typeof window !== 'undefined' ? window.location.hash : '';
  const match = COMMENT_HASH_PATTERN.exec(raw || '');
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

/** 生成单条评论的可分享锚点地址（保留当前页面 path/query，只改 hash） */
export function commentAnchorHref(id: string | number): string {
  return `#comment-${id}`;
}

/** 把当前地址的 hash 更新为 `#comment-id`（不重复压栈，失败时忽略） */
export function setCommentHash(id: string | number): void {
  if (typeof window === 'undefined') return;
  const hash = commentAnchorHref(id);
  try {
    if (window.history && typeof window.history.replaceState === 'function') {
      window.history.replaceState(null, '', hash);
      if (window.location.hash === hash) return;
    }
  } catch {
    /* 某些沙箱禁止 history 操作，继续走 location.hash */
  }
  try {
    window.location.hash = hash;
  } catch {
    /* 忽略 */
  }
}

/**
 * 定位并高亮某条评论。
 * @returns 找到目标元素返回 true，否则 false（调用方可以据此决定是否继续翻页加载）
 */
export function highlightCommentElement(
  id: string | number,
  options: { scroll?: boolean; flash?: boolean } = {}
): boolean {
  if (typeof document === 'undefined') return false;
  const target = document.getElementById(`comment-${id}`);
  if (!target) return false;

  if (options.scroll !== false && typeof target.scrollIntoView === 'function') {
    try {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch {
      /* 某些宿主环境不支持 scrollIntoView，忽略即可 */
    }
  }

  if (options.flash !== false) {
    const head = target.querySelector<HTMLElement>('[data-comment-head]') ?? target;
    head.classList.add('highlight-flash');
    setTimeout(() => head.classList.remove('highlight-flash'), 2000);
  }
  return true;
}
