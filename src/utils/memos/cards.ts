/**
 * 碎碎念卡片的折叠逻辑。
 *
 * 本地碎碎念在构建期渲染，远程（memos-api）由浏览器运行时追加，两条路径都要初始化，
 * 所以逻辑放在这里：组件脚本在页面初始化时调用，运行时脚本渲染完新卡片后再调用一次。
 */

/** 高于这个高度才折叠（px） */
const COLLAPSE_HEIGHT = 240;

// 换页时把观察器全部断开：卡片随 swup 容器一起被替换，留着只会拖住旧节点
const observers = new Set<ResizeObserver>();
let cleanupBound = false;

function bindCleanup() {
    if (cleanupBound || typeof document === 'undefined') return;
    cleanupBound = true;
    document.addEventListener('swup:visit:start', () => {
        observers.forEach((observer) => observer.disconnect());
        observers.clear();
    });
}

/** 初始化范围内尚未初始化的卡片（幂等：同一张卡片只绑定一次） */
export function setupMemoCards(scope: ParentNode = document): void {
    bindCleanup();

    scope.querySelectorAll<HTMLElement>('[data-memo-card]').forEach((card) => {
        // 同一个元素只初始化一次（卡片是 swup 新节点，换页后会重新进来）
        if (card.dataset.memoReady === '1') return;
        card.dataset.memoReady = '1';

        const body = card.querySelector<HTMLElement>('[data-memo-body]');
        const content = body?.querySelector<HTMLElement>('.memo-card-content');
        const toggle = card.querySelector<HTMLButtonElement>('[data-memo-toggle]');
        if (!body || !content || !toggle) return;

        let expanded = false;

        const fits = () => content.scrollHeight <= COLLAPSE_HEIGHT + 1;

        const setExpanded = (next: boolean) => {
            expanded = next;
            card.classList.toggle('memo-card--expanded', next);
            toggle.setAttribute('aria-expanded', String(next));
            toggle.textContent = (next ? card.dataset.lessLabel : card.dataset.moreLabel) ?? '';
        };

        toggle.addEventListener('click', () => {
            if (!expanded) {
                // 展开：先过渡到内容真实高度，动画结束再交给 none（内部还能继续长高）
                setExpanded(true);
                body.style.maxHeight = `${content.scrollHeight}px`;
                body.addEventListener(
                    'transitionend',
                    () => {
                        if (expanded) body.style.maxHeight = 'none';
                    },
                    { once: true },
                );
                return;
            }

            // 收起：把当前像素高度写回去，max-height 才有过渡起点
            body.style.maxHeight = `${content.scrollHeight}px`;
            void body.offsetHeight; // 强制一帧，否则浏览器会把两次赋值合并、没有过渡
            setExpanded(false);
            body.style.maxHeight = `${COLLAPSE_HEIGHT}px`;
        });

        const sync = () => {
            if (expanded) return;
            const collapsible = !fits();
            card.classList.toggle('memo-card--collapsible', collapsible);
            body.style.maxHeight = collapsible ? `${COLLAPSE_HEIGHT}px` : '';
        };

        // 图片 / 字体 / 公式加载完内容会变高，重新判断要不要折叠
        const observer = new ResizeObserver(sync);
        observer.observe(content);
        observers.add(observer);

        sync();
    });
}
