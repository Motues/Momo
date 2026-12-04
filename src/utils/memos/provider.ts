/**
 * 碎碎念（memos）的数据源适配器。
 *
 * 内置两种数据源：
 *  - `local`：本地 Markdown，`src/content/memos/YYYY-MM-DD.md` 一个文件一条，
 *    文件名就是发布时间（也可以在 frontmatter 里写 `date` 覆盖），在构建期读取；
 *  - `memos-api`：自建 Memos（usememos）实例，**在浏览器里**调用 `/api/v1/memos`，
 *    不参与 Content Collection，因此新增碎碎念不需要重新构建。
 *
 * 接入其它平台时按三步走：
 *  1. 实现一个 MemoProvider：构建期数据源提供 `loader()`，运行时数据源把 `mode` 设为 `'runtime'`；
 *  2. 把它登记到下面的 MEMO_PROVIDERS；
 *  3. 把 `siteConfig.memos.provider` 改成它的 `name`，并打开 `siteConfig.memos.enable`。
 * 完整的 loader 示例见 `doc/config_zh-cn.md` 的「碎碎念（memos）」一节。
 */
import { glob } from 'astro/loaders';
import type { Loader } from 'astro/loaders';

import { siteConfig } from '../../config';

/** 数据源的取数时机：构建期走 Content Collection，运行时在浏览器里拉取 */
export type MemoProviderMode = 'build' | 'runtime';

/** 碎碎念数据源适配器 */
export interface MemoProvider {
    /** 唯一标识，与 siteConfig.memos.provider 对应 */
    name: string;
    /** build：构建期由 loader 写入 collection；runtime：页面脚本自行请求 */
    mode: MemoProviderMode;
    /** 构建期数据源必须提供；运行时数据源不需要 */
    loader?: () => Loader;
}

/** 本地 Markdown：一个文件一条碎碎念，文件名 YYYY-MM-DD（同日多条加 -2、-3 后缀） */
const localProvider: MemoProvider = {
    name: 'local',
    mode: 'build',
    loader: () =>
        glob({
            pattern: '**/[^_]*.md',
            base: './src/content/memos',
        }),
};

/** 自建 Memos 实例：运行时请求，配置见 siteConfig.memos.options */
const memosApiProvider: MemoProvider = {
    name: 'memos-api',
    mode: 'runtime',
};

/** 数据源登记表：key 必须与 provider.name 一致 */
export const MEMO_PROVIDERS: Record<string, MemoProvider> = {
    local: localProvider,
    'memos-api': memosApiProvider,
};

/** 关闭时的空 loader：清空条目、不读目录，也不会因为目录不存在刷「找不到文件」的警告 */
const emptyLoader: Loader = {
    name: 'memos-disabled',
    load: async ({ store }) => {
        store.clear();
    },
};

/** 当前配置的数据源；未注册的值直接抛错（构建失败总比悄悄回退到 local 好） */
export function memoProviderInfo(): { name: string; mode: MemoProviderMode } {
    const name = siteConfig.memos?.provider || 'local';
    const provider = MEMO_PROVIDERS[name];
    if (!provider) {
        throw new Error(
            `[memos] 未知的数据源 "${name}"，可选：${Object.keys(MEMO_PROVIDERS).join(', ') || '无'}`,
        );
    }
    return { name: provider.name, mode: provider.mode };
}

/** content 层实际使用的 loader：关闭 -> 空；运行时数据源 -> 空；构建期数据源 -> 它的 loader */
export function memoLoader(): Loader {
    if (siteConfig.memos?.enable !== true) return emptyLoader;

    const { name, mode } = memoProviderInfo();
    const provider = MEMO_PROVIDERS[name];
    if (mode === 'runtime' || !provider.loader) return emptyLoader;
    return provider.loader();
}
