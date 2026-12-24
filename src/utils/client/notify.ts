/**
 * 统一的提示输出。
 *
 * 评论组件常被嵌在第三方页面/沙箱 iframe 中，此时宿主页面可能拦截、覆盖
 * 甚至禁用 `alert`（部分环境下调用会直接抛错）。如果直接调用 alert，
 * 一次异常就会中断后续流程（例如提交成功后清空输入框、刷新列表）。
 * 这里统一包一层 try/catch，保证弹窗问题不会影响组件逻辑。
 *
 * `momo.init({ notify })` 可以选择提示方式：
 * - `'native'`（默认）：保持现有 `alert` / `confirm` 行为；
 * - `'toast'`：在 `document.body` 挂一个带 `aria-live` 的轻量 toast 容器；
 * - 自定义函数：`(message, kind) => void`，抛错同样会被吞掉，不影响组件流程。
 */

export type NotifyKind = 'info' | 'success' | 'error' | 'warning';
export type NotifyHandler = (message: string, kind?: NotifyKind) => void;
export type NotifyOption = 'native' | 'toast' | NotifyHandler;

const TOAST_DURATION = 5000;
let toastSeq = 0;

function safeWarn(...args: unknown[]): void {
  try {
    console.warn(...args);
  } catch {
    /* console 被宿主禁用时忽略 */
  }
}

/** 原生提示：alert 不可用时降级为 console.warn，保持原有行为与告警文案 */
function nativeNotify(message: string): void {
  try {
    alert(message);
  } catch (e) {
    console.warn('[momo-comment] alert is unavailable:', message, e);
  }
}

function getToastHost(): HTMLElement | null {
  if (typeof document === 'undefined' || !document.body) return null;
  let host = document.querySelector<HTMLElement>('[data-momo-toast-host]');
  if (!host) {
    host = document.createElement('div');
    host.setAttribute('data-momo-toast-host', '');
    host.className = 'momo-toast-host';
    host.setAttribute('role', 'region');
    host.setAttribute('aria-live', 'polite');
    host.setAttribute('aria-atomic', 'false');
    host.setAttribute('aria-label', 'Notifications');
    document.body.appendChild(host);
  }
  return host;
}

/** 创建一条 toast（供 `notify: 'toast'` 使用）；文本一律走 textContent，不拼 HTML */
export function showToast(message: string, kind: NotifyKind = 'info', press: boolean = true): void {
  const host = getToastHost();
  if (!host) return;

  toastSeq += 1;
  const toast = document.createElement('div');
  toast.className = `momo-toast momo-toast-${kind}`;
  if (!press) toast.classList.add('is-press-off');
  toast.setAttribute('data-test', 'momo-toast');
  toast.setAttribute('data-toast-id', String(toastSeq));
  toast.setAttribute('role', kind === 'error' ? 'alert' : 'status');

  const text = document.createElement('span');
  text.className = 'momo-toast-text';
  text.textContent = message;

  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'momo-toast-close';
  close.setAttribute('aria-label', 'Dismiss notification');
  close.textContent = '×';

  let timer: ReturnType<typeof setTimeout> | null = null;
  const remove = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    toast.remove();
  };
  close.addEventListener('click', remove);
  toast.addEventListener('keydown', (event) => {
    if ((event as KeyboardEvent).key === 'Escape') remove();
  });

  toast.append(text, close);
  host.appendChild(toast);
  timer = setTimeout(remove, TOAST_DURATION);
}

export function clearToasts(): void {
  if (typeof document === 'undefined') return;
  document.querySelectorAll('[data-momo-toast-host]').forEach((host) => host.remove());
}

/**
 * 输出提示。默认行为保持不变（`alert(message)`）；可以传 `'toast'` 或自定义函数。
 * 自定义函数抛错时只记录告警，不让提示打断提交/加载流程。
 */
export function notify(
  message: string,
  option: NotifyOption = 'native',
  kind: NotifyKind = 'info',
  press: boolean = true
): void {
  if (option === 'toast') {
    try {
      showToast(message, kind, press);
    } catch (e) {
      safeWarn('[momo-comment] toast is unavailable:', message, e);
    }
    return;
  }
  if (typeof option === 'function') {
    try {
      // 兼容历史「只接收一条消息」的宿主回调；声明了第二个参数时再附上类型
      if (option.length >= 2) option(message, kind);
      else option(message);
    } catch (e) {
      safeWarn('[momo-comment] notify handler failed:', message, e);
    }
    return;
  }
  nativeNotify(message);
}

/**
 * 确认框：原生模式继续走 `window.confirm`；自定义函数时把问题交给宿主，
 * 宿主若需要同步确认仍可自行调用 `window.confirm`。toast 模式无法阻塞确认，
 * 回落到原生 confirm 以保持“确认后继续”的调用语义。
 */
export function confirmNotify(message: string, option: NotifyOption = 'native'): boolean {
  if (typeof option === 'function') {
    try {
      if (option.length >= 2) option(message, 'warning');
      else option(message);
    } catch (e) {
      safeWarn('[momo-comment] notify handler failed:', message, e);
    }
    return false;
  }
  try {
    return typeof confirm === 'function' ? confirm(message) : false;
  } catch (e) {
    safeWarn('[momo-comment] confirm is unavailable:', message, e);
    return false;
  }
}
