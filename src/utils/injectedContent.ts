/**
 * 解密后往正文里注入 HTML 的公共工具（私密文章整篇解锁 / 正文内加密块共用）。
 * innerHTML 插入的 <script> 不会执行，需要按原属性重建一遍；其它组件靠
 * `momo:content-injected` 事件重新初始化。
 */

/** 重新执行容器里的脚本：只处理 JS / module，JSON 之类的数据块原样跳过 */
export function runInjectedScripts(container: ParentNode): void {
    for (const old of Array.from(container.querySelectorAll('script'))) {
        const type = old.getAttribute('type') || '';
        if (type && !/javascript|module/i.test(type)) continue;
        const replacement = document.createElement('script');
        for (const attr of Array.from(old.attributes)) {
            replacement.setAttribute(attr.name, attr.value);
        }
        replacement.textContent = old.textContent;
        try {
            old.replaceWith(replacement);
        } catch {
            /* 单个脚本执行失败不应该阻断正文渲染 */
        }
    }
}

/** 广播「正文已注入」：剧透、LQIP、加密块等按需初始化（见 Markdown.astro / PrivateBlockUnlock.astro） */
export function notifyContentInjected(container: ParentNode): void {
    document.dispatchEvent(new CustomEvent('momo:content-injected', { detail: { container } }));
}
