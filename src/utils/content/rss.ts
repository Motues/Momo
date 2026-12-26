/**
 * 订阅源共用生成逻辑：每个语言一份 RSS / Atom / JSON Feed（/rss.xml、/atom.xml、/feed.json，
 * 以及 /<lang>/...）。条目用全文内容，站内链接与图片改写成绝对地址；
 * 私密文章排除、正文加密块替换在这里统一处理。RSS 在浏览器里用 XML + CSS 展示（public/rss.css）。
 */
import { getRssString } from '@astrojs/rss';
import { render } from 'astro:content';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import type { APIContext } from 'astro';
import { getBlogEntrySort } from './contentUtils';
import { parseDateInput } from './time';
import { profileConfig, siteConfig } from '@/config';
import { getSiteTitle } from '@utils/site/siteTitle';
import { absoluteUrl, bcp47, siteDescription } from '@utils/site/seo';
import { blogPostUrl } from '@utils/site/urlUtils';

/** 单个 feed 最多收录多少篇（只影响体积，全文很长） */
const MAX_ITEMS = 20;

/**
 * 正文内加密块（`:::encrypt`）：feed 里既不放锁条也不放密文 / 密码，换成一句提示。
 * 链接指向文章页，解锁逻辑只在那里。
 */
const ENCRYPT_BLOCK = /<momo-encrypt\b[\s\S]*?<\/momo-encrypt>/gi;
const ENCRYPTED_NOTE: Record<string, string> = {
    'zh-cn': '🔒 此处内容已加密，请到文章页解锁查看。',
    en: '🔒 This section is encrypted. Open the post to unlock it.',
};

/** 订阅源在浏览器里打开时的样式表：public/rss.css（跟站点一起部署） */
const STYLESHEET = `${import.meta.env.BASE_URL.replace(/\/+$/, '')}/rss.css`;

function withStylesheet(xml: string): string {
    const pi = `<?xml-stylesheet type="text/css" href="${STYLESHEET}"?>`;
    return /^<\?xml[^>]*\?>/.test(xml) ? xml.replace(/^<\?xml[^>]*\?>/, (decl) => decl + pi) : pi + xml;
}

/** 把正文 HTML 里的站内相对地址改成绝对地址，并清掉内联 <script> 与 data-search-* 属性 */
function absolutizeHtml(html: string, base: string): string {
    return html
        .replace(/<script\b[\s\S]*?<\/script>/gi, '')
        .replace(/\sdata-search-(?:anchor|heading)(?:="")?/g, '')
        .replace(/\s(src|href)="([^"]*)"/g, (match, attr: string, value: string) => {
            if (!value || /^(https?:|data:|mailto:|tel:|#)/i.test(value)) return match;
            try {
                return ` ${attr}="${new URL(value, base).href}"`;
            } catch {
                return match;
            }
        })
        .replace(/\ssrcset="([^"]*)"/g, (_match, set: string) => {
            const entries = set
                .split(',')
                .map((entry) => entry.trim())
                .filter(Boolean)
                .map((entry) => {
                    const [url, ...descriptor] = entry.split(/\s+/);
                    try {
                        return [new URL(url, base).href, ...descriptor].join(' ');
                    } catch {
                        return entry;
                    }
                });
            return ` srcset="${entries.join(', ')}"`;
        });
}

