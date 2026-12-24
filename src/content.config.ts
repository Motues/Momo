import { defineCollection } from 'astro:content';
import { z } from 'astro/zod'; 
import { glob } from "astro/loaders";
import { memoLoader } from './utils/memos/provider';
import { parseDateInput } from './utils/content/time';

// 文章日期：兼容旧版 YYYY-MM-DD，也接受带时分秒的日期（YYYY-MM-DD HH:mm:ss / ISO 8601）
const articleDate = z.preprocess(
    (value) => (value instanceof Date || typeof value === 'string' ? parseDateInput(value) : value),
    z.date(),
);

const blogCollection = defineCollection({
    loader: glob({ pattern: '**/[^_]*.md', base: "./src/content/blog" }),
    schema: z.object({
        title: z.string(),
        pubDate: articleDate,
        updatedDate: articleDate.optional(),
        draft: z.boolean().optional().default(false),
        description: z.string().optional().default(''),
        image: z.string().optional().default(''),
        slugId: z.string(),
        category: z.string().optional(),
        pinTop: z.number().optional().default(0),
        password: z.preprocess(
            (value) => (value === null || value === undefined ? undefined : String(value).trim()),
            z.string().min(1, 'the password cannot be empty.'),
        ).optional(),
    }),
})

const specCollection = defineCollection({
    loader: glob({ pattern: '**/[^_]*.md', base: "./src/content/spec" }),
})

const memosCollection = defineCollection({
    loader: memoLoader(),
    schema: z.object({
        date: z.coerce.date().optional(),
    }),
})

export const collections = {
    blog: blogCollection,
    spec: specCollection,
    memos: memosCollection,
}
