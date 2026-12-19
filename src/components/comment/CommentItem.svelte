<script lang="ts">
  import { createEventDispatcher, onMount, tick } from 'svelte';
  import EmojiPicker from './emoji/EmojiPicker.svelte';
  import { emojify } from './emoji/render';
  import type { EmojiSet } from './emoji/owo';
  import { slide } from 'svelte/transition';
  import DOMPurify from 'dompurify';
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
  import { formatFullDate } from '@/utils/content/time';
  import { notify, type NotifyOption } from '@utils/client/notify';
  import CommentItem from './CommentItem.svelte';
  import { DEFAULT_AVATAR_URL } from '@/utils/image/avatar';
  import type { CommentHooks, MomoErrorDetail } from './types';
  import { highlightCommentElement } from '@utils/client/commentAnchor';

  export let c: any;
  export let postSlug: string;
  export let replyingToId: number | null = null;
  export let author: string = '';
  export let email: string = '';
  export let url: string = '';
  export let language: string = 'zh-cn';
  export let apiUrl: string;
  export let bloggerBadgeEnabled: boolean = false;
  export let bloggerBadgeText: string = '博主';
  export let adminCommentKeyConfigured: boolean = false;
  export let adminEmailHashes: string[] = [];
  export let adminEmailHash: string = '';
  export let emojiImages: Map<string, string> | null = null;
  export let emojiCdnUrls: string[] = [];
  export let emojiCdnUrl: string = '';
  export let emojiEnabled: boolean = true;

  export let depth: number = 0; // 记录评论的层级，顶层为 0
  export let isFlattened: boolean = false; // 是否处于移动端被"拍平"的状态
  export let parentAuthorName: string = ''; // 记录它在回复谁（移动端拍平后使用）
  export let parentCommentId: string | number | null = null; // 用于锚点跳转的父评论 ID
  // 正在提交回复的评论 ID（由父组件统一维护）：相等即表示"本条评论的回复正在提交中"
  export let replySubmittingId: number | null = null;
  // 无感验证是否已放行（由 Comments 统一维护）：false 时回复按钮禁用
  export let verifyReady: boolean = true;
  // 点赞总开关（由 Comments 从 meta 解析后递归传下来）：false 时不渲染点赞按钮
  export let likesEnabled: boolean = false;
  // 提示方式：native（默认）/ toast / 自定义函数，由 Comments 逐层传下来
  export let notifyOption: NotifyOption = 'native';
  // 宿主渲染钩子：可选，不传时行为与历史版本一致
  export let hooks: CommentHooks | null = null;
  // 当前 URL hash 定位的评论 id（用于自动展开折叠的深层回复）
  export let focusCommentId: string | null = null;
  // 组件内部错误回调（点赞失败等），由 Comments 汇总后上报宿主
  export let onError: ((detail: MomoErrorDetail) => void) | undefined = undefined;

  let isMobile = false;

  onMount(() => {
    const mql = window.matchMedia('(max-width: 776px)');

    isMobile = mql.matches;

    const listener = (e: MediaQueryListEvent) => {
      isMobile = e.matches;
    };

    mql.addEventListener('change', listener);

    return () => mql.removeEventListener('change', listener);
  });

  const t = i18nit(language);

  let replyAuthor = '';
  let replyEmail = '';
  let replyUrl = '';
  let replyContent = '';
  let replyAdminKey = '';

  let replyShowPreview = false;
  let replyPreviewHtml = '';
  let replyMarkdownWarnings: string[] = [];
  let replyContentEl: HTMLTextAreaElement | undefined;
  let replyAuthorEl: HTMLInputElement | undefined;
  let replyEmailEl: HTMLInputElement | undefined;
  let replyUrlEl: HTMLInputElement | undefined;
  let replyButtonEl: HTMLButtonElement | undefined;
  let replyEmojiSet: EmojiSet | null = null;
  let replyFormWasOpen = false;

  // 回复表单内联校验错误码（空串 = 无错误）；规则与主表单共用 utils/validate
  let replyErrors: CommentFormFieldErrors = { author: '', email: '', url: '', content: '' };

  $: replyEmojiImages = replyEmojiSet?.images ?? emojiImages;

  /** 把表情插入回复输入框的光标处 */
  async function insertReplyEmoji(text: string) {
    const el = replyContentEl;
    if (!el) {
      replyContent += text;
      return;
    }
    const start = el.selectionStart ?? replyContent.length;
    const end = el.selectionEnd ?? start;
    replyContent = `${replyContent.slice(0, start)}${text}${replyContent.slice(end)}`;
    await tick();
    const position = start + text.length;
    el.focus();
    el.setSelectionRange(position, position);
  }

  // 回复表单打开/关闭时的焦点管理：打开后聚焦第一个空字段（或正文），
  // 关闭时如果焦点落回了 body（例如取消按钮被移除），把焦点还给「回复」按钮。
  $: manageReplyFormFocus(replyingToId === c.id);

  function manageReplyFormFocus(isOpen: boolean) {
    if (isOpen === replyFormWasOpen) return;
    replyFormWasOpen = isOpen;
    tick().then(() => {
      if (isOpen) {
        if (replyingToId !== c.id) return;
        const target =
          replyAuthorEl && replyAuthor.trim() === '' ? replyAuthorEl : replyContentEl ?? replyAuthorEl;
        if (target && typeof target.focus === 'function') target.focus();
      } else if (typeof document !== 'undefined') {
        const active = document.activeElement;
        if ((!active || active === document.body) && replyButtonEl) replyButtonEl.focus();
      }
    });
  }

  // 提交中状态由父组件维护
  $: isReplySubmitting = replySubmittingId === c.id;

  // 回复表单被父组件关闭后清空内容
  $: if (replyingToId !== c.id && (replyContent || replyAdminKey || replyShowPreview)) {
    replyContent = '';
    replyAdminKey = '';
    replyShowPreview = false;
    replyPreviewHtml = '';
    replyMarkdownWarnings = [];
    replyErrors = { author: '', email: '', url: '', content: '' };
  }

  $: adminHashList = adminEmailHashes.length > 0 ? adminEmailHashes : (adminEmailHash ? [adminEmailHash] : []);
  $: emojiUrlList = emojiCdnUrls.length > 0 ? emojiCdnUrls : (emojiCdnUrl ? [emojiCdnUrl] : []);

  $: isAdminEmail = false;
  $: if (email && adminHashList.length > 0) {
    sha256(email).then(hash => { isAdminEmail = adminHashList.includes(hash); });
  } else {
    isAdminEmail = false;
  }

  async function sha256(str: string): Promise<string> {
    const encoder = new TextEncoder();
    const data = encoder.encode(str.toLowerCase().trim());
    const hash = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('');
  }

  function toggleReplyPreview() {
    if (!replyContent.trim()) return;

    if (!replyShowPreview) {
      replyPreviewHtml = parseMarkdown(replyContent);
      replyMarkdownWarnings = validateMarkdown(replyContent);
    }
    replyShowPreview = !replyShowPreview;
  }

  const dispatch = createEventDispatcher();

  // 表情面板就绪后冒泡给 Comments；必须放在 dispatch 声明之后（避免 TDZ）
  $: if (replyEmojiSet) dispatch('emojiSetChange', replyEmojiSet);

  /** 渲染钩子：头像地址（返回空/非字符串时回落评论自带值） */
  function resolveAvatar(comment: any): string | null | undefined {
    const fallback = comment?.avatar;
    if (!hooks?.avatar) return fallback;
    try {
      const custom = hooks.avatar(comment, fallback);
      return typeof custom === 'string' && custom !== '' ? custom : fallback;
    } catch (e) {
      console.warn('[momo-comment] avatar hook failed:', e);
      return fallback;
    }
  }

  /** 渲染钩子：正文 HTML（返回后仍会经过 DOMPurify 清洗） */
  function resolveContent(comment: any): string {
    const html = typeof comment?.contentHtml === 'string' ? comment.contentHtml : '';
    if (!hooks?.content) return html;
    try {
      const custom = hooks.content(comment, html);
      return typeof custom === 'string' ? custom : html;
    } catch (e) {
      console.warn('[momo-comment] content hook failed:', e);
      return html;
    }
  }

  /** 渲染钩子：根节点追加 class */
  function resolveExtraClass(comment: any, level: number): string {
    if (!hooks?.className) return '';
    try {
      const custom = hooks.className(comment, level);
      return typeof custom === 'string' ? custom : '';
    } catch (e) {
      console.warn('[momo-comment] className hook failed:', e);
      return '';
    }
  }

  $: avatarUrl = resolveAvatar(c);
  $: renderedContentHtml = resolveContent(c);
  $: extraClass = resolveExtraClass(c, depth);

  /** 后端下发的可选布尔标记（缺省/false 时省略或 false，兼容 'true' 字符串） */
  function isFlagSet(value: any): boolean {
    return value === true || value === 'true';
  }
  $: isPinned = isFlagSet(c?.isPinned);
  $: isFeatured = isFlagSet(c?.isFeatured);
  $: isBloggerLiked = isFlagSet(c?.bloggerLiked);

  /** 头像加载失败时回退到内置默认头像；只兜底一次，防止死循环 */
  function handleAvatarError(event: Event) {
    const img = event.currentTarget as HTMLImageElement | null;
    if (!img || img.dataset.avatarFallback === '1') return;
    img.dataset.avatarFallback = '1';
    img.src = DEFAULT_AVATAR_URL;
  }

  /** 作者链接协议白名单：仅放行 http/https/mailto（含相对路径），其余返回空串 */
  function safeUrl(value: any): string {
    if (!value || typeof value !== 'string') return '';
    try {
      const url = new URL(value, window.location.origin);
      if (url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'mailto:') {
        return value;
      }
      return '';
    } catch {
      return '';
    }
  }

  $: commentUrl = safeUrl(c.url);

  /**
   * 休眠链接（doc/link_security.md 2.3）：为 true 且网址安全时昵称与头像不再渲染成 `<a>`，
   * 只弹小浮窗提示「暂时无法由本站跳转访问」，没有任何继续访问的入口。
   */
  $: isDormantUrl = c?.urlDormant === true && commentUrl !== '';

  /** 浮窗是否打开；位置按触发元素实时位置算 */
  let showDormantTip = false;
  let dormantTipStyle = '';
  let dormantTipEl: HTMLElement | null = null;

  // ⚠️ 必须用 position: fixed + 实测坐标：嵌套回复外层有 overflow-hidden，absolute 会被裁掉
  function toggleDormantTip(event: MouseEvent) {
    if (showDormantTip) {
      showDormantTip = false;
      return;
    }
    const trigger = event.currentTarget as HTMLElement | null;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    // 右侧留 8px 边距，避免浮窗跑出视口
    const maxLeft = Math.max(8, (window.innerWidth || 0) - 288);
    const left = Math.min(Math.max(8, rect.left), maxLeft);
    dormantTipStyle = `left: ${left}px; top: ${rect.bottom + 6}px;`;
    showDormantTip = true;
  }

  function closeDormantTip() {
    showDormantTip = false;
  }

  /** 点浮窗与触发元素之外关闭 */
  function handleDormantWindowClick(event: MouseEvent) {
    if (!showDormantTip) return;
    const target = event.target as Node | null;
    if (dormantTipEl && target && dormantTipEl.contains(target)) return;
    if (target instanceof Element && target.closest('[data-dormant-trigger]')) return;
    closeDormantTip();
  }

  function handleWindowKeydown(event: KeyboardEvent) {
    if (event.key !== 'Escape') return;
    closeDormantTip();
    // 回复表单打开时按 Esc 关闭（焦点与键盘操作更符合常见弹层习惯）
    if (replyingToId === c.id) dispatch('cancel');
  }

  /** 滚动 / 改变窗口大小时直接关闭浮窗（位置会脱位） */
  function handleDormantViewportChange() {
    if (showDormantTip) closeDormantTip();
  }

  /** 错误码 → 当前语言的提示文案（无错误时为空串） */
  function errorText(code: CommentFieldError): string {
    return code ? t(`comments.${code}`) : '';
  }

  /** 表单级错误：按 author → email → url → content 取第一个非空错误码（回复输入区下方只渲染这一条） */
  $: replyErrorCode = replyErrors.author || replyErrors.email || replyErrors.url || replyErrors.content || '';

  /** 输入过程中实时提示正文超限（与主表单同口径：其他字段的错误优先） */
  $: replyContentOverLimit = !isContentWithinLimit(replyContent);
  $: replyShownError = replyErrorCode || (replyContentOverLimit ? 'contentTooLong' : '');

  /** 单字段校验器：与主表单共用 utils/validate 的同一套规则 */
  const FIELD_VALIDATORS: Record<keyof CommentFormValues, (value: unknown) => CommentFieldError> = {
    author: validateAuthor,
    email: validateEmail,
    url: validateUrl,
    content: validateContent,
  };

  const FIELD_ELEMENTS: Record<keyof CommentFormValues, () => HTMLElement | undefined> = {
    author: () => replyAuthorEl,
    email: () => replyEmailEl,
    url: () => replyUrlEl,
    content: () => replyContentEl,
  };

  /** input 事件：用户开始修正时立刻清掉该字段的错误 */
  function clearReplyError(field: keyof CommentFormValues) {
    if (!replyErrors[field]) return;
    replyErrors = { ...replyErrors, [field]: '' };
  }

  /** blur 事件：只校验失去焦点的那个字段 */
  function validateReplyField(field: keyof CommentFormValues) {
    const code = FIELD_VALIDATORS[field]({ author: replyAuthor, email: replyEmail, url: replyUrl, content: replyContent }[field]);
    if (replyErrors[field] === code) return;
    replyErrors = { ...replyErrors, [field]: code };
  }

  /** 聚焦第一个非法字段（预览态下没有 textarea，先切回编辑模式） */
  async function focusInvalidReplyField(field: keyof CommentFormValues) {
    if (field === 'content' && replyShowPreview) {
      replyShowPreview = false;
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

  /** 回复表单提交：先校验全部字段（不合法则不派发 submit），payload 用 trim 后的值 */
  async function handleReplySubmit() {
    // 提交中状态由父组件设置（replySubmittingId），提交完成后复位；
    // 提交失败时保留回复内容，成功时父组件会关闭表单并触发内容清空
    if (isReplySubmitting) return;

    const result = validateCommentForm({
      author: replyAuthor,
      email: replyEmail,
      url: replyUrl,
      content: replyContent,
    });
    replyErrors = result.errors;
    if (!result.valid) {
      if (result.firstInvalidField) await focusInvalidReplyField(result.firstInvalidField);
      return;
    }

    dispatch('submit', {
      parentId: c.id,
      author: result.values.author,
      email: result.values.email,
      url: result.values.url,
      content: result.values.content,
      post_url: window.location.href,
      admin_key: replyAdminKey || undefined,
    });
  }

  $: canSubmitReply =
    replyAuthor.trim() !== '' &&
    replyEmail.trim() !== '' &&
    replyContent.trim() !== '' &&
    isContentWithinLimit(replyContent) &&
    verifyReady;

  // ---- 点赞：乐观更新 + 失败回滚（仅 likesEnabled 时渲染按钮） ----
  let liked = c.liked === true;
  let likeCount = Number(c.likeCount) || 0;
  let likePending = false;
  // 记录「本地态来自父级 prop 的哪个版本」：列表刷新（父级换了 c 对象/字段）时同步，
  // 但请求进行中不覆盖乐观状态，避免服务端返回前被旧值打回去。
  let likeSource = { liked: c.liked === true, likeCount: Number(c.likeCount) || 0 };
  $: {
    const nextLiked = c.liked === true;
    const nextCount = Number(c.likeCount) || 0;
    if (nextLiked !== likeSource.liked || nextCount !== likeSource.likeCount) {
      likeSource = { liked: nextLiked, likeCount: nextCount };
      if (!likePending) {
        liked = nextLiked;
        likeCount = nextCount;
      }
    }
  }

  /** 点赞 / 取消点赞：先本地乐观更新，成功后采用服务端值，失败回滚并提示 */
  async function toggleLike() {
    if (!likesEnabled || likePending) return;
    const wasLiked = liked;
    const prevCount = likeCount;
    likePending = true;
    // 乐观更新：立即反馈
    liked = !wasLiked;
    likeCount = Math.max(0, prevCount + (wasLiked ? -1 : 1));
    try {
      const res = await fetch(`${apiUrl}/api/comments/${c.id}/like`, {
        method: wasLiked ? 'DELETE' : 'POST',
      });
      const data = await res.json().catch(() => null);
      const succeeded = res.ok && (data?.code === undefined || data.code === 200);
      if (!succeeded) throw new Error(`HTTP ${res.status}`);
      // 以服务端返回的计数/状态为准（幂等接口下可能与本地预估不同）
      const serverCount = Number(data?.data?.likeCount);
      const serverLiked = data?.data?.liked;
      if (Number.isFinite(serverCount)) likeCount = serverCount;
      liked = typeof serverLiked === 'boolean' ? serverLiked : !wasLiked;
    } catch (err) {
      // 失败（含非 200 / 429 / 网络异常）回滚到点击前的状态
      liked = wasLiked;
      likeCount = prevCount;
      const message = t('comments.likeFailed');
      notify(message, notifyOption, 'error');
      if (typeof onError === 'function') {
        try {
          onError({ type: 'like', message, error: err });
        } catch (e) {
          console.warn('[momo-comment] onError callback failed:', e);
        }
      }
    } finally {
      likePending = false;
    }
  }

  function isValidHtml(str: string): boolean {
    const parser = new DOMParser();
    const doc = parser.parseFromString(str, 'text/html');

    const errorNode = doc.querySelector('parsererror');
    if (errorNode) return false;

    return doc.body.childNodes.length > 0;
  }

  /** 将嵌套的回复树拍平为一维数组，供移动端展示 */
  function flattenRepliesWithParent(replies: any[], pName: string, pId: any): any[] {
    if (!replies || !replies.length) return [];
    let res: any[] = [];
    for (const r of replies) {
      res.push({
        ...r,
        _parentName: pName,
        _parentId: pId
      });
      if (r.replies && r.replies.length > 0) {
        res = res.concat(flattenRepliesWithParent(r.replies, r.author, r.id));
      }
    }
    return res;
  }

  /** 手机端拍平列表的排序：置顶优先，其余仍按发布时间正序（顶层评论以服务端顺序为准） */
  function compareFlattenedReplies(a: any, b: any): number {
    const pinnedDiff = (isFlagSet(b?.isPinned) ? 1 : 0) - (isFlagSet(a?.isPinned) ? 1 : 0);
    if (pinnedDiff !== 0) return pinnedDiff;
    return new Date(a.pubDate).getTime() - new Date(b.pubDate).getTime();
  }

  // 仅顶层评论（depth === 0）计算拍平数组：置顶优先 + 时间正序
  $: mobileFlattenedReplies = (depth === 0 && c.replies)
    ? flattenRepliesWithParent(c.replies, c.author, c.id).sort(compareFlattenedReplies)
    : [];

  let showAllReplies = false;

  $: hiddenRepliesCount = c.replies ? Math.max(0, c.replies.length - 1) : 0;
  $: hasHiddenReplies = hiddenRepliesCount > 0;

  $: hiddenMobileCount = mobileFlattenedReplies ? Math.max(0, mobileFlattenedReplies.length - 1) : 0;
  $: hasHiddenMobileReplies = hiddenMobileCount > 0;

  /** id 比较：评论 id 可能是数字或字符串 */
  function sameCommentId(a: any, b: any): boolean {
    return a !== null && a !== undefined && b !== null && b !== undefined && String(a) === String(b);
  }

  /** 评论树的某个后代是否是 focusCommentId（用于 hash 定位时自动展开所有折叠层） */
  function subtreeHasCommentId(node: any, id: string): boolean {
    if (!node) return false;
    if (Array.isArray(node)) return node.some((item) => subtreeHasCommentId(item, id));
    if (sameCommentId(node.id, id)) return true;
    return Array.isArray(node.replies) ? subtreeHasCommentId(node.replies, id) : false;
  }

  $: if (focusCommentId && subtreeHasCommentId(c.replies, focusCommentId)) showAllReplies = true;
  $: if (
    focusCommentId &&
    depth === 0 &&
    mobileFlattenedReplies.some((reply) => sameCommentId(reply.id, focusCommentId))
  ) {
    showAllReplies = true;
  }
</script>

<!-- 只有顶层评论参与入场：回复不单独打 data-reveal，整串一起浮出 -->
<div id="comment-{c.id}" data-reveal={depth === 0 ? 'rise' : undefined} tabindex="-1" class="flex gap-2 md:gap-3 w-full max-w-full {extraClass}">
  {#if isDormantUrl}
  <button type="button" class="w-10 h-10 shrink-0" data-test="link-dormant-avatar" data-dormant-trigger
    title={t('comments.linkDormantTip')} aria-label={t('comments.linkDormantTip')} aria-expanded={showDormantTip}
    on:click={toggleDormantTip}>
    <img src={avatarUrl} alt="avatar" loading="lazy" decoding="async" referrerpolicy="no-referrer" on:error={handleAvatarError} class="w-10 h-10 rounded-full object-cover"/>
  </button>
  {:else if commentUrl}
  <a href={commentUrl} target="_blank" rel="noopener noreferrer" class="w-10 h-10 shrink-0">
    <img src={avatarUrl} alt="avatar" loading="lazy" decoding="async" referrerpolicy="no-referrer" on:error={handleAvatarError} class="w-10 h-10 rounded-full object-cover"/>
  </a>
  {:else}
  <img src={avatarUrl} alt="avatar" loading="lazy" decoding="async" referrerpolicy="no-referrer" on:error={handleAvatarError} class="w-10 h-10 rounded-full object-cover shrink-0"/>
  {/if}

  <div class="flex-1 min-w-0">
    <div class="flex items-center flex-wrap gap-x-2 gap-y-1" data-comment-head>
      {#if isDormantUrl}
        <button type="button" data-test="link-dormant-author" data-dormant-trigger
          class="font-semibold text-[var(--text-color)] hover:text-[var(--link-color)] active:text-[var(--link-color)] transition-colors"
          title={t('comments.linkDormantTip')} aria-expanded={showDormantTip}
          on:click={toggleDormantTip}>
          {c.author}
        </button>
      {:else if commentUrl}
        <a href={commentUrl} target="_blank" rel="noopener noreferrer" class="font-semibold text-[var(--text-color)] hover:text-[var(--link-color)] active:text-[var(--link-color)] transition-colors">
          {c.author}
        </a>
      {:else}
        <span class="font-semibold text-[var(--text-color)]">{c.author}</span>
      {/if}

      {#if c.isBlogger && bloggerBadgeEnabled}
        {#if bloggerBadgeText}
          <span class="inline-flex items-center px-1.5 py-0.5 rounded-[var(--momo-radius-xs)] text-xs font-medium blogger-badge">{bloggerBadgeText}</span>
        {:else}
          <svg class="w-5 h-5 blogger-badge-icon align-middle" viewBox="0 0 24 24" fill="currentColor"><path d="M20.396 11c-.018-.646-.215-1.275-.57-1.816-.354-.54-.852-.972-1.438-1.246.223-.607.27-1.264.14-1.897-.131-.634-.437-1.218-.882-1.687-.47-.445-1.053-.75-1.687-.882-.633-.13-1.29-.083-1.897.14-.273-.587-.704-1.086-1.245-1.44S11.647 1.62 11 1.604c-.646.017-1.273.213-1.813.568s-.969.854-1.24 1.44c-.608-.223-1.267-.272-1.902-.14-.635.13-1.22.436-1.69.882-.445.47-.749 1.055-.878 1.688-.13.633-.08 1.29.144 1.896-.587.274-1.087.705-1.443 1.245-.356.54-.555 1.17-.574 1.817.02.647.218 1.276.574 1.817.356.54.856.972 1.443 1.245-.224.606-.274 1.263-.144 1.896.13.634.433 1.218.877 1.688.47.443 1.054.747 1.687.878.633.132 1.29.084 1.897-.136.274.586.705 1.084 1.246 1.439.54.354 1.17.551 1.816.569.647-.016 1.276-.213 1.817-.567s.972-.854 1.245-1.44c.604.239 1.266.296 1.903.164.636-.132 1.22-.447 1.68-.907.46-.46.776-1.044.908-1.681s.075-1.299-.165-1.903c.586-.274 1.084-.705 1.439-1.246.354-.54.551-1.17.569-1.816zM9.662 14.85l-3.429-3.428 1.293-1.302 2.072 2.072 4.4-4.794 1.347 1.246z"/></svg>
        {/if}
      {/if}

      {#if isPinned}
        <span class="comment-badge comment-badge-pinned" data-test="badge-pinned"
          title={t('comments.pinned')} aria-label={t('comments.pinned')}>
          <svg class="comment-badge-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M16 9V4h1c.55 0 1-.45 1-1s-.45-1-1-1H7c-.55 0-1 .45-1 1s.45 1 1 1h1v5c0 1.66-1.34 3-3 3v2h5.97v7l1 1 1-1v-7H19v-2c-1.66 0-3-1.34-3-3z"/>
          </svg>
          <span>{t('comments.pinned')}</span>
        </span>
      {/if}

      {#if isFeatured}
        <span class="comment-badge comment-badge-featured" data-test="badge-featured"
          title={t('comments.featured')} aria-label={t('comments.featured')}>
          <svg class="comment-badge-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/>
          </svg>
          <span>{t('comments.featured')}</span>
        </span>
      {/if}

      {#if isBloggerLiked}
        <span class="comment-badge comment-badge-blogger-liked" data-test="badge-blogger-liked"
          title={t('comments.bloggerLiked')} aria-label={t('comments.bloggerLiked')}>
          <svg class="comment-badge-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/>
          </svg>
          <span>{t('comments.bloggerLiked')}</span>
        </span>
      {/if}

      {#if isFlattened && parentAuthorName}
        <span class="text-sm text-[var(--text-color-70)]">{t('comments.replyTo')}</span>
        <a
          href="#comment-{parentCommentId}"
          data-test="reply-parent"
          class="text-sm font-semibold text-[var(--link-color)] hover:underline active:underline transition-colors"
          on:click|preventDefault={() => highlightCommentElement(parentCommentId as string | number)}>
          {parentAuthorName}
        </a>
      {/if}

      <span class="text-sm text-[var(--text-color-70)]">{formatFullDate(new Date(c.pubDate), language)}</span>
    </div>

    <div class="text-[var(--text-color)] mt-1 leading-relaxed w-full max-w-full min-w-0 text-sm comment-content"
      use:emojify={{ images: emojiImages, html: renderedContentHtml }}>
      {#if renderedContentHtml && isValidHtml(renderedContentHtml)}
        <div class="break-words w-full max-w-full">{@html DOMPurify.sanitize(renderedContentHtml)}</div>
      {:else if c.contentText && typeof c.contentText === 'string' && c.contentText.trim() !== ''}
        <p class="break-words whitespace-pre-wrap overflow-hidden w-full max-w-full min-w-0">
          {c.contentText}
        </p>
      {:else if renderedContentHtml && renderedContentHtml.trim() !== ''}
        <p class="break-words whitespace-pre-wrap overflow-hidden w-full max-w-full min-w-0">
          {renderedContentHtml}
        </p>
      {:else}
        <p class="break-words whitespace-pre-wrap overflow-hidden w-full max-w-full min-w-0 text-gray-500">
          {t('comments.noContent')}
        </p>
      {/if}
    </div>

    <div class="mt-1 flex items-center gap-4 text-sm text-[var(--text-color-70)]">
      <button type="button" bind:this={replyButtonEl}
        aria-expanded={replyingToId === c.id}
        aria-controls={replyingToId === c.id ? `reply-form-${c.id}` : undefined}
        on:click={() => {
        dispatch('reply', c.id);
        replyAuthor = author;
        replyEmail = email;
        replyUrl = url;
      }} class="hover:text-[var(--link-color)] active:text-[var(--link-color)]">
        {t('comments.reply')}
      </button>
      <!-- 点赞：仅 comment_likes_enabled 开启时渲染（心形 + likeCount > 0 时显示计数） -->
      {#if likesEnabled}
        <button type="button" data-test="like-button"
          aria-pressed={liked ? 'true' : 'false'}
          aria-label={liked ? t('comments.liked') : t('comments.like')}
          title={liked ? t('comments.liked') : t('comments.like')}
          disabled={likePending}
          on:click={toggleLike}
          class="inline-flex items-center gap-1 hover:text-[var(--link-color)] active:text-[var(--link-color)] disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:text-[var(--text-color-70)]">
          {#if liked}
            <!-- 已赞：实心心形 -->
            <svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/>
            </svg>
          {:else}
            <!-- 未赞：空心心形 -->
            <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>
            </svg>
          {/if}
          {#if likeCount > 0}
            <span data-test="like-count">{likeCount}</span>
          {/if}
        </button>
      {/if}
    </div>

    <!-- 回复表单 -->
    {#if replyingToId === c.id}
      <div transition:slide={{ duration: 300 }} id="reply-form-{c.id}" data-test="reply-form" role="group"
        class="mt-4 pl-4 border-l-2 border-gray-200">
        <!-- novalidate：接管浏览器原生校验气泡，改用回复输入区下方的一条表单级内联错误 -->
        <form on:submit|preventDefault={handleReplySubmit} novalidate aria-label={t('comments.commentForm')} class="space-y-3">
          <div class="grid grid-cols-1 md:grid-cols-3 gap-2">
            <div>
              <label for="reply-author-{c.id}" class="block text-xs text-[var(--text-color)] mb-1">{t('comments.name')}<span class="text-red-500">*</span></label>
              <input id="reply-author-{c.id}" type="text" placeholder={t('comments.required')} bind:this={replyAuthorEl} bind:value={replyAuthor}
                on:input={() => { clearReplyError('author'); dispatch('userInfoChange', { author: replyAuthor, email: replyEmail, url: replyUrl }); }}
                on:blur={() => validateReplyField('author')}
                aria-required="true"
                aria-invalid={replyErrors.author ? 'true' : undefined}
                aria-describedby={replyErrors.author ? `reply-form-error-${c.id}` : undefined}
                class="rounded-[var(--momo-radius-sm)] w-full text-[var(--text-color)] border {replyErrors.author ? 'border-red-500' : 'border-[var(--button-border-color)]'} focus:outline-none focus:border-[var(--link-color)] text-sm py-1 px-2" />
            </div>
            <div>
              <label for="reply-email-{c.id}" class="block text-xs text-[var(--text-color)] mb-1">{t('comments.email')}<span class="text-red-500">*</span></label>
              <input id="reply-email-{c.id}" type="email" placeholder={t('comments.required')} bind:this={replyEmailEl} bind:value={replyEmail}
                on:input={() => { clearReplyError('email'); dispatch('userInfoChange', { author: replyAuthor, email: replyEmail, url: replyUrl }); }}
                on:blur={() => validateReplyField('email')}
                aria-required="true"
                aria-invalid={replyErrors.email ? 'true' : undefined}
                aria-describedby={replyErrors.email ? `reply-form-error-${c.id}` : undefined}
                class="rounded-[var(--momo-radius-sm)] w-full text-[var(--text-color)] border {replyErrors.email ? 'border-red-500' : 'border-[var(--button-border-color)]'} focus:outline-none focus:border-[var(--link-color)] text-sm py-1 px-2" />
            </div>
            <div>
              <label for="reply-url-{c.id}" class="block text-xs text-[var(--text-color)] mb-1">{t('comments.site')}</label>
              <input id="reply-url-{c.id}" type="url" placeholder={t('comments.optional')} bind:this={replyUrlEl} bind:value={replyUrl}
                on:input={() => { clearReplyError('url'); dispatch('userInfoChange', { author: replyAuthor, email: replyEmail, url: replyUrl }); }}
                on:blur={() => validateReplyField('url')}
                aria-invalid={replyErrors.url ? 'true' : undefined}
                aria-describedby={replyErrors.url ? `reply-form-error-${c.id}` : undefined}
                class="rounded-[var(--momo-radius-sm)] w-full text-[var(--text-color)] border {replyErrors.url ? 'border-red-500' : 'border-[var(--button-border-color)]'} focus:outline-none focus:border-[var(--link-color)] text-sm py-1 px-2" />
            </div>
          </div>

          {#if adminCommentKeyConfigured && isAdminEmail}
            <div>
              <label for="reply-admin-key-{c.id}" class="block text-xs text-[var(--text-color)] mb-1">{t('comments.adminKey')}<span class="text-red-500">*</span></label>
              <input id="reply-admin-key-{c.id}" type="password" placeholder={t('comments.adminKeyPlaceholder')} bind:value={replyAdminKey}
                class="rounded-[var(--momo-radius-sm)] w-full text-[var(--text-color)] border border-[var(--button-border-color)] focus:outline-none focus:border-[var(--link-color)] text-sm py-1 px-2" />
            </div>
          {/if}

          <div class="mb-2">
            {#if replyShowPreview}
              <div class="rounded-[var(--momo-radius-sm)] border text-[var(--text-color)] border-[var(--button-border-color)] p-2 min-h-[80px] text-sm leading-relaxed comment-content"
                use:emojify={{ images: replyEmojiImages, html: replyContent }}>
                {#if replyContent.trim() === ''}
                  <p>{t('comments.preview')}</p>
                {:else}
                  <div>{@html DOMPurify.sanitize(replyPreviewHtml)}</div>
                {/if}
              </div>
              {#if replyMarkdownWarnings.length > 0}
                <div class="mt-1 text-xs text-amber-500">
                  {#each replyMarkdownWarnings as warning}
                    <p>{warning === 'codeFence' ? t('comments.codeFence') : t('comments.inlineCode')}</p>
                  {/each}
                </div>
              {/if}
            {:else}
              <textarea placeholder={t('comments.replyPlaceholder')}
                class="rounded-[var(--momo-radius-sm)] w-full border text-[var(--text-color)] {(replyErrors.content || replyContentOverLimit) ? 'border-red-500' : 'border-[var(--button-border-color)]'} focus:outline-none focus:border-[var(--link-color)] text-sm p-2 min-h-[80px]"
                bind:this={replyContentEl}
                on:input={() => clearReplyError('content')}
                on:blur={() => validateReplyField('content')}
                aria-required="true"
                aria-invalid={(replyErrors.content || replyContentOverLimit) ? 'true' : undefined}
                aria-describedby={(replyErrors.content || replyContentOverLimit) ? `reply-form-error-${c.id}` : undefined}
                bind:value={replyContent}></textarea>
            {/if}

            <!-- 唯一的一条表单级错误提示：取 author → email → url → content 中第一个非法字段的文案 -->
            {#if replyShownError}
              <p id="reply-form-error-{c.id}" class="mt-1 text-xs text-red-500" role="alert">{errorText(replyShownError)}</p>
            {/if}
          </div>

          <div class="flex flex-wrap justify-between items-center gap-2 mt-2">
            {#if emojiEnabled && emojiUrlList.length > 0}
              <EmojiPicker {language} cdnUrls={emojiUrlList} disabled={replyShowPreview}
                bind:emojiSet={replyEmojiSet}
                onPick={insertReplyEmoji} />
            {/if}
            <div class="flex flex-wrap justify-end gap-2">
            <button type="button" on:click={toggleReplyPreview}
              disabled={!replyContent.trim()}
              class="rounded-[var(--momo-radius-sm)] px-3 py-1 text-sm text-[var(--text-color)] border border-[var(--button-border-color)] hover:bg-[var(--button-hover-bg-color)] active:bg-[var(--button-hover-bg-color)] disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-transparent">
              {replyShowPreview ? t('comments.write') : t('comments.preview')}
            </button>
            <button type="button" on:click={() => {
              dispatch('cancel');
            }} class="rounded-[var(--momo-radius-sm)] px-3 py-1 text-sm text-[var(--text-color)] border border-[var(--button-border-color)] hover:bg-[var(--button-hover-bg-color)] active:bg-[var(--button-hover-bg-color)]">
              {t('comments.cancel')}
            </button>
            <button type="submit" disabled={isReplySubmitting || !canSubmitReply} class="rounded-[var(--momo-radius-sm)] px-3 py-1 text-sm font-medium text-[var(--text-color)] border border-[var(--button-border-color)] hover:bg-[var(--button-hover-bg-color)] active:bg-[var(--button-hover-bg-color)] disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-transparent">
              {isReplySubmitting ? t('comments.sending') : t('comments.reply')}
            </button>
            </div>
          </div>
        </form>
      </div>
    {/if}

    <div class="border-l border-[var(--text-color)]/50 space-y-3 w-full pl-2 md:pl-3">
    {#if !isMobile}
      {#if c.replies && c.replies.length}
        {#each (showAllReplies ? c.replies : c.replies.slice(0, 1)) as reply (reply.id)}
          <div class="w-full max-w-full overflow-hidden mt-4 ">
            <CommentItem
              c={reply}
              {postSlug}
              {author}
              {email}
              {url}
              {apiUrl}
              {language}
              {bloggerBadgeEnabled}
              {bloggerBadgeText}
              {adminCommentKeyConfigured}
              {adminEmailHashes}
              {emojiImages}
              {emojiCdnUrls}
              {emojiEnabled}
              {verifyReady}
              {likesEnabled}
              {notifyOption}
              {hooks}
              {focusCommentId}
              {onError}
              on:emojiSetChange={(e) => dispatch('emojiSetChange', e.detail)}
              depth={depth + 1}
              isFlattened={false}
              on:reply={(e) => dispatch('reply', e.detail)}
              on:submit={(e) => dispatch('submit', e.detail)}
              on:cancel={() => dispatch('cancel')}
              replyingToId={replyingToId}
              replySubmittingId={replySubmittingId}
              on:userInfoChange={(e) => dispatch('userInfoChange', e.detail)}
            />
          </div>
        {/each}
        {#if hasHiddenReplies}
          <div class="flex justify-center mt-3">
            <button type="button" data-test="reply-toggle" aria-expanded={showAllReplies}
              on:click={() => showAllReplies = !showAllReplies}
              class="rounded-[var(--momo-radius-sm)] px-6 py-2.5 w-full text-sm font-medium text-[var(--text-color)] bg-transparent hover:bg-[var(--button-hover-color)] active:bg-[var(--button-hover-color)] transition-colors duration-300 ease-in-out">
              {showAllReplies ? t('comments.collapseReplies') : t('comments.showMoreReplies', { count: hiddenRepliesCount })}
            </button>
          </div>
        {/if}
      {/if}
    {:else}
      {#if depth === 0 && mobileFlattenedReplies.length > 0}
        {#each (showAllReplies ? mobileFlattenedReplies : mobileFlattenedReplies.slice(0, 1)) as flatReply (flatReply.id)}
          <div class="w-full max-w-full overflow-hidden mt-4 ">
            <CommentItem
              c={flatReply}
              {postSlug}
              {author}
              {email}
              {url}
              {apiUrl}
              {language}
              {bloggerBadgeEnabled}
              {bloggerBadgeText}
              {adminCommentKeyConfigured}
              {adminEmailHashes}
              {emojiImages}
              {emojiCdnUrls}
              {emojiEnabled}
              {verifyReady}
              {likesEnabled}
              {notifyOption}
              {hooks}
              {focusCommentId}
              {onError}
              on:emojiSetChange={(e) => dispatch('emojiSetChange', e.detail)}
              depth={1}
              isFlattened={true}
              parentAuthorName={flatReply._parentName}
              parentCommentId={flatReply._parentId}
              on:reply={(e) => dispatch('reply', e.detail)}
              on:submit={(e) => dispatch('submit', e.detail)}
              on:cancel={() => dispatch('cancel')}
              replyingToId={replyingToId}
              replySubmittingId={replySubmittingId}
              on:userInfoChange={(e) => dispatch('userInfoChange', e.detail)}
            />
          </div>
        {/each}
        {#if hasHiddenMobileReplies}
          <div class="flex justify-center mt-3">
            <button type="button" data-test="reply-toggle" aria-expanded={showAllReplies}
              on:click={() => showAllReplies = !showAllReplies}
              class="rounded-[var(--momo-radius-sm)] px-6 py-2.5 w-full text-sm font-medium text-[var(--text-color)] bg-transparent hover:bg-[var(--button-hover-color)] active:bg-[var(--button-hover-color)] transition-colors duration-300 ease-in-out">
              {showAllReplies ? t('comments.collapseReplies') : t('comments.showMoreReplies', { count: hiddenMobileCount })}
            </button>
          </div>
        {/if}
      {/if}
    {/if}
  </div>

  </div>

  <!-- 休眠链接小浮窗：只说明暂时无法由本站跳转访问，没有继续访问的入口 -->
  {#if showDormantTip && isDormantUrl}
    <span bind:this={dormantTipEl} role="tooltip" data-test="link-dormant-tip"
      class="link-dormant-tip fixed z-50 block w-max max-w-[17rem] rounded-[var(--momo-radius-sm)] px-3 py-2 text-xs leading-relaxed text-[var(--text-color)] shadow-lg"
      style={dormantTipStyle}>
      {t('comments.linkDormantTip')}
    </span>
  {/if}
</div>

<svelte:window on:click={handleDormantWindowClick} on:keydown={handleWindowKeydown}
  on:scroll={handleDormantViewportChange} on:resize={handleDormantViewportChange} />

<style>
  .comment-content :global(h1),
  .comment-content :global(h2),
  .comment-content :global(h3),
  .comment-content :global(h4) {
    margin-top: 1rem;
    margin-bottom: 0.5rem;
    font-weight: 600;
    line-height: 1.3;
  }
  .comment-content :global(h1) { font-size: 1.5rem; }
  .comment-content :global(h2) { font-size: 1.25rem; }
  .comment-content :global(h3) { font-size: 1.1rem; }
  .comment-content :global(p) { margin-bottom: 0.5rem; }
  .comment-content :global(ul),
  .comment-content :global(ol) {
    margin-bottom: 0.5rem;
    padding-left: 1.5rem;
  }
  .comment-content :global(ul) { list-style-type: disc; }
  .comment-content :global(ol) { list-style-type: decimal; }
  .comment-content :global(li) { margin-bottom: 0.25rem; }
  .comment-content :global(blockquote) {
    border-left: 3px solid var(--link-color, #6366f1);
    padding-left: 0.75rem;
    margin: 0.5rem 0;
    opacity: 0.85;
  }
  .comment-content :global(pre) {
    background: color-mix(in srgb, var(--text-color) 8%, transparent);
    border-radius: 4px;
    padding: 0.75rem;
    overflow-x: auto;
    margin: 0.5rem 0;
    font-size: 0.85rem;
  }
  .comment-content :global(code) {
    background: color-mix(in srgb, var(--text-color) 6%, transparent);
    border-radius: 3px;
    padding: 0.15rem 0.3rem;
    font-size: 0.85rem;
    font-family: monospace;
  }
  .comment-content :global(pre code) {
    background: none;
    padding: 0;
    border-radius: 0;
  }
  .comment-content :global(a) {
    color: var(--link-color, #6366f1);
    text-decoration: underline;
  }
  .comment-content :global(img) {
    max-width: 100%;
    height: auto;
    border-radius: 4px;
    margin: 0.5rem 0;
  }
  .comment-content :global(hr) {
    border: none;
    border-top: 1px solid var(--button-border-color, #ddd);
    margin: 1rem 0;
  }
  .comment-content :global(table) {
    border-collapse: collapse;
    width: 100%;
    margin: 0.5rem 0;
    font-size: 0.9rem;
  }
  .comment-content :global(th),
  .comment-content :global(td) {
    border: 1px solid var(--button-border-color, #ddd);
    padding: 0.4rem 0.6rem;
    text-align: left;
  }
  .comment-content :global(th) {
    font-weight: 600;
    background: color-mix(in srgb, var(--text-color) 8%, transparent);
  }
  .comment-content :global(del) {
    text-decoration: line-through;
    opacity: 0.7;
  }
  /* 休眠小浮窗底色：沿用既有 CSS 变量，深色模式自动跟随 */
  .link-dormant-tip {
    background-color: var(--momo-panel-bg, var(--button-hover-bg-color));
    border: 1px solid var(--button-border-color);
  }
  .blogger-badge {
    background-color: rgba(51, 218, 152, 0.1176);
    color: #047857;
  }
  /* 置顶 / 精选 / 博主赞：沿用评论区 --accent-soft 与 --link-color（深色主题自动跟随 main.css） */
  .comment-badge {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 1px 6px;
    border-radius: var(--momo-radius-xs);
    background-color: var(--accent-soft);
    color: var(--link-color);
    font-size: 0.75rem;
    font-weight: 500;
    line-height: 1.4;
    white-space: nowrap;
  }
  .comment-badge-icon {
    width: 0.875rem;
    height: 0.875rem;
    flex-shrink: 0;
  }
  .blogger-badge-icon {
    color: #047857;
  }
  :global([data-theme="dark"]) .blogger-badge {
    background-color: #1b332d;
    color: #33da98;
  }
  :global([data-theme="dark"]) .blogger-badge-icon {
    color: #33da98;
  }
</style>
