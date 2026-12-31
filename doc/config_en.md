# Momo Configuration Guide

## Configuration files at a glance

| File | Purpose |
| --- | --- |
| `src/config.ts` | **Main entry point**: site information, theme switches, profile, license, friend links, languages and the Cover text of every page |
| `src/content.config.ts` | Schema of the article frontmatter and memo dates (only needs changes when fields are added or modified) |
| `src/i18n/` | UI translations (everything except the Cover text) |
| `src/types/` | TypeScript types for the configuration above |

## `src/config.ts`

### `siteConfig`

* `title`: Site title
* `subTitle`: Site subtitle; **when left empty, the browser tab title (and the RSS title) shows `title` only**, without a dangling ` - ` separator
* `description`: Site description used as the fallback meta description / og:description. It can be a single string (shared by all languages) or a per-language map (`{ "zh-cn": "...", en: "..." }`) — the map is recommended, otherwise English pages inherit the Chinese sentence
* `rootSiteUrl`: Root URL of the site, used to generate absolute links for SEO and social sharing; `astro.config.mjs` uses it as `site`
* `favicon`: Site icon
* `logo`: Top-left logo, **off by default** (the site title is shown instead); applies to the header and the mobile drawer
    * `enable`: Replace the site title with a custom logo
    * `image`: Image path — `/`-prefixed paths are relative to `public/`, otherwise relative to `src/` (e.g. `assets/logo.svg`); png / jpg / webp / gif / ico / svg are supported
    * `text`: Keep the site title next to the image (default `false`, image only); when the image is missing or unreadable the title is shown as a fallback
    * An SVG is inlined into the page, so `fill="currentColor"` follows the light/dark theme and turns white over photo covers; bitmaps keep their own colors. The logo scales with the title font size (about 1.2em), so there is no size option
* `pageSize`: Number of articles per page
* `toc`
    * `enable`: Enable table of contents
    * `depth`: Table of contents depth
* `blogNavi`
    * `enable`: Enable page navigation at the bottom of the blog
* `relatedPosts`
    * `enable`: List 3 related posts at the bottom of each post, **off by default**; ranks same-language posts by shared category and title / description words, always excludes drafts, private posts and the current post, and fills the remaining slots with the most recent posts
* `readingPrefs`
    * `enable`: Show the "Reading settings" panel in the floating menu, **off by default**; adjust body font size (12–24px), line height (1.4–2.4em), article text width (480–1000px, 776px by default), letter spacing (0–0.2em) and paragraph spacing (0.4–2em) with ± steps or direct input, choose a body font (serif / system sans / system Kai), and toggle first-line indent, justified text and code-block wrapping; preferences are stored in localStorage and restored before first paint by an inline script
