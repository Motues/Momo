/**
 * 阅读偏好（字号 / 行高 / 正文宽度 / 代码块换行）。
 *
 * 偏好写在 localStorage，通过 <html data-reading-*> 属性驱动 CSS；
 * 首屏由 Layout 的内联脚本尽早恢复，避免刷新时先闪默认样式。
 * 本模块顶层不访问 window / document，构建期与 Node 单测都能直接 import。
 */

export const READING_PREFS_KEY = 'momo:reading-prefs';

export const READING_SIZE_OPTIONS = ['sm', 'md', 'lg', 'xl'] as const;
export const READING_LEADING_OPTIONS = ['compact', 'standard', 'relaxed'] as const;
export const READING_WIDTH_OPTIONS = ['narrow', 'standard', 'wide'] as const;

export type ReadingSize = (typeof READING_SIZE_OPTIONS)[number];
export type ReadingLeading = (typeof READING_LEADING_OPTIONS)[number];
export type ReadingWidth = (typeof READING_WIDTH_OPTIONS)[number];

export interface ReadingPrefs {
  size: ReadingSize;
  leading: ReadingLeading;
  width: ReadingWidth;
  codeWrap: boolean;
}

export const DEFAULT_READING_PREFS: ReadingPrefs = {
  size: 'md',
  leading: 'standard',
  width: 'standard',
  codeWrap: false,
};

export const READING_ATTRS = {
  size: 'data-reading-size',
  leading: 'data-reading-leading',
  width: 'data-reading-width',
  codeWrap: 'data-reading-code-wrap',
} as const;

function pickOption<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return typeof value === 'string' && (options as readonly string[]).includes(value) ? (value as T) : fallback;
}

/** 解析 localStorage 里的 JSON；非法字段逐项退回默认值 */
export function parseReadingPrefs(raw: string | null | undefined): ReadingPrefs {
  const fallback = { ...DEFAULT_READING_PREFS };
  if (!raw) return fallback;
  try {
    const value = JSON.parse(raw) as unknown;
    if (!value || typeof value !== 'object') return fallback;
    const record = value as Record<string, unknown>;
    return {
      size: pickOption(record.size, READING_SIZE_OPTIONS, fallback.size),
      leading: pickOption(record.leading, READING_LEADING_OPTIONS, fallback.leading),
      width: pickOption(record.width, READING_WIDTH_OPTIONS, fallback.width),
      codeWrap: record.codeWrap === true,
    };
  } catch {
    return fallback;
  }
}

export function serializeReadingPrefs(prefs: ReadingPrefs): string {
  return JSON.stringify({
    size: prefs.size,
    leading: prefs.leading,
    width: prefs.width,
    codeWrap: prefs.codeWrap === true,
  });
}

function defaultStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readReadingPrefs(storage: Storage | null = defaultStorage()): ReadingPrefs {
  if (!storage) return { ...DEFAULT_READING_PREFS };
  try {
    return parseReadingPrefs(storage.getItem(READING_PREFS_KEY));
  } catch {
    return { ...DEFAULT_READING_PREFS };
  }
}

export function saveReadingPrefs(prefs: ReadingPrefs, storage: Storage | null = defaultStorage()): void {
  if (!storage) return;
  try {
    storage.setItem(READING_PREFS_KEY, serializeReadingPrefs(prefs));
  } catch {
    /* 隐私模式 / 配额不足：只保留当前页面的即时效果 */
  }
}

export function clearReadingPrefs(storage: Storage | null = defaultStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(READING_PREFS_KEY);
  } catch {
    /* 同上 */
  }
}

export function isDefaultReadingPrefs(prefs: ReadingPrefs): boolean {
  return (
    prefs.size === DEFAULT_READING_PREFS.size &&
    prefs.leading === DEFAULT_READING_PREFS.leading &&
    prefs.width === DEFAULT_READING_PREFS.width &&
    prefs.codeWrap === DEFAULT_READING_PREFS.codeWrap
  );
}

type AttrTarget = Pick<HTMLElement, 'setAttribute' | 'removeAttribute'>;

export function applyReadingPrefs(
  prefs: ReadingPrefs,
  root: AttrTarget = document.documentElement,
): void {
  root.setAttribute(READING_ATTRS.size, prefs.size);
  root.setAttribute(READING_ATTRS.leading, prefs.leading);
  root.setAttribute(READING_ATTRS.width, prefs.width);
  root.setAttribute(READING_ATTRS.codeWrap, prefs.codeWrap ? 'on' : 'off');
}

export function clearReadingPrefsAttrs(root: AttrTarget = document.documentElement): void {
  root.removeAttribute(READING_ATTRS.size);
  root.removeAttribute(READING_ATTRS.leading);
  root.removeAttribute(READING_ATTRS.width);
  root.removeAttribute(READING_ATTRS.codeWrap);
}

/**
 * 生成首屏内联脚本：构建期把 key / 允许的档位写进去，页面 <head> 里立刻执行，
 * 避免刷新时先按默认字号渲染一帧再跳变。
 */
export function buildReadingBootScript(): string {
  const options = JSON.stringify({
    size: READING_SIZE_OPTIONS,
    leading: READING_LEADING_OPTIONS,
    width: READING_WIDTH_OPTIONS,
  });
  const defaults = JSON.stringify(DEFAULT_READING_PREFS);
  const attrs = JSON.stringify(READING_ATTRS);
  return (
    '(function(){try{' +
    'var raw=localStorage.getItem(' +
    JSON.stringify(READING_PREFS_KEY) +
    ');if(!raw)return;' +
    'var p=JSON.parse(raw)||{};' +
    'var o=' +
    options +
    ';var d=' +
    defaults +
    ';var a=' +
    attrs +
    ';var r=document.documentElement;' +
    'function pick(v,l,f){return l.indexOf(v)>=0?v:f}' +
    'r.setAttribute(a.size,pick(p.size,o.size,d.size));' +
    'r.setAttribute(a.leading,pick(p.leading,o.leading,d.leading));' +
    'r.setAttribute(a.width,pick(p.width,o.width,d.width));' +
    "r.setAttribute(a.codeWrap,p.codeWrap===true?'on':'off');" +
    '}catch(e){}})();'
  );
}
