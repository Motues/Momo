import { h } from 'hastscript';
import { visit } from 'unist-util-visit';
import type { Element, ElementContent, Properties, Root } from 'hast';
import {
  resolveStaticVideo,
  videoMimeFromUrl,
  type OnlineVideoResult,
} from '../utils/content/videoEmbed.ts';

/**
 * Markdown 视频嵌入指令：`::video{url="..." title="..." ratio="16 / 9"}`。
 * remark-directive + parseDirectiveNode 会先把它变成 `<video url=...>` 元素，
 * 这里识别 url 并替换成响应式视频块（官方平台 iframe、社交平台官方脚本嵌入、直链 <video>）。
 * 嵌入成功后兜底链接放进 <noscript>，只在禁用脚本时显示；
 * 无法静态识别（短链 / 需要联网解析的平台）时保留可见的可点击外链兜底；原生 <video> 元素不受影响。
 */

interface VideoDirectiveOptions {
  title: string;
  ratio: string;
}

const RATIO_RE = /^\d+(?:\.\d+)?\s*\/\s*\d+(?:\.\d+)?$/;
const SOCIAL_PROVIDERS = new Set(['twitter', 'tiktok', 'instagram']);

function safeRatio(value: string): string {
  const ratio = value.trim();
  return RATIO_RE.test(ratio) ? ratio : '';
}

function fallbackLink(url: string, label: string): Element {
  return h('a', {
    class: 'video-embed-fallback',
    href: url,
    target: '_blank',
    rel: 'noopener noreferrer',
  }, label);
}

/** 成功渲染出播放器时，外链只作为禁用脚本时的兜底，避免在正文里多出一行链接 */
function noScriptFallback(url: string, label: string): Element {
  return h('noscript', {}, [fallbackLink(url, label)]);
}

function wrapper(video: OnlineVideoResult, extraClass: string, ratio: string, children: ElementContent[]): Element {
  const properties: Properties = {
    class: ['video-embed', extraClass].filter(Boolean).join(' '),
  };
  if (ratio) properties.style = `--video-ratio: ${ratio}`;
  return h('div', properties, children);
}

function socialEmbed(video: OnlineVideoResult, opts: VideoDirectiveOptions): Element {
  const url = video.sourceUrl;
  const title = opts.title || video.title || 'Video';
  const link = h('a', {
    href: url,
    target: '_blank',
    rel: 'noopener noreferrer',
  }, title || url);

  if (video.provider === 'twitter') {
    return wrapper(video, 'is-twitter', '', [
      h('blockquote', { class: 'twitter-tweet' }, [link]),
      h('script', { async: true, src: 'https://platform.twitter.com/widgets.js', charset: 'utf-8' }),
    ]);
  }

  if (video.provider === 'tiktok') {
    const id = /\/video\/(\d+)/.exec(url)?.[1] || /\/embed\/v2\/(\d+)/.exec(video.embedUrl || '')?.[1] || '';
    if (!id) return iframeEmbed(video, opts);
    return wrapper(video, 'is-tiktok', '', [
      h('blockquote', {
        class: 'tiktok-embed',
        cite: url,
        'data-video-id': id,
        style: 'max-width: 605px; min-width: 325px;',
      }, [h('section', {}, [link])]),
      h('script', { async: true, src: 'https://www.tiktok.com/embed.js' }),
    ]);
  }

  return wrapper(video, 'is-instagram', '', [
    h('blockquote', {
      class: 'instagram-media',
      'data-instgrm-permalink': url,
      'data-instgrm-version': '14',
    }, [link]),
    h('script', { async: true, src: 'https://www.instagram.com/embed.js' }),
  ]);
}

function iframeEmbed(video: OnlineVideoResult, opts: VideoDirectiveOptions): Element {
  const title = opts.title || video.title || 'Video';
  const fallbackText = opts.title || video.title || video.sourceUrl;
  return wrapper(video, '', opts.ratio, [
    h('iframe', {
      src: video.embedUrl,
      title,
      loading: 'lazy',
      allow: 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share',
      allowfullscreen: true,
    }),
    noScriptFallback(video.sourceUrl, fallbackText),
  ]);
}

function fileEmbed(video: OnlineVideoResult, opts: VideoDirectiveOptions): Element {
  const title = opts.title || video.title || 'Video';
  const props: Properties = {
    controls: true,
    playsinline: true,
    preload: 'metadata',
    title,
  };
  if (video.posterUrl) props.poster = video.posterUrl;
  const mime = video.mime || videoMimeFromUrl(video.videoUrl || '');
  return wrapper(video, 'is-file', '', [
    h('video', props, [
      h('source', { src: video.videoUrl, type: mime }),
      title,
    ]),
    noScriptFallback(video.sourceUrl, title || video.sourceUrl),
  ]);
}

function renderVideo(video: OnlineVideoResult, opts: VideoDirectiveOptions): Element {
  if (video.kind === 'file' && video.videoUrl) return fileEmbed(video, opts);
  if (video.kind === 'embed' && video.embedUrl) {
    if (SOCIAL_PROVIDERS.has(video.provider)) return socialEmbed(video, opts);
    return iframeEmbed(video, opts);
  }
  return h('div', { class: 'video-embed is-fallback' }, [fallbackLink(video.sourceUrl, opts.title || video.sourceUrl)]);
}

function fallbackDirective(url: string, opts: VideoDirectiveOptions): Element {
  const label = opts.title || url;
  return h('div', { class: 'video-embed is-fallback' }, [fallbackLink(url, label)]);
}

export function rehypeVideoEmbed() {
  return (tree: Root) => {
    visit(tree, 'element', (node: Element, index, parent) => {
      if (node.tagName !== 'video' || !parent || typeof index !== 'number') return;
      const props = node.properties || {};
      const urlValue = props.url;
      if (typeof urlValue !== 'string' || !urlValue.trim()) return;

      const opts: VideoDirectiveOptions = {
        title: typeof props.title === 'string' ? props.title.trim() : '',
        ratio: typeof props.ratio === 'string' ? safeRatio(props.ratio) : '',
      };
      const url = urlValue.trim();
      const video = resolveStaticVideo(url);
      let replacement: Element;
      if (video) {
        replacement = renderVideo(video, opts);
      } else if (/^https?:\/\//i.test(url)) {
        replacement = fallbackDirective(url, opts);
      } else {
        replacement = h('div', { class: 'hidden' }, [
          'Invalid video directive. ("url" must be an http(s) video link)',
        ]);
      }
      parent.children[index] = replacement;
    });
  };
}
