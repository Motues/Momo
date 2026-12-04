/**
 * 解锁后把构建期写死的占位文案还原成真实内容。
 *
 * 构建产物里私密文章的标题 / 摘要只能是「需要密码访问」；解锁成功后正文组件会把
 * 真实文案写进当前标签页的 sessionStorage（见 @utils/private/privatePostClient），
 * 卡片、上下篇导航等静态区块在这里读回来替换，未解锁时保持占位。
 */

import { PRIVATE_UNLOCKED_EVENT, readSessionMeta, type PrivatePostMeta } from './privatePostClient';

export type PrivateUnlockedDetail = PrivatePostMeta & { source?: string };

/**
 * 处理当前页面里所有带 `data-private-source` 的条目：
 * 把 `[data-private-text="title" | "description"]` 换成真实文案，并移除 `[data-private-badge]`（锁图标等）。
 *
 * @param selector 条目选择器（如 `[data-private-card]`）
 * @param onRestored 单个条目还原后的回调（卡片用它同步封面 alt）
 */
export function restorePrivateItems(
    selector: string,
    onRestored?: (element: HTMLElement, meta: PrivatePostMeta) => void,
): void {
    for (const element of Array.from(document.querySelectorAll<HTMLElement>(selector))) {
        const source = element.dataset.privateSource;
        if (!source || element.dataset.privateRestored === '1') continue;

        const meta = readSessionMeta(source);
        if (!meta?.title) continue;
        element.dataset.privateRestored = '1';

        for (const node of element.querySelectorAll<HTMLElement>('[data-private-text="title"]')) {
            node.textContent = meta.title;
        }
        if (typeof meta.description === 'string') {
            for (const node of element.querySelectorAll<HTMLElement>('[data-private-text="description"]')) {
                node.textContent = meta.description;
            }
        }
        // 字数 / 阅读时间解锁前是 xx，这里按会话里的真实数字回填
        for (const key of ['words', 'minutes'] as const) {
            const value = meta[key];
            if (typeof value !== 'number') continue;
            for (const node of element.querySelectorAll<HTMLElement>(`[data-private-meta="${key}"]`)) {
                node.textContent = String(value);
            }
        }
        for (const node of element.querySelectorAll('[data-private-badge]')) {
            node.remove();
        }

        onRestored?.(element, meta);
    }
}

/**
 * 订阅解锁事件：解锁发生在文章页时列表通常不在当前页面，这里是为了同一页面内即时生效。
 * 模块只会执行一次，所以监听器也只注册一次，swup 换页后依然有效。
 */
export function subscribePrivateUnlock(handler: () => void): void {
    document.addEventListener(PRIVATE_UNLOCKED_EVENT, (event) => {
        const detail = (event as CustomEvent<PrivateUnlockedDetail>).detail;
        if (!detail?.source || !detail.title) return;
        handler();
    });
}
