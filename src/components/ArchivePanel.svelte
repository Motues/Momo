<script>
  import { onMount } from 'svelte';
  import { flip } from 'svelte/animate';
  import { fade, slide } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import HashtagIcon from './misc/HashtagIcon.svelte';
  import i18nit from '@i18n/translation';
  import { formatMonthDay } from '@/utils/time'
  import { blogPostUrl } from '@utils/urlUtils';
  import { PRIVATE_UNLOCKED_EVENT, readSessionMeta } from '@utils/privatePostClient';

  export let sortedPosts = [];
  export let currentLang = "zh-cn";
  export let defaultLocale = "zh-cn";

  let selectedCategories = [];
  // 首次渲染参与入场动画；筛选后由 Svelte 的 fade / flip 接管，不再打 data-reveal
  let interacted = false;
  const t = i18nit(currentLang);

  // 折叠的年份：点年份标题切换，初始全部展开
  let collapsedYears = new Set();
  // 已解锁的私密文章：构建期只能写占位标题，挂载后按会话记录换成真实标题
  let unlockedTitles = {};
  // 折叠后正文高度变了，右侧分类栏（sticky）要重新量一次；slide 播放期间高度一直在变，等它结束再量
  let syncAsideHeight = () => {};
  let asideSyncTimer;

  function syncUnlockedTitles() {
    const next = {};
    for (const post of sortedPosts) {
      if (!post.private || !post.source) continue;
      const meta = readSessionMeta(post.source);
      if (meta?.title) next[post.id] = meta.title;
    }
    unlockedTitles = next;
  }

  function collapseDuration() {
    return typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      ? 0
      : 260;
  }

  function toggleYear(year) {
    interacted = true;

    const next = new Set(collapsedYears);
    if (next.has(year)) next.delete(year);
    else next.add(year);
    collapsedYears = next;

    clearTimeout(asideSyncTimer);
    asideSyncTimer = setTimeout(() => syncAsideHeight(), collapseDuration() + 40);
  }

  $: categories = [...new Set(sortedPosts.map(post => post.data.category || 'undefined'))].sort();

  $: filteredPosts = selectedCategories.length > 0
    ? sortedPosts.filter(post => {
        const postCat = post.data.category || 'undefined';
        return selectedCategories.includes(postCat);
      })
    : sortedPosts;

  $: postsByYear = filteredPosts.reduce((acc, post) => {
    const year = new Date(post.data.pubDate).getFullYear();
    if (!acc[year]) acc[year] = [];
    acc[year].push(post);
    return acc;
  }, {});

  $: years = Object.keys(postsByYear).sort((a, b) => b - a);

  onMount(() => {
    const params = new URLSearchParams(window.location.search);
    const categoryParam = params.get('category');
    
    // category=undefined 表示只看未分类文章
    if (categoryParam === 'undefined') {
      selectedCategories = ['undefined'];
    } else if (categoryParam && categoryParam !== 'null') {
      selectedCategories = categoryParam.split(',');
    }

    const handlePopState = () => {
      interacted = true;
      const params = new URLSearchParams(window.location.search);
      selectedCategories = params.get('category')?.split(',') || [];
    };

    window.addEventListener('popstate', handlePopState);

    // 折叠 / 展开年份后由 toggleYear 延迟调用（高度动画结束后再量）
    syncAsideHeight = () => {
      const mainContent = document.getElementById('archive-content');
      const aside = document.getElementById('category-sidebar');
      
      if (mainContent && aside) {
        const mainHeight = mainContent.offsetHeight;
        aside.style.height = `${mainHeight}px`;
        
      }
    };

    // 等 DOM 渲染完再量高度（含异步加载的内容）
    setTimeout(syncAsideHeight, 0);

    let resizeTimer;
    const handleResize = () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(syncAsideHeight, 100);
    };
    window.addEventListener('resize', handleResize);

    const mainContent = document.getElementById('archive-content');
    let mutationObserver;
    if (mainContent) {
      mutationObserver = new MutationObserver(syncAsideHeight);
      mutationObserver.observe(mainContent, {
        childList: true,
        subtree: true,
        attributes: false,
        characterData: false
      });
    }

    return () => {
        window.removeEventListener('popstate', handlePopState);
        window.removeEventListener('resize', handleResize);
        clearTimeout(resizeTimer);
        clearTimeout(asideSyncTimer);
        
        if (mutationObserver) {
            mutationObserver.disconnect();
        }
    }
  });

  // 私密文章解锁后替换占位标题；解锁发生在文章页，回到归档页时这里再读一次
  onMount(() => {
    syncUnlockedTitles();
    const handleUnlock = () => syncUnlockedTitles();
    document.addEventListener(PRIVATE_UNLOCKED_EVENT, handleUnlock);
    return () => document.removeEventListener(PRIVATE_UNLOCKED_EVENT, handleUnlock);
  });

  function toggleCategory(cat) {
    interacted = true;
    if (cat === null) {
      selectedCategories = []; // cat 为 null 表示「全部」
    } else {
      if (selectedCategories.includes(cat)) {
        selectedCategories = selectedCategories.filter(c => c !== cat);
      } else {
        selectedCategories = [...selectedCategories, cat];
      }
    }

    // 同步地址栏参数，便于分享与刷新
    const url = new URL(window.location);
    if (selectedCategories.length > 0) {
      url.searchParams.set('category', selectedCategories.join(','));
    } else {
      url.searchParams.delete('category');
    }
    window.history.replaceState({ ...window.history.state, url: url.pathname + url.search }, '', url);
  }

