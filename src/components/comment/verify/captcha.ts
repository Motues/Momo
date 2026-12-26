/**
 * 第三方人机验证（Turnstile / hCaptcha / Cap）的脚本加载与 widget 封装。
 * 后端在协议 v2 的挑战响应里用 provider 选择验证方式；
 * 脚本按 provider 懒加载并全局去重，加载失败后可移除脚本重试。
 */

export type CaptchaProvider = 'turnstile' | 'hcaptcha' | 'cap';
export type CaptchaWidgetId = string | number | HTMLElement;
export type CaptchaTheme = 'auto' | 'light' | 'dark';

export const DEFAULT_CAP_WIDGET_URL = 'https://cdn.jsdelivr.net/npm/cap-widget@0.1.69';

interface CaptchaApi {
  render: (container: HTMLElement, options: Record<string, unknown>) => string | number | undefined;
  remove?: (widgetId: string | number) => void;
}

interface CaptchaScriptConfig {
  src: string;
  globalName: string;
}

type ScriptCaptchaProvider = Exclude<CaptchaProvider, 'cap'>;

const SCRIPT_CONFIG: Record<ScriptCaptchaProvider, CaptchaScriptConfig> = {
  turnstile: {
    src: 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit',
    globalName: 'turnstile',
  },
  hcaptcha: {
    src: 'https://js.hcaptcha.com/1/api.js?render=explicit',
    globalName: 'hcaptcha',
  },
};

const pendingScripts = new Map<ScriptCaptchaProvider, Promise<void>>();
const pendingCapScripts = new Map<string, Promise<void>>();
const loadedCapScripts = new Set<string>();
const capWidgetCleanups = new WeakMap<HTMLElement, () => void>();

function getApi(provider: ScriptCaptchaProvider): CaptchaApi | undefined {
  const api = (window as any)[SCRIPT_CONFIG[provider].globalName];
  return api && typeof api.render === 'function' ? (api as CaptchaApi) : undefined;
}

/** 清掉脚本加载缓存与脚本标签（测试里模拟全新页面会话） */
export function resetCaptchaLoader(): void {
  pendingScripts.clear();
  pendingCapScripts.clear();
  loadedCapScripts.clear();
  document.querySelectorAll('script[data-momo-captcha]').forEach((el) => el.remove());
}

/** 读取宿主的当前主题：显式 data-theme 优先，否则跟随 prefers-color-scheme */
export function resolveCaptchaTheme(): CaptchaTheme {
  const declared =
    document.documentElement?.dataset?.theme || document.body?.dataset?.theme || '';
  if (declared === 'dark' || declared === 'light' || declared === 'auto') return declared;
  if (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  ) {
    return 'dark';
  }
  return 'auto';
}

function normalizeTurnstileLanguage(language: string): string {
  return String(language ?? '').toLowerCase().startsWith('en') ? 'en' : 'zh-cn';
}

function normalizeHcaptchaLanguage(language: string): string {
  return String(language ?? '').toLowerCase().startsWith('en') ? 'en' : 'zh-CN';
}

function resolveHcaptchaTheme(theme: CaptchaTheme): 'light' | 'dark' {
  if (theme === 'light' || theme === 'dark') return theme;
  return typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

/** 懒加载官方显式渲染脚本；同一 provider 的并发调用共享同一个脚本标签 */
export function loadCaptchaScript(provider: ScriptCaptchaProvider): Promise<CaptchaApi> {
  const existing = getApi(provider);
  if (existing) return Promise.resolve(existing);

  const pending = pendingScripts.get(provider);
  if (pending) {
    return pending.then(() => {
      const api = getApi(provider);
      if (!api) throw new Error(`${provider} API unavailable`);
      return api;
    });
  }

  const config = SCRIPT_CONFIG[provider];
  const promise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = config.src;
    script.async = true;
    script.dataset.momoCaptcha = provider;

    const cleanup = () => {
      script.removeEventListener('load', onLoad);
      script.removeEventListener('error', onError);
    };
    const fail = (error: Error) => {
      cleanup();
      script.remove();
      reject(error);
    };
    const onLoad = () => {
      cleanup();
      if (getApi(provider)) {
        resolve();
        return;
      }
      script.remove();
      reject(new Error(`${provider} API unavailable after script load`));
    };
    const onError = () => fail(new Error(`Failed to load ${provider} script`));

    script.addEventListener('load', onLoad);
    script.addEventListener('error', onError);
    (document.head || document.documentElement).appendChild(script);
  }).catch((error) => {
    pendingScripts.delete(provider);
    throw error;
  });

  pendingScripts.set(provider, promise);
  return promise.then(() => {
    const api = getApi(provider);
    if (!api) throw new Error(`${provider} API unavailable`);
    return api;
  });
}

