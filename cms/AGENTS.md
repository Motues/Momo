# Momo CMS

A minimal local admin for the Momo blog: manages post content (`src/content/blog/**/*.md`) and site config (`src/config.ts`). Content is trusted local data.

> **Keep this file short (≤ 100 lines).** Same rule as the repo-level [`AGENTS.md`](../AGENTS.md): a map, not a manual — one line per topic, no pitfalls / incident notes / implementation minutiae; those belong in code comments.

## Getting started
```bash
pnpm install   # cms is a pnpm workspace member — install from the repo root
pnpm cms       # start the CMS (from the repo root)
```

Open **http://localhost:5188** — single port: Hono serves the API, Vite the SPA with HMR; the browser opens automatically (`BROWSER=none pnpm cms` to skip). Saving writes straight into the blog content folder, so the blog dev server hot-reloads.

`pnpm cms` also detects and starts the blog dev server (root `script/cms.mjs`): if 4321 is not running it spawns `pnpm dev`, and quitting the CMS only stops the server it started (`--no-blog` / `CMS_NO_BLOG=1` to skip). **The terminal only shows errors**: normal output of both dev servers goes to `.momo/cms-dev.log` / `.momo/blog-dev.log`, while Vite / Astro warnings and errors print with a `[CMS]` / `[博客]` prefix; `--blog-logs` (`CMS_BLOG_LOGS=1`) shows full blog output.

## Features
- **Overview** (`#/`) & **new post dialog**: counts (post / published / draft / pinned / category), total words, category chart, language coverage, recent posts (two columns above 1024px), and a 52-week writing heatmap (per-day articles + words, combined score = words + 500 × articles, hover details); new post takes title (required), path (blank → `yyyy/yyyy-mm-dd`), language and category in one step, then opens the editor.
- **Site config** (`#/config`): visual editor for `src/config.ts` (grouped sections + source view), one row per setting (label / hint / control); switch-dependent settings use `showWhen`; search filters rows / groups and shows a match count; floating section index. Saving rewrites only changed fields, keeps comments/formatting, and first shows a line diff to confirm; each save backs up the previous file under `.momo/history/` and the History dialog can list and restore config snapshots. **A removed friend link is commented out** in place, shown greyed and restorable.
- **Post list** (`#/list`): search, category / draft filters, language badges, card / table views, sorting, inline pin / publish / delete; filters persist in sessionStorage. **Bulk actions** (off by default): select filtered posts, change category, pin, publish / draft, delete (confirm), or export Markdown ZIP (all languages); failures stay selected.
- **Memos** (`#/memos`): list / create / edit / delete local memos (`src/content/memos/*.md`, same-day `-2` / `-3`), date picker, Markdown textarea, live preview, image upload into `src/content/memos/images/`. Visible only when `siteConfig.memos.enable` is on and `provider` is `local` (`memos-api` is runtime-fetched by the blog and not editable here).
- **Media library** (`#/media`): images under `src/content/blog/**` and `public/**`, videos under `public/**` (default `public/videos/`, referenced as `/videos/xxx.mp4`), grouped by post folder / directory with sorting. Drop-in upload dialog: post target (`<post folder>/images/`, referenced as `./images/xxx.png`) or public directory, copyable Markdown per item, 40–100 quality slider (default 82) with live size estimate; images over 2400px long edge are compressed and deduped by sha256, videos (mp4 / m4v / webm / mov / ogv, max 100MB) stored as-is without compression (transcode / compress before uploading) and public-only. Video cards: muted first-frame thumb, `<video controls>` lightbox, copy HTML5 snippet / replace / move / rename / delete / reference lookup; unused scans include public videos. **Image bed**: upload dialog's third target sends images to S3-compatible R2 / MinIO / OSS, Lsky Pro or a PicGo-style endpoint and returns the external URL; settings live in `.momo/imagebed.json` (gitignored, `IMAGEBED_*` env vars win), never in `src/config.ts`.
- **Editor**: source with line-number gutter on the left, incremental live preview on the right (500ms debounce), page fixed to 100vh. Preview mode **正文** / **完整文章** (blog post layout with config-gated footer) and **桌面 / 手机** viewport switch, both remembered in localStorage. Status bar adjusts the editing font size (11–24px, 0.5px steps, direct input / reset, remembered in localStorage; line numbers re-measure). Icon toolbar (bold / italic / underline / highlight / link / image / media / video / quote / code / math / alert; "more": Typst / GitHub / music / ruby / collapsible / rainbow); link / image / alert are split buttons; link dropdown searches published post URLs; media multi-select inserts wrapped in `:::collage` / `:::stack`; **body image picker lists images from other posts grouped by post (current post first) and inserts a relative reference** (cover picker stays this post / public only); video split button keeps local public videos and adds an online-video dialog (Bilibili / YouTube / Vimeo iframes, X / TikTok / Instagram blockquotes, Xiaohongshu / Douyin via AnyFetcher, direct URLs as `<video>`) inserting `::video{...}`; URL rules live in `src/utils/content/videoEmbed.ts`. Toolbar writes use `execCommand('insertText')`, so Ctrl+Z / Ctrl+Shift+Z work.
- **Post info dialog**: frontmatter in a header dialog (title / date with optional HH:mm:ss / category / slugId / cover / description / private + password / draft / pinned), cover thumbnail opens media picker; date time fields are dropdowns (unset keeps date-only format); password enabled only for private posts; 「保存」 writes metadata + body once and closes; server refreshes `updatedDate` on every save.
- **Preview & safety**: drag to reorder images inside a folded collage group rewrites `![]()` and re-renders (one Ctrl+Z undoes the move; stack groups keep their own navigation); autosave every 60s when dirty and idle; route / leave guard (保存 / 丢弃 / 取消), emergency drafts on `visibilitychange` / `pagehide`, 409 conflict dialog (keep local / load disk / cancel), history snapshots in `.momo/history/`, deletes to `.momo/trash/` restorable from `#/trash`, shared validation (`shared/article-validation.ts`), config constraints with inline errors and server validation.
- **Uploads & media**: paste / drop images in editor and memos, cover upload with quality slider + estimate, media-picker "upload to this post"; cover / memo / image-bed / media uploads share `server/ingest.mjs` (validate, compress, hash dedupe, unique name); rename / move rewrites post references (relative, public, frontmatter, HTML, CSS); deleting referenced media confirms / removes refs; memos media scope when editable.
- **UI**: language tabs, open post folder in file manager, folder moves on slugId change, delete confirmation, light / dark / system theme (remembered, preview follows it), thin theme-aware scrollbars. **Bilingual UI** via `src/i18n/` (`t('namespace.key', params)`, flat dictionaries in `messages/zh-cn` and `messages/en`): header language button, first visit follows browser language, choice in localStorage, unsaved changes prompt before switching; adding a language = add a `messages/<locale>/` set plus one `LOCALES` / `MESSAGES` entry; server API errors localized from `X-CMS-Locale` via `server/error-i18n.mjs`.