</script>

<div class="archives mx-auto w-full max-w-[var(--page-width)]">
    <div class="text-center pt-5 pb-10 max-w-[var(--page-width)] mx-auto md:mt-0 mt-28">
        <h1 class="text-[var(--text-color)] text-3xl py-5 font-bold">{t("header.archive")}</h1>
        <p class="text-[var(--text-color-70)] font-bold">{t("cover.subTitle.archive", {count: filteredPosts.length})}</p>
    </div>

    <div class="py-6 mx-auto text-[var(--text-color)]" id="archive-content">
        {#each years as year (year)}
            <div class="mb-4">
                <h2 data-reveal={interacted ? undefined : 'pop'} class="text-2xl font-bold py-4 text-[var(--text-color)] flex items-center">
                    <!-- 整块年份 + 箭头可点：折叠 / 展开该年份的文章列表（slide 平滑高度动画） -->
                    <button
                        type="button"
                        class="archive-year-toggle"
                        aria-expanded={!collapsedYears.has(year)}
                        aria-controls={`archive-year-${year}`}
                        on:click={() => toggleYear(year)}
                    >
                        <span class="w-1 h-6 bg-[var(--link-color)] rounded-full"></span>
                        <span>{year}</span>
                        <svg class="archive-year-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                            <path d="m6 9 6 6 6-6"></path>
                        </svg>
                    </button>
                </h2>
                {#if !collapsedYears.has(year)}
                    <div
                        id={`archive-year-${year}`}
                        class="space-y-2"
                        transition:slide={{ duration: collapseDuration(), easing: cubicOut }}
                    >
                        {#each postsByYear[year] as post, index (post.id)}
                            <div
                                data-reveal={interacted ? undefined : 'pop'}
                                data-reveal-delay={interacted ? undefined : String(Math.min(index, 5) * 50)}
                                animate:flip={{ duration: 380, easing: cubicOut }}
                                in:fade={{ duration: 180, easing: cubicOut }}
                                out:fade={{ duration: 150 }}
                            >
                                <a 
                                    href={blogPostUrl(currentLang, post.id)} 
                                    class="momo-row group"
                                >
                                    <span class="text-[var(--text-color-70)] min-w-[80px] md:min-w-[120px]">
                                        {formatMonthDay(post.data.pubDate, currentLang)}
                                    </span>
                                    
                                    <span class="text-lg group-hover:pl-2 group-hover:text-[var(--link-color)] group-hover:font-bold transition-[padding-left,color,font-weight] duration-200 flex-1 group-active:text-[var(--link-color)]">
                                        {#if post.private && !unlockedTitles[post.id]}
                                            <svg class="archive-lock" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                                <rect x="4.5" y="10.5" width="15" height="10" rx="2.5" />
                                                <path d="M8 10.5V7.8a4 4 0 0 1 8 0v2.7" />
                                            </svg>
                                            {t("privatePost.lockedTitle")}
                                        {:else}
                                            {unlockedTitles[post.id] || post.data.title}
                                        {/if}
                                        {#if post.isFallback}
                                            <span class="inline-block px-1 ml-2 text-xs font-mono uppercase bg-[var(--button-hover-color)] rounded border border-[var(--button-border-color)]">
                                                {defaultLocale}
                                            </span>
                                        {/if}
                                    </span>

                                    <span class="hidden md:flex items-center font-mono text-sm text-[var(--text-color-70)]">
                                        <HashtagIcon class="mr-1" />
                                        {post.data.category || t("pagecard.uncategorized")}
                                    </span>
                                </a>
                            </div>
                        {/each}
                    </div>
                {/if}
            </div>
        {/each}
    </div>
</div>

    <aside 
        id="category-sidebar"
        class="hidden lg:block absolute left-[var(--toc-offset-left)] top-70 bottom-0 w-[var(--category-width)]">
        <div class="sticky top-24">
            <div class="flex items-center gap-2 text-[var(--text-color)] font-bold mb-4 border-b border-[var(--button-border-color)] pb-2 uppercase tracking-wider">
                <HashtagIcon class="text-xs" />
                <span>{t("category")}</span>
            </div>

            <div class="flex flex-wrap gap-2">
                
                {#each categories as cat}
                    <button 
                        on:click={() => toggleCategory(cat)}
                        aria-current={selectedCategories.includes(cat) ? 'true' : 'false'}
                        class="momo-chip"
                    >
                        {cat === 'undefined' ? t("pagecard.uncategorized") : cat}
                    </button>
                {/each}
            </div>
        </div>
    </aside>

<style>
    /* 年份标题整块可点：把色条 / 年份 / 箭头一起包进 button，视觉上与原来的 h2 一致 */
    .archive-year-toggle {
        display: inline-flex;
        align-items: center;
        gap: 0.75rem;
        margin: 0;
        padding: 0;
        border: 0;
        border-radius: var(--momo-radius-sm);
        background: none;
        color: inherit;
        font: inherit;
        line-height: inherit;
        cursor: pointer;
        transition: color var(--momo-t-fast) var(--momo-ease-out);
    }

    .archive-year-toggle:hover {
        color: var(--link-color);
    }

    .archive-year-toggle:focus-visible {
        outline: 2px solid var(--link-color);
        outline-offset: 4px;
    }

    .archive-year-chevron {
        width: 1rem;
        height: 1rem;
        flex: none;
        /* 默认可见：触屏 / 没有 hover 的设备只有这一种状态，箭头是「可折叠」的唯一提示。
           桌面端由下面的 @media (hover: hover) 覆盖成「悬停 / 键盘聚焦才出现」。
           ⚠️ 只动 opacity（不动 display / width）：显隐时标题宽度不跳，展开收起也仍然靠旋转表达。 */
        opacity: 0.8;
        transition:
            transform var(--momo-t-base) var(--momo-ease-out),
            opacity var(--momo-t-fast) var(--momo-ease-out);
    }

    /* 折叠后箭头指向右侧，一眼能看出「还能展开」 */
    .archive-year-toggle[aria-expanded='false'] .archive-year-chevron {
        transform: rotate(-90deg);
    }

    /* 有精确指针 + 支持悬停的桌面端：箭头平时藏起来，悬停整块年份标题才浮现。
       :focus-visible 一并处理，否则纯键盘用户永远看不到这个提示（键盘激活也算桌面用法）。 */
    @media (hover: hover) and (pointer: fine) {
        .archive-year-chevron {
            opacity: 0;
        }

        .archive-year-toggle:hover .archive-year-chevron,
        .archive-year-toggle:focus-visible .archive-year-chevron {
            opacity: 1;
        }
    }

    @media (prefers-reduced-motion: reduce) {
        .archive-year-chevron {
            transition-duration: 1ms;
        }
    }

    .archive-lock {
        display: inline-block;
        width: 1em;
        height: 1em;
        margin-right: 0.35rem;
        vertical-align: -0.12em;
    }
</style>
