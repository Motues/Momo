/**
 * 站内搜索的打分与摘要：简化 BM25（tf 饱和 + IDF），不做倒排表，查询时线性扫一遍。
 * 字段权重：页面级 标题 ×3 / 描述 ×1；正文块 标题路径 ×2 / 正文 ×1。
 */

import type { SearchHit, SearchIndexFile, SnippetPart } from '@/types/search';
import type { QueryAnalysis } from './normalize.ts';
import { analyzeQuery, isCjkChar, normalizeText } from './normalize.ts';

/** tf 饱和系数：出现 1 次约得 0.45，3 次约得 0.71 */
const K1 = 1.2;
/** 单篇最多展示几条 */
const PER_PAGE_LIMIT = 3;
/** 单次搜索最多展示几条 */
const TOTAL_LIMIT = 20;
/** 摘要最多高亮多少段，超出部分不再标 */
const MAX_MARKS = 24;

export interface PreparedPage {
    url: string;
    title: string;
    titleNorm: string;
    titleCompact: string;
    description: string;
    descNorm: string;
    /** 分类（只有文章页有） */
    category: string;
    /** 发布日期 YYYY-MM-DD（只有文章页有） */
    published: string;
    /** 标题拼音（索引里没有中文时为 null） */
    pyTitle: PreparedPinyin | null;
    /** 描述拼音 */
    pyDesc: PreparedPinyin | null;
}

/** 拼音文本：索引里存空格分隔的音节，查询时用压缩串 + 音节起点 */
export interface PreparedPinyin {
    /** 全部音节拼在一起，如 `zhongguo` */
    full: string;
    /** 首字母拼在一起，如 `zg` */
    initials: string;
    /** full 里每个音节的起始下标，避免 `an` 命中 `zhang` 这种跨音节误伤 */
    starts: number[];
    /** 每个音节对应的原文字符下标（音节与汉字的个数一一对应）；对不上时为空，只匹配不定位 */
    chars: number[];
}

interface PreparedDoc {
    kind: 'page' | 'block';
    page: number;
    anchor: string;
    /** 展示用标题路径 */
    trail: string;
    trailNorm: string;
    /** 展示用正文（页面级结果是 description） */
    text: string;
    bodyNorm: string;
    titleNorm: string;
    titleCompact: string;
    /** 标题 + 路径 + 正文，用于整串短语加成 */
    allNorm: string;
    /** 去掉空白的 allNorm，用于多词整串匹配 */
    compactNorm: string;
    /** 标题路径拼音 */
    pyTrail: PreparedPinyin | null;
    /** 正文拼音 */
    pyBody: PreparedPinyin | null;
}

export interface PreparedIndex {
    lang: string;
    pages: PreparedPage[];
    docs: PreparedDoc[];
}

/** 汉字连续段：与构建索引时的 HAN_RUN 保持一致，用来把音节映射回原文字符 */
const HAN_RUN = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+/g;

/**
 * 把索引里的拼音还原成可定位的结构。
 * 音节按汉字顺序一一对应，因此用原文里的汉字连续段重新数一遍，就能得到「第 n 个音节 = 第几个字符」。
 */
function preparePinyin(full?: string, initials?: string, text = ''): PreparedPinyin | null {
    if (!full) return null;

    const starts: number[] = [];
    const tokens: string[] = [];
    let compact = '';
    for (const token of full.split(' ')) {
        if (!token) continue;
        starts.push(compact.length);
        tokens.push(token);
        compact += token;
    }
    if (!compact) return null;

    // 原文里每个汉字的位置（按出现顺序）；数量与音节数不符时（生僻字被丢弃等）放弃定位
    const chars: number[] = [];
    for (const match of text.matchAll(HAN_RUN)) {
        const offset = match.index ?? 0;
        for (let i = 0; i < match[0].length; i += 1) chars.push(offset + i);
    }
    if (chars.length !== tokens.length) chars.length = 0;

    return {
        full: compact,
        initials: (initials || '').replace(/\s+/g, ''),
        starts,
        chars,
    };
}

