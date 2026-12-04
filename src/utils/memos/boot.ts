/**
 * 远程碎碎念的启动器。
 *
 * 页面自己的 `<script>` 在 swup 容器之外，从站内跳到 /memos/ 时不会重新执行，
 * 所以这段逻辑挂在 Layout 的全局脚本里：每次 page-load 检查有没有运行时容器，
 * 只有真的存在 `[data-memos-runtime]` 时才按需加载 `runtime.ts`（local 数据源不会下载它）。
 */
import { registerPageInit } from '@utils/client/pageInit';

registerPageInit(() => {
    if (!document.querySelector('[data-memos-runtime]')) return;
    void import('./runtime');
});
