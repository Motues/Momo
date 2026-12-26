import type { APIContext } from 'astro';
import { i18nConfig } from '../config';
import { buildJsonFeed } from '../utils/content/rss';

/** 默认语言的 JSON Feed：/feed.json */
export async function GET(context: APIContext) {
    return buildJsonFeed(context, i18nConfig.defaultLanguage);
}
