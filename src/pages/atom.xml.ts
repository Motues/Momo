import type { APIContext } from 'astro';
import { i18nConfig, } from '../config';
import { buildAtomFeed } from '../utils/content/rss';

/** 默认语言的 Atom 订阅源：/atom.xml */
export async function GET(context: APIContext) {
    return buildAtomFeed(context, i18nConfig.defaultLanguage);
}
