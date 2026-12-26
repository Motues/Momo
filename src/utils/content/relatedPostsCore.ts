/**
 * 相关文章打分（纯函数，不依赖 Astro，便于单元测试）。
 *
 * 打分依据：「同分类 + 标题 / 描述词重叠」，不读取正文；
 * 候选不足或分数相同时按发布时间从新到旧补齐，保证文章底部能列出固定数量。
 */
import { cjkBigrams, latinTokens, normalizeText } from '../search/normalize.ts';

export interface RelatedPostCandidate {
    id: string;
    lang: string;
    title: string;
    description: string;
    category?: string;
    pubDate: Date;
    draft?: boolean;
    password?: string;
}

const TITLE_WEIGHT = 3;
const DESCRIPTION_WEIGHT = 1;
const CATEGORY_WEIGHT = 8;

/** 文本 → 词项权重（中文二元词 + 英文 / 数字词） */
function tokenWeights(text: string, weight: number): Map<string, number> {
    const weights = new Map<string, number>();
    const normalized = normalizeText(text ?? '');
    if (!normalized) return weights;
    const tokens = [...cjkBigrams(normalized), ...latinTokens(normalized)];
    for (const token of tokens) {
        if (!token) continue;
        weights.set(token, (weights.get(token) ?? 0) + weight);
    }
    return weights;
}

function overlapScore(left: Map<string, number>, right: Map<string, number>): number {
    let score = 0;
    for (const [token, weight] of left) {
        const other = right.get(token);
        if (other !== undefined) score += weight * other;
    }
    return score;
}

function isEligible(current: RelatedPostCandidate, candidate: RelatedPostCandidate): boolean {
    if (candidate.id === current.id) return false;
    if (candidate.lang !== current.lang) return false;
    if (candidate.draft) return false;
    if (candidate.password) return false;
    return true;
}

/**
 * 选出当前文章的 3 篇相关文章。
 * @param current 当前文章
 * @param candidates 全部候选项（可包含当前文章、草稿、私密、其它语言，函数会过滤）
 * @param limit 返回数量，默认 3
 */
export function rankRelatedPosts(
    current: RelatedPostCandidate,
    candidates: RelatedPostCandidate[],
    limit = 3,
): RelatedPostCandidate[] {
    if (limit <= 0) return [];

    const currentTitle = tokenWeights(current.title, TITLE_WEIGHT);
    const currentDescription = tokenWeights(current.description, DESCRIPTION_WEIGHT);
    const currentCategory = normalizeText(current.category ?? '');

    const scored = candidates.filter((candidate) => isEligible(current, candidate)).map((candidate) => {
        const titleScore = overlapScore(currentTitle, tokenWeights(candidate.title, TITLE_WEIGHT));
        const descriptionScore = overlapScore(
            currentDescription,
            tokenWeights(candidate.description, DESCRIPTION_WEIGHT),
        );
        const category = normalizeText(candidate.category ?? '');
        const categoryScore = currentCategory && category === currentCategory ? CATEGORY_WEIGHT : 0;
        return { candidate, score: titleScore + descriptionScore + categoryScore };
    });

    scored.sort(
        (a, b) =>
            b.score - a.score ||
            b.candidate.pubDate.getTime() - a.candidate.pubDate.getTime() ||
            a.candidate.id.localeCompare(b.candidate.id),
    );

    return scored.slice(0, limit).map((item) => item.candidate);
}
