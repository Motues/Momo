/**
 * RSS 订阅源的共用生成逻辑：每个语言一个 feed（`/rss.xml`、`/<lang>/rss.xml`）。
 * 条目用 `content:encoded` 输出全文，站内链接与图片改写成绝对地址。
 * 浏览器里用 XML + CSS 展示（public/rss.css）。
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

/** 单个 feed 最多收录多少篇（只影响 XML 体积，全文很长） */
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

export async function buildFeed(context: APIContext, lang: string) {
    // 私密文章不进 RSS：全文渲染会绕过构建期加密，标题/摘要也不该出现在订阅里
    const posts = (await getBlogEntrySort(lang))
        .filter((post) => !post.data.password)
        .slice(0, MAX_ITEMS);
    const container = await AstroContainer.create();

    const items = [];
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
            console.warn(`[rss] 正文渲染失败，仅输出摘要：${post.id}`, error);
        }

        items.push({
            title: post.data.title,
            pubDate: post.data.pubDate,
            description: post.data.description,
            content,
            categories: post.data.category ? [post.data.category] : undefined,
            link,
        });
    }

    const site = context.site ?? siteConfig.rootSiteUrl ?? 'https://momo.motues.top';
    const selfUrl = new URL(context.url.pathname, site).href;
    // 站点最近一次更新的时间：优先最后修改时间，没有文章时退回构建时间
    const lastBuild = posts.reduce<Date | undefined>((latest, post) => {
        for (const value of [post.data.updatedDate, post.data.pubDate]) {
            if (!value) continue;
            const time = value instanceof Date ? value : parseDateInput(value);
            if (!Number.isNaN(time.valueOf()) && (!latest || time > latest)) latest = time;
        }
        return latest;
    }, undefined) ?? new Date();

    const xml = await getRssString({
        title: getSiteTitle(),
        description: siteDescription(lang) || profileConfig.description,
        site,
        items,
        xmlns: { atom: 'http://www.w3.org/2005/Atom' },
        customData: [
            `<language>${bcp47(lang)}</language>`,
            `<lastBuildDate>${new Date(lastBuild).toUTCString()}</lastBuildDate>`,
            `<atom:link href="${selfUrl}" rel="self" type="application/rss+xml"/>`,
        ].join(''),
        trailingSlash: true,
    });

    return new Response(withStylesheet(xml), {
        headers: { 'Content-Type': 'application/xml' },
    });
}