## Architecture
```
cms/
├── vite.config.ts        # devServer plugin: the Hono app as SSR entry, one port
├── index.html            # SPA shell
├── server/               # Hono server (Node ESM, loaded through Vite SSR)
│   ├── index.mjs         # /api/* routes + SPA fallback + static assets
│   ├── store.mjs         # single read/write layer for posts (CRUD / slugId / parse cache)
│   ├── articles.mjs / config.mjs / config-file.mjs
│   ├── preview.mjs / preview-article.mjs / preview-sync.js / preview-drag.js / preview-images.mjs / preview-mermaid.js
│   ├── media.mjs / ingest.mjs / serve-file.mjs / imagebed.mjs / batch.mjs / upload.mjs / meta.mjs / stats.mjs / heatmap.mjs / memos.mjs / video.mjs / error-i18n.mjs
│   ├── trash.mjs / trash-router.mjs / history-store.mjs / history-router.mjs / config-validation.mjs
│   └── fonts.mjs / blog-content.mjs / prose.css
└── src/                  # front end (plain TypeScript SPA, hash router, no framework)
    ├── main.ts / router.ts / api.ts / types.ts / styles.css / memo-status.ts / leave-guard.ts / text-write.ts / history-dialog.ts
    ├── i18n/ (index.ts + messages/zh-cn, messages/en per page namespace)
    ├── select.ts / ui.ts / media-shared.ts / image-order.ts / theme.ts / popover.ts / switch.ts
    └── pages/ Overview · List · Media · Memos · Trash · Editor · Config · config-toc · header · new-article · video-dialog
```

- **Preview pipeline** reuses `../src/plugins/*.ts` with the blog's plugin order (minus build-only reading-time and LQIP) plus KaTeX. `server/` is externalized in `vite.config.ts` and **loaded natively by Node**, requiring Node >= 24 type stripping, explicit `.ts` import extensions and no `enum`.
- **Preview styles** come from the blog: `server/preview.mjs` inlines `src/styles/variables.css`, `markdown.css`, `markdown-special/` feature styles (including `lightbox.css` and `mermaid-viewer.css`), `components.css` and `music-player.css` verbatim (cached by content fingerprint) plus shared `src/scrollbar.css`; the parent injects `<html data-theme>` into `srcdoc` and sends `cms-theme` messages so the preview follows the CMS theme (fallback `prefers-color-scheme`); `prose.css` holds only the preview document's own layout, drag styles and equivalent responsive rules for footer components — never copies of prose rules. Fonts come from the root `node_modules` via `server/fonts.mjs`.
- **Code blocks** use `rehype-expressive-code` with the shared root `ec.config.mjs`; toggle / theme come from `siteConfig.expressiveCode` (`readConfig()` from `config-file.mjs`, cached by mtime), plain text when disabled.
- Editing `server/` requires restarting `pnpm cms` (server modules are not hot-reloaded).

