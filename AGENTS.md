# Momo

A minimal Astro blog template (Simplified Chinese / English) — monochrome palette with a blue accent, dark mode, local search, comments, KaTeX / Typst and more. This file is for AI agents and developers working in this repo.

> **Keep this file short.** It is a map, not a manual: ≤ ~120 lines, one line per topic, no pitfalls / incident notes / implementation minutiae, no duplicated explanations. Details that only matter while editing one file belong in that file's comments — not here.

> The CMS admin is a separate workspace package: [`cms/AGENTS.md`](./cms/AGENTS.md). User docs: [configuration](./doc/config_zh-cn.md) · [updates](./doc/release_zh-cn.md) · [design system](./doc/design_zh-cn.md); stack docs: [Astro](https://docs.astro.build/) · [Tailwind CSS v4](https://tailwindcss.com/).

## Environment

- **Node >= 24** (declared in `engines`); `cms/server/` is loaded by Node natively and relies on type stripping for `src/plugins/*.ts`
- pnpm workspace (only member: `cms`), lockfile `pnpm-lock.yaml`
- Astro 7 (static output) + Svelte 5 + Tailwind CSS v4 (through `@tailwindcss/vite`, no `tailwind.config`) + Content Collections (`glob` loader)
- Self-built search (per-language index built after `astro build`), Expressive Code, OverlayScrollbars, KaTeX / Typst, custom reveal animations, sharp + LQIP
- **Path aliases** (`tsconfig.json`): `@/*` → `src/*`, plus `@components` `@assets` `@utils` `@i18n` `@layouts` `@plugins` `@styles`

## Commands

| Command | What it does |
| --- | --- |
| `pnpm dev` | Blog dev server → http://localhost:4321 |
| `pnpm build` | `astro build` then `node script/build.mjs` → `dist/` |
| `pnpm preview` | Preview the build (search works only after a build) |
| `pnpm cms` | CMS → http://localhost:5188, starts the blog dev server too; normal logs go to `.momo/*.log`, only errors reach the terminal |
| `pnpm momo <cmd>` | Repo CLI: `backup` / `restore` / `update` / `new` / `clean` / `doctor` / `audit` / `lang` |

See `pnpm momo --help` and `<cmd> --help`. **Adding a CLI command**: default-export `{ name, summary, usage, options?, run }` from a module in `script/momo/commands/`, register it in `index.js`, and reuse `log` / `parseArgs` / `confirm` / `run` plus the path constants from `lib.js`; Node built-ins only, and destructive commands need `--dry-run` or a confirmation.

## Key files

| Path | Responsibility |
| --- | --- |
| `src/config.ts`, `src/content.config.ts` | Site config (`siteConfig` / `profileConfig` / `licenseConfig` / `friendLinkConfig` / `i18nConfig`, types in `src/types/`) and content collections / frontmatter schema |
| `astro.config.mjs` | Integrations, **Markdown plugin order**, `site` / i18n; Expressive Code options live in `ec.config.mjs` (shared with the CMS preview) |
| `src/plugins/` | All remark / rehype plugins (`image-size.ts` is collage-only) |
| `src/layouts/`, `src/components/` | `Layout.astro` (head / SEO / global scripts) and page components (`Header.astro`, `Cover.astro`, `PhotoCover.astro`, `misc/`, `control/`) |
| `src/utils/` | Grouped by domain: `client/` (page init / scroll / reveal / notify), `content/` (collections / RSS / markdown / time), `image/` (cover / LQIP / responsive / avatar), `page/` (archive / TOC), `private/`, `site/` (SEO / URL / locale) — plus `memos/` and `search/` |
| `src/styles/` | `variables.css` (tokens), `components.css` (shared classes), `markdown.css` (prose), `mermaid-viewer.css` (Mermaid), `design.css` (design page) |
| `src/i18n/` | `key.ts` is the translation contract; language files live in `language/` |
| `script/` | Zero-dependency CLI, the `pnpm cms` launcher, and the post-build step chain (entry + its step scripts) |
| `cms/` | Separate package: `server/` (Hono) + `src/` (TypeScript SPA) |

## Content conventions

- **Posts** live in `src/content/blog/<path>/<lang>.md`: one folder per post, the file name is the language (`zh-cn` / `en`), translations sit side by side; files starting with `_` are ignored.
- **Standalone pages** live in `src/content/spec/<name>/<lang>.md` (`about`, `friends`) and are read by `getSpec` from `@utils/content/contentUtils`, without the blog schema.
- **Memos** live in `src/content/memos/<YYYY-MM-DD>.md` (a second memo that day is `<YYYY-MM-DD>-2.md`), one file per memo, images in `src/content/memos/images/`; the page exists only when `siteConfig.memos.enable` is on, and `provider` picks `local` (build-time, editable in the CMS) or `memos-api` (browser runtime, read-only).
- **Frontmatter**: `title`, `pubDate`, `slugId` (post identity, matches the comment system's `postSlug`, independent of the folder path) are required; `pubDate` accepts `YYYY-MM-DD` or `YYYY-MM-DD HH:mm:ss` (site dates still render to the day); `updatedDate` (optional, CMS-maintained; shown on the license card and used for SEO/sitemap), `draft`, `description`, `image` (relative to the post folder like `./cover.jpg`, or a `/`-prefixed public path), `category`, `pinTop`, `password` are optional. **New fields must be mirrored in the types and the docs.**
- A post's images live in its folder (CMS uploads land in `images/` and are referenced as `./images/xxx.png`); assets in `public/` are referenced as `/xxx`.

## Markdown & plugins

Plugins live in `src/plugins/`; **their order is defined by `markdown.processor` in `astro.config.mjs`**, and `cms/server/preview.mjs` reuses the same chain (minus the build-only reading-time and LQIP plugins). **A plugin change must land in both places**; plugins imported by the CMS need explicit `.ts` extensions and must not use `enum`. Code blocks use Expressive Code; its toggle and theme live in `siteConfig.expressiveCode`.

| Syntax | Notes |
| --- | --- |
| `:::note{name="..."}`…`:::` | Alert block (note / tip / important / caution / warning) |
| `:::encrypt{password="..."}`…`:::` | Inline encrypted block |
| `::github{repo="owner/repo"}` / `::music{server="netease" id="ID"}` | GitHub repo card / multi-platform music card (`server` optional, defaults to NetEase) |
| `::video{url="..." title="..." ratio="16 / 9"}` | Responsive video embed: lazy iframe for official players, official script embeds for social platforms, native `<video>` for direct files, and a clickable external-link fallback; CMS online-video dialog inserts this directive |
| `::quote[text]` / `:::quote`…`:::` | Centered quote (both forms are equivalent) |
| `$...$` / `$$...$$` | KaTeX math |
| ` ```typst ` | Typst compiled to SVG at build time |
| ` ```mermaid ` | Mermaid diagram: rendered in the browser on demand, follows the light/dark theme; Ctrl/⌘ + wheel or pinch zooms in place, clicking opens a floating viewer; source stays in the markup as fallback |
| `{汉字}(han zi)` | Ruby annotation |
| `!!text!!` / `==text==` / `++text++` | Collapsible (revealed on hover) / rainbow text / underline |
| `![caption](./cover.jpg)` | Image, `title` becomes the figcaption |
| `:::collage` / `:::stack` … `:::` | Explicit grid collage / stacked carousel (≥2 images, always active regardless of `imageCollage.enable` / `style`); `maxColumns` and `imageCollage.stack` control their layout; center click of a stack opens the lightbox |
| 3+ consecutive images | Auto-folded when `siteConfig.theme.imageCollage.enable` is on; `style` picks the default (`collage` grid or `stack` carousel), 2 images stay as-is |
| ` ```js title="a.js" {3} ins={4} ` | Code block: `title` / line highlight / diff / line numbers / collapse / wrap |

- The preview updates **incrementally** (new body HTML is patched into the live iframe document), so plugin output must be stable: components with random ids need a stable attribute on their root node (`data-repo` / `data-song-id`).
- Preview styles come from the blog itself (`variables.css` + `markdown.css` + `components.css` + `music-player.css` + `mermaid-viewer.css` are inlined); `cms/server/prose.css` only holds the preview document's own layout, the drag styles and equivalent responsive rules for footer components.

## Configuration & i18n

- Site config lives in `src/config.ts` — edit it by hand or through the CMS (`pnpm cms` → `#/config`). The CMS only rewrites fields that actually changed, keeping comments and formatting; **deleting a friend link is the exception** — the whole entry is commented out in place and still shown greyed in the CMS with a Restore action.
- `astro.config.mjs` holds no site data (`site` comes from `rootSiteUrl`, i18n from `i18nConfig`); **never set `trailingSlash: 'always'`** (the dev server then misses `404.astro`).
- `description` accepts a per-language map and `pageDescription()` falls back page → current-language site → default language → `profileConfig`. `i18nConfig.translations[<lang>].Cover` holds the home / archive / about / friends titles and subtitles; every other translated string is defined by the `Translation` interface in `src/i18n/key.ts`, and language files reference the config for `cover`. Pages live under `src/pages/[...locale]/`, with no prefix for the default language.
- Colors and the rest of the design tokens live in `src/styles/variables.css`: `--link-color` is for text and borders only, while blue as a background needs `--accent-bg` + `--accent-fg`.

## Styles & design system

- **Tokens have a single source**: `src/styles/variables.css` (light / dark colors, type scale, spacing, radii, shadows, motion, z-layers). Shared component classes live in `src/styles/components.css` (`.momo-card` / `.momo-btn` / `.momo-chip` / `.momo-tag` / `.momo-field` / `.momo-panel` / `.momo-menu` / `.momo-tooltip`) — compose those first. Sizes, spacing, radii, shadows and durations come from tokens, never from one-off values; every color token needs a `[data-theme="dark"]` value.
- **Only three breakpoints: 640 / 776 / 1024**, always as `max-width: <value>`, with the same number in JS `matchMedia` calls.
- **Design page** `/design` (and `/en/design`, `noindex`): markup in `src/components/design/DesignSpec.astro` (copy is hard-coded there), examples must reuse real components and real class names; its interactions hang off the global page-runtime script in `Layout.astro` (a bundled module, runs once per document; a page-level `<script>` sits outside the swup container and never runs on client-side navigation). Docs live in `doc/design_*.md`; prose styles are only ever changed in `src/styles/markdown.css` (the CMS preview inlines the same file, so there is no copy to sync).
- **Reveal animations** are in-house (`src/utils/client/reveal.ts` + `global.css`): elements carry `data-reveal="pop" | "rise"` and three gates apply — `html[data-reveal-on]`, `@media (scripting: enabled)`, `prefers-reduced-motion`. Never hand-write `data-reveal` on prose; lists and collages are split into rows by the script.

## Client-side navigation

`@swup/astro` only replaces `main#swup-container`; the header, footer and search dialog live outside it and survive navigation. **Anything that depends on the URL or scroll position must be recomputed by script**, registered through `registerPageInit` (`src/utils/client/pageInit.ts`, first load plus every `astro:page-load`), and that state must not live only in closure variables. Scroll locking always goes through `src/utils/client/scrollLock.ts` (reference counted).

## Subsystems

| Subsystem | Notes |
| --- | --- |
| Local search | `script/build/build-search-index.mjs` scans `dist` after the build; anchors come from `rehype-search-anchor.ts`; pinyin / initials are precomputed into the index, index and query share `normalizeText`; no result → TF-IDF similarity recommendations; under `pnpm dev` a middleware serves the same v2 index from /search-index/*.json and rebuilds after source changes |
| Scrollbars & TOC | OverlayScrollbars owns the page scrollbar (`control/OverlayScrollbars.astro` + `styles/scrollbar.css`); inner containers keep native styling and code blocks never use OS |
| Images | Lightbox `misc/ImageLightbox.astro` (`theme.PhotoSwipe`); `rehype-image-collage.ts` renders explicit `:::collage` and folds 3+ consecutive images into the configured default (grid collage or stacked carousel), `rehype-stack-gallery.ts` handles explicit `:::stack` and owns the carousel markup, `imageCollage.stack` controls ratio, side counts and card widths; photo cover `PhotoCover.astro` + `photo-cover.css` |
| External links & feeds | `misc/ExternalLinkNotice.astro` + `utils/site/externalLink.ts` (subdomains of the same registrable domain are internal); `utils/content/rss.ts` serves RSS (`/rss.xml`, `/<lang>/rss.xml`), Atom (`/atom.xml`, `/<lang>/atom.xml`) and JSON Feed (`/feed.json`, `/<lang>/feed.json`) with full content from one shared collector, plus `public/rss.css` for the in-browser RSS view |

## SEO

**Never hand-write meta tags** — `src/layouts/Layout.astro` emits them all (helpers in `src/utils/site/seo.ts`) from props: `description` / `image` / `type` / `publishedTime` / `modifiedTime` / `section` / `keywords` / `noindex` / `structuredData`. Canonical and hreflang are derived automatically; it outputs Open Graph / Twitter Card, `WebSite` (with SearchAction), `BlogPosting` + `BreadcrumbList` on posts and `ProfilePage` on the about page, and marks 404s and drafts `noindex`. `sitemap.xml.ts` and `robots.txt.ts` are hand-rolled (no `@astrojs/sitemap`). One `<h1>` per page; `absoluteUrl()` joins `rootSiteUrl` and `BASE_URL`.

## Build & deploy

`pnpm build` runs `astro build`, then `node script/build.mjs`, which invokes `script/build/xxx.mjs`. `.github/workflows/deploy.yml` builds and publishes to GitHub Pages on pushes to `main`; `release.yml` handles releases. When deploying under a sub-path, update both `siteConfig.rootSiteUrl` and `site` in `astro.config.mjs`.

## Versioning & updates

- Versions are `YY.MM.DD` in the root `package.json`, and **only bump when the config file structure changes** (`CONFIG_PATHS`: `astro.config.mjs`, `src/config.ts`, `src/content.config.ts`, `src/i18n/`).
- Release notes live in four places and the section for a version must be **word-for-word identical**: `doc/release_{zh-cn,en}.md` and `src/content/blog/intro/release/{zh-cn,en}.md` (the site post is the source of truth). Describe user-visible features and config merges only.
- Release flow: bump version → four note sets → README features → `pnpm build` → commit `feat: 发布 v<version>` → lightweight tag `v<version>` (only a pushed tag triggers the Release).
- Users run `pnpm momo update` (latest Release by default, `--commit <ref>` for a specific commit) and `pnpm momo restore <backup>` to roll back.

## Development conventions

- Style: root `src/` mostly uses 4 spaces or tabs with Chinese comments, while `cms/` is 2 spaces without semicolons — do not mix inside a package. Site user-facing strings are Chinese; CMS user-facing strings go through `cms/src/i18n/` (zh-cn / en dictionaries); identifiers and config keys are English. `dist/`, `.astro/`, `.backup/`, `.momo/`, `node_modules/` are generated — never commit them.
- Cover images go through `buildPicture()` from `@utils/image/responsiveImage` (AVIF gets its own quality), and cards and post pages share one `widths` set; with `<Image>`, **always pass `width` matching the largest entry of `widths`**.
- Touching `src/plugins/` or any Markdown logic **requires verifying the CMS preview too**.
- Adding or removing config fields means updating `src/types/`, `src/config.ts`, both `src/i18n/language/*.ts` files and `doc/config_*.md`, plus an entry in `doc/release_*.md`.
