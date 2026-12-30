# Momo

A minimal Astro blog template (Simplified Chinese / English) — monochrome palette with a blue accent, dark mode, local search, comments, KaTeX / Typst and more. For AI agents and developers.

> **Keep this file short (≤ 100 lines).** It is a map, not a manual: one line per topic, no pitfalls / incident notes / implementation minutiae, no duplicated explanations. Details that only matter while editing one file belong in that file's comments.
> The CMS admin is [`cms/AGENTS.md`](./cms/AGENTS.md). User docs: [configuration](./doc/config_zh-cn.md) · [updates](./doc/release_zh-cn.md) · [design system](./doc/design_zh-cn.md); stack docs: [Astro](https://docs.astro.build/) · [Tailwind CSS v4](https://tailwindcss.com/).

## Environment
- **Node >= 24** (`engines`); `cms/server/` is loaded natively by Node (type stripping for `src/plugins/*.ts`).
- pnpm workspace (only member: `cms`), lockfile `pnpm-lock.yaml`.
- Astro 7 (static output) + Svelte 5 + Tailwind CSS v4 (`@tailwindcss/vite`, no `tailwind.config`) + Content Collections (`glob`); plus self-built search, Expressive Code, OverlayScrollbars, KaTeX / Typst, reveal animations, sharp + LQIP.
- **Path aliases** (`tsconfig.json`): `@/*` → `src/*`, plus `@components` `@assets` `@utils` `@i18n` `@layouts` `@plugins` `@styles`.

## Commands
| Command | What it does |
| --- | --- |
| `pnpm dev` | Blog dev server → http://localhost:4321 |
| `pnpm build` | `astro build` then `node script/build.mjs` → `dist/` |
| `pnpm preview` | Preview the build (search works only after a build) |
| `pnpm cms` | CMS → http://localhost:5188, starts the blog dev server too; normal logs go to `.momo/*.log`, only errors reach the terminal |
| `pnpm momo <cmd>` | Repo CLI: `backup` / `restore` / `update` / `new` / `clean` / `doctor` / `audit` / `lang` |

`pnpm momo --help` / `<cmd> --help` document the CLI. **Adding a CLI command**: default-export `{ name, summary, usage, options?, run }` from `script/momo/commands/`, register it in `index.js`, reuse `log` / `parseArgs` / `confirm` / `run` and `lib.js` paths; Node built-ins only; destructive commands need `--dry-run` or confirmation.

## Key files
| Path | Responsibility |
| --- | --- |
| `src/config.ts`, `src/content.config.ts` | Site config (`siteConfig` / `profileConfig` / `licenseConfig` / `friendLinkConfig` / `i18nConfig`, types in `src/types/`) and content collections / frontmatter schema |
| `astro.config.mjs` | Integrations, **Markdown plugin order**, `site` / i18n; Expressive Code options in `ec.config.mjs` (shared with the CMS preview) |
| `src/plugins/` | All remark / rehype plugins (`image-size.ts` is collage-only) |
| `src/layouts/`, `src/components/` | `Layout.astro` (head / SEO / global scripts) and page components (`Header.astro`, `Cover.astro`, `PhotoCover.astro`, `misc/`, `control/`) |
| `src/utils/` | Domain folders: `client/`, `content/`, `image/`, `page/`, `private/`, `site/`, plus `memos/`, `search/` |
| `src/styles/`, `src/i18n/` | `variables.css` (tokens), `components.css` (shared classes), `markdown.css` (prose), `markdown-special/*.css` (per-feature custom syntax, lightbox, Mermaid viewer; loaded only when used), `photo-cover.css` (site-wide photo background, gated by `theme.photoCover`), `design.css`; `key.ts` is the translation contract, languages in `language/` |
| `script/`, `cms/` | Zero-dependency CLI, `pnpm cms` launcher, post-build step chain; CMS package (`server/` Hono + `src/` TS SPA) |

## Content conventions
- **Posts** live in `src/content/blog/<path>/<lang>.md`: one folder per post, file name is the language (`zh-cn` / `en`), translations side by side; files starting with `_` are ignored.
- **Standalone pages** live in `src/content/spec/<name>/<lang>.md` (`about`, `friends`), read by `getSpec` from `@utils/content/contentUtils` without the blog schema.
- **Memos** live in `src/content/memos/<YYYY-MM-DD>.md` (same-day second memo `-2.md`), one file per memo, images in `src/content/memos/images/`; page enabled by `siteConfig.memos.enable`, `provider` = `local` (build-time, CMS-editable) or `memos-api` (browser runtime, read-only).
- **Frontmatter**: required `title`, `pubDate`, `slugId` (post identity = comment system `postSlug`, independent of folder path); optional `updatedDate` (CMS-maintained; license card + SEO/sitemap), `draft`, `description`, `image` (post-relative `./cover.jpg` or `/`-prefixed public path), `category`, `pinTop`, `password`. `pubDate` accepts `YYYY-MM-DD` or `YYYY-MM-DD HH:mm:ss` (rendered to the day). **New fields must be mirrored in the types and docs.** Post images live in the post folder (`./images/xxx.png`), public assets as `/xxx`.

## Markdown & plugins
Plugins live in `src/plugins/`; **their order is `markdown.processor` in `astro.config.mjs`**. `cms/server/preview.mjs` reuses the same chain (minus build-only reading-time and LQIP plugins), so **a plugin change must land in both places**; CMS-imported plugins need explicit `.ts` extensions and no `enum`. Code blocks use Expressive Code (`siteConfig.expressiveCode`).

| Syntax | Notes |
| --- | --- |
| `:::note{name="..."}` / `:::encrypt{password="..."}` | Alert block (note / tip / important / caution / warning) / inline encrypted block |
| `::github{repo="..."}` / `::music{server="..." id="..."}` / `::video{url="..." title="..." ratio="16 / 9"}` | GitHub repo card / music card (`server` defaults to NetEase) / responsive video embed (official iframe, platform widget, native `<video>`, external-link fallback) |
| `::quote[text]` / `$...$` / `typst` / `mermaid` / `{汉字}(han zi)` | Centered quote / KaTeX math / Typst compiled to SVG at build / Mermaid rendered in browser (theme-aware, zoom, floating viewer) / ruby |
| `!!text!!` / `==text==` / `++text++` / `^^text^^` / `![caption](./cover.jpg)` | Collapsible on hover / rainbow / underline / translucent theme-color highlight / image with caption (`title` becomes figcaption) |
| `:::collage` / `:::stack` … `:::` | Explicit grid collage / stacked carousel (≥2 images, always active regardless of `imageCollage.enable` / `style`); 3+ consecutive images auto-fold when `imageCollage.enable`, `style` picks collage or stack, 2 stay as-is; `maxColumns` / `imageCollage.stack` control layout |
| ` ```js title="a.js" {3} ins={4} ` | Code block: title / line highlight / diff / line numbers / collapse / wrap |

- The preview updates **incrementally** (body HTML patched into the live iframe), so plugin output must be stable: random-id components need a stable root attribute (`data-repo` / `data-song-id`).
- Preview styles come from the blog itself (`variables.css` + `markdown.css` + `markdown-special/` feature styles, lightbox and Mermaid viewer + `components.css` + `music-player.css` inlined); `cms/server/prose.css` only holds preview-document layout, drag styles and responsive footer rules.

## Configuration & i18n
- Site config lives in `src/config.ts` — edit by hand or via CMS (`#/config`). The CMS rewrites only changed fields and keeps comments/formatting; **a removed friend link is commented out in place** and can be restored in the CMS.
- `astro.config.mjs` holds no site data (`site` ← `rootSiteUrl`, i18n ← `i18nConfig`); **never set `trailingSlash: 'always'`** (the dev server then misses `404.astro`).
- `description` accepts a per-language map; `pageDescription()` falls back page → current-language site → default language → `profileConfig`. `i18nConfig.translations[<lang>].Cover` holds home/archive/about/friends titles and subtitles; every other string is defined by `Translation` in `src/i18n/key.ts`, language files reference config for `cover`. Pages live under `src/pages/[...locale]/`, no prefix for the default language.

## Styles & design system
- **Tokens have a single source**: `src/styles/variables.css` (light/dark colors, type, spacing, radii, shadows, motion, z-layers). Compose shared classes from `components.css` (`.momo-card` / `.momo-btn` / `.momo-chip` / `.momo-tag` / `.momo-field` / `.momo-panel` / `.momo-menu` / `.momo-tooltip`) first; no one-off sizes, spacing, radii, shadows or durations; every color token needs a `[data-theme="dark"]` value. `--link-color` is for text and borders only; blue as a background needs `--accent-bg` + `--accent-fg`.
- **Only three breakpoints: 640 / 776 / 1024**, always `max-width: <value>`, with the same numbers in JS `matchMedia`.
- **Design page** `/design` (+ `/en/design`, `noindex`): markup in `src/components/design/DesignSpec.astro` (copy hard-coded), examples reuse real components/classes; interactions hang off the global page-runtime script in `Layout.astro` (a page-level `<script>` sits outside the swup container and never runs on client navigation). Docs in `doc/design_*.md`; prose base styles live in `src/styles/markdown.css`, custom syntax / component styles in `src/styles/markdown-special/<feature>.css` (feature list from `specialFeatures` in `rehype-page-features.ts`; CMS preview inlines all files).
- **Reveal animations** (`src/utils/client/reveal.ts` + `global.css`): `data-reveal="pop" | "rise"` with three gates — `html[data-reveal-on]`, `@media (scripting: enabled)`, `prefers-reduced-motion`. Never hand-write `data-reveal` on prose; lists and collages are split into rows by the script.

## Client-side navigation
`@swup/astro` only replaces `main#swup-container`; header, footer and search dialog survive navigation. **Anything depending on URL or scroll position must be recomputed by script** via `registerPageInit` (`src/utils/client/pageInit.ts`, first load + every `astro:page-load`), and that state must not live only in closures. Scroll locking goes through `src/utils/client/scrollLock.ts` (reference counted).

## Subsystems
- **Local search**: `script/build/build-search-index.mjs` scans `dist` after the build; anchors come from `rehype-search-anchor.ts`; pinyin / initials are precomputed; index and query share `normalizeText`; no result → TF-IDF recommendations; dev middleware serves the same v2 index from `/search-index/*.json` and rebuilds on source changes.
- **Reading memory**: per-canonical-path scroll ratio in localStorage with a capped entry list; returning to a post shows a bottom glass toast with Jump / Don't show again, never auto-scrolls and leaves swup history scroll restoration to `scrollRestore.ts`.
- **Scrollbars & TOC**: OverlayScrollbars owns the page scrollbar (`control/OverlayScrollbars.astro` + `styles/scrollbar.css`); inner containers and code blocks keep native styling.
- **Images**: lightbox `misc/ImageLightbox.astro` (`theme.PhotoSwipe`) + `markdown-special/lightbox.css`; `rehype-image-collage.ts` renders explicit `:::collage` and auto-folds 3+ images; `rehype-stack-gallery.ts` owns explicit `:::stack` markup; `imageCollage.stack` controls ratio, side counts and card widths; photo cover `PhotoCover.astro` + `photo-cover.css`.
- **External links & feeds**: `misc/ExternalLinkNotice.astro` + `utils/site/externalLink.ts` (same registrable domain counts as internal); `utils/content/rss.ts` serves RSS / Atom / JSON Feed (`/rss.xml`, `/atom.xml`, `/feed.json` and `/<lang>/` variants) from one collector; `public/rss.css` styles in-browser feeds.

## SEO
**Never hand-write meta tags** — `src/layouts/Layout.astro` emits them all (helpers in `src/utils/site/seo.ts`) from props: `description` / `image` / `type` / `publishedTime` / `modifiedTime` / `section` / `keywords` / `noindex` / `structuredData`. Canonical / hreflang are automatic; output includes Open Graph / Twitter Card, `WebSite` (SearchAction), `BlogPosting` + `BreadcrumbList` on posts, `ProfilePage` on about; 404s and drafts are `noindex`. `sitemap.xml.ts` and `robots.txt.ts` are hand-rolled (no `@astrojs/sitemap`). One `<h1>` per page; `absoluteUrl()` joins `rootSiteUrl` and `BASE_URL`.

## Build & deploy
`pnpm build` runs `astro build` then `node script/build.mjs`, which invokes `script/build/xxx.mjs`. `.github/workflows/deploy.yml` builds and publishes to GitHub Pages on pushes to `main`; `release.yml` handles releases. When deploying under a sub-path, update both `siteConfig.rootSiteUrl` and `site` in `astro.config.mjs`.

## Versioning & updates
- Versions are `YY.MM.DD` in the root `package.json`; **bump only when the config file structure changes** (`CONFIG_PATHS`: `astro.config.mjs`, `src/config.ts`, `src/content.config.ts`, `src/i18n/`).
- Release notes live in four places and a version's section must be **word-for-word identical**: `doc/release_{zh-cn,en}.md` and `src/content/blog/intro/release/{zh-cn,en}.md` (the site post is the source of truth); describe user-visible features and config merges only. Flow: bump version → four note sets → README features → `pnpm build` → commit `feat: 发布 v<version>` → lightweight tag `v<version>` (only a pushed tag triggers the Release).
- Users run `pnpm momo update` (latest Release by default, `--commit <ref>` for a specific commit) and `pnpm momo restore <backup>` to roll back.
- Changelog (`changelog.md`, newest first): one section per version matching `package.json`, Chinese sections first then `### English`; four `####` categories `新增功能` / `体验优化` / `问题修复` / `其他变更` ↔ `Added` / `Improved` / `Fixed` / `Other changes`, empty sections omitted, one-sentence bullets; keep unreleased work under `## Unreleased Change`.

## Development conventions
- Style: root `src/` mostly 4 spaces or tabs with Chinese comments; `cms/` 2 spaces without semicolons — do not mix inside a package. Site strings are Chinese; CMS strings go through `cms/src/i18n/` (zh-cn / en); identifiers and config keys are English. `dist/`, `.astro/`, `.backup/`, `.momo/`, `node_modules/` are generated — never commit them.
- Cover images go through `buildPicture()` from `@utils/image/responsiveImage` (AVIF has its own quality); cards and post pages share one `widths` set; with `<Image>`, **always pass `width` matching the largest entry of `widths`**.
- Touching `src/plugins/` or any Markdown logic **requires verifying the CMS preview too**.
- Adding/removing config fields: update `src/types/`, `src/config.ts`, both `src/i18n/language/*.ts` files, `doc/config_*.md`, and add an entry in `doc/release_*.md`.