## API
Routes live in `server/index.mjs`, client wrappers in `src/api.ts` (REST under `/api/*`, SPA fallback last). Rules:
- **File names stay out of the URL** — Vite's dev server intercepts `.md` paths.
- Article save carries `baseVersion`; 409 returns the disk content, 422 field errors; deletes go to trash. Media delete returns 409 with refs unless `removeRefs=1`; rename / move rewrites post references.
- Preview: `POST /api/preview` → `{ doc, html, style, imageGroups }` — `doc` for first render / rebuild, `html` for incremental patches into `[data-cms-preview-root]`, `style` as the shell fingerprint (includes `mode`), `imageGroups` for drag-to-reorder rewrites. `scope: 'memos'` resolves memo images via `/memo-content/`; full mode mirrors the blog post header + footer gated by live `src/config.ts` and the current post list.
- Other groups: `/api/articles*`, `/api/config`, `/api/upload`, `/api/reveal`, `/api/meta`, `/api/stats`, `/api/media*` (including `/host` for the image bed), `/api/trash*`, `/api/history*`, `/api/batch*`, `/api/memos*`, `/api/video/resolve`.
- `POST /api/video/resolve` returns `{ kind: 'embed' | 'file', provider, ... }`: official players first, Xiaohongshu / Douyin and other links via AnyFetcher.

## Config write-back (`server/config-file.mjs`)
`src/config.ts` is maintained by the user (`pnpm momo update` asks them to merge by hand), so the CMS **never rewrites the whole file**:
- A zero-dependency scanner parses the object literals; saving diffs field by field and array element by element, replacing / inserting only changed fragments, so comments, quote style, indentation and key order survive.
- Arrays are only appended to or have elements removed; **removing a friend link is the exception** — every line of that entry is prefixed with `// ` (`commentOutArrayItems()`, given original indexes by the client), remaining values go through the normal diff; restoring uncomments exact lines (`restoredFriendLinks`).
- The result is re-parsed before writing; any mismatch aborts the whole write. Adding / removing config fields only needs a matching change in `buildSections()` in `cms/src/pages/ConfigPage.ts`; the server stays untouched.

## Editor & preview
- **Incremental updates** (`server/preview-sync.js` + `paintPreview()` in `EditorPage.ts`): while `style` is unchanged, the parent sends `postMessage({ type: 'cms-render', html })` and the iframe reconciles markup under `[data-cms-preview-root]` (full-mode header updates too); `srcdoc` is rewritten only when the shell changes (first load, blog CSS / fonts / KaTeX, mode switch, previous error). Patched `<script>`s never execute, so inline entry points hang off `window` (`__cmsPreviewDragScan`) and are called by the patch; new inline / external scripts are manually re-executed by `preview-sync.js` (deduped) and social widgets re-scanned; random-id components are kept whole by `stableKey()` (`data-repo` / `data-song-id`).
- **Drag to reorder**: `preview-images.mjs` tags images with `data-cms-gid` / `data-cms-idx` and returns source ranges; `preview-drag.js` only paints an insertion marker; on drop the parent rewrites tokens with `reorderImageTokens()` and writes them back via `execCommand('insertText')` so undo works. Preconditions: LF-only body, `state.body === state.previewBody`, at least three consecutive images folded into a collage.
- **Scroll sync & autosave**: cross-origin iframe uses `postMessage`, sends are rAF-throttled, echoes detected via each side's last scroll timestamp, preview position never written back into the textarea. Autosave timer is created with the view and cleared in `__cleanup`; `doSave` freezes payload before the request, keeps `state.detail.files[lang]` in sync, and autosave never calls `navigate` (would rebuild the editor and lose caret / undo).
- IDs `#md-editor` / `#btn-save` / `#btn-delete` / `#dirty-badge` / `#f-*` are used by `smoke.mjs` — do not rename. Icon hints use `data-tip` + `setupTooltip()` (same text in `aria-label`), popovers `createPopover()`, every dropdown `createSelect()` / `createComboSelect()` from `select.ts`, every date field `createDatePicker()` from `date-picker.ts` — never a native `<select>` / `<input type="date">`.

## Tests
- `pnpm --filter cms test` runs no-network unit tests (`test/*.test.mjs`: shared validation / timezone, config field path mapping, constraints, preview footer data / rules).
- `smoke.mjs` is a jsdom e2e suite: new post → title / path / custom category → edit → preview (body / full-article + desktop / phone) → save → delete, plus language switch, config search + themeReveal row, bulk toggle, media library + upload dialog, editor media picker + post info dialog, memos flow, preview image-group metadata and reorder rewrite functions. It pins `cms-locale=zh-cn` (Chinese copy assertions).

```bash
pnpm cms --no-blog        # terminal 1: start the server
pnpm --filter cms smoke   # terminal 2: run the suite
# non-default port: CMS_SMOKE_URL=http://localhost:5189/ pnpm --filter cms smoke
```

- jsdom never loads `srcdoc`, so preview assertions accept a rebuilt `srcdoc` or a `cms-render` message. Autosave (60s) is left out of the suite (lower `AUTOSAVE_INTERVAL` temporarily when verifying). The memos section runs the full flow only when `siteConfig.memos.enable` is on with `provider: local`, else it asserts the "not editable" notice.