/** 懒加载 Cap 组件脚本（同一 URL 全局去重，失败后移除脚本可重试） */
export function loadCapScript(src: string): Promise<void> {
  const url = String(src || '').trim() || DEFAULT_CAP_WIDGET_URL;
  if (loadedCapScripts.has(url)) return Promise.resolve();
  const pending = pendingCapScripts.get(url);
  if (pending) return pending;

  const promise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = url;
    script.async = true;
    script.dataset.momoCaptcha = 'cap';
    script.dataset.momoCapSrc = url;

    const cleanup = () => {
      script.removeEventListener('load', onLoad);
      script.removeEventListener('error', onError);
    };
    const onLoad = () => {
      cleanup();
      loadedCapScripts.add(url);
      resolve();
    };
    const onError = () => {
      cleanup();
      script.remove();
      reject(new Error('Failed to load cap widget script'));
    };
    script.addEventListener('load', onLoad);
    script.addEventListener('error', onError);
    (document.head || document.documentElement).appendChild(script);
  })
    .catch((error) => {
      pendingCapScripts.delete(url);
      throw error;
    })
    .finally(() => {
      pendingCapScripts.delete(url);
    });
  pendingCapScripts.set(url, promise);
  return promise;
}

export interface CaptchaRenderOptions {
  siteKey: string;
  /** Cap 站点 API 端点（`<实例>/<site-key>/`） */
  capEndpoint?: string;
  /** Cap 组件脚本地址；留空使用 DEFAULT_CAP_WIDGET_URL */
  capWidgetUrl?: string;
  theme?: CaptchaTheme;
  language?: string;
  onToken: (token: string) => void;
  onExpired: () => void;
  onError: (error?: unknown) => void;
}

/** 渲染 widget 并返回 widget id（移除时交回对应官方 API） */
async function renderCapWidget(
  container: HTMLElement,
  options: CaptchaRenderOptions
): Promise<CaptchaWidgetId> {
  const endpoint = String(options.capEndpoint ?? '').trim();
  if (!endpoint) throw new Error('Cap API endpoint is missing');
  const scriptUrl = String(options.capWidgetUrl ?? '').trim() || DEFAULT_CAP_WIDGET_URL;
  await loadCapScript(scriptUrl);

  const widget = document.createElement('cap-widget') as HTMLElement;
  widget.setAttribute('data-cap-api-endpoint', endpoint);
  const onSolve = (event: Event) => {
    const token = (event as CustomEvent)?.detail?.token;
    if (typeof token === 'string' && token) options.onToken(token);
  };
  const onError = (event: Event) => {
    options.onError((event as CustomEvent)?.detail ?? event);
  };
  widget.addEventListener('solve', onSolve);
  widget.addEventListener('error', onError);
  capWidgetCleanups.set(widget, () => {
    widget.removeEventListener('solve', onSolve);
    widget.removeEventListener('error', onError);
    widget.remove();
  });
  container.appendChild(widget);
  return widget;
}

export async function renderCaptcha(
  provider: CaptchaProvider,
  container: HTMLElement,
  options: CaptchaRenderOptions
): Promise<CaptchaWidgetId | undefined> {
  if (provider === 'cap') {
    return renderCapWidget(container, options);
  }
  const api = await loadCaptchaScript(provider);
  const theme = options.theme ?? resolveCaptchaTheme();
  const language = options.language ?? 'zh-cn';
  const callback = (token: string) => {
    if (typeof token === 'string' && token) options.onToken(token);
  };
  const expiredCallback = () => options.onExpired();
  const errorCallback = (error?: unknown) => options.onError(error);

  if (provider === 'turnstile') {
    return api.render(container, {
      sitekey: options.siteKey,
      action: 'momo_comment',
      theme,
      language: normalizeTurnstileLanguage(language),
      callback,
      'expired-callback': expiredCallback,
      'error-callback': errorCallback,
    });
  }

  return api.render(container, {
    sitekey: options.siteKey,
    theme: resolveHcaptchaTheme(theme),
    hl: normalizeHcaptchaLanguage(language),
    callback,
    'expired-callback': expiredCallback,
    'error-callback': errorCallback,
  });
}

/** 调用官方 remove 销毁 widget（容器清理由调用方负责） */
export function removeCaptchaWidget(
  provider: CaptchaProvider,
  widgetId: CaptchaWidgetId | undefined
): void {
  if (widgetId === undefined || widgetId === null) return;
  if (provider === 'cap') {
    if (typeof widgetId !== 'string' && typeof widgetId !== 'number') {
      const cleanup = capWidgetCleanups.get(widgetId);
      if (cleanup) cleanup();
      else widgetId.remove();
      capWidgetCleanups.delete(widgetId);
    }
    return;
  }
  const api = getApi(provider);
  if (!api || typeof api.remove !== 'function') return;
  if (typeof widgetId !== 'string' && typeof widgetId !== 'number') return;
  try {
    api.remove(widgetId);
  } catch (error) {
    console.warn('移除人机验证组件失败:', error);
  }
}