/** 把索引文件预处理成查询时直接扫的结构（每页加载只做一次） */
export function prepareIndex(file: SearchIndexFile): PreparedIndex {
    const pages: PreparedPage[] = file.pages.map((page) => {
        const titleNorm = normalizeText(page.t || '');
        const descNorm = normalizeText(page.d || '');
        return {
            url: page.u,
            title: page.t,
            titleNorm,
            titleCompact: titleNorm.replace(/\s+/g, ''),
            description: page.d || '',
            descNorm,
            category: page.c || '',
            published: page.p || '',
            pyTitle: preparePinyin(page.pt, page.pi, page.t),
            pyDesc: preparePinyin(page.pd, page.di, page.d || ''),
        };
    });

    const docs: PreparedDoc[] = [];

    // 页面级结果：搜文章标题 / 描述；锚点为空，落到文章顶部
    pages.forEach((page, index) => {
        const allNorm = `${page.titleNorm} ${page.descNorm}`.trim();
        docs.push({
            kind: 'page',
            page: index,
            anchor: '',
            trail: '',
            trailNorm: '',
            text: page.description,
            bodyNorm: page.descNorm,
            titleNorm: page.titleNorm,
            titleCompact: page.titleCompact,
            allNorm,
            compactNorm: allNorm.replace(/\s+/g, ''),
            pyTrail: null,
            pyBody: null,
        });
    });

    for (const block of file.blocks) {
        const page = pages[block.p];
        if (!page) continue;

        const trail = block.h || '';
        const trailNorm = normalizeText(trail);
        const bodyNorm = normalizeText(block.x || '');
        if (!bodyNorm && !trailNorm) continue;

        const allNorm = `${page.titleNorm} ${trailNorm} ${bodyNorm}`.trim();
        docs.push({
            kind: 'block',
            page: block.p,
            anchor: block.a || '',
            trail,
            trailNorm,
            text: block.x || '',
            bodyNorm,
            titleNorm: page.titleNorm,
            titleCompact: page.titleCompact,
            allNorm,
            compactNorm: allNorm.replace(/\s+/g, ''),
            pyTrail: preparePinyin(block.ph, block.hi, trail),
            pyBody: preparePinyin(block.px, block.xi, block.x || ''),
        });
    }

    return { lang: file.lang, pages, docs };
}

