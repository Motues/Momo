/**
 * 阅读偏好（字号 / 行高 / 正文宽度 / 字体 / 字间距 / 段间距 / 首行缩进 / 代码块换行 / 两端对齐）。
 *
 * 偏好写在 localStorage，首屏由 Layout 的内联脚本还原为 <html> 的行内 CSS 变量
 * （--momo-reading-font-size / --momo-reading-line-height / --momo-reading-width /
 *   --momo-reading-letter-spacing / --momo-reading-paragraph-spacing）
 * 与 data-reading-* 属性；数值字段都带范围与步进，非法值逐项回退默认值。
 * 行高、字间距、段间距对外以 em 为单位，写回 CSS 时也是 em 字符串。
 * 本模块顶层不访问 window / document，构建期与 Node 单测都能直接 import。
 */

export const READING_PREFS_KEY = 'momo:reading-prefs';

/** 偏好结构版本：旧缓存没有 v，读入时按旧默认值迁移（行宽统一为数值、正文保持两端对齐） */
export const READING_PREFS_VERSION = 2;

/** 行宽默认值，与 variables.css 的 --momo-reading-width 默认值一致 */
export const DEFAULT_READING_WIDTH = 776;

export const READING_RANGES = {
    size: { min: 12, max: 24, step: 1, precision: 0 },
    leading: { min: 1.4, max: 2.4, step: 0.1, precision: 2 },
    width: { min: 480, max: 1000, step: 20, precision: 0 },
    letterSpacing: { min: 0, max: 0.2, step: 0.01, precision: 2 },
    paragraphSpacing: { min: 0.4, max: 2, step: 0.1, precision: 2 },
} as const;

export type ReadingNumericKey = keyof typeof READING_RANGES;

/** 旧版档位值与数值的对应关系，读取旧缓存时自动迁移 */
export const LEGACY_READING_SIZE = { sm: 15, md: 16, lg: 18, xl: 20 } as const;
export const LEGACY_READING_LEADING = { compact: 1.6, standard: 1.75, relaxed: 1.9 } as const;
export const LEGACY_READING_WIDTH = { narrow: 640, standard: DEFAULT_READING_WIDTH, wide: 900 } as const;

export const READING_FONTS = ['serif', 'sans', 'kai'] as const;
export type ReadingFont = (typeof READING_FONTS)[number];

export interface ReadingPrefs {
    /** 正文字号，单位 px */
    size: number;
    /** 行高，单位 em（1.75 即 1.75 倍字号） */
    leading: number;
    /** 文章页正文宽度，单位 px */
    width: number;
    /** 正文字体：宋体 / 系统无衬线 / 系统楷体 */
    font: ReadingFont;
    /** 字间距，单位 em */
    letterSpacing: number;
    /** 段间距，单位 em */
    paragraphSpacing: number;
    codeWrap: boolean;
    justify: boolean;
    indent: boolean;
}

export const DEFAULT_READING_PREFS: ReadingPrefs = {
    size: 16,
    leading: 1.75,
    width: DEFAULT_READING_WIDTH,
    font: 'serif',
    letterSpacing: 0,
    paragraphSpacing: 0.8,
    codeWrap: false,
    justify: true,
    indent: false,
};

export const READING_ATTRS = {
    font: 'data-reading-font',
    codeWrap: 'data-reading-code-wrap',
    justify: 'data-reading-justify',
    indent: 'data-reading-indent',
} as const;

export const READING_STYLE_VARS = {
    size: '--momo-reading-font-size',
    leading: '--momo-reading-line-height',
    width: '--momo-reading-width',
    letterSpacing: '--momo-reading-letter-spacing',
    paragraphSpacing: '--momo-reading-paragraph-spacing',
} as const;

function roundTo(value: number, precision: number): number {
    const factor = 10 ** precision;
    return Math.round(value * factor) / factor;
}

function toFiniteNumber(value: unknown): number | null {
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (typeof value === 'string' && value.trim() !== '') {
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : null;
    }
    return null;
}

function hasOwn(record: object, key: string): boolean {
    return Object.prototype.hasOwnProperty.call(record, key);
}

function legacyValue<T>(raw: unknown, map: Record<string, T>): T | undefined {
    return typeof raw === 'string' && hasOwn(map, raw) ? map[raw] : undefined;
}

export function parseReadingFont(value: unknown): ReadingFont {
    return typeof value === 'string' && (READING_FONTS as readonly string[]).includes(value)
        ? (value as ReadingFont)
        : DEFAULT_READING_PREFS.font;
}

/** 把数值夹到范围内并按字段精度取整 */
export function clampReadingValue(key: ReadingNumericKey, value: number): number {
    const range = READING_RANGES[key];
    const clamped = Math.min(range.max, Math.max(range.min, value));
    return roundTo(clamped, range.precision);
}

