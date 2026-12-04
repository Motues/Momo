import { getCollection } from 'astro:content';
import type { CollectionEntry } from 'astro:content';

/** 一条碎碎念（本地数据源：src/content/memos） */
export type MemoEntry = CollectionEntry<'memos'>;

/** 文件名里的日期，允许同日多条：2022-05-17.md / 2022-05-17-2.md */
const FILE_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:-(\d+))?$/;

function fileName(entry: MemoEntry): string {
    return (entry.id.split('/').pop() ?? '').replace(/\.md$/, '');
}

/**
 * 发布时间：优先 frontmatter 的 `date`，否则取文件名（YYYY-MM-DD，可带 -N 后缀）。
 * 文件名不是日期（比如第三方平台的 id）时排到最后，而不是让构建失败。
 */
export function memoDate(entry: MemoEntry): Date {
    if (entry.data.date instanceof Date) return entry.data.date;

    const match = FILE_DATE.exec(fileName(entry));
    if (match) return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));

    return new Date(0);
}

/**
 * 同一天多条时的先后：文件名后缀 `-2`、`-3` 越大越新。
 * 没有后缀（或不是日期文件名）时为 0；frontmatter 带时间时由 `memoDate` 的毫秒值决定。
 */
export function memoSeq(entry: MemoEntry): number {
    const match = FILE_DATE.exec(fileName(entry));
    return match?.[4] ? Number(match[4]) : 0;
}

/** 读取全部碎碎念，按发布时间从新到旧；同一天内按文件名后缀从大到小 */
export async function getMemos(): Promise<MemoEntry[]> {
    const entries = await getCollection('memos');
    return [...entries].sort(
        (a, b) =>
            memoDate(b).getTime() - memoDate(a).getTime() ||
            memoSeq(b) - memoSeq(a) ||
            b.id.localeCompare(a.id),
    );
}
