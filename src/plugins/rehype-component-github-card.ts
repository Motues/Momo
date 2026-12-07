import { h } from 'hastscript';
import type { Element, ElementContent, Properties } from 'hast';

/** GitHub 仓库卡片（::github{repo="owner/repo"}），数据由卡片内的脚本异步获取 */
export function GithubCardComponent(
  properties: Properties,
  children: ElementContent[],
): Element {
  if (Array.isArray(children) && children.length !== 0) {
    return h('div', { class: 'hidden' }, [
      'Invalid directive. ("github" directive must be leaf type "::github{repo="owner/repo"}")',
    ]);
  }

  const repo = typeof properties.repo === 'string' ? properties.repo : '';
  if (!repo.includes('/')) {
    return h('div', { class: 'hidden' }, [
      'Invalid repository. ("repo" attribute must be in the format "owner/repo")',
    ]);
  }

  const [owner = '', repoName = ''] = repo.split('/');
  const cardUuid = `GC${Math.random().toString(36).slice(-6)}`;

  const nAvatar = h(`div#${cardUuid}-avatar`, { class: 'gc-avatar' });
  const nLanguage = h(`span#${cardUuid}-language`, { class: 'gc-language' }, 'Waiting...');
  const nDescription = h(
    `div#${cardUuid}-description`,
    { class: 'gc-description' },
    'Waiting for api.github.com...',
  );
  const nStars = h(`div#${cardUuid}-stars`, { class: 'gc-stars' }, '00K');
  const nForks = h(`div#${cardUuid}-forks`, { class: 'gc-forks' }, '0K');
  const nLicense = h(`div#${cardUuid}-license`, { class: 'gc-license' }, '0K');

  const nTitle = h('div', { class: 'gc-titlebar' }, [
    h('div', { class: 'gc-titlebar-left' }, [
      h('div', { class: 'gc-owner' }, [nAvatar, h('div', { class: 'gc-user' }, owner)]),
      h('div', { class: 'gc-divider' }, '/'),
      h('div', { class: 'gc-repo' }, repoName),
    ]),
    h('div', { class: 'github-logo' }),
  ]);

  const nMeta = h('div', { class: 'gc-meta' }, [nLicense, nLanguage]);

  const nScript = h(
    `script#${cardUuid}-script`,
    { type: 'text/javascript' },
    `
        (function() {
            const fetchCardData = () => {
                const card = document.getElementById('${cardUuid}-card');
                if (!card || card.dataset.loaded === "true") return;

                fetch('https://api.github.com/repos/${repo}', { referrerPolicy: "no-referrer" })
                    .then(response => response.json())
                    .then(data => {
                        if (data.message === "Not Found") throw new Error("Repo not found");

                        if (!card.isConnected) return;

                        const setText = (id, text) => {
                            const el = document.getElementById(id);
                            if (el) el.innerText = text;
                        };

                        setText('${cardUuid}-description', data.description?.replace(/:[a-zA-Z0-9_]+:/g, '') || "Description not set");
                        setText('${cardUuid}-language', data.language || "Unknown");

                        const fmt = Intl.NumberFormat('en-us', { notation: "compact", maximumFractionDigits: 1 });
                        setText('${cardUuid}-forks', fmt.format(data.forks).replaceAll("\u202f", ''));
                        setText('${cardUuid}-stars', fmt.format(data.stargazers_count).replaceAll("\u202f", ''));
                        setText('${cardUuid}-license', data.license?.spdx_id || "No License");

                        const avatarEl = document.getElementById('${cardUuid}-avatar');
                        if (avatarEl) {
                            avatarEl.style.backgroundImage = 'url(' + data.owner.avatar_url + ')';
                            avatarEl.style.backgroundColor = 'transparent';
                        }

                        card.classList.remove("fetch-waiting");
                        card.dataset.loaded = "true";
                        console.log("[GITHUB-CARD] Successfully loaded: ${repo}");
                    })
                    .catch(err => {
                        const c = document.getElementById('${cardUuid}-card');
                        c?.classList.add("fetch-error");
                        console.warn("[GITHUB-CARD] Error loading ${repo}:", err);
                    });
            };

            fetchCardData();
        })();
        `,
  );

  return h(
    `a#${cardUuid}-card`,
    {
      class: 'card-github fetch-waiting no-styling',
      href: `https://github.com/${repo}`,
      target: '_blank',
      'data-repo': repo,
    },
    [
      nTitle,
      nDescription,
      h('div', { class: 'gc-infobar' }, [nStars, nForks, nMeta]),
      nScript,
    ],
  );
}
