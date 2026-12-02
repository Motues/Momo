<script>
	import { onMount } from 'svelte';
	import { spring } from 'svelte/motion';
	import { siteConfig } from "@/config";
	import i18nit from '@i18n/translation'
	import { subscribeScroll } from '@utils/scrollBus';
	import { collectHeadings } from '@utils/headings';

	let { headings = [], language,} = $props();
	const t = $derived(i18nit(language));

	// 私密文章的标题在密文里，构建期 headings 是空的：解锁后由 momo:content-injected
	// 从正文 DOM 重建。props 在 Svelte 5 里只读，所以用内部 state 承接，空时回落到 props。
	let injectedHeadings = $state([]);
	let sourceHeadings = $derived(injectedHeadings.length > 0 ? injectedHeadings : headings);

	let tocVisible = $state(false);
	let activeIndex = $state(-1);
	let tocListElement = $state(null);

	// 弹簧：索引位置连续过渡
	const focusSpring = spring(-1, {
		stiffness: 0.12,
		damping: 0.7
	});

	// 同步动画索引（Svelte 5 的 spring 没有 jump()，瞬间到位要用 set(value, { instant: true })）
	$effect(() => {
		focusSpring.set(activeIndex);
	});

	let minDepth = $derived(sourceHeadings.length > 0 ? Math.min(...sourceHeadings.map(h => h.depth)) : 0);
	let maxDepth = $derived(minDepth + (siteConfig?.toc?.depth || 2));
	let filteredHeadings = $derived(sourceHeadings.filter(h => h.depth < maxDepth));

	// 目录内部自动滚动 
	function autoScrollTOC(index) {
		if (tocListElement) {
			const items = tocListElement.querySelectorAll('a');
			const activeItem = items[index];
			if (activeItem) {
				const containerHeight = tocListElement.clientHeight;
				const targetScroll = activeItem.offsetTop - containerHeight / 2 + (activeItem.clientHeight / 2);
				tocListElement.scrollTo({ top: targetScroll, behavior: 'smooth' });
			}
		}
	}

	// 交叉观察器：检测当前阅读章节。目录变化（私密文章解锁）时重建观察器
	$effect(() => {
		const list = filteredHeadings;
		if (list.length === 0) {
			activeIndex = -1;
			return;
		}

		const observer = new IntersectionObserver((entries) => {
			entries.forEach(entry => {
				if (entry.isIntersecting) {
					const idx = list.findIndex(h => h.slug === entry.target.id);
					if (idx !== -1) {
						activeIndex = idx;
						autoScrollTOC(idx);
					}
				}
			});
		}, { rootMargin: '-10% 0px -70% 0px', threshold: 0.1 });

		list.forEach(h => {
			const el = document.getElementById(h.slug);
			if (el) observer.observe(el);
		});

		return () => observer.disconnect();
	});

	// 动态样式：按弹簧距离算透明度，两位小数让数值不变时字符串也不变（Svelte 跳过 DOM 写入）
	// ⚠️ 只写 opacity、不写 font-weight：字重变化会让整列重新排版，滚动时掉帧；字重交给 .active
	function getSpringStyle(index, currentSpring) {
		const distance = Math.abs(index - currentSpring);
		// 距离当前激活项越近，越明显
		const opacity = Math.round(Math.max(0.2, 1 - distance * 0.2) * 100) / 100;

		return `opacity: ${opacity};`;
	}

	onMount(() => {
		// ---- 私密文章：解锁后重建目录 ----
		// 本组件是 client:idle，解锁可能早于 hydration，所以挂载时先主动扫一次正文
		function refreshFromContainer(scope) {
			const collected = collectHeadings(scope);
			if (collected.length > 0) injectedHeadings = collected;
		}

		function onContentInjected(event) {
			const container = event.detail?.container;
			if (!container) return;
			refreshFromContainer(container);
		}

		if (headings.length === 0) {
			refreshFromContainer(document.querySelector('.markdown-content'));
		}
		document.addEventListener('momo:content-injected', onContentInjected);

		// ---- 滚动：全局调度器 + 迟滞（SHOW_AT / HIDE_AT），避免阈值附近反复切换 ----
		const SHOW_AT = 200;
		const HIDE_AT = 150;

		function updateVisibility(scrollY) {
			if (!tocVisible && scrollY > SHOW_AT) tocVisible = true;
			else if (tocVisible && scrollY < HIDE_AT) tocVisible = false;
		}

		const unsubscribeScroll = subscribeScroll(updateVisibility);
		updateVisibility(window.scrollY || window.pageYOffset);

		const teardown = () => {
			unsubscribeScroll();
			document.removeEventListener('momo:content-injected', onContentInjected);
			document.removeEventListener('astro:before-swap', teardown);
		};
		// Astro 换页时兜底解绑（与 Svelte 卸载重复调用是安全的）
		document.addEventListener('astro:before-swap', teardown);

		return teardown;
	});
</script>

{#if sourceHeadings.length > 0}
<!-- 有目录项就渲染，显隐仍走 CSS 透明度切换（滚动阈值附近不重建列表）；visibility 参与过渡。
     私密文章解锁前没有标题，整个 aside 不出现。 -->
<aside
	aria-hidden={!tocVisible}
	class="fixed top-20 w-[var(--toc-width)] left-[var(--toc-offset-left)] z-10 hidden lg:block text-[var(--text-color)] transition-[opacity,visibility] duration-300 {tocVisible ? 'opacity-100 visible' : 'opacity-0 invisible pointer-events-none'}"
>
	<div class="flex flex-col h-[50vh] bg-transparent">
		<h2 id="toc-heading" class="text-lg font-bold mb-2 uppercase tracking-widest">
			{t("toc")}
		</h2>

		<ul 
			bind:this={tocListElement}
			class="overflow-y-auto space-y-2 pr-4 no-scrollbar"
			style="scrollbar-width: none; scroll-behavior: smooth;"
		>
			{#each filteredHeadings as heading, i}
				<li>
					<a
						href={`#${heading.slug}`}
						class="block py-1 text-sm transition-colors duration-300 hover:text-[var(--link-color)]"
						class:active={i === activeIndex}
						style:padding-left="{(heading.depth - minDepth) * 1.2}rem" 
						style={getSpringStyle(i, $focusSpring)}
						onclick={(e) => {
							e.preventDefault();
							document.getElementById(heading.slug)?.scrollIntoView({ behavior: 'smooth' });
						}}
					>
						{heading.text}
					</a>
				</li>
			{/each}
		</ul>
	</div>
</aside>
{/if}

<style>
	/* 隐藏滚动条但保留功能  */
	.no-scrollbar::-webkit-scrollbar {
		display: none;
	}
	
	a {
		display: block;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	/* 选中项字重由类承担，避免弹簧每帧写 inline style 带动整列重排 */
	a.active {
		font-weight: 700;
	}
</style>