function stripSiteStyles(html: string): string {
    return html
        .replace(/<link\b[^>]*\brel\s*=\s*(?:"stylesheet"|'stylesheet'|stylesheet)[^>]*>/gi, '')
        .replace(/(<svg\b[\s\S]*?<\/svg>)|(\sstyle\s*=\s*(?:"[^"]*"|'[^']*'))/gi, (_match, svg?: string) => svg ?? '');
}

export interface FeedItem {
    title: string;
    pubDate: Date | string;
    updatedDate?: Date | string;
    description: string;
    content: string;
    categories?: string[];
    /** 站内相对地址，交给 @astrojs/rss 与 site 拼接 */
    link: string;
    /** 绝对地址，Atom / JSON Feed 使用 */
    url: string;
}

export interface FeedData {
    lang: string;
    site: string | URL;
    selfUrl: string;
    homeUrl: string;
    title: string;
    description: string;
    items: FeedItem[];
    lastBuild: Date;
}

function resolveDate(value: Date | string | undefined): Date | undefined {
    if (!value) return undefined;
    const date = value instanceof Date ? value : parseDateInput(value);
    return Number.isNaN(date.valueOf()) ? undefined : date;
}

/** 收集某个语言的全部 feed 条目（正文已经渲染为绝对地址 HTML） */
export async function collectFeed(context: APIContext, lang: string): Promise<FeedData> {
    // 私密文章不进任何 feed：全文渲染会绕过构建期加密，标题/摘要也不该出现在订阅里
    const posts = (await getBlogEntrySort(lang))
        .filter((post) => !post.data.password)
        .slice(0, MAX_ITEMS);
    const container = await AstroContainer.create();

    const items: FeedItem[] = [];
    for (const post of posts) {
        const link = blogPostUrl(lang, post.id);
        const pageUrl = absoluteUrl(link);

        let content = '';
        try {
            const { Content } = await render(post);
            content = stripSiteStyles(
                absolutizeHtml(await container.renderToString(Content), pageUrl)
                    // 加密块（密钥 + 明文占位）整段换掉，别让订阅源把正文 / 密码带出去
                    .replace(ENCRYPT_BLOCK, `<p>${ENCRYPTED_NOTE[lang] ?? ENCRYPTED_NOTE['zh-cn']}</p>`),
            );
        } catch (error) {
            // 单篇渲染失败不影响整个 feed：退化成摘要（description）
            console.warn(`[feed] 正文渲染失败，仅输出摘要：${post.id}`, error);
        }

        items.push({
            title: post.data.title,
            pubDate: post.data.pubDate,
            updatedDate: post.data.updatedDate,
            description: post.data.description,
            content,
            categories: post.data.category ? [post.data.category] : undefined,
            link,
            url: pageUrl,
        });
    }

    const site = context.site ?? siteConfig.rootSiteUrl ?? 'https://momo.motues.top';
    const selfUrl = new URL(context.url.pathname, site).href;
    const homeUrl = new URL(import.meta.env.BASE_URL || '/', site).href;
    // 站点最近一次更新的时间：优先最后修改时间，没有文章时退回构建时间
    const lastBuild = items.reduce<Date | undefined>((latest, item) => {
        for (const value of [item.updatedDate, item.pubDate]) {
            const time = resolveDate(value);
            if (time && (!latest || time > latest)) latest = time;
        }
        return latest;
    }, undefined) ?? new Date();

    return {
        lang,
        site,
        selfUrl,
        homeUrl,
        title: getSiteTitle(),
        description: siteDescription(lang) || profileConfig.description,
        items,
        lastBuild,
    };
}

export async function buildFeed(context: APIContext, lang: string) {
    const data = await collectFeed(context, lang);
    const xml = await getRssString({
        title: data.title,
        description: data.description,
        site: data.site,
        items: data.items.map((item) => ({
            title: item.title,
            pubDate: resolveDate(item.pubDate) ?? data.lastBuild,
            description: item.description,
            content: item.content,
            categories: item.categories,
            link: item.link,
        })),
        xmlns: { atom: 'http://www.w3.org/2005/Atom' },
        customData: [
            `<language>${bcp47(lang)}</language>`,
            `<lastBuildDate>${data.lastBuild.toUTCString()}</lastBuildDate>`,
            `<atom:link href="${data.selfUrl}" rel="self" type="application/rss+xml"/>`,
        ].join(''),
        trailingSlash: true,
    });

    return new Response(withStylesheet(xml), {
        headers: { 'Content-Type': 'application/xml' },
    });
}

function escapeXml(value: string): string {
    return value.replace(/[<>&'"]/g, (ch) =>
        ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[ch] as string,
    );
}

export async function buildAtomFeed(context: APIContext, lang: string) {
    const data = await collectFeed(context, lang);
    const entries = data.items.map((item) => {
        const published = resolveDate(item.pubDate);
        const updated = resolveDate(item.updatedDate) ?? published ?? data.lastBuild;
        const categories = (item.categories ?? [])
            .map((category) => `    <category term="${escapeXml(category)}"/>`) 
            .join('\n');
        return [
            '  <entry>',
            `    <title>${escapeXml(item.title)}</title>`,
            `    <link href="${escapeXml(item.url)}" rel="alternate" type="text/html"/>`,
            `    <id>${escapeXml(item.url)}</id>`,
            published ? `    <published>${published.toISOString()}</published>` : '',
            `    <updated>${updated.toISOString()}</updated>`,
            `    <summary>${escapeXml(item.description)}</summary>`,
            `    <content type="html">${escapeXml(item.content)}</content>`,
            categories,
            '  </entry>',
        ].filter(Boolean).join('\n');
    }).join('\n');

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="${escapeXml(bcp47(lang))}">
  <title>${escapeXml(data.title)}</title>
  <subtitle>${escapeXml(data.description)}</subtitle>
  <link href="${escapeXml(data.homeUrl)}" rel="alternate" type="text/html"/>
  <link href="${escapeXml(data.selfUrl)}" rel="self" type="application/atom+xml"/>
  <id>${escapeXml(data.homeUrl)}</id>
  <updated>${data.lastBuild.toISOString()}</updated>
  <author><name>${escapeXml(profileConfig.name)}</name></author>
${entries}
</feed>
`;
    return new Response(xml, {
        headers: { 'Content-Type': 'application/atom+xml; charset=utf-8' },
    });
}

export async function buildJsonFeed(context: APIContext, lang: string) {
    const data = await collectFeed(context, lang);
    const items = data.items.map((item) => {
        const published = resolveDate(item.pubDate);
        const updated = resolveDate(item.updatedDate);
        return {
            id: item.url,
            url: item.url,
            title: item.title,
            ...(item.description ? { summary: item.description } : {}),
            ...(item.content
                ? { content_html: item.content }
                : { content_text: item.description || item.title }),
            ...(published ? { date_published: published.toISOString() } : {}),
            ...(updated ? { date_modified: updated.toISOString() } : {}),
            ...(item.categories?.length ? { tags: item.categories } : {}),
        };
    });
    const json = {
        version: 'https://jsonfeed.org/version/1.1',
        title: data.title,
        home_page_url: data.homeUrl,
        feed_url: data.selfUrl,
        description: data.description,
        language: bcp47(lang),
        items,
    };
    return new Response(JSON.stringify(json, null, 2), {
        headers: { 'Content-Type': 'application/feed+json; charset=utf-8' },
    });
}
