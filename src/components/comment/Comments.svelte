<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { siteConfig } from '@/config.ts';
  import CommentItem from './CommentItem.svelte';
  import EmojiPicker from './emoji/EmojiPicker.svelte';
  import { getCachedEmojiSet, loadEmojiSet, revalidateEmojiSet, emojiCacheNeedsRevalidation, containsShortcode, type EmojiSet } from './emoji/owo';
  import { emojify } from './emoji/render';
  import SilentVerify from './verify/SilentVerify.svelte';
  import i18nit from '../../i18n/translation.ts';
  import { parseMarkdown, validateMarkdown } from '@utils/content/markdown';
  import {
    validateCommentForm,
    validateAuthor,
    validateEmail,
    validateUrl,
    validateContent,
    isContentWithinLimit,
    type CommentFieldError,
    type CommentFormValues,
    type CommentFormFieldErrors,
  } from '@utils/client/commentValidate';
  import DOMPurify from 'dompurify';
  import { notify as notifyMessage, type NotifyOption } from '@utils/client/notify';
  import type { CommentHooks, MomoErrorDetail, MomoSubmitSuccessDetail } from './types';
  import { highlightCommentElement, readCommentHashId } from '@utils/client/commentAnchor';

  export let postSlug: string;
  export let language: string = 'zh-cn';
  export let postTitle: string;
  // 提示方式：native（默认 alert）/ toast / 自定义函数
  export let notifyOption: NotifyOption = 'native';
  // 宿主可选的少量渲染钩子
  export let hooks: CommentHooks | null = null;
  // main.ts 注入的控制器（用于 update({ slugId, title })）
  export let controller: { updateView?: (options: { slugId?: string; title?: string }) => void | Promise<void> } | null = null;
  // 宿主生命周期回调
  export let onReady: ((detail: any) => void) | undefined = undefined;
  export let onSubmitSuccess: ((detail: MomoSubmitSuccessDetail) => void) | undefined = undefined;
  export let onError: ((detail: MomoErrorDetail) => void) | undefined = undefined;

  const t = i18nit(language);

  const apiUrl = siteConfig.comments.backendUrl;

  $: if (controller) controller.updateView = updateView;

  let comments: any[] = [];
  let loading = true;
  let loadingMore = false;
  let error = '';
  let page = 1;
  let limit = 20;
  let hasMore = false;
  let statusMessage = '';
  let focusCommentId: string | null = null;
  let readyNotified = false;

  // 评论排序：用户在 localStorage 里的记忆优先（momo_comment_sort），没有记忆时用后端设置默认值。
  // 请求永远带 &sort=，首屏先用记忆/`oldest` 兜底，拿到 meta 后再对齐设置默认值与前台选项。
  const SORT_STORAGE_KEY = 'momo_comment_sort';
  const DEFAULT_SORT_ORDER = 'oldest';
  /** 老后端不认 `comment_sort_options` 时的兜底显示顺序（与历史 UI 一致） */
  const DEFAULT_SORT_OPTIONS = ['newest', 'oldest'];
  const storedSortOrder = readStoredSort();
  let sortOrder = storedSortOrder || DEFAULT_SORT_ORDER;
  let sortFromStorage = storedSortOrder !== '';
  let sortSwitchable = false;
  let sortOptions: string[] = [...DEFAULT_SORT_OPTIONS];
  let sortSynced = false;
  // 点赞总开关（meta `comment_likes_enabled === 'true'`，fail-closed），递归传给 CommentItem
  let likesEnabled = false;
  // 评论是否已关闭（meta `comments_closed`，手动关闭或自动关闭），关闭后隐藏主表单与回复入口
  let commentsClosed = false;

  let bloggerBadgeEnabled = false;
  let bloggerBadgeText = '';
  let placeholderName = '';
  let placeholderEmail = '';
  let placeholderContent = '';
  let placeholderUrl = '';
  let adminCommentKeyConfigured = false;
  let adminEmailHashes: string[] = [];
  let emojiEnabled = true;
  let emojiCdnUrls: string[] = [];
  let emojiSet: EmojiSet | null = null;
  let adminKey = '';
  let isAdminEmail = false;

  // 无感验证（Turnstile 风格）：由后端 verify_enabled 决定是否渲染
  let verifyEnabled = false;
  let verifyHoneypot = '';
  // null = 尚未通过验证（按钮禁用）；'' = 后端已关闭验证，放行；其他 = 有效票据
  let verifyTicket: string | null = null;
  let verifyComponent: SilentVerify;

  /** 把后端下发的字符串开关解析为布尔值 */
  function parseBool(value: any): boolean {
    return value === true || value === 'true';
  }

  $: if (email && adminEmailHashes.length > 0) {
    sha256(email).then(hash => { isAdminEmail = adminEmailHashes.includes(hash); });
  } else {
    isAdminEmail = false;
  }

  /** 管理员邮箱哈希列表：优先 `admin_email_hashes`，缺失/为空时回落旧字段 `admin_email_hash` */
  function resolveAdminEmailHashes(data: any): string[] {
    const list = data?.admin_email_hashes;
    if (Array.isArray(list)) {
      const hashes = list.filter((hash) => typeof hash === 'string' && hash !== '');
      if (hashes.length > 0) return hashes;
    }
    const legacy = data?.admin_email_hash;
    return typeof legacy === 'string' && legacy !== '' ? [legacy] : [];
  }

  /** 表情来源地址列表：优先 `emoji_cdn_urls`，缺失/为空时回落旧字段 `emoji_cdn_url` */
  function resolveEmojiCdnUrls(data: any): string[] {
    const list = data?.emoji_cdn_urls;
    if (Array.isArray(list)) {
      const urls = list
        .filter((url) => typeof url === 'string')
        .map((url) => url.trim())
        .filter((url) => url !== '');
      if (urls.length > 0) return urls;
    }
    const legacy = data?.emoji_cdn_url;
    return typeof legacy === 'string' && legacy.trim() !== '' ? [legacy.trim()] : [];
  }

  let author = '';
  let email = '';
  let url = '';
  let content = '';

  // 内联校验错误码（空串 = 无错误）；文案统一由 errorText 映射 i18n
  let fieldErrors: CommentFormFieldErrors = { author: '', email: '', url: '', content: '' };
  let authorEl: HTMLInputElement | undefined;
  let emailEl: HTMLInputElement | undefined;
  let urlEl: HTMLInputElement | undefined;

  let submitting = false;
  let contentEl: HTMLTextAreaElement | undefined;

  let replyingToId: number | null = null;
  // 正在提交回复的评论 ID（由父组件统一管理，供 CommentItem 显示提交中状态）
  let replySubmittingId: number | null = null;

  let showPreview = false;
  let previewHtml = '';
  let markdownWarnings: string[] = [];

  function togglePreview() {
    if (!showPreview) {
      previewHtml = parseMarkdown(content);
      markdownWarnings = validateMarkdown(content);
    }
    showPreview = !showPreview;
  }

  async function sha256(str: string): Promise<string> {
    const encoder = new TextEncoder();
    const data = encoder.encode(str.toLowerCase().trim());
    const hash = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('');
  }

  const STORAGE_KEY = 'comment_user_info';
  const STORAGE_KEY_DRAFT = 'momo_comment_draft';
  let loaded = false;

  function loadUserInfoFromStorage() {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        const userInfo = JSON.parse(stored);
        author = userInfo.author || '';
        email = userInfo.email || '';
        url = userInfo.url || '';
      }
    } catch (e) {
      console.warn('Failed to load user info from localStorage:', e);
    }
  }

  function saveUserInfoToStorage() {
    try {
      // 用户信息统一存 trim 后的值，回填时不会再带出首尾空白
      const userInfo = { author: author.trim(), email: email.trim(), url: url.trim() };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(userInfo));
    } catch (e) {
      console.warn('Failed to save user info to localStorage:', e);
    }
  }

  /** 清除草稿：存储被禁用时忽略异常 */
  function clearDraft() {
    try {
      localStorage.removeItem(STORAGE_KEY_DRAFT);
    } catch (e) {
      console.warn('Failed to clear draft from localStorage:', e);
    }
  }

  $: if (loaded) {
    // ⚠️ 存储被禁用时 setItem 会抛错，必须吞掉，否则异常会中断本次渲染
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ author: author.trim(), email: email.trim(), url: url.trim() })
      );
      if (content) {
        localStorage.setItem(STORAGE_KEY_DRAFT, content);
      } else {
        localStorage.removeItem(STORAGE_KEY_DRAFT);
      }
    } catch (e) {
      console.warn('Failed to persist comment draft:', e);
    }
  }

  /** 错误码 → 当前语言的提示文案（无错误时为空串） */
  function errorText(code: CommentFieldError): string {
    return code ? t(`comments.${code}`) : '';
  }

  /** 表单级错误：按 author → email → url → content 取第一个非空错误码（内容输入区下方只渲染这一条） */
  $: formErrorCode = fieldErrors.author || fieldErrors.email || fieldErrors.url || fieldErrors.content || '';

  /**
   * 输入过程中实时提示正文超限：
   * 提示位置仍是内容输入区下方那唯一一条；其他字段的错误优先于「超限」展示。
   */
  $: contentOverLimit = !isContentWithinLimit(content);
  $: shownFormError = formErrorCode || (contentOverLimit ? 'contentTooLong' : '');

  /** 单字段校验器：主表单与回复表单（CommentItem）共用 utils/validate 的同一套规则 */
  const FIELD_VALIDATORS: Record<keyof CommentFormValues, (value: unknown) => CommentFieldError> = {
    author: validateAuthor,
    email: validateEmail,
    url: validateUrl,
    content: validateContent,
  };

  const FIELD_ELEMENTS: Record<keyof CommentFormValues, () => HTMLElement | undefined> = {
    author: () => authorEl,
    email: () => emailEl,
    url: () => urlEl,
    content: () => contentEl,
  };

  /** input 事件：用户开始修正时立刻清掉该字段的错误（不打断输入） */
  function clearFieldError(field: keyof CommentFormValues) {
    if (!fieldErrors[field]) return;
    fieldErrors = { ...fieldErrors, [field]: '' };
  }

  /** blur 事件：只校验失去焦点的那一个字段 */
  function validateField(field: keyof CommentFormValues) {
    const code = FIELD_VALIDATORS[field]({ author, email, url, content }[field]);
    if (fieldErrors[field] === code) return;
    fieldErrors = { ...fieldErrors, [field]: code };
  }

  /** 聚焦第一个非法字段（预览态下没有 textarea，先切回编辑模式） */
  async function focusInvalidField(field: keyof CommentFormValues) {
    if (field === 'content' && showPreview) {
      showPreview = false;
      await tick();
    }
    const el = FIELD_ELEMENTS[field]();
    if (!el) return;
    if (typeof el.scrollIntoView === 'function') {
      try {
        el.scrollIntoView({ block: 'center' });
      } catch {
        /* 某些宿主环境不支持 scrollIntoView，忽略即可 */
      }
    }
    el.focus();
  }

  /** 提交前校验全部字段：不合法时展示所有内联错误并聚焦第一个非法字段 */
  async function validateMainForm(): Promise<boolean> {
    const result = validateCommentForm({ author, email, url, content });
    fieldErrors = result.errors;
    if (result.valid) return true;
    if (result.firstInvalidField) await focusInvalidField(result.firstInvalidField);
    return false;
  }

  /** 后端下发的排序值只认 oldest / newest / hottest，其余回落 oldest */
  function normalizeSortOrder(value: any): string {
    return value === 'newest' || value === 'hottest' ? value : 'oldest';
  }

  /**
   * 解析 meta `comment_sort_options`：按后端下发的顺序（显示顺序）保留合法值并去重。
   * 字段缺失（旧后端）或没有合法项时回落默认的「最新 | 最早」。
   */
  function resolveSortOptions(data: any): string[] {
    const list = data?.comment_sort_options;
    if (Array.isArray(list)) {
      const options: string[] = [];
      for (const item of list) {
        if ((item === 'newest' || item === 'oldest' || item === 'hottest') && !options.includes(item)) {
          options.push(item);
        }
      }
      if (options.length > 0) return options;
    }
    return [...DEFAULT_SORT_OPTIONS];
  }

  /** localStorage 里的排序记忆：只接受三种合法排序，其余视为无记忆 */
  function readStoredSort(): string {
    // 构建期预渲染（SSR）没有 localStorage；浏览器里才读取记忆
    if (typeof window === 'undefined') return '';
    try {
      const stored = window.localStorage.getItem(SORT_STORAGE_KEY);
      return stored === 'oldest' || stored === 'newest' || stored === 'hottest' ? stored : '';
    } catch (e) {
      console.warn('Failed to read comment sort from localStorage:', e);
      return '';
    }
  }

  /** 切换排序后写入 localStorage（存储被禁用时忽略） */
  function saveSortToStorage(value: string) {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(SORT_STORAGE_KEY, value);
    } catch (e) {
      console.warn('Failed to save comment sort to localStorage:', e);
    }
  }

  /** 用户切换排序：重置分页状态、写记忆并重新拉第 1 页（只接受当前前台选项内的值） */
  async function handleSortChange(next: string) {
    if (next === sortOrder || !sortOptions.includes(next)) return;
    sortOrder = next;
    sortFromStorage = true;
    saveSortToStorage(next);
    page = 1;
    hasMore = false;
    await loadComments(false, 1);
  }

  /** 排序按钮文案：三种排序各自对应 i18n 键 */
  function sortLabel(option: string): string {
    if (option === 'newest') return t('comments.sortNewest');
    if (option === 'oldest') return t('comments.sortOldest');
    return t('comments.sortHottest');
  }

  $: verifyReady = !verifyEnabled || verifyTicket !== null;

  $: canSubmit =
    author.trim() !== '' &&
    email.trim() !== '' &&
    content.trim() !== '' &&
    isContentWithinLimit(content) &&
    verifyReady;

   /** 表情是否可用：后端关闭表情或地址列表为空都算不可用；必须用普通函数读取（`$:` 批量刷新） */
  function emojiUsable(enabled: boolean, cdnUrls: string[]): boolean {
    return enabled && cdnUrls.length > 0;
  }

  $: emojiAvailable = emojiUsable(emojiEnabled, emojiCdnUrls);

  /** 短代码 → 图片地址；表情不可用时为 null */
  $: emojiImages = emojiAvailable ? emojiSet?.images ?? null : null;

   /** 首屏水合（第一层）：同步、零请求，只读本地缓存（7 天可用期，键为整个地址列表的 JSON） */
  function refreshEmojiHydration() {
    emojiSet = emojiUsable(emojiEnabled, emojiCdnUrls) ? getCachedEmojiSet({ cdnUrls: emojiCdnUrls }) : null;
  }

  /** 本页已经安排过刷新的地址列表（JSON）：翻页/加载更多时不重复触发 */
  let emojiRefreshKey = '';

  /** 评论树里是否真的出现了 `:name:` 短代码：没有就不为首屏拉第三方 owo.json */
  function commentsUseShortcode(list: any[]): boolean {
    for (const item of list || []) {
      if (
        containsShortcode(String(item?.contentHtml ?? '')) ||
        containsShortcode(String(item?.contentText ?? ''))
      ) {
        return true;
      }
      if (Array.isArray(item?.replies) && item.replies.length > 0 && commentsUseShortcode(item.replies)) {
        return true;
      }
    }
    return false;
  }

   /** 首屏水合（第二层）：缓存缺失时空闲拉取，命中缓存但到点（6 小时）时静默校验；正文没有短代码时什么都不做。
    * 与表情面板共用 loadEmojiSet / revalidateEmojiSet 的缓存与并发去重。 */
  function scheduleEmojiPrefetch() {
    if (!emojiUsable(emojiEnabled, emojiCdnUrls)) return;
    if (!commentsUseShortcode(comments)) return;

    const key = JSON.stringify(emojiCdnUrls);
    if (emojiRefreshKey === key) return;

    const mode: 'load' | 'revalidate' | null =
      (emojiSet?.images.size ?? 0) > 0
        ? emojiCacheNeedsRevalidation({ cdnUrls: emojiCdnUrls })
          ? 'revalidate'
          : null
        : 'load';
    if (!mode) return;
    emojiRefreshKey = key;

    const run = () => {
      if (!emojiUsable(emojiEnabled, emojiCdnUrls)) return;
      if (mode === 'load') {
        loadEmojiSet({ cdnUrls: emojiCdnUrls })
          .then((set) => {
            // 面板可能已打开：只接受图片数不少于当前的结果
            if (set.images.size >= (emojiSet?.images.size ?? 0)) emojiSet = set;
          })
          .catch(() => {
            /* 静默失败：面板打开时会重试 */
          });
        return;
      }
      revalidateEmojiSet({ cdnUrls: emojiCdnUrls })
        .then((next) => {
          // null = 内容没变或部分来源失败：保持当前界面
          if (next) emojiSet = next;
        })
        .catch(() => {
          /* 静默失败：下次到点或打开面板时再试 */
        });
    };

    // 放到首屏空闲时段，避免和评论首屏 / LCP 抢带宽
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(run, { timeout: 1500 });
    } else {
      window.setTimeout(run, 200);
    }
  }

  function countComments(comments: any[]): number {
    let count = 0;
    for (const c of comments) {
      count += 1;
      if (c.replies && c.replies.length > 0) {
        count += countComments(c.replies);
      }
    }
    return count;
  }

  /** 宿主回调统一包 try/catch：宿主回调抛错不能打断组件流程 */
  function safeCallback(fn: ((detail: any) => void) | undefined, detail: any): void {
    if (typeof fn !== 'function') return;
    try {
      fn(detail);
    } catch (e) {
      console.warn('[momo-comment] callback failed:', e);
    }
  }

  function reportError(detail: MomoErrorDetail): void {
    safeCallback(onError, detail);
  }

  /** 通知 + 同步屏幕阅读器状态区（toast/native/custom 都走同一条链路） */
  function notifyUser(message: string, kind: 'info' | 'success' | 'error' | 'warning' = 'info'): void {
    statusMessage = message;
    notifyMessage(message, notifyOption, kind);
  }

  function markReady(): void {
    if (readyNotified) return;
    readyNotified = true;
    safeCallback(onReady, { slugId: postSlug, title: postTitle });
  }

  /**
   * 切换文章：只更新传入字段；slug 变化时重置分页/排序同步并重新拉第 1 页。
   * 由 main.ts 返回的实例 update({ slugId, title }) 调用。
   */
  export async function updateView(options: { slugId?: string; title?: string } = {}): Promise<void> {
    if (typeof options?.title === 'string') postTitle = options.title;
    if (typeof options?.slugId === 'string' && options.slugId !== postSlug) {
      postSlug = options.slugId;
      page = 1;
      hasMore = false;
      loadingMore = false;
      error = '';
      sortSynced = false;
      replyingToId = null;
      replySubmittingId = null;
      await loadComments(false, 1);
    }
  }

  /**
   * 根据 URL hash（#comment-123）定位评论：
   * - 先设置 focusCommentId 让 CommentItem 自动展开被折叠的深层回复；
   * - 目标不在当前页时按需静默加载后续页（不改变已加载页/排序语义）；
   * - 找到后滚动并高亮（只闪作者/时间行）。
   */
  async function focusCommentFromHash(options: { scroll?: boolean; loadMore?: boolean } = {}): Promise<void> {
    const id = readCommentHashId();
    focusCommentId = id;
    if (!id) return;
    // 展开折叠的深层回复要经过父→子 props 传播与多轮 DOM 更新，多等几拍再找目标
    const findTarget = async (attempts: number): Promise<HTMLElement | null> => {
      for (let i = 0; i < attempts; i += 1) {
        await tick();
        const found = document.getElementById(`comment-${id}`);
        if (found) return found;
      }
      return null;
    };
    let target = await findTarget(6);
    if (!target && options.loadMore !== false) {
      let guard = 0;
      while (!target && hasMore && !loadingMore && guard < 50) {
        guard += 1;
        const loaded = await loadComments(true, page + 1, true);
        if (!loaded) break;
        target = await findTarget(6);
      }
    }
    if (target) {
      highlightCommentElement(id, { scroll: options.scroll !== false });
    }
  }

  /** 把加载异常翻译成单一语言的提示文案 */
  function describeLoadError(err: any): string {
    const status = typeof err?.status === 'number' ? err.status : null;
    // 状态码是协议标识（各语言都原样保留），文案部分始终取自当前语言
    if (status !== null) return `${t('comments.loadFailed')} (HTTP ${status})`;
    return t('comments.networkError');
  }

  /** 拉取评论：成功后推进 page（失败可重试）；silent 时不切换 loading 状态，仅在成功后替换列表 */
  async function loadComments(loadMore = false, targetPage: number = page, silent = false): Promise<boolean> {
    const showLoading = !silent;
    if (loadMore) {
      loadingMore = true;
    } else if (showLoading) {
      loading = true;
    }
    try {
      const res = await fetch(
        `${apiUrl}/api/comments?post_slug=${encodeURIComponent(postSlug)}&nested=true&page=${targetPage}&limit=${limit}&sort=${sortOrder}`
      );
      // 只抛出 HTTP 状态，文案交给 describeLoadError
      if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
      const data = await res.json();
      const newComments = data?.data?.comments || [];
      if (targetPage === 1) {
        comments = newComments;
      } else {
        comments = [...comments, ...newComments];
      }
      hasMore = (data?.data?.pagination?.totalPage || 0) > targetPage;
      bloggerBadgeEnabled = data?.data?.blogger_badge_enabled === 'true';
      bloggerBadgeText = data?.data?.blogger_badge_text || '';
      placeholderName = data?.data?.placeholder_name || '';
      placeholderEmail = data?.data?.placeholder_email || '';
      placeholderContent = data?.data?.placeholder_content || '';
      placeholderUrl = data?.data?.placeholder_url || '';
      adminCommentKeyConfigured = data?.data?.admin_comment_key_configured === 'true';
      adminEmailHashes = resolveAdminEmailHashes(data?.data);
      emojiEnabled = data?.data?.emoji_enabled !== 'false';
      emojiCdnUrls = resolveEmojiCdnUrls(data?.data);
      likesEnabled = data?.data?.comment_likes_enabled === 'true';
      commentsClosed = data?.data?.comments_closed === true;
      sortSwitchable = data?.data?.comment_sort_switchable === 'true';
      // 前台显示哪些排序方式由后端 comment_sort_options 决定（旧后端缺失时回落默认两项）
      sortOptions = resolveSortOptions(data?.data);
      // 排序对齐：首屏先用 localStorage 记忆（或 oldest 兜底），拿到 meta 后
      // 记忆不在当前选项内就改用设置默认值，设置值也不在选项内则取第一项；
      // 若与本次请求用的排序不同，静默重拉一次第 1 页。
      if (!sortSynced) {
        sortSynced = true;
        const settingsSort = normalizeSortOrder(data?.data?.comment_sort_order);
        const storedSort = sortFromStorage && sortOptions.includes(sortOrder) ? sortOrder : '';
        const wantedSort =
          storedSort || (sortOptions.includes(settingsSort) ? settingsSort : sortOptions[0]);
        if (wantedSort !== sortOrder) {
          sortOrder = wantedSort;
          if (targetPage === 1) {
            await loadComments(false, 1, true);
            return true;
          }
        }
      }
      if (!adminCommentKeyConfigured) adminKey = '';
      verifyEnabled = parseBool(data?.data?.verify_enabled);
      verifyHoneypot = data?.data?.verify_honeypot || '';
      // ⚠️ 成功后必须重置错误态，否则一次失败后评论区本次会话内不再显示
      error = '';
      page = targetPage;
      refreshEmojiHydration();
      scheduleEmojiPrefetch();
      return true;
    } catch (err: any) {
      // 静默刷新失败时保留列表与错误态；文案只取当前语言，不拼浏览器英文原文
      if (!silent) {
        const message = describeLoadError(err);
        error = message;
        statusMessage = message;
        reportError({
          type: 'load',
          message,
          status: typeof err?.status === 'number' ? err.status : undefined,
          error: err,
        });
      }
      return false;
    } finally {
      if (loadMore) {
        loadingMore = false;
      } else if (showLoading) {
        loading = false;
      }
    }
  }

  /** 加载下一页：只有请求成功才推进页码 */
  async function loadMoreComments() {
    if (loadingMore) return;
    await loadComments(true, page + 1);
  }

  async function submitComment(parentId: number | null = null, replyData: any = null) {
    if (commentsClosed) return;
    if (submitting) return;

    // 主表单：提交前逐字段校验，不合法时展示全部内联错误并聚焦第一个非法字段（不发请求）
    if (!replyData && !(await validateMainForm())) return;
    // 校验期间可能有第二次提交进来（校验里有 await），这里再确认一次没在提交中
    if (submitting) return;

    // 提交 payload 统一用 trim 后的值（回复表单已在自己的表单里做过同一套校验）
    const submitAuthor = String(replyData ? replyData.author : author).trim();
    const submitEmail = String(replyData ? replyData.email : email).trim();
    const submitUrl = String(replyData ? replyData.url : url).trim();
    const submitContent = String(replyData ? replyData.content : content).trim();
    const submitAdminKey = replyData ? replyData.admin_key : adminKey;

    // 兜底：回复表单已内联校验，这里只防外部调用绕过表单
    if (!submitAuthor || !submitEmail || !submitContent) {
      notifyUser(t('comments.fillRequired'), 'warning');
      return;
    }

    if (!isContentWithinLimit(submitContent)) {
      notifyUser(t('comments.contentTooLong'), 'warning');
      return;
    }

    // 顶层评论用 submitting，回复用 replySubmittingId（由父组件统一管理，避免按钮永久禁用）
    if (!parentId) {
      submitting = true;
    } else {
      replySubmittingId = parentId;
    }

    try {
      const res = await fetch(`${apiUrl}/api/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          post_slug: postSlug,
          author: submitAuthor,
          email: submitEmail,
          url: submitUrl || null,
          content: submitContent,
          parent_id: parentId,
          post_url: window.location.href,
          post_title: postTitle,
          admin_key: submitAdminKey || undefined,
          verify_ticket: verifyTicket || undefined,
        }),
      });
      // 响应体解析失败（空响应/非 JSON）时按 HTTP 状态码判断，避免把成功误判为失败
      const data = await res.json().catch(() => null);

      // 验证票据失效：重置状态并让验证框重新验证（不清空输入）
      if (res.status === 403 && (data?.reason === 'VERIFY_REQUIRED' || data?.code === 'VERIFY_REQUIRED')) {
        verifyTicket = null;
        verifyComponent?.retry();
        const message = t('comments.verifyFailed') + '，' + t('comments.verifyRetry');
        notifyUser(message, 'warning');
        reportError({ type: 'submit', message, status: 403, reason: 'VERIFY_REQUIRED', code: data?.code });
        return;
      }

      // 只有真正提交成功才清空输入框；失败时保留已输入内容
      const succeeded = res.ok && (data?.code === undefined || data.code === 200);
      if (!succeeded) {
        const message = data?.message || t('comments.submitFailed');
        notifyUser(message, 'error');
        reportError({ type: 'submit', message, status: res.status, code: data?.code });
        return;
      }

      if (!replyData) {
        content = '';
        previewHtml = '';
        markdownWarnings = [];
        showPreview = false;
        clearDraft();
        saveUserInfoToStorage();
      }
      replyingToId = null;

      let successMessage: string;
      if (data?.message && data.message.includes('Verification email sent')) {
        successMessage = t('comments.submitSuccess') + ' ' + t('comments.verificationRequired');
      } else {
        successMessage = data?.message || t('comments.submitSuccess');
      }
      notifyUser(successMessage, 'success');
      safeCallback(onSubmitSuccess, {
        parentId: parentId ?? null,
        isReply: parentId !== null && parentId !== undefined,
        message: successMessage,
        code: data?.code,
        data,
        comment: data?.data?.comment ?? data?.data ?? null,
      });

      await loadComments(false, 1, true);
    } catch (err) {
      const message = t('comments.submitFailed');
      notifyUser(message, 'error');
      reportError({ type: 'submit', message, error: err });
    } finally {
      if (!parentId) {
        submitting = false;
      } else if (replySubmittingId === parentId) {
        replySubmittingId = null;
      }
    }
  }

  /** 在光标处插入表情（没有输入框时追加到末尾），并保持焦点与光标位置 */
  async function insertEmoji(text: string) {
    const el = contentEl;
    if (!el) {
      content += text;
      return;
    }
    const start = el.selectionStart ?? content.length;
    const end = el.selectionEnd ?? start;
    content = `${content.slice(0, start)}${text}${content.slice(end)}`;
    await tick();
    const position = start + text.length;
    el.focus();
    el.setSelectionRange(position, position);
  }

  function setReplyingTo(id: number | null) {
    replyingToId = id;
  }

  onMount(() => {
    // 入场动画由站点全局 reveal 脚本负责（Layout 里的 initReveal），评论区只写 data-reveal。
    loadUserInfoFromStorage();
    const draft = localStorage.getItem(STORAGE_KEY_DRAFT);
    if (draft) content = draft;
    loaded = true;
    const onHashChange = () => {
      void focusCommentFromHash({ scroll: true });
    };
    window.addEventListener('hashchange', onHashChange);
    void loadComments().then(async () => {
      await focusCommentFromHash({ scroll: true });
      markReady();
    });
    return () => window.removeEventListener('hashchange', onHashChange);
  });
</script>

<div class="comment-container mt-8 max-w-3xl mx-auto" id="comments">
  <p class="sr-only" role="status" aria-live="polite" aria-atomic="true" data-test="comments-status">{statusMessage}</p>
  <div data-reveal="rise" class="mt-4">
    {#if commentsClosed}
      <p data-test="comments-closed" class="rounded-[var(--momo-radius-sm)] border border-[var(--button-border-color)] px-4 py-3 text-sm text-[var(--text-color-70)]">
        {t('comments.closed')}
      </p>
    {:else}
    <!-- novalidate：接管浏览器原生校验气泡，改用内容输入区下方的一条表单级内联错误 -->
    <form on:submit|preventDefault={() => submitComment()} novalidate aria-label={t('comments.commentForm')} class="space-y-4">
      <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div class="">
          <label for="author" class="block text-sm text-[var(--text-color)] mb-1">{t('comments.name')}<span class="text-red-500">*</span></label>
          <input id="author" type="text" placeholder={placeholderName || t('comments.required')} bind:this={authorEl} bind:value={author}
            on:blur={() => validateField('author')} on:input={() => clearFieldError('author')}
            aria-required="true"
            aria-invalid={fieldErrors.author ? 'true' : undefined}
            aria-describedby={fieldErrors.author ? 'comment-form-error' : undefined}
            class="rounded-[var(--momo-radius-sm)] w-full text-[var(--text-color)] border {fieldErrors.author ? 'border-red-500' : 'border-[var(--button-border-color)]'}  focus:outline-none focus:border-[var(--link-color)] text-sm p-2" />
        </div>
        <div class="">
          <label for="email" class="block text-sm text-[var(--text-color)] mb-1">{t('comments.email')}<span class="text-red-500">*</span></label>
          <input id="email" type="email" placeholder={placeholderEmail || t('comments.required')} bind:this={emailEl} bind:value={email}
            on:blur={() => validateField('email')} on:input={() => clearFieldError('email')}
            aria-required="true"
            aria-invalid={fieldErrors.email ? 'true' : undefined}
            aria-describedby={fieldErrors.email ? 'comment-form-error' : undefined}
            class="rounded-[var(--momo-radius-sm)] w-full text-[var(--text-color)] border {fieldErrors.email ? 'border-red-500' : 'border-[var(--button-border-color)]'}  focus:outline-none focus:border-[var(--link-color)] text-sm p-2" />
        </div>
        <div class="">
          <label for="url" class="block text-sm text-[var(--text-color)] mb-1">{t('comments.site')}</label>
          <input id="url" type="url" placeholder={placeholderUrl || t('comments.optional')} bind:this={urlEl} bind:value={url}
            on:blur={() => validateField('url')} on:input={() => clearFieldError('url')}
            aria-invalid={fieldErrors.url ? 'true' : undefined}
            aria-describedby={fieldErrors.url ? 'comment-form-error' : undefined}
            class="rounded-[var(--momo-radius-sm)] w-full text-[var(--text-color)] border {fieldErrors.url ? 'border-red-500' : 'border-[var(--button-border-color)]'}  focus:outline-none focus:border-[var(--link-color)] text-sm p-2" />
        </div>

        {#if adminCommentKeyConfigured && isAdminEmail}
          <div>
            <label for="admin-key" class="block text-sm text-[var(--text-color)] mb-1">{t('comments.adminKey')}<span class="text-red-500">*</span></label>
            <input id="admin-key" type="password" placeholder={t('comments.adminKeyPlaceholder')} bind:value={adminKey}
              class="rounded-[var(--momo-radius-sm)] w-full text-[var(--text-color)] border border-[var(--button-border-color)] focus:outline-none focus:border-[var(--link-color)] text-sm p-2" />
          </div>
        {/if}
      </div>

      <div class="mb-2">
        {#if showPreview}
          <div
            class="rounded-[var(--momo-radius-sm)] border text-[var(--text-color)] border-[var(--button-border-color)] p-3 min-h-[100px] text-sm leading-relaxed comment-preview"
            use:emojify={{ images: emojiImages, html: content }}>
            {#if content.trim() === ''}
              <p>{t('comments.preview')}</p>
            {:else}
              <div>{@html DOMPurify.sanitize(previewHtml)}</div>
            {/if}
          </div>
          {#if markdownWarnings.length > 0}
            <div class="mt-1 text-xs text-amber-500">
              {#each markdownWarnings as warning}
                <p>{warning === 'codeFence' ? t('comments.codeFence') : t('comments.inlineCode')}</p>
              {/each}
            </div>
          {/if}
        {:else}
          <textarea placeholder={placeholderContent || t('comments.welcome')}
            class="rounded-[var(--momo-radius-sm)] w-full border text-[var(--text-color)] {(fieldErrors.content || contentOverLimit) ? 'border-red-500' : 'border-[var(--button-border-color)]'} focus:outline-none focus:border-[var(--link-color)] text-sm p-3 min-h-[100px]"
            bind:this={contentEl}
            on:blur={() => validateField('content')}
            on:input={() => clearFieldError('content')}
            aria-required="true"
            aria-invalid={(fieldErrors.content || contentOverLimit) ? 'true' : undefined}
            aria-describedby={(fieldErrors.content || contentOverLimit) ? 'comment-form-error' : undefined}
            bind:value={content}></textarea>
        {/if}

        <!-- 唯一的一条表单级错误提示：取 author → email → url → content 中第一个非法字段的文案 -->
        {#if shownFormError}
          <p id="comment-form-error" class="mt-1 text-xs text-red-500" role="alert">{errorText(shownFormError)}</p>
        {/if}
      </div>

      <div class="relative flex flex-wrap justify-between items-center gap-3">
        <!-- 表情按钮：后端关闭表情或地址列表为空时不渲染 -->
        {#if emojiAvailable}
          <EmojiPicker {language} cdnUrls={emojiCdnUrls} disabled={showPreview}
            bind:emojiSet onPick={insertEmoji} />
        {/if}

        <div class="ml-auto flex flex-wrap items-center justify-end gap-3">
          {#if verifyEnabled}
            <SilentVerify
              bind:this={verifyComponent}
              {apiUrl}
              {postSlug}
              {language}
              honeypotField={verifyHoneypot}
              onTicket={(ticket) => (verifyTicket = ticket)}
            />
          {/if}
          <button
            type="button"
            on:click={togglePreview}
            disabled={!showPreview && !content.trim()}
            class="comment-press-btn rounded-[var(--momo-radius-sm)] px-4 py-2 text-sm font-medium text-[var(--text-color)] border border-[var(--button-border-color)] disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-transparent"
          >
            {showPreview ? t('comments.write') : t('comments.preview')}
          </button>
          <button type="submit" disabled={submitting || !canSubmit}
            class="comment-press-btn rounded-[var(--momo-radius-sm)] px-4 py-2 text-sm font-medium text-[var(--text-color)] border border-[var(--button-border-color)] disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-transparent">
            {submitting ? t('comments.sending') : t('comments.send')}
          </button>
        </div>
      </div>
    </form>
    {/if}
  </div>

  <div class="" id="comments-content" role="region" aria-label={t('comments.commentList')} aria-busy={loading ? 'true' : 'false'}>
    {#if !loadingMore && loading}
      <div data-reveal="rise" data-test="comments-loading"
        class="flex flex-col items-center justify-center gap-3 py-10 text-center">
        <svg class="animate-spin h-6 w-6 text-[var(--text-color)]/70" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" aria-hidden="true">
          <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
          <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
        </svg>
        <p class="text-sm text-[var(--text-color)]/80">{t('comments.loading')}</p>
      </div>
    {:else if error}
      <div data-reveal="rise" data-test="comments-error"
        class="flex flex-col items-center justify-center gap-3 py-10 text-center">
        <p class="text-sm text-red-500" data-test="comments-error-text" role="alert">{error}</p>
      </div>
    {:else}
      <div class="flex items-center justify-between gap-3 mt-6 mb-4">
        <h4 data-reveal="rise" class="text-[var(--text-color)] text-base font-semibold">{countComments(comments)} {t('comments.comments')}</h4>
        <!-- 排序切换：仅在 comment_sort_switchable === 'true' 且选项 ≥ 2 时提供给访客；
             按钮与顺序完全由后端 meta comment_sort_options 决定（默认 最新 | 最早，可含 最热门） -->
        {#if sortSwitchable && sortOptions.length > 1}
          <div data-test="comment-sort" role="group" aria-label={t('comments.sortLabel')} class="flex items-center gap-2 text-sm">
            {#each sortOptions as option, index (option)}
              {#if index > 0}
                <span aria-hidden="true" class="text-[var(--button-border-color)]">|</span>
              {/if}
              <button type="button" data-test={`comment-sort-${option}`}
                aria-pressed={sortOrder === option}
                on:click={() => handleSortChange(option)}
                class="comment-sort-btn cursor-pointer bg-transparent border-0 p-0 transition-colors duration-200 hover:text-[var(--link-color)] {sortOrder === option ? 'text-[var(--link-color)] font-semibold' : 'text-[var(--text-color-70)]'}">
                {sortLabel(option)}
              </button>
            {/each}
          </div>
        {/if}
      </div>

      <div class="space-y-6">
        <!-- keyed：列表刷新后按评论 id 复用实例，点赞的本地态不会错位到别的评论上 -->
        {#each comments as c (c.id)}
          <!-- 入场交给 CommentItem 自己的 data-reveal，这里不要再套 in:fly（两段动画会叠加） -->
          <CommentItem {c} {postSlug} {author} {email} {url} {language} {apiUrl}
            {bloggerBadgeEnabled} {bloggerBadgeText} {adminCommentKeyConfigured} {adminEmailHashes}
            emojiImages={emojiImages} {emojiCdnUrls} {emojiEnabled} {verifyReady} {likesEnabled} {commentsClosed}
            {notifyOption} {hooks} {focusCommentId} {onError}
            on:emojiSetChange={(e) => (emojiSet = e.detail)}
            on:reply={(e) => setReplyingTo(e.detail)}
            on:cancel={() => setReplyingTo(null)}
            on:submit={async (e) => {
              await submitComment(e.detail.parentId, e.detail);
            }}
            replyingToId={replyingToId}
            replySubmittingId={replySubmittingId}
            on:userInfoChange={(e) => {
              author = e.detail.author;
              email = e.detail.email;
              url = e.detail.url;
            }} />
        {/each}
      </div>

      {#if hasMore}
        <div class="flex justify-center mt-8">
          <button on:click={loadMoreComments}
            disabled={loadingMore}
            class="comment-press-btn rounded-[var(--momo-radius-sm)] px-6 py-2.5 w-full text-sm font-medium text-[var(--text-color)] bg-transparent transition-colors duration-300 ease-in-out disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2">
            {#if loadingMore}
              <svg class="animate-spin h-4 w-4 text-[var(--text-color)]" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
                <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
              </svg>
            {/if}
            {loadingMore ? t('comments.loading') : t('comments.loadMore')}
          </button>
        </div>
      {/if}
    {/if}
  </div>
</div>

<style>
  .comment-preview :global(h1),
  .comment-preview :global(h2),
  .comment-preview :global(h3),
  .comment-preview :global(h4) {
    margin-top: 1rem;
    margin-bottom: 0.5rem;
    font-weight: 600;
    line-height: 1.3;
  }
  .comment-preview :global(h1) { font-size: 1.5rem; }
  .comment-preview :global(h2) { font-size: 1.25rem; }
  .comment-preview :global(h3) { font-size: 1.1rem; }
  .comment-preview :global(p) { margin-bottom: 0.5rem; }
  .comment-preview :global(ul),
  .comment-preview :global(ol) {
    margin-bottom: 0.5rem;
    padding-left: 1.5rem;
  }
  .comment-preview :global(ul) { list-style-type: disc; }
  .comment-preview :global(ol) { list-style-type: decimal; }
  .comment-preview :global(li) { margin-bottom: 0.25rem; }
  .comment-preview :global(blockquote) {
    border-left: 3px solid var(--link-color, #6366f1);
    padding-left: 0.75rem;
    margin: 0.5rem 0;
    opacity: 0.85;
  }
  .comment-preview :global(pre) {
    background: color-mix(in srgb, var(--text-color) 8%, transparent);
    border-radius: 4px;
    padding: 0.75rem;
    overflow-x: auto;
    margin: 0.5rem 0;
    font-size: 0.85rem;
  }
  .comment-preview :global(code) {
    background: color-mix(in srgb, var(--text-color) 6%, transparent);
    border-radius: 3px;
    padding: 0.15rem 0.3rem;
    font-size: 0.85rem;
    font-family: monospace;
  }
  .comment-preview :global(pre code) {
    background: none;
    padding: 0;
    border-radius: 0;
  }
  .comment-preview :global(a) {
    color: var(--link-color, #6366f1);
    text-decoration: underline;
  }
  .comment-preview :global(img) {
    max-width: 100%;
    height: auto;
    border-radius: 4px;
    margin: 0.5rem 0;
  }
  .comment-preview :global(hr) {
    border: none;
    border-top: 1px solid var(--button-border-color, #ddd);
    margin: 1rem 0;
  }
  .comment-preview :global(table) {
    border-collapse: collapse;
    width: 100%;
    margin: 0.5rem 0;
    font-size: 0.9rem;
  }
  .comment-preview :global(th),
  .comment-preview :global(td) {
    border: 1px solid var(--button-border-color, #ddd);
    padding: 0.4rem 0.6rem;
    text-align: left;
  }
  .comment-preview :global(th) {
    font-weight: 600;
    background: color-mix(in srgb, var(--text-color) 8%, transparent);
  }
  .comment-preview :global(del) {
    text-decoration: line-through;
    opacity: 0.7;
  }
</style>
