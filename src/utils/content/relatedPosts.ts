import { getBlogEntrySort, type BlogEntryWithLocaleStatus } from './contentUtils';
import { blogPostUrl } from '@utils/site/urlUtils';
import { rankRelatedPosts, type RelatedPostCandidate } from './relatedPostsCore.ts';

/** 文章底部「相关文章」列表项 */
export interface RelatedPost {
    id: string;
    title: string;
    description: string;
    category?: string;
    pubDate: Date;
    url: string;
}

/**
 * 构建期计算当前文章的相关文章：
 * - 只选当前语言里真实存在的版本（不拿其它语言的 fallback 内容充数）；
 * - 草稿、私密文章、当前文章一律排除；
 * - 同分类 / 标题与描述词重叠优先，不足时用最近发布补齐。
 */
export async function getRelatedPosts(
    current: BlogEntryWithLocaleStatus,
    lang: string,
    limit = 3,
): Promise<RelatedPost[]> {
    const entries = await getBlogEntrySort(lang);
    const candidates: RelatedPostCandidate[] = entries
        .filter((entry) => !entry.isFallback)
        .map((entry) => toCandidate(entry, lang));

    const ranked = rankRelatedPosts(toCandidate(current, lang), candidates, limit);
    return ranked.map((item) => ({
        id: item.id,
        title: item.title,
        description: item.description,
        category: item.category,
        pubDate: item.pubDate,
        url: blogPostUrl(lang, item.id),
    }));
}

function toCandidate(entry: BlogEntryWithLocaleStatus, lang: string): RelatedPostCandidate {
    return {
        id: entry.id,
        lang,
        title: entry.data.title,
        description: entry.data.description ?? '',
        category: entry.data.category,
        pubDate: entry.data.pubDate,
        draft: entry.data.draft,
        password: entry.data.password,
    };
}