/** 按步进取下一个 / 上一个对齐值；不要求在步进网格上的初始值（如 1.75）先对齐再移动 */
export function stepReadingValue(key: ReadingNumericKey, value: number, direction: 1 | -1): number {
    const range = READING_RANGES[key];
    const stepsFromMin = (value - range.min) / range.step;
    const eps = 1e-9;
    const index = direction > 0
        ? Math.floor(stepsFromMin + eps) + 1
        : Math.ceil(stepsFromMin - eps) - 1;
    return clampReadingValue(key, range.min + index * range.step);
}

/** 面板 / 步进使用的当前数值 */
export function getReadingNumericValue(prefs: ReadingPrefs, key: ReadingNumericKey): number {
    return prefs[key];
}

/** 解析 localStorage 里的 JSON；数值越界时夹到范围内，旧版档位字符串自动映射，非法字段逐项回退默认值 */
export function parseReadingPrefs(raw: string | null | undefined): ReadingPrefs {
    const fallback = { ...DEFAULT_READING_PREFS };
    if (!raw) return fallback;
    try {
        const value = JSON.parse(raw) as unknown;
        if (!value || typeof value !== 'object') return fallback;
        const record = value as Record<string, unknown>;

        let size = fallback.size;
        const legacySize = legacyValue(record.size, LEGACY_READING_SIZE);
        if (legacySize !== undefined) {
            size = legacySize;
        } else {
            const parsed = toFiniteNumber(record.size);
            if (parsed !== null) size = clampReadingValue('size', parsed);
        }

        let leading = fallback.leading;
        const legacyLeading = legacyValue(record.leading, LEGACY_READING_LEADING);
        if (legacyLeading !== undefined) {
            leading = legacyLeading;
        } else {
            const parsed = toFiniteNumber(record.leading);
            if (parsed !== null) leading = clampReadingValue('leading', parsed);
        }

        let width = fallback.width;
        const legacyWidth = legacyValue(record.width, LEGACY_READING_WIDTH);
        if (legacyWidth !== undefined) {
            width = clampReadingValue('width', legacyWidth);
        } else {
            const parsed = toFiniteNumber(record.width);
            if (parsed !== null) width = clampReadingValue('width', parsed);
        }

        let letterSpacing = fallback.letterSpacing;
        const parsedLetterSpacing = toFiniteNumber(record.letterSpacing);
        if (parsedLetterSpacing !== null) {
            letterSpacing = clampReadingValue('letterSpacing', parsedLetterSpacing);
        }

        let paragraphSpacing = fallback.paragraphSpacing;
        const parsedParagraphSpacing = toFiniteNumber(record.paragraphSpacing);
        if (parsedParagraphSpacing !== null) {
            paragraphSpacing = clampReadingValue('paragraphSpacing', parsedParagraphSpacing);
        }

        // 旧版“两端对齐”开关实际没有生效，正文始终按两端对齐渲染；读旧缓存时统一按开启迁移，
        // 保证升级后第一眼仍是原来的排版，之后再由用户主动切换。
        const currentVersion = toFiniteNumber(record.v) === READING_PREFS_VERSION;

        return {
            size,
            leading,
            width,
            font: parseReadingFont(record.font),
            letterSpacing,
            paragraphSpacing,
            codeWrap: record.codeWrap === true,
            justify: currentVersion ? record.justify === true : true,
            indent: record.indent === true,
        };
    } catch {
        return fallback;
    }
}