/** 转义正则里的特殊字符（英文 term 用于词边界匹配） */
function escapeRegExp(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 中文 / 非拉丁文本的不重叠计数 */
function countAll(haystack: string, needle: string): number {
    if (!haystack || !needle) return 0;
    let count = 0;
    let index = 0;
    while ((index = haystack.indexOf(needle, index)) !== -1) {
        count++;
        index += needle.length;
    }
    return count;
}

/**
 * 英文计数：按词边界；prefix 为真时只要求词首一致（搜索词打了一半也能命中）。
 * 普通模式带一层很轻的后缀匹配（s / es / ed / d / ing / ly），4 个字母以下不做。
 */
function countWord(haystack: string, word: string, prefix: boolean): number {
    if (!haystack || !word) return 0;
    const suffix = word.length >= 4 ? '(?:s|es|ed|d|ing|ly)?(?![a-z0-9])' : '(?![a-z0-9])';
    const end = prefix ? '' : suffix;
    const re = new RegExp(`(^|[^a-z0-9])${escapeRegExp(word)}${end}`, 'g');
    let count = 0;
    while (re.exec(haystack)) count++;
    return count;
}

function countTerm(haystack: string, term: string, prefix: boolean): number {
    return isCjkChar(term[0] || '') ? countAll(haystack, term) : countWord(haystack, term, prefix);
}

/** 一个 term 在文档三个字段里的加权词频 */
function fieldTf(doc: PreparedDoc, term: string, prefix: boolean): number {
    const titleWeight = doc.kind === 'page' ? 3 : 0;
    const trailWeight = doc.kind === 'page' ? 0 : 2;
    const title = countTerm(doc.titleNorm, term, prefix) * titleWeight;
    const trail = countTerm(doc.trailNorm, term, prefix) * trailWeight;
    const body = countTerm(doc.bodyNorm, term, prefix);
    return title + trail + body;
}

function saturation(tf: number): number {
    return tf / (tf + K1);
}

function idf(df: number, total: number): number {
    return Math.max(0, Math.log(1 + (total - df + 0.5) / (df + 0.5)));
}

interface ScoredDoc {
    doc: PreparedDoc;
    score: number;
    latinMatched: number;
    cjkMatched: number;
}

/**
 * 搜索：先按严格条件（英文全中 + 中文至少 60% 的二元词）筛，一条都没有时自动放宽。
 * 纯拉丁查询在普通匹配也没结果时，再按「全拼 / 首字母」搜一次中文内容。
 * `categories` 非空时只在这些分类的页面里搜（搜索弹窗的分类胶囊）。
 */
export function search(
    index: PreparedIndex,
    rawQuery: string,
    options: { prefix?: boolean; categories?: string[] } = {},
): SearchHit[] {
    const analysis = analyzeQuery(rawQuery);
    if (!analysis) return [];

    const categories = options.categories?.length ? options.categories : undefined;
    let hits = run(index, analysis, options.prefix === true, categories);
    // 英文词打了一半（如 sear → search）：严格匹配无结果时再按词首匹配一次
    if (hits.length === 0 && !options.prefix && analysis.latin.some((term) => term.length >= 3)) {
        hits = run(index, analysis, true, categories);
    }
    if (hits.length === 0) {
        const pinyinQuery = pinyinQueryOf(analysis);
        if (pinyinQuery) hits = runPinyin(index, pinyinQuery, categories);
    }
    return hits;
}

/** 索引里出现过的分类（按名称排序，去掉空值） */
export function indexCategories(index: PreparedIndex): string[] {
    return [...new Set(index.pages.map((page) => page.category).filter(Boolean))].sort();
}

/** 最近发布的文章页（没有日期的页面排最后），用于「没有结果时」的推荐 */
export function recentPages(index: PreparedIndex, limit = 4): PreparedPage[] {
    return [...index.pages]
        .filter((page) => page.title)
        .sort((a, b) => (b.published || '').localeCompare(a.published || ''))
        .slice(0, limit);
}

/** 纯拉丁查询转成拼音串：中英混排时走普通搜索，不参与拼音回退 */
function pinyinQueryOf(analysis: QueryAnalysis): string | null {
    if (analysis.cjk.length > 0 || analysis.latin.length === 0) return null;
    // ü 统一成 v（和索引一致）；顺带剥掉声调，guān 也能按 guan 查
    const terms = analysis.latin.map((term) =>
        term
            .normalize('NFC')
            .replace(/ü/g, 'v')
            .normalize('NFD')
            .replace(/\p{M}/gu, ''),
    );
    if (terms.some((term) => !/^[a-z]+$/.test(term))) return null;
    const query = terms.join('');
    return query.length >= 2 ? query : null;
}

/** 全拼匹配：必须从某个音节开头匹配，`an` 不会命中 `zhang` */
function pinyinFullMatch(text: PreparedPinyin, query: string): boolean {
    for (const start of text.starts) {
        if (text.full.startsWith(query, start)) return true;
    }
    return false;
}

/** 合并重叠 / 相邻的字符区间（左闭右开） */
function mergeRanges(ranges: Array<[number, number]>): Array<[number, number]> {
    if (ranges.length < 2) return ranges;
    ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const merged: Array<[number, number]> = [ranges[0]];
    for (let i = 1; i < ranges.length; i += 1) {
        const last = merged[merged.length - 1];
        const range = ranges[i];
        if (range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
        else merged.push(range);
    }
    return merged;
}

/**
 * 拼音 / 首字母命中在原文字符上的区间。
 * 全拼从音节开头锚定、按音节吃满查询，首字母一个字符对应一个音节；
 * 索引里的音节与汉字对不上（chars 为空）时只能匹配、无法定位。
 */
function pinyinRanges(text: PreparedPinyin, query: string): Array<[number, number]> {
    const { chars } = text;
    if (!query || chars.length < text.starts.length) return [];

    const ranges: Array<[number, number]> = [];

    for (let syllable = 0; syllable < text.starts.length; syllable += 1) {
        const start = text.starts[syllable];
        if (!text.full.startsWith(query, start)) continue;
        // 查询可能停在音节中间，但它覆盖到的汉字整个高亮
        let end = syllable;
        while (end < text.starts.length - 1 && text.starts[end + 1] - start < query.length) end += 1;
        // 逐字标记再合并：中间隔着标点 / 英文时不会被连成一整段
        for (let i = syllable; i <= end; i += 1) {
            const char = chars[i];
            if (char !== undefined) ranges.push([char, char + 1]);
        }
    }

    let cursor = 0;
    let index = 0;
    while ((index = text.initials.indexOf(query, cursor)) !== -1) {
        for (let i = index; i < index + query.length; i += 1) {
            const char = chars[i];
            if (char !== undefined) ranges.push([char, char + 1]);
        }
        cursor = index + 1;
    }

    return mergeRanges(ranges);
}

function pinyinStrength(
    text: PreparedPinyin | null,
    query: string,
    fullWeight: number,
    initialsWeight: number,
): number {
    if (!text) return 0;
    let score = 0;
    if (pinyinFullMatch(text, query)) score = fullWeight;
    if (text.initials.includes(query)) score = Math.max(score, initialsWeight);
    return score;
}

/** 正文没有可定位的命中时，截一段作为上下文 */
function excerpt(text: string, max = 140): string {
    const clean = text.replace(/\s+/g, ' ').trim();
    return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

interface PinyinGroup {
    pageIndex: number;
    page: PreparedPage;
    pageScore: number;
    blocks: Array<{ doc: PreparedDoc; score: number }>;
}

/** 拼音 / 首字母搜索：页面标题、描述、标题路径与正文分别加权 */
function runPinyin(index: PreparedIndex, query: string, categories?: string[]): SearchHit[] {
    const { pages } = index;
    const allowedPages = categories
        ? new Set(pages.map((page, i) => (categories.includes(page.category) ? i : -1)).filter((i) => i >= 0))
        : null;

    const blocksByPage = new Map<number, PreparedDoc[]>();
    for (const doc of index.docs) {
        if (doc.kind !== 'block' || !doc.anchor) continue;
        if (allowedPages && !allowedPages.has(doc.page)) continue;
        const list = blocksByPage.get(doc.page);
        if (list) list.push(doc);
        else blocksByPage.set(doc.page, [doc]);
    }

    const groups: PinyinGroup[] = [];
    pages.forEach((page, pageIndex) => {
        if (allowedPages && !allowedPages.has(pageIndex)) return;

        const pageScore =
            pinyinStrength(page.pyTitle, query, 12, 8.5) +
            pinyinStrength(page.pyDesc, query, 5, 3.5);

        const blocks = (blocksByPage.get(pageIndex) || [])
            .map((doc) => ({
                doc,
                score:
                    pinyinStrength(doc.pyTrail, query, 7, 5.5) +
                    pinyinStrength(doc.pyBody, query, 3, 2),
            }))
            .filter((item) => item.score > 0)
            .sort((a, b) => b.score - a.score)
            .slice(0, 2);

        if (pageScore <= 0 && blocks.length === 0) return;
        groups.push({ pageIndex, page, pageScore, blocks });
    });

    const groupScore = (group: PinyinGroup) => Math.max(group.pageScore, group.blocks[0]?.score || 0);
    groups.sort((a, b) => groupScore(b) - groupScore(a) || a.pageIndex - b.pageIndex);

    const hits: SearchHit[] = [];
    const lengthBoost = 1 + Math.min(query.length, 12) * 0.04;

    for (const group of groups) {
        // 标题是分组头共用的，每个命中都带上同一份切片，渲染时直接把命中字标出来
        const titleParts = pinyinSnippet(group.page.title, group.page.pyTitle, query, false);

        // 有正文命中时不再单独返回页面级命中：组头已经是标题，避免重复一行
        if (group.blocks.length === 0) {
            hits.push({
                url: group.page.url,
                page: group.pageIndex,
                pageUrl: group.page.url,
                title: group.page.title,
                trail: '',
                parts: pinyinSnippet(group.page.description, group.page.pyDesc, query),
                titleParts,
                score: group.pageScore * lengthBoost,
                anchor: '',
            });
        } else {
            for (const { doc, score } of group.blocks) {
                const bodyParts = pinyinSnippet(doc.text, doc.pyBody, query);
                const text = excerpt(doc.text || doc.trail);
                hits.push({
                    url: group.page.url + `#${doc.anchor}`,
                    page: group.pageIndex,
                    pageUrl: group.page.url,
                    title: group.page.title,
                    trail: doc.trail,
                    // 正文没有命中（只是标题路径命中）时仍给一段上下文，命中位置由路径高亮指出
                    parts: bodyParts.length > 0 ? bodyParts : text ? [{ text, hit: false }] : [],
                    titleParts,
                    trailParts: pinyinSnippet(doc.trail, doc.pyTrail, query, false),
                    score: score * lengthBoost,
                    anchor: doc.anchor,
                });
            }
        }
        if (hits.length >= TOTAL_LIMIT) break;
    }

    return hits.slice(0, TOTAL_LIMIT);
}

interface RecommendationFields {
    page: PreparedPage;
    title: string;
    desc: string;
    category: string;
    trails: string;
    intro: string;
}

/** 推荐用的加权词频：标题 > 分类 > 描述 / 小标题 > 正文开头 */
function recommendationTf(fields: RecommendationFields, term: string): number {
    const prefix = !isCjkChar(term[0] || '') && term.length >= 3;
    return (
        countTerm(fields.title, term, prefix) * 3 +
        countTerm(fields.desc, term, prefix) * 1.5 +
        countTerm(fields.category, term, prefix) * 2 +
        countTerm(fields.trails, term, prefix) * 1.5 +
        countTerm(fields.intro, term, prefix) * 0.5
    );
}

/**
 * 没有搜索结果时的推荐：按查询词与每篇页面（标题 / 分类 / 小标题 / 正文开头）的
 * TF-IDF 相似度排序，纯前端、零网络请求。完全不重叠时回退到最近发布的文章。
 */
export function recommendPages(index: PreparedIndex, rawQuery: string, limit = 4): PreparedPage[] {
    const analysis = analyzeQuery(rawQuery);
    if (!analysis) return recentPages(index, limit);

    const blocksByPage = new Map<number, PreparedDoc[]>();
    for (const doc of index.docs) {
        if (doc.kind !== 'block') continue;
        const list = blocksByPage.get(doc.page);
        if (list) list.push(doc);
        else blocksByPage.set(doc.page, [doc]);
    }

    const fields: RecommendationFields[] = index.pages.map((page, pageIndex) => {
        const docs = blocksByPage.get(pageIndex) || [];

        let trails = '';
        const seenTrails = new Set<string>();
        for (const doc of docs) {
            if (!doc.trailNorm || seenTrails.has(doc.trailNorm)) continue;
            seenTrails.add(doc.trailNorm);
            trails += ` ${doc.trailNorm}`;
            if (trails.length >= 800) break;
        }

        let intro = '';
        for (const doc of docs) {
            if (intro.length >= 1600) break;
            intro += ` ${doc.bodyNorm}`;
        }

        return {
            page,
            title: page.titleNorm,
            desc: page.descNorm,
            category: normalizeText(page.category),
            trails,
            intro: intro.slice(0, 1800),
        };
    });

    const terms = analysis.terms.slice(0, 24);
    const total = fields.length;
    const df = new Map<string, number>();
    for (const term of terms) {
        let count = 0;
        for (const field of fields) {
            if (recommendationTf(field, term) > 0) count++;
        }
        df.set(term, count);
    }

    const phrase = analysis.phrase;
    const scored: Array<{ page: PreparedPage; score: number }> = [];

    for (const field of fields) {
        if (!field.page.title) continue;

        let score = 0;
        for (const term of terms) {
            const tf = recommendationTf(field, term);
            if (tf <= 0) continue;
            score += idf(df.get(term) || 0, total) * saturation(tf);
        }
        if (score <= 0) continue;

        if (phrase.length >= 2) {
            const compact = `${field.title} ${field.desc} ${field.trails} ${field.intro}`.replace(/\s+/g, '');
            if (compact.includes(phrase)) score *= 1.5;
            if (field.category && (field.category.includes(phrase) || phrase.includes(field.category))) {
                score *= 1.4;
            }
        }

        // 长文天然会有更多词命中，按正文长度做一次温和归一化
        score /= Math.sqrt(1 + (field.intro.length + field.trails.length) / 1200);
        scored.push({ page: field.page, score });
    }

    scored.sort(
        (a, b) =>
            b.score - a.score ||
            (b.page.published || '').localeCompare(a.page.published || ''),
    );

    const result = scored.slice(0, limit).map((item) => item.page);
    // 相关文章不足时用最近发布补齐，保证空结果页不至于只剩一句话
    if (result.length < limit) {
        for (const page of recentPages(index, limit)) {
            if (result.includes(page)) continue;
            result.push(page);
            if (result.length >= limit) break;
        }
    }

    return result;
}

function run(
    index: PreparedIndex,
    analysis: QueryAnalysis,
    prefix: boolean,
    categories?: string[],
): SearchHit[] {
    const { pages } = index;
    // 分类筛选：先定好允许的页面集合，逐文档扫时跳过其他页面
    const allowedPages = categories
        ? new Set(pages.map((page, i) => (categories.includes(page.category) ? i : -1)).filter((i) => i >= 0))
        : null;
    const docs = allowedPages ? index.docs.filter((doc) => allowedPages.has(doc.page)) : index.docs;
    if (docs.length === 0) return [];

    // 第一遍：文档频率（IDF）
    const df = new Map<string, number>();
    for (const term of analysis.terms) {
        let count = 0;
        for (const doc of docs) {
            if (fieldTf(doc, term, prefix) > 0) count++;
        }
        df.set(term, count);
    }

    const total = docs.length;
    const scored: ScoredDoc[] = [];

    // 第二遍：逐文档打分
    for (const doc of docs) {
        let score = 0;
        let latinMatched = 0;
        let cjkMatched = 0;

        for (const term of analysis.latin) {
            const tf = fieldTf(doc, term, prefix);
            if (tf <= 0) continue;
            latinMatched++;
            score += idf(df.get(term) || 0, total) * saturation(tf);
        }

        for (const term of analysis.cjk) {
            const tf = fieldTf(doc, term, prefix);
            if (tf <= 0) continue;
            cjkMatched++;
            score += idf(df.get(term) || 0, total) * saturation(tf);
        }

        if (score <= 0) continue;

        // 整串连续命中（中文尤其明显）算强信号，加权
        if (analysis.phrase.length >= 2 && analysis.phrase.length <= 200 && doc.compactNorm.includes(analysis.phrase)) {
            score *= 1.6;
        }

        // 页面标题里直接含查询串：排在「正文里顺便提到」的前面
        if (doc.kind === 'page' && analysis.phrase.length >= 2 && doc.titleCompact.includes(analysis.phrase)) {
            score *= 2;
        }

        scored.push({ doc, score, latinMatched, cjkMatched });
    }

    if (scored.length === 0) return [];

    // 严格条件：英文 term 全中；中文二元词至少覆盖 60%，但最多只要求 12 个
    const latinAll = analysis.latin.length;
    const minCjk = analysis.cjk.length <= 1
        ? analysis.cjk.length
        : Math.min(12, Math.max(2, Math.ceil(analysis.cjk.length * 0.6)));

    let pool = scored.filter(
        (item) => item.latinMatched === latinAll && item.cjkMatched >= minCjk,
    );

    // 没有严格命中时放宽：任意命中一个 term 即可。
    // ⚠️ 不能要求「英文至少中一个」：查询里不存在的英文词会把中文命中全部挡掉。
    if (pool.length === 0) {
        pool = scored.filter((item) => item.latinMatched + item.cjkMatched >= 1);
    }

    if (pool.length === 0) return [];

    pool.sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        // 同分时页面级结果排前面（通常是标题直接命中）
        if (a.doc.kind !== b.doc.kind) return a.doc.kind === 'page' ? -1 : 1;
        return a.doc.page - b.doc.page;
    });

    const hits: SearchHit[] = [];
    const perPage = new Map<number, number>();
    const seen = new Set<string>();

    for (const item of pool) {
        const { doc } = item;
        const key = `${doc.page}#${doc.anchor}`;
        if (seen.has(key)) continue;
        seen.add(key);

        const count = perPage.get(doc.page) || 0;
        if (count >= PER_PAGE_LIMIT) continue;
        perPage.set(doc.page, count + 1);

        const page = pages[doc.page];
        hits.push({
            url: page.url + (doc.anchor ? `#${doc.anchor}` : ''),
            page: doc.page,
            pageUrl: page.url,
            title: page.title,
            trail: doc.trail,
            parts: buildSnippet(doc, analysis.terms),
            score: item.score,
            anchor: doc.anchor,
        });

        if (hits.length >= TOTAL_LIMIT) break;
    }

    return hits;
}

/**
 * 拼音命中时的摘要：拼音已经映射回原文汉字，直接在原文上截取并高亮，
 * 不再退回「一段没有标记的上下文」。
 */
function pinyinSnippet(source: string, py: PreparedPinyin | null, query: string, clamp = true): SnippetPart[] {
    if (!source || !py) return [];
    const ranges = pinyinRanges(py, query);
    if (ranges.length === 0) return [];

    const [first] = ranges;
    const radius = 34;
    let start = clamp ? Math.max(0, first[0] - radius) : 0;
    let end = clamp ? Math.min(source.length, first[1] + radius) : source.length;

    // 去掉首尾空白，区间跟着平移
    while (start < end && /\s/.test(source[start])) start += 1;
    while (end > start && /\s/.test(source[end - 1])) end -= 1;

    // 别把英文 / 路径从中间截断：切点两侧都是拉丁字符时退到最近的空白
    if (clamp && start > 0) {
        while (start < end && /[a-z0-9_./-]/i.test(source[start]) && /[a-z0-9_./-]/i.test(source[start - 1])) start += 1;
    }
    if (clamp && end < source.length) {
        while (end > start && /[a-z0-9_./-]/i.test(source[end - 1]) && /[a-z0-9_./-]/i.test(source[end])) end -= 1;
    }
    while (start < end && /\s/.test(source[start])) start += 1;
    if (start >= end) return [];

    const parts: SnippetPart[] = [];
    let cursor = start;
    let marks = 0;
    for (const [rawFrom, rawTo] of ranges) {
        if (marks >= MAX_MARKS) break;
        const from = Math.max(rawFrom, start);
        const to = Math.min(rawTo, end);
        if (to <= from) continue;
        if (from > cursor) parts.push({ text: source.slice(cursor, from), hit: false });
        parts.push({ text: source.slice(from, to), hit: true });
        cursor = to;
        marks += 1;
    }
    if (cursor < end) parts.push({ text: source.slice(cursor, end), hit: false });
    if (parts.length === 0) return [];

    if (clamp && start > 0) parts.unshift({ text: '…', hit: false });
    if (clamp && end < source.length) parts.push({ text: '…', hit: false });
    return parts;
}

/**
 * 生成摘要：以最早命中的 term 为中心截一段，命中处切成 hit 片段。
 * 中文上下文窄一点（34），英文宽一点（90）并把边界推到空格，避免从半个单词开始。
 */
function buildSnippet(doc: PreparedDoc, terms: string[]): SnippetPart[] {
    // 正文块可能只是标题路径命中，摘要改展示标题路径，避免出现无高亮的无关正文
    const candidates = (doc.kind === 'block' ? [doc.text, doc.trail] : [doc.text]).filter(Boolean);
    const source = (
        candidates.find((candidate) => {
            const lower = candidate.toLowerCase();
            return terms.some((term) => lower.includes(term));
        }) || candidates[0] || ''
    ).trim();
    if (!source) return [];

    const lower = source.toLowerCase();
    let pos = -1;
    let matchLength = 0;

    for (const term of terms) {
        const index = lower.indexOf(term);
        if (index >= 0 && (pos < 0 || index < pos)) {
            pos = index;
            matchLength = term.length;
        }
    }

    // 页面级结果只有标题命中时不再展示无关的描述（标题已经在上方了）
    if (pos < 0 && doc.kind === 'page') return [];

    const cjk = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/.test(source);
    const radius = cjk ? 34 : 90;

    let start = pos >= 0 ? Math.max(0, pos - radius) : 0;
    let end = pos >= 0
        ? Math.min(source.length, pos + Math.max(matchLength, 1) + radius)
        : Math.min(source.length, radius * 2);

    if (!cjk && start > 0) {
        const space = source.indexOf(' ', start);
        if (space !== -1 && space < pos) start = space + 1;
    }
    if (!cjk && end < source.length) {
        const space = source.lastIndexOf(' ', end);
        if (space > pos + matchLength) end = space;
    }

    const raw = source.slice(start, end).trim();
    if (!raw) return [];

    // 找出摘要里所有 term 的位置（英文按原样、不区分大小写），合并重叠区间
    const ranges: Array<[number, number]> = [];
    const haystack = raw.toLowerCase();
    for (const term of terms) {
        if (!term) continue;
        let from = 0;
        let index = 0;
        while ((index = haystack.indexOf(term, from)) !== -1) {
            ranges.push([index, index + term.length]);
            from = index + Math.max(1, term.length);
        }
    }

    const merged = mergeRanges(ranges);

    const parts: SnippetPart[] = [];
    let cursor = 0;
    let marks = 0;
    for (const [from, to] of merged) {
        if (marks >= MAX_MARKS) break;
        if (from > cursor) parts.push({ text: raw.slice(cursor, from), hit: false });
        parts.push({ text: raw.slice(from, to), hit: true });
        cursor = to;
        marks++;
    }
    if (cursor < raw.length) parts.push({ text: raw.slice(cursor), hit: false });

    if (parts.length > 0) {
        if (start > 0) parts.unshift({ text: '…', hit: false });
        if (end < source.length) parts.push({ text: '…', hit: false });
    }

    return parts;
}