* `readingMemory`
    * `enable`: Remember reading progress and show a "continue reading" reminder at the bottom of a post when you return (it hides after scrolling a short distance and offers Jump / Don't show again), **off by default**; when off, no progress is recorded and no reminder is shown, existing local records are kept and work again once re-enabled; back / forward navigation is handled by scroll restoration without a duplicate reminder
* `externalLink`
    * `enable`: Ask for confirmation before following a link to another site ("Continue" / "Stay here", enabled by default); subdomains of the same root domain (e.g. `www.example.com` for `example.com`) are not treated as external, and middle-click / Ctrl-click, `download` links and `mailto:` / `tel:` are never intercepted
* `comments`
    * `enable`: Enable comment feature
    * `platform`: Comment platform, `default` uses Momo-backend, `twikoo` is also supported
    * `backendUrl`: Url of the backend
* `analytics`
    * `enable`: Enable site analytics, **on by default**; when off, no analytics script is emitted and no `dns-prefetch` / `preconnect` is added for the analytics domain
    * `script`: The complete analytics script inserted into `<head>`; several `<script>` tags are allowed. The default is Umami — replace the whole value for Plausible / Google Analytics / Baidu Tongji; attributes such as `defer` and `data-website-id` are emitted as written
    * `spaPageView`: Whether to report one pageview after in-site navigation, **effective for Umami only** (`window.umami.track()`). swup replaces the content container only, so the script never re-executes; turn this off when a custom script reports pageviews itself, otherwise they are counted twice
    * > The script loads once per visit; an empty `script` is the same as disabling analytics
* `memos`
    * `enable`: Enable memos, **off by default**; when off there is no `/memos/` page, no header link and no sitemap entry
    * `provider`: Data source: `local` (reads `src/content/memos/` at build time, editable in the CMS) or `memos-api` (fetches a self-hosted Memos instance in the browser, read-only); use another provider's `name` to plug in a platform, see "Memos" below
    * `options`: Settings for `memos-api` (`apiUrl` / `filter` / `pageSize` / `token`, ...); prefer the `MEMOS_TOKEN` environment variable, see "Memos" below
* `theme`
    * `AOS`: Enable entrance animations (scroll reveal, built in)
    * `LQIP`: Enable LQIP (low-quality image placeholder)
    * `PhotoSwipe`: Enable PhotoSwipe
    * `readingProgress`: Show the 2px reading progress bar at the top of article pages (updates with the scroll position; no transition under `prefers-reduced-motion`)
    * `themeReveal.enable`: Whether switching light/dark plays the circular reveal expanding from the theme button (off by default). The new theme expands from the button's position; browsers without View Transitions (Firefox < 144, Safari < 18) or with "reduce motion" enabled switch instantly
    * `imageCollage.enable`: Automatic folding switch: when on, 3 or more consecutive images in the body are folded into one group (2 images stay as-is); when off, only automatic folding is disabled. Explicit `:::collage` / `:::stack` containers ignore this switch and `style` and always work
    * `imageCollage.style`: Default layout for consecutive images without a `:::` wrapper: `collage` keeps the grid collage and `stack` renders the stacked carousel (default `collage`); explicit containers choose by name and ignore this field
    * `imageCollage.maxColumns`: Max images per row in a grid collage (2 - 6, default 4; applies to automatic folding and explicit `:::collage`); the actual number per row is chosen automatically from the image count, and the images of the last row always fill the whole row
    * `imageCollage.stack.ratio`: Card aspect ratio of the stacked carousel (CSS `aspect-ratio`, default `4 / 3`, e.g. `1 / 1`, `16 / 9`; shared by automatic stack folding and explicit `:::stack`)
    * `imageCollage.stack.desktopSides`: Images shown on each side of the center image on desktop (0 - 3, default 2)
    * `imageCollage.stack.mobileSides`: Images shown on each side of the center image on mobile (0 - 2, default 1)
    * `imageCollage.stack.cardWidth`: Center card width on desktop (CSS length / `clamp()`, default `clamp(190px, 52%, 380px)`)
    * `imageCollage.stack.mobileCardWidth`: Center card width on mobile (CSS length / `clamp()`, default `clamp(190px, 64%, 340px)`)
    * `postCard.imageMode`: Cover style of the article cards on the home page, `top` puts the image above the content, `background` uses it as the card background
    * `photoCover.enable`: Enable the photo cover (first page of the home page: a full-screen photo as the background, with `Cover.title` and `Cover.subTitle` centered and enlarged on top of a black mask; scrolling down smoothly moves the title back to its own place, shrinks it to its normal size and returns it to the theme color. **Every other page** — later pagination pages, archive / about / friends and posts — gets a very faint version of the photo as its page background)
    * `photoCover.image`: Path of the photo, relative to `public/` when it starts with `/`, otherwise relative to `src/` (e.g. `assets/cover.jpg`); an empty value is treated as disabled. **You don't need to prepare the blurred placeholder**: the build generates a tiny 32px-wide version of the photo and shows it while the full photo loads.
    * `photoCover.mask`: Opacity of the black mask over the photo (0 - 1, default 0.5), keeps the white title readable and fades away as you scroll down; raise it to 0.6 - 0.7 for very bright photos (sunrises, skies)
    * `overlayScrollbars.enable`: Replace the browser's default page scrollbar with [OverlayScrollbars](https://kingsora.github.io/OverlayScrollbars/) (overlay style, can auto-hide); when disabled the blog falls back to the native scrollbar styles in `scrollbar.css`
    * `overlayScrollbars.autoHide`: When the scrollbar hides: `never` always visible, `scroll` only while scrolling, `move` while the pointer is over the page or the user scrolls, `leave` (default) hidden once the pointer leaves and scrolling stops
    * `overlayScrollbars.size`: Scrollbar thickness in pixels (default 8); written to an inline CSS variable on `<html>`, so changing it takes effect immediately
    * > Covered: the **page scrollbar and the search result list**. Code blocks, the TOC panel and the mobile nav strip keep the native scrollbar (styled in `src/styles/scrollbar.css`, hand-aligned to look like the overlay one)
* `expressiveCode`
    * `enable`: Enable [Expressive Code](https://expressive-code.com/) 
    * `theme`: Shiki theme name of code blocks, e.g. `one-dark-pro` (default), `github-dark`, `vitesse-dark`; the same theme is used in light and dark mode

:::tip
For the backend project, refer to [Momo-backend](https://github.com/Motues/Momo-Backend). Ensure all configurations are completed as specified, particularly for cross-domain domains.
:::

### `profileConfig`

* `avatar`: Profile picture, relative to the `src/` directory; relative to `public/` when it starts with `/`
* `name`: Name, shown in the footer
* `description`: Description, used in SEO
* `indexPage`: Profile homepage, shown in the footer
* `startYear`: Year the site was created, used for the copyright year range in the footer

### `licenseConfig`

* `enable`: Enable license display at the end of articles
* `name`: License name
* `url`: License URL

The CMS license section offers a list of common licenses (CC series, MIT, Apache 2.0, GPL, etc.); picking one fills in `name` and `url`, and choosing Custom lets you edit them manually. The icon on the right side of the license card is detected from `name` / `url`: the CC family uses the Creative Commons icon, MIT / Apache / GPL / BSD / MPL / Unlicense use their own icons, and unknown licenses fall back to a generic license icon.

### `friendLinkConfig`

* `name`: Friend link name
* `avatar`: Friend link icon
* `url`: Friend link URL
* `description`: Friend link description, set to an empty string if not needed

Deleting a friend link in the CMS keeps the whole item commented out in `src/config.ts`; commented links are still shown in grey below the friend link list, and clicking Restore followed by Save uncomments and restores them.

### `i18nConfig`

* `defaultLanguage`: Default language, also used as `defaultLocale` in `astro.config.mjs` (the default language is not prefixed in URLs)
* `supportedLanguages`: List of supported languages, also used as `locales` in `astro.config.mjs`
* `translations`: **Cover text** for each language
    * `translations["zh-cn"].Cover` / `translations["en"].Cover`
    * `Cover.title`: Large title of each page — `home`, `archive`, `about`, `friends`, `memos`
    * `Cover.subTitle`: Subtitle of each page, same keys as above; `archive` supports the `{count}` placeholder, which is replaced with the total number of articles

## Internationalization (i18n)

The i18n files live in `src/i18n/`:

* `key.ts`: the `Translation` interface, the single source of truth for the translation structure
* `language/zh-cn.ts`, `language/en.ts`: UI copy for each language; fields must match `Translation` one to one
* `translation.ts`: `i18nit(lang)` returns a `t(key, params)` function with `{name}` style parameter substitution and a fallback to the default language

**The Cover text of each page (`cover.title` / `cover.subTitle`) has moved into `i18nConfig.translations` in `src/config.ts`.** The files under `src/i18n/language/` simply reference it, so to change the title or subtitle of the home, archive, about, friends or memos page, edit `src/config.ts` instead of the language files.

## Memos

Memos are off by default. After setting `siteConfig.memos.enable` to `true`, the build emits `/memos/` and `/en/memos/`, the header gains a "Memos" link and the sitemap includes the page; while it is off none of these exist and the URL returns 404.

`siteConfig.memos.provider` picks the data source:

* `local` (default): reads `src/content/memos/` at build time, and can be created / edited / deleted from the CMS (`pnpm cms` → "碎碎念")
* `memos-api`: fetches a self-hosted [Memos](https://usememos.com/) instance in the browser at runtime, so new memos need no rebuild; it is read-only and does not appear in the CMS

### Local Markdown source (`provider: "local"`)

* Content lives in `src/content/memos/`, **one Markdown file per memo**, and the file name `YYYY-MM-DD.md` is the publish time. For a second memo on the same day use `YYYY-MM-DD-2.md`, `YYYY-MM-DD-3.md`, ... (the CMS names them automatically); a `date` field in the frontmatter overrides it, and files starting with `_` are ignored
* Memos are listed newest first; within one day the higher file-name suffix comes first
* The body supports the whole Markdown pipeline (alerts, images, music cards, ruby, ...). Images live in `src/content/memos/images/` and are written as `./images/xxx.jpg`; the CMS memo editor can upload them directly
* Each card shows the date, word count and reading time; bodies taller than roughly 240px collapse automatically and can be expanded / collapsed, and stay fully visible without JavaScript
* Both languages share the same memos (there is no per-language version); the page title and subtitle are `Cover.title.memos` / `Cover.subTitle.memos` in `i18nConfig`
* Memos are not part of the local search index yet: each body is rendered on its own, so the search anchor ids would repeat on one page

### Connecting a self-hosted Memos instance (`provider: "memos-api"`)

```ts
memos: {
    enable: true,
    provider: "memos-api",
    options: {
        apiUrl: "https://memos.example.com", // the instance URL; a URL ending in /api also works
        filter: 'visibility == "PUBLIC"', // default; add parent == null on newer Memos to skip comments
        pageSize: 50, // default 50
        maxPages: 10, // maximum pages to load, default 10
        // token: "...", // prefer the MEMOS_TOKEN environment variable over committing a token
    },
},
```

* Opening the page requests only the first page (`GET {apiUrl}/api/v1/memos`, `pageSize` defaults to 50); later pages load one at a time via the "Load more" button, following `nextPageToken`, up to `maxPages` pages (default 10). Switching pages aborts in-flight requests, and returning to `/memos/` renders cached pages first without refetching them; this targets the Memos v0.22+ API
* Auth: `MEMOS_TOKEN` from the environment wins, then `options.token`. **In runtime mode the token is always exposed in the page**, so use a read-only, revocable, dedicated token. Without a token the request is anonymous (the instance must allow public access). Cross-origin requests also require the instance to allow this site's origin
* Privacy: only `visibility == "PUBLIC"` memos are requested. If the server does not support `filter` (older versions return 400), the request is retried without it and only PUBLIC entries are kept in the browser
* Remote bodies are rendered in the browser with marked + DOMPurify and support basic Markdown / GFM only (headings, lists, links, images, code blocks, inline code, ...). **KaTeX, Typst, Expressive Code, `::github`, `::music`, `::video`, ruby, collapsible / rainbow / highlight text and the other Momo extensions are not supported** and show up as plain text. Use `local` when you need the full pipeline
* Remote memos are read-only and do not appear in the CMS; add or edit them in your Memos instance

### Plugging in another platform

The data source is an adapter layer (`src/utils/memos/provider.ts`):

* Build-time source: implement `loader()` (returns an Astro content loader) and register it in `MEMO_PROVIDERS`
* Runtime source: set `mode` to `'runtime'` and fetch / render in a page script (see `src/utils/memos/runtime.ts`)
* Finally point `memos.provider` in `src/config.ts` at its `name`, and put the API URL / token into `memos.options` when needed

Example of a build-time source (pre-render remote Markdown with `renderMarkdown()`):

```ts
const exampleProvider: MemoProvider = {
    name: 'example-api',
    mode: 'build',
    loader: () => ({
        name: 'example-api',
        load: async ({ store, parseData, generateDigest, renderMarkdown }) => {
            const { apiUrl, token } = (siteConfig.memos?.options ?? {}) as { apiUrl: string; token: string };
            const response = await fetch(`${apiUrl}/api/v1/memos`, {
                headers: { Authorization: `Bearer ${token}` },
            });
            const { memos } = await response.json();
            for (const memo of memos) {
                const id = String(memo.name).split('/').pop() || String(Date.now());
                const rendered = await renderMarkdown(memo.content);
                store.set({
                    id,
                    data: await parseData({ id, data: { date: new Date(memo.createTime) } }),
                    body: memo.content,
                    rendered,
                    digest: generateDigest(memo.content),
                });
            }
        },
    }),
};
```

> Build-time sources are fetched **during the build**: the build machine must be able to reach the platform, otherwise the build fails. Runtime sources instead require the visitor's browser to reach the instance.

## Post frontmatter

The post frontmatter schema lives in `src/content.config.ts`. Besides the required `title`, `pubDate` and `slugId`, these fields are available:

* `pubDate`: publish date; supports the old `YYYY-MM-DD` format and `YYYY-MM-DD HH:mm:ss` with seconds (quote values that include a time so YAML does not parse them as UTC); article pages still show the date only, while sorting and SEO use the full timestamp
* `updatedDate`: optional last-modified time in the same format as `pubDate`; the CMS updates it automatically on every save, the post's license card shows it as "Last updated on", and it feeds SEO `article:modified_time`, JSON-LD `dateModified`, the sitemap, and the RSS last-build time
* `draft`: draft post, not emitted by a production build
* `description`: summary used in lists and SEO
* `image`: cover image, relative to the post folder (e.g. `./cover.jpg`) or a `/`-prefixed public path
* `category`: category
* `pinTop`: pin weight, higher comes first
* `password`: access password.
