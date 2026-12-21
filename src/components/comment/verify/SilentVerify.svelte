<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import i18nit from '@i18n/translation';
  import { solvePow, PowCancelledError, PowUnsupportedError } from './hashwx';
  import { runInstrumentation } from './instrumentation';
  import CaptchaVerify from './CaptchaVerify.svelte';
  import type { CaptchaProvider } from './captcha';
  import type { PowChallenge } from './hashwxCore';

  export let apiUrl: string;
  export let postSlug: string;
  export let language: string = 'zh-cn';
  // 由后端按文章派生的蜜罐字段名；为空表示后端未开启验证
  export let honeypotField: string = '';
  // 票据变化时通知父组件（null 表示当前不可提交评论）
  export let onTicket: ((ticket: string | null) => void) | undefined = undefined;

  const t = i18nit(language);

  type Status = 'loading' | 'captcha' | 'success' | 'error';
  /** 失败原因决定展示哪一句提示，便于用户自助排障 */
  type FailureKind =
    | 'failed'
    | 'unsupported'
    | 'backendOutdated'
    | 'domainBlocked'
    | 'captchaLoad'
    | 'captchaExpired';

  let status: Status = 'loading';
  let failureKind: FailureKind = 'failed';

  // 是否处于移动端（与 CommentItem.svelte 保持同一个断点 776px）
  let isMobile = false;

  // 提交给后端的蜜罐值：真人始终为空，自动填表脚本往往会填入内容
  let honeypotValue = '';

  // 第三方人机验证（Turnstile / hCaptcha / Cap）：provider 非空时渲染 widget，token 回调后再换票据
  let captchaProvider: CaptchaProvider | null = null;
  let captchaSiteKey = '';
  let captchaCapEndpoint = '';
  let captchaCapWidgetUrl = '';
  let captchaChallengeId = '';
  let captchaStartedAt = 0;

  // 已验证过的文章 slug：同一篇文章不重复验证
  const verifiedSlugs = new Set<string>();

  let currentSlug = '';
  let attempt = 0;
  let cancelled = false;
  let initialized = false;

  function notify(ticket: string | null) {
    if (onTicket) onTicket(ticket);
  }

  /**
   * 挑战参数是否构成一个可解的 v2 挑战：c 合法而 d/n/count 缺失（或非正整数）
   * 说明后端下发的是旧协议数据，与「答案算错」必须区分开——前者重试无用。
   */
  function isValidPowChallenge(pow: any): boolean {
    if (!pow || typeof pow !== 'object') return false;
    if (typeof pow.c !== 'string' || !pow.c) return false;
    return (
      Number.isInteger(Number(pow.d)) &&
      Number(pow.d) >= 1 &&
      Number.isInteger(Number(pow.n)) &&
      Number(pow.n) >= 1 &&
      Number.isInteger(Number(pow.count)) &&
      Number(pow.count) >= 1
    );
  }

  function fail(kind: FailureKind) {
    failureKind = kind;
    status = 'error';
    notify(null);
  }

  async function runVerification(slug: string, attemptId: number) {
    cancelled = false;
    status = 'loading';
    notify(null);

    const isCancelled = () => cancelled || attemptId !== attempt;

    try {
      const startedAt = Date.now();

      const challengeRes = await fetch(`${apiUrl}/api/verify/challenge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // post_url 与浏览器自动带上的 Origin/Referer 一起参与服务端来源校验：开启「来源域名绑定」时三者都必须落在 allow_origin 白名单内
        body: JSON.stringify({ post_slug: slug, post_url: location.href }),
      });
      if (!challengeRes.ok) {
        // 域名未授权：后端拒绝签发挑战，重试无用（需要博主把域名加进白名单）
        const failure = await challengeRes.json().catch(() => null);
        if (failure?.reason === 'DOMAIN_NOT_ALLOWED') {
          fail('domainBlocked');
          return;
        }
        throw new Error('challenge failed');
      }
      const challengeData = await challengeRes.json();
      if (isCancelled()) return;

      const challenge = challengeData?.data;
      if (!challenge?.enabled) {
        // 后端已关闭验证：直接通知父组件放行
        status = 'success';
        notify('');
        verifiedSlugs.add(slug);
        return;
      }

      // 第三方人机验证：provider 为 turnstile / hcaptcha / cap 时校验参数并渲染 widget
      if (challenge.provider === 'turnstile' || challenge.provider === 'hcaptcha' || challenge.provider === 'cap') {
        const siteKey = typeof challenge.site_key === 'string' ? challenge.site_key.trim() : '';
        const challengeId =
          typeof challenge.challenge_id === 'string' ? challenge.challenge_id.trim() : '';
        if (!siteKey || !challengeId) {
          fail('failed');
          return;
        }
        let capEndpoint = '';
        let capWidgetUrl = '';
        if (challenge.provider === 'cap') {
          capEndpoint = typeof challenge.cap_api_endpoint === 'string' ? challenge.cap_api_endpoint.trim() : '';
          capWidgetUrl = typeof challenge.cap_widget_url === 'string' ? challenge.cap_widget_url.trim() : '';
          if (!capEndpoint) {
            fail('failed');
            return;
          }
        }
        captchaProvider = challenge.provider;
        captchaSiteKey = siteKey;
        captchaCapEndpoint = capEndpoint;
        captchaCapWidgetUrl = capWidgetUrl;
        captchaChallengeId = challengeId;
        captchaStartedAt = startedAt;
        status = 'captcha';
        return;
      }
      if (
        challenge.provider !== undefined &&
        challenge.provider !== null &&
        challenge.provider !== '' &&
        challenge.provider !== 'pow'
      ) {
        fail('backendOutdated');
        return;
      }

      const pow = challenge.pow;
      // 协议 v2 的挑战参数在 data.pow 里；字段缺失或不合法说明后端不是 v2 实现，重试无用，必须提示升级
      if (!isValidPowChallenge(pow)) {
        fail('backendOutdated');
        return;
      }

      const powChallenge: PowChallenge = {
        c: pow.c,
        d: Number(pow.d),
        n: Number(pow.n),
        count: Number(pow.count),
      };

      // 第二层（Instrumentation 质询）：先跑程序再挖矿——程序只要几毫秒，失败比烧完算力才发现环境不可用更快
      let instrAnswer: unknown = undefined;
      if (challenge.instr !== undefined && challenge.instr !== null) {
        const ops = challenge.instr?.ops;
        // 下发了 instr 但程序结构不合法，同样属于「前后端协议不配套」，重试无用
        if (!Array.isArray(ops) || ops.length === 0 || ops.length % 3 !== 0) {
          fail('backendOutdated');
          return;
        }
        try {
          instrAnswer = runInstrumentation(ops);
        } catch (e) {
          // 拿不到第二层答案时提交也没有意义（服务端会判寄存器畸形），直接进入可重试的失败态
          console.warn('环境质询执行失败:', e);
          fail('failed');
          return;
        }
        if (isCancelled()) return;
      }

      // 静默解题：优先多 Worker 并行，宿主页面禁止 Worker 时自动降级到主线程分片
      const nonces = await solvePow(powChallenge, { isCancelled });
      if (isCancelled()) return;

      const body: Record<string, unknown> = {
        post_slug: slug,
        // 与挑战签发时保持一致，一起参与后端的域名绑定校验
        post_url: location.href,
        prefix: challenge.prefix,
        sig: challenge.sig,
        nonces,
        elapsed_ms: Date.now() - startedAt,
      };
      if (instrAnswer) body.instr = instrAnswer;
      // 蜜罐字段名 + 值一起提交，由后端识别是否被脚本填写
      if (honeypotField) body.hp = honeypotValue;

      const solutionRes = await fetch(`${apiUrl}/api/verify/solution`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (isCancelled()) return;

      const solutionData = await solutionRes.json().catch(() => null);

      if (solutionRes.ok && typeof solutionData?.data?.ticket === 'string') {
        status = 'success';
        notify(solutionData.data.ticket);
        verifiedSlugs.add(slug);
        return;
      }

      // 后端在本次挑战期间关掉了验证：按放行处理
      if (solutionData?.data?.enabled === false) {
        status = 'success';
        notify('');
        verifiedSlugs.add(slug);
        return;
      }

      // 前后端协议不配套（后端仍按 v1 校验）
      if (solutionData?.reason === 'PROTOCOL_OUTDATED') {
        fail('backendOutdated');
        return;
      }

      // 域名绑定（comment_verify_domain_enabled）：DOMAIN_NOT_ALLOWED / domain mismatch 重试无用；
      // domain required 是签发挑战时开关还没打开，重新验证即可，归入可重试
      if (solutionData?.reason === 'DOMAIN_NOT_ALLOWED' || solutionData?.reason === 'domain mismatch') {
        fail('domainBlocked');
        return;
      }
      if (solutionData?.reason === 'domain required') {
        fail('failed');
        return;
      }

      fail('failed');
    } catch (e) {
      if (e instanceof PowCancelledError || isCancelled()) return;
      if (e instanceof PowUnsupportedError) {
        fail('unsupported');
        return;
      }
      console.warn('人机验证失败:', e);
      fail('failed');
    }
  }

  async function submitCaptchaSolution(
    token: string,
    slug: string,
    challengeId: string,
    startedAt: number,
    attemptId: number
  ) {
    const isCancelled = () => cancelled || attemptId !== attempt;
    status = 'loading';
    notify(null);

    try {
      const body = {
        post_slug: slug,
        post_url: location.href,
        provider_token: token,
        challenge_id: challengeId,
        elapsed_ms: Date.now() - startedAt,
        hp: honeypotValue,
      };
      const solutionRes = await fetch(`${apiUrl}/api/verify/solution`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (isCancelled()) return;

      const solutionData = await solutionRes.json().catch(() => null);
      if (solutionRes.ok && typeof solutionData?.data?.ticket === 'string') {
        status = 'success';
        notify(solutionData.data.ticket);
        verifiedSlugs.add(slug);
        return;
      }
      if (solutionData?.data?.enabled === false) {
        status = 'success';
        notify('');
        verifiedSlugs.add(slug);
        return;
      }
      if (solutionData?.reason === 'PROTOCOL_OUTDATED') {
        fail('backendOutdated');
        return;
      }
      if (solutionData?.reason === 'DOMAIN_NOT_ALLOWED' || solutionData?.reason === 'domain mismatch') {
        fail('domainBlocked');
        return;
      }
      if (solutionData?.reason === 'domain required') {
        fail('failed');
        return;
      }
      fail('failed');
    } catch (e) {
      if (isCancelled()) return;
      console.warn('人机验证失败:', e);
      fail('failed');
    }
  }

  function handleCaptchaToken(token: string) {
    if (status !== 'captcha' || !captchaProvider || !currentSlug || !token) return;
    void submitCaptchaSolution(
      token,
      currentSlug,
      captchaChallengeId,
      captchaStartedAt,
      attempt
    );
  }

  function handleCaptchaExpired() {
    if (status !== 'captcha') return;
    notify(null);
    fail('captchaExpired');
  }

  function handleCaptchaError(detail: { kind: 'load' | 'widget'; error?: unknown }) {
    if (status !== 'captcha') return;
    notify(null);
    if (detail?.kind === 'load') {
      fail('captchaLoad');
      return;
    }
    console.warn('人机验证失败:', detail?.error);
    fail('failed');
  }

  function start(slug: string) {
    if (!slug) return;
    currentSlug = slug;
    captchaProvider = null;
    captchaSiteKey = '';
    captchaCapEndpoint = '';
    captchaCapWidgetUrl = '';
    captchaChallengeId = '';
    captchaStartedAt = 0;
    attempt += 1;
    runVerification(slug, attempt);
  }

  /** 供父组件在提交被拒（VERIFY_REQUIRED）时调用 */
  export function retry() {
    if (currentSlug) start(currentSlug);
  }

  function handleClick() {
    // 只有「验证失败」值得重试；不支持 / 后端过旧这两类重试无用，按钮同时设为 disabled
    if (status === 'error' && retryableFailure) retry();
  }

  $: retryableFailure =
    failureKind === 'failed' || failureKind === 'captchaLoad' || failureKind === 'captchaExpired';

  /** 错误态的提示文案 */
  $: errorText =
    failureKind === 'unsupported'
      ? t('comments.verifyUnsupported')
      : failureKind === 'backendOutdated'
        ? t('comments.verifyBackendOutdated')
        : failureKind === 'domainBlocked'
          ? t('comments.verifyDomainBlocked')
          : failureKind === 'captchaLoad'
            ? `${t('comments.verifyLoadFailed')} · ${t('comments.verifyRetry')}`
            : failureKind === 'captchaExpired'
              ? `${t('comments.verifyExpired')} · ${t('comments.verifyRetry')}`
              : `${t('comments.verifyFailed')} · ${t('comments.verifyRetry')}`;

  onMount(() => {
    const mql = window.matchMedia('(max-width: 776px)');
    isMobile = mql.matches;
    const listener = (e: MediaQueryListEvent) => { isMobile = e.matches; };
    mql.addEventListener('change', listener);

    // 首次验证在此触发，避免与下面的响应式语句重复启动
    initialized = true;
    start(postSlug);

    return () => mql.removeEventListener('change', listener);
  });

  // 切换文章时重新验证（同一篇文章的刷新不缓存）
  $: if (initialized && postSlug && postSlug !== currentSlug) {
    start(postSlug);
  }

  onDestroy(() => {
    cancelled = true;
  });
</script>

{#if status === 'error'}
  <button
    type="button"
    class="verify-box relative flex items-center gap-1.5 rounded-[var(--momo-radius-sm)] px-2.5 h-[38px] border text-sm select-none verify-error
      {retryableFailure ? 'cursor-pointer' : 'cursor-default'}"
    class:verify-retryable={retryableFailure}
    title={errorText}
    disabled={!retryableFailure}
    on:click={handleClick}
  >
    <svg class="h-4 w-4 shrink-0" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path fill-rule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clip-rule="evenodd" />
    </svg>
    {#if !isMobile}
      <span class="whitespace-nowrap">{errorText.split(' · ')[0]}</span>
      {#if retryableFailure}
        <span class="opacity-70">·</span>
        <span class="whitespace-nowrap underline">{t('comments.verifyRetry')}</span>
      {/if}
    {/if}
  </button>
{:else if status === 'captcha'}
  <div
    class="verify-box verify-captcha relative flex flex-wrap items-center gap-2 max-w-full min-w-0 rounded-[var(--momo-radius-sm)] px-2.5 py-1.5 border text-sm select-none border-[var(--button-border-color)] text-[var(--text-color)]/70"
    role="group"
    aria-label={t('comments.verifyCaptchaRequired')}
  >
    {#if !isMobile}
      <span class="whitespace-nowrap">{t('comments.verifyCaptchaRequired')}</span>
    {/if}
    {#if captchaProvider}
      {#key `${attempt}-${captchaProvider}`}
        <CaptchaVerify
          provider={captchaProvider}
          siteKey={captchaSiteKey}
          capEndpoint={captchaCapEndpoint}
          capWidgetUrl={captchaCapWidgetUrl}
          {language}
          onToken={handleCaptchaToken}
          onExpired={handleCaptchaExpired}
          onError={handleCaptchaError}
        />
      {/key}
    {/if}
  </div>
{:else}
  <div
    class="verify-box relative flex items-center gap-1.5 rounded-[var(--momo-radius-sm)] px-2.5 h-[38px] border text-sm select-none
      {status === 'success'
        ? 'verify-success'
        : 'border-[var(--button-border-color)] text-[var(--text-color)]/70'}"
    role="status"
    aria-live="polite"
  >
    {#if status === 'loading'}
      <svg class="animate-spin h-4 w-4 shrink-0" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
        <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
        <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
      </svg>
    {:else}
      <svg class="h-4 w-4 shrink-0" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
        <path fill-rule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clip-rule="evenodd" />
      </svg>
    {/if}

    {#if !isMobile}
      <span class="whitespace-nowrap">
        {#if status === 'loading'}{t('comments.verifying')}
        {:else}{t('comments.verifySuccess')}{/if}
      </span>
    {/if}
  </div>
{/if}

{#if honeypotField}
  <input
    type="text"
    name={honeypotField}
    class="verify-honeypot"
    tabindex="-1"
    autocomplete="off"
    aria-hidden="true"
    bind:value={honeypotValue}
  />
{/if}

<style>
  /* 蜜罐字段：对真人不可见，但不能用 display:none / visibility:hidden（自动填表脚本会识别并跳过） */
  .verify-honeypot {
    position: absolute;
    left: -9999px;
    top: 0;
    width: 1px;
    height: 1px;
    opacity: 0;
    pointer-events: none;
    z-index: -1;
  }

  /* 「验证成功」的绿色：取值来自 --verify-success-*（定义在 style/main.css 的 .comment-container 上），这里只做兜底 */
  .verify-success {
    color: var(--verify-success-color, #047857);
    border-color: var(--verify-success-border-color, rgba(4, 120, 87, 0.45));
  }

  /* 「验证失败」的红色：同样走 --verify-error-* 主题变量；只有可重试的失败态才有 hover 底色 */
  .verify-error {
    color: var(--verify-error-color, #a85757);
    border-color: var(--verify-error-border-color, rgba(168, 87, 87, 0.55));
  }
  .verify-error.verify-retryable:hover {
    background-color: color-mix(in srgb, var(--verify-error-color, #a85757) 6%, transparent);
  }

  .verify-error.verify-retryable:active {
    background-color: color-mix(in srgb, var(--verify-error-color, #a85757) 15%, transparent);
    transition-duration: var(--momo-t-press);
  }

  /* 第三方 widget 不应撑破评论表单；窄屏（与 CommentItem 同一个 776px 断点）占满可用宽度 */
  .verify-captcha {
    max-width: 100%;
    min-width: 0;
    height: auto;
    min-height: 38px;
  }

  @media (max-width: 776px) {
    .verify-captcha {
      width: 100%;
    }
  }
</style>
