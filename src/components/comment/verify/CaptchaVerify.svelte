<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import {
    removeCaptchaWidget,
    renderCaptcha,
    resolveCaptchaTheme,
    type CaptchaProvider,
    type CaptchaWidgetId,
  } from './captcha';

  export let provider: CaptchaProvider;
  export let siteKey: string;
  export let capEndpoint: string = '';
  export let capWidgetUrl: string = '';
  export let language: string = 'zh-cn';
  export let onToken: (token: string) => void = () => {};
  export let onExpired: () => void = () => {};
  export let onError: (detail: { kind: 'load' | 'widget'; error?: unknown }) => void = () => {};

  let container: HTMLDivElement;
  let widgetId: CaptchaWidgetId | undefined;
  let active = true;

  function destroyWidget() {
    if (widgetId !== undefined) {
      removeCaptchaWidget(provider, widgetId);
      widgetId = undefined;
    }
    if (container) container.innerHTML = '';
  }

  onMount(() => {
    let cancelled = false;
    renderCaptcha(provider, container, {
      siteKey,
      capEndpoint,
      capWidgetUrl,
      theme: resolveCaptchaTheme(),
      language,
      onToken: (token) => {
        if (!cancelled && active) onToken(token);
      },
      onExpired: () => {
        if (!cancelled && active) onExpired();
      },
      onError: (error) => {
        if (!cancelled && active) onError({ kind: 'widget', error });
      },
    })
      .then((id) => {
        if (cancelled || !active) {
          removeCaptchaWidget(provider, id);
          if (container) container.innerHTML = '';
          return;
        }
        widgetId = id;
      })
      .catch((error) => {
        if (cancelled || !active) return;
        console.warn('人机验证组件加载失败:', error);
        onError({ kind: 'load', error });
      });

    return () => {
      cancelled = true;
      destroyWidget();
    };
  });

  onDestroy(() => {
    active = false;
    destroyWidget();
  });
</script>

<div class="captcha-verify" data-test="captcha-verify" data-provider={provider}>
  <div class="captcha-verify-widget" bind:this={container}></div>
</div>

<style>
  /* 第三方 widget 宽度固定（如 hCaptcha 303px），用 max-width/overflow 防止撑破表单；断点与评论组件一致 */
  .captcha-verify {
    max-width: 100%;
    min-width: 0;
  }

  .captcha-verify-widget {
    max-width: 100%;
    min-width: 0;
    overflow: hidden;
  }

  .captcha-verify-widget :global(iframe) {
    max-width: 100%;
  }

  @media (max-width: 776px) {
    .captcha-verify,
    .captcha-verify-widget {
      width: 100%;
    }
  }
</style>
