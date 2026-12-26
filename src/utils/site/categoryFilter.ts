/**
 * 归档页分类筛选的地址读写。
 * 新链接统一用重复的 category 查询参数（URLSearchParams），避免分类名里的逗号与分隔符混淆；
 * 读取端在没有精确命中已知分类时，兼容旧版 `?category=a,b` 多选链接。
 */
import { localeUrl } from './urlUtils';

export const UNCATEGORIZED = 'undefined';

/** 分类筛选链接；string 视作单个分类，可迭代对象视作多选分类 */
export function categoryFilterUrl(lang: string, categories: string | Iterable<string>): string {
    const base = localeUrl(lang, '/archives/');
    const list = typeof categories === 'string' ? [categories] : [...categories];
    const params = new URLSearchParams();
    for (const category of list) {
        const value = category || UNCATEGORIZED;
        params.append('category', value);
    }
    const query = params.toString();
    return query ? `${base}?${query}` : base;
}

/** 从 location.search 读取分类筛选；known 用于消歧旧版逗号拼接的多选参数 */
export function readCategoryFilter(search: string, known?: ReadonlySet<string>): string[] {
    const params = new URLSearchParams(search);
    const values = params.getAll('category').filter((value) => value && value !== 'null');
    if (values.length === 1 && known && values[0].includes(',')) {
        const raw = values[0];
        if (!known.has(raw)) {
            const parts = raw.split(',').filter(Boolean);
            if (parts.length > 1 && parts.every((part) => known.has(part))) return parts;
        }
    }
    return values;
}