export function serializeReadingPrefs(prefs: ReadingPrefs): string {
    return JSON.stringify({
        v: READING_PREFS_VERSION,
        size: clampReadingValue('size', prefs.size),
        leading: clampReadingValue('leading', prefs.leading),
        width: clampReadingValue('width', prefs.width),
        font: parseReadingFont(prefs.font),
        letterSpacing: clampReadingValue('letterSpacing', prefs.letterSpacing),
        paragraphSpacing: clampReadingValue('paragraphSpacing', prefs.paragraphSpacing),
        codeWrap: prefs.codeWrap === true,
        justify: prefs.justify === true,
        indent: prefs.indent === true,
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
        prefs.font === DEFAULT_READING_PREFS.font &&
        prefs.letterSpacing === DEFAULT_READING_PREFS.letterSpacing &&
        prefs.paragraphSpacing === DEFAULT_READING_PREFS.paragraphSpacing &&
        prefs.codeWrap === DEFAULT_READING_PREFS.codeWrap &&
        prefs.justify === DEFAULT_READING_PREFS.justify &&
        prefs.indent === DEFAULT_READING_PREFS.indent
    );
}

type StyleTarget = Pick<CSSStyleDeclaration, 'setProperty' | 'removeProperty'>;
type AttrTarget = Pick<HTMLElement, 'setAttribute' | 'removeAttribute'>;
export type ReadingRoot = AttrTarget & { style: StyleTarget };

export function applyReadingPrefs(
    prefs: ReadingPrefs,
    root: ReadingRoot = document.documentElement,
): void {
    const size = clampReadingValue('size', prefs.size);
    const leading = clampReadingValue('leading', prefs.leading);
    const width = clampReadingValue('width', prefs.width);
    const letterSpacing = clampReadingValue('letterSpacing', prefs.letterSpacing);
    const paragraphSpacing = clampReadingValue('paragraphSpacing', prefs.paragraphSpacing);
    root.style.setProperty(READING_STYLE_VARS.size, `${size}px`);
    root.style.setProperty(READING_STYLE_VARS.leading, `${leading}em`);
    root.style.setProperty(READING_STYLE_VARS.width, `${width}px`);
    root.style.setProperty(READING_STYLE_VARS.letterSpacing, `${letterSpacing}em`);
    root.style.setProperty(READING_STYLE_VARS.paragraphSpacing, `${paragraphSpacing}em`);
    root.setAttribute(READING_ATTRS.font, parseReadingFont(prefs.font));
    root.setAttribute(READING_ATTRS.codeWrap, prefs.codeWrap ? 'on' : 'off');
    root.setAttribute(READING_ATTRS.justify, prefs.justify ? 'on' : 'off');
    root.setAttribute(READING_ATTRS.indent, prefs.indent ? 'on' : 'off');
}

export function clearReadingPrefsAttrs(root: ReadingRoot = document.documentElement): void {
    root.style.removeProperty(READING_STYLE_VARS.size);
    root.style.removeProperty(READING_STYLE_VARS.leading);
    root.style.removeProperty(READING_STYLE_VARS.width);
    root.style.removeProperty(READING_STYLE_VARS.letterSpacing);
    root.style.removeProperty(READING_STYLE_VARS.paragraphSpacing);
    root.removeAttribute(READING_ATTRS.font);
    root.removeAttribute(READING_ATTRS.codeWrap);
    root.removeAttribute(READING_ATTRS.justify);
    root.removeAttribute(READING_ATTRS.indent);
}

/**
 * 生成首屏内联脚本：构建期把 key / 版本 / 范围 / 字体 / 旧档位映射写进去，页面 <head> 里立刻执行，
 * 脚本里的解析逻辑与 parseReadingPrefs 保持一致，避免刷新时先按默认字号渲染一帧再跳变。
 */
export function buildReadingBootScript(): string {
    const config = JSON.stringify({
        key: READING_PREFS_KEY,
        version: READING_PREFS_VERSION,
        defaults: DEFAULT_READING_PREFS,
        ranges: READING_RANGES,
        fonts: READING_FONTS,
        legacy: {
            size: LEGACY_READING_SIZE,
            leading: LEGACY_READING_LEADING,
            width: LEGACY_READING_WIDTH,
        },
        attrs: READING_ATTRS,
        vars: READING_STYLE_VARS,
    });
    return (
        '(function(){try{' +
        'var c=' + config + ';' +
        'var raw=localStorage.getItem(c.key);if(!raw)return;' +
        'var src=JSON.parse(raw)||{};' +
        'var d=c.defaults;' +
        'var own=function(o,k){return Object.prototype.hasOwnProperty.call(o,k)};' +
        'var round=function(n,p){var f=Math.pow(10,p);return Math.round(n*f)/f};' +
        'var clamp=function(k,n){var r=c.ranges[k];return round(Math.min(r.max,Math.max(r.min,n)),r.precision)};' +
        'var num=function(k,v){if(typeof v==="number"){return isFinite(v)?clamp(k,v):d[k]}if(typeof v==="string"&&v.trim()!==""){var n=Number(v);if(isFinite(n))return clamp(k,n)}return d[k]};' +
        'var legacy=function(v,map){return typeof v==="string"&&own(map,v)?map[v]:undefined};' +
        'var s0=legacy(src.size,c.legacy.size),s=s0===undefined?num("size",src.size):s0;' +
        'var l0=legacy(src.leading,c.legacy.leading),l=l0===undefined?num("leading",src.leading):l0;' +
        'var w0=legacy(src.width,c.legacy.width),w=w0===undefined?num("width",src.width):w0;' +
        'var ls=num("letterSpacing",src.letterSpacing);' +
        'var ps=num("paragraphSpacing",src.paragraphSpacing);' +
        'var f=c.fonts.indexOf(src.font)>=0?src.font:d.font;' +
        'var current=src.v===c.version;' +
        'var el=document.documentElement,st=el.style;' +
        'st.setProperty(c.vars.size,s+"px");' +
        'st.setProperty(c.vars.leading,l+"em");' +
        'st.setProperty(c.vars.width,w+"px");' +
        'st.setProperty(c.vars.letterSpacing,ls+"em");' +
        'st.setProperty(c.vars.paragraphSpacing,ps+"em");' +
        'el.setAttribute(c.attrs.font,f);' +
        'el.setAttribute(c.attrs.codeWrap,src.codeWrap===true?"on":"off");' +
        'el.setAttribute(c.attrs.justify,(current?src.justify===true:true)?"on":"off");' +
        'el.setAttribute(c.attrs.indent,src.indent===true?"on":"off");' +
        '}catch(e){}})();'
    );
}
