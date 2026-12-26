# Momo CMS

A minimal local admin for the Momo blog: manages post content (`src/content/blog/**/*.md`) and site config (`src/config.ts`). It is a local tool, so content is treated as trusted data.

> **Keep this file short.** Same rule as the repo-level `AGENTS.md`: ≤ ~100 lines, one line per topic, no pitfalls / incident notes / implementation minutiae. Those belong in code comments.

## Getting started

```bash
pnpm install   # cms is a pnpm workspace member — install from the repo root
pnpm cms       # start the CMS (from the repo root)
```

Open **http://localhost:5188** (single port: Hono serves the API, Vite the SPA, with HMR; the default browser opens automatically — `BROWSER=none pnpm cms` to skip). Saving writes straight into the blog content folder, so the blog dev server hot-reloads.

`pnpm cms` also detects and starts the blog dev server (root `script/cms.mjs`): if 4321 is not running it spawns `pnpm dev`, and quitting the CMS only stops the server it started (`--no-blog` / `CMS_NO_BLOG=1` to skip). **The terminal only shows errors**: normal output of both dev servers goes to `.momo/cms-dev.log` / `.momo/blog-dev.log`, while Vite / Astro warnings and errors are printed with a `[CMS]` / `[博客]` prefix, each server announcing readiness in one line; pass `--blog-logs` (`CMS_BLOG_LOGS=1`) for the full blog output.

## Features

- **Overview** (`#/`): post / published / draft / pinned / category counts and total words, category bar chart, language coverage, recent posts.
- **New post dialog**: title (required) / path (blank generates `yyyy/yyyy-mm-dd`) / language / category in one step, then straight into the editor; the category field is a combo select that both picks existing values and accepts new ones.
- **Site config** (`#/config`): visual editor for `src/config.ts` (site info → profile → theme & effects → reading & TOC → comments → code blocks → memos → analytics → external links → i18n → license → Cover copy → friend links), with a source view. One row per setting (label + one-line hint, control on the right); rows are separated by hairlines, except inside a sub-group (a `group` heading such as 图片折叠), where they are only spaced apart. **Settings that depend on a switch (photo path / mask, collage style and columns, stack parameters, scrollbar options, TOC depth, comment settings, analytics, memos, code theme, license details, logo options) only appear while their switch is on** (`showWhen`, supports combined conditions such as memos enabled + provider). A search box at the top filters rows by label / hint / detail / config key / group / section heading, hides empty groups and sections, updates the section index and shows a match count. Long hints keep their full text in the `title` tooltip. A floating section index on the right scrolls and highlights along (collapsible; becomes a compact pill under 1280px). Saving rewrites only changed fields and keeps comments and formatting; **a removed friend link is commented out** in place, still listed greyed with a Restore action (restored on save); the license section has a common-license preset selector that fills name / URL.
- **Post list** (`#/list`): search, category / draft filters, language badges, card and table views (remembered in localStorage), multiple sort orders (pinned + date by default, pinyin for Chinese), auto-sized table columns, and inline pin / publish / delete actions. Search / category / draft / sort are kept in sessionStorage, so returning from the editor or another page restores the filters.
- **Memos** (`#/memos`): list / create / edit / delete local memos (`src/content/memos/*.md`, one file per memo, same-day memos get a `-2` / `-3` suffix), with a date picker, a Markdown textarea, live preview and image upload into `src/content/memos/images/`. The page and the nav item only appear when `siteConfig.memos.enable` is on and `provider` is `local`; a `memos-api` source is fetched by the blog at runtime and is not editable here.
- **Bulk actions** (list page): off by default; once enabled you can select all filtered posts, change category, pin, publish / draft, delete (with confirmation) or export Markdown (ZIP, every language version); failures are listed and stay selected.
- **Media library** (`#/media`): browses images under `src/content/blog/**` and `public/**`, plus videos under `public/**` (default `public/videos/`, referenced as `/videos/xxx.mp4`), grouped by post folder or directory, with "blog order / id order" sorting. Upload is a drop-in dialog: pick a target post (files land in `<post folder>/images/`, referenced as `./images/xxx.png`) or a public directory, drag files in, and get copyable Markdown per item — with a 40–100 quality slider (default 82) that estimates compressed image sizes live; images whose long edge exceeds 2400px are compressed and deduped by sha256, while videos (mp4 / m4v / webm / mov / ogv, max 512MB) are stored as-is and only upload to public (adding a video auto-selects `public/videos`). Video cards use a muted first-frame thumb, open in a `<video controls>` lightbox, and offer copy HTML5 snippet / replace / move / rename / delete / reference lookup; unused-file scans include public videos. **Image bed**: the upload dialog's third target uploads images to a third-party / self-hosted host (S3-compatible R2 / MinIO / OSS, Lsky Pro, or a PicGo-style custom endpoint) and returns the external URL; settings live in `.momo/imagebed.json` (gitignored, `IMAGEBED_*` env vars win), never in `src/config.ts`.
- **Editor**: source on the left with a **line-number gutter** (logical source lines, soft-wrap aware, shared by the article editor and the Memos dialog via `src/line-numbers.ts`), **live preview** on the right (500ms debounce, incremental), the page fixed to 100vh with each pane scrolling on its own. A preview-mode switch toggles **正文** (body only) and **完整文章** (the blog post layout: title, date, words / minutes / category, cover image, draft notice, body, then the config-gated footer: license card, blogNavi, related posts and a static comment-area shell); the choice is remembered in localStorage and frontmatter edits update the header live. A separate **桌面 / 手机** viewport switch remembers its choice in localStorage and switches the iframe to a real 390px CSS viewport (scaled to fit narrow panes, without refetching the preview). A single-row icon toolbar (bold / italic / underline / link / image / media / video / quote / code / math / alert) with a "more" menu for Typst / GitHub / music / ruby / collapsible / rainbow; link / image / alert are split buttons: link open mode and callout type apply to the current target or insert directly at the caret when there is none (image layout only switches mode / rewrites selected images). The link dropdown can also search and insert a published post's site-relative URL (current editor language first, falling back to a language the post already has). Media-picker multi-selection adds an insert-style dropdown (auto / collage / stack) so multiple images can be inserted wrapped in `:::collage` or `:::stack`. The video split button keeps local public videos (`<video muted loop playsinline controls>`) and adds an online-video dialog: Bilibili / YouTube / Vimeo use official iframes, X / TikTok / Instagram use their official blockquote widgets with platform scripts, Xiaohongshu / Douyin and other links without an official player use AnyFetcher direct URLs, and direct URLs become native `<video>`; the dialog inserts a `::video{...}` Markdown directive, rendered by the shared blog / CMS pipeline into responsive `.video-embed` blocks (URL rules live in `src/utils/content/videoEmbed.ts`). Programmatic toolbar writes go through `execCommand('insertText')`, so Ctrl+Z / Ctrl+Shift+Z undo and redo each action.
- **Post info dialog**: frontmatter lives in a header dialog (title / date with optional HH:mm:ss / category / slugId / cover / description / private + password / draft / pinned), with a cover thumbnail that opens the media picker. The date picker's time fields are hour / minute / second dropdown selectors (not text inputs); leaving time unset keeps the date-only format. Category is a combo select; the password input stays disabled until 私密文章 is on (turning it off clears the field, and saving with it on but empty is refused). 「保存」 writes the current metadata and article body to disk once and closes the dialog on success; the server refreshes `updatedDate` on every save.
- **Drag to reorder images** in the preview: consecutive images folded into a collage group can be dragged into a new order, and the source `![]()` blocks are rewritten and re-rendered — one Ctrl+Z undoes the whole move. Stacked carousel groups keep their own navigation and are not draggable in the preview.
- **Autosave**: the editor writes to disk every 60 seconds when there are changes and no save is in flight; it shows as a header hint, with no toast and no re-render.
- **Safety & recovery**: route/leave guard (保存 / 丢弃 / 取消) for header navigation, browser back and language switching; `visibilitychange` / `pagehide` emergency drafts; save carries the baseline `version` and a 409 conflict dialog offers 保留本地 / 载入磁盘 / 取消 (plus a reload button and focus check); old files are snapshotted to `.momo/history/` with editor / memo history dialogs; post, media and memo deletes go to `.momo/trash/` and are restorable from `#/trash`; shared field validation (`shared/article-validation.ts`) checks required fields, slugId uniqueness, cover existence and local dates; config fields carry min/max/step constraints with inline errors and server validation.
- **Editor uploads & media**: paste / drop images in the editor and memos, cover upload with quality slider + size estimate, media-picker "upload to this post"; cover, memo, image-bed and media uploads share `server/ingest.mjs` (validate, compress, hash dedupe, unique name); renaming / moving media rewrites post references (relative, public, frontmatter, HTML, CSS) and deleting referenced media confirms / removes refs; Media library has a memos scope when memos are editable.
- Also: language tabs, open the post folder in the file manager, folder moves when a slugId changes, delete confirmation, and a light / dark / follow-system theme button (cycles 跟随系统 → 浅色 → 深色 on each click with no menu, remembered in localStorage; the editor preview follows it). CMS scrollbars use a thin rounded thumb that follows the light / dark theme; the live preview shares `src/scrollbar.css` (inlined by the preview server). **The CMS UI is bilingual (简体中文 / English)** through `src/i18n/` (`t('namespace.key', params)`, flat dictionaries in `messages/zh-cn` and `messages/en`); a header language button cycles locales, the first visit follows the browser language, the choice is stored in localStorage, and unsaved changes in the editor / config pages prompt before switching. Adding a language means adding a `messages/<locale>/` set and one `LOCALES` / `MESSAGES` entry; server API errors are localized from the `X-CMS-Locale` header by `server/error-i18n.mjs`.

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
│   ├── media.mjs / ingest.mjs / serve-file.mjs / imagebed.mjs / batch.mjs / upload.mjs / meta.mjs / stats.mjs / memos.mjs / video.mjs / error-i18n.mjs
│   ├── trash.mjs / trash-router.mjs / history-store.mjs / history-router.mjs / config-validation.mjs / error-i18n.mjs
│   └── fonts.mjs / blog-content.mjs / prose.css
└── src/                  # front end (plain TypeScript SPA, hash router, no framework)
    ├── main.ts / router.ts / api.ts / types.ts / styles.css / memo-status.ts / leave-guard.ts / text-write.ts / history-dialog.ts
    ├── i18n/ (index.ts + messages/zh-cn, messages/en per page namespace)
    ├── select.ts (dropdowns) / ui.ts (toasts) / media-shared.ts / image-order.ts
    ├── theme.ts (light / dark + header switch) / popover.ts (anchored menus) / switch.ts (toggles)
    └── pages/ Overview · List · Media · Memos · Trash · Editor · Config · config-toc · header · new-article · video-dialog
```

- **Preview pipeline** reuses `../src/plugins/*.ts` with the blog's plugin order (skipping the build-only reading-time and LQIP plugins) plus KaTeX. `server/` is externalized in `vite.config.ts` and **loaded natively by Node**, which needs type stripping (Node >= 24), explicit `.ts` import extensions and no `enum`.
- **Preview styles come from the blog**: `server/preview.mjs` inlines `src/styles/variables.css`, `markdown.css`, `components.css` and `mermaid-viewer.css` verbatim (cached by content fingerprint, so blog CSS edits need no restart), plus the shared `src/scrollbar.css`; the parent page injects `<html data-theme>` into `srcdoc` and sends `cms-theme` messages so the preview follows the CMS theme (falling back to `prefers-color-scheme` only when no theme is pre-set). `prose.css` holds only the preview document's own layout, drag styles and the equivalent responsive rules for footer components that rely on Tailwind utilities on the site — never copies of prose rules. Fonts come from the root `node_modules` via `server/fonts.mjs`.
- **Code blocks** use `rehype-expressive-code` with the shared root `ec.config.mjs`; the toggle and theme come from `siteConfig.expressiveCode` (parsed by `readConfig()` from `config-file.mjs`, cached by mtime), degrading to plain text when disabled.
- Editing `server/` requires restarting `pnpm cms` (server modules are not hot-reloaded).

## API

| Method | Path | Notes |
| --- | --- | --- |
| GET / POST | `/api/articles` | List with `?q=&category=&draft=` / create `{ path, lang?, title?, category? }` |
| GET / PUT / DELETE | `/api/articles/:path`, `/:path/:lang` | Read every language with `version` / save `{ data, body, baseVersion? }` (409 conflict returns disk content; 422 field errors) / delete moves to trash; the folder only moves when the slugId matches the path and was edited |
| POST | `/api/preview` | `{ data, body, base, lang, scope?, mode?: 'body' | 'full', uiLang? }` → `{ doc, html, style, imageGroups }`: `doc` for first render / rebuild, `html` for incremental patches into `[data-cms-preview-root]`, `style` as the shell fingerprint (includes `mode`), `imageGroups` for drag-to-reorder rewrites; `scope: 'memos'` resolves memo images through `/memo-content/`; full mode mirrors the blog post header in the article's language and appends footer components gated by the live `src/config.ts` and the current post list |
| POST | `/api/upload`, `/api/reveal` | Cover upload (multipart) / open the post folder in the system file manager |
| POST | `/api/video/resolve` | Resolve an online video URL → `{ kind: 'embed' \| 'file', provider, embedUrl? / videoUrl?, ... }`; platforms with an official player embed first; Xiaohongshu / Douyin and other links without one use AnyFetcher |
| GET | `/api/meta`, `/api/stats` | Category stats / overview stats (words, languages, recent posts) |
| GET / PUT | `/api/config` | Read `{ path, source, values, commentedFriendLinks }` / save `{ values, removedFriendLinks?, restoredFriendLinks? }`, rewriting changed fields only; removed links are commented out and restorable (indexes into the read-time lists) |
| GET | `/api/media?scope=blog\|public\|memos&q=&order=`, `/api/media/file` | Grouped media list (public includes videos, memos covers `src/content/memos/images/`) / serve media with HTTP Range support |
| POST | `/api/media/upload`, `/estimate`, `/replace`, `/move` | Upload via shared ingest (images compress + dedupe; videos go to public as-is) / estimate image size / replace in place / move between blog, public and memos (rewrites post refs) |
| DELETE / PATCH | `/api/media?scope=&path=&removeRefs=1` | Delete to trash (409 with refs unless `removeRefs=1`) / rename (rewrites post refs) |
| GET / POST / DELETE | `/api/trash`, `/api/trash/restore` | Recycle bin list / restore / permanently delete |
| GET | `/api/history`, `/api/history/item` | List / read saved snapshots for a post language or memo |
| GET | `/api/media/refs`, `/api/media/unused` | Which Markdown references an image or video / files nothing references |
| GET / PUT | `/api/media/host` | Image-bed settings (secrets only as `hasSecret` / `hasToken`) / save them to `.momo/imagebed.json` |
| POST | `/api/media/host/upload` | Compress with the shared quality slider, then upload to the image bed → `{ provider, url }` |
| POST | `/api/batch/update` | Bulk frontmatter `{ paths, action, value? }` (category / pin / unpin / draft / publish) |
| GET | `/api/batch/export?paths=` | Export the selected posts as `momo-export-YYYYMMDD-HHmm.zip` |
| GET | `/api/memos/status`, `/api/memos` | Memo gate `{ enabled, provider, editable }` / local memo list (body included; empty when not editable) |
| POST / PUT | `/api/memos` | Create `{ date, content }` / save `{ file, date, content }`; a date change renames date-based files |
| POST | `/api/memos/delete`, `/api/memos/upload` | Delete `{ file }` / memo image upload (`src/content/memos/images/`). **File names stay out of the URL** — Vite's dev server intercepts `.md` paths |

## Config write-back (`server/config-file.mjs`)

`src/config.ts` is maintained by the user (`pnpm momo update` asks them to merge it by hand), so the CMS **never rewrites the whole file**:

1. A small zero-dependency scanner parses the object literals in the source.
2. Saving diffs the submitted values against the current ones field by field and array element by element, replacing or inserting only the fragments that really changed — comments, quote style, indentation and key order survive.
3. Arrays are only appended to or have elements removed, never rewritten wholesale; **removing a friend link is the exception** — every line of that entry is prefixed with `// ` (`commentOutArrayItems()`, fed with the original array indexes by the client) and the remaining values go through the normal diff; restoring uncomments the exact lines (`restoredFriendLinks`).
4. The result is re-parsed for validation before writing; any mismatch aborts the whole write instead of corrupting the file.
5. Adding or removing config fields only needs a matching change in `buildSections()` in `cms/src/pages/ConfigPage.ts`; the server stays untouched.

## Editor & preview

- **Incremental updates** (`server/preview-sync.js` + `paintPreview()` in `EditorPage.ts`): while the `style` fingerprint is unchanged, the parent only sends `postMessage({ type: 'cms-render', html })` and the iframe reconciles the new markup under `[data-cms-preview-root]` (the full-mode header updates too, without reloading unchanged images / prose blocks); `srcdoc` is rewritten only when the shell changes (first load, blog CSS / fonts / KaTeX content, mode switch, previous render was an error page). Patched `<script>`s never execute, so inline script entry points hang off `window` (e.g. `__cmsPreviewDragScan`) and are called by the patch, while newly added inline / external scripts are manually re-executed by `preview-sync.js` (deduped) and social widgets are re-scanned; components with random ids are kept whole by `stableKey()` (`data-repo` / `data-song-id`) and only swapped when that key changes.
- **Drag to reorder**: `preview-images.mjs` tags images with `data-cms-gid` / `data-cms-idx` and returns their source ranges; `preview-drag.js` only paints an insertion marker while dragging (no other image moves), and on drop the parent rewrites the group's tokens with `reorderImageTokens()` (keeping blank lines between images) and writes them back with `execCommand('insertText')` so the browser undo stack works. Preconditions: LF-only body, `state.body === state.previewBody`, at least three consecutive images folded into a collage group.
- **Scroll sync**: a cross-origin iframe only allows `postMessage`; sends are rAF-throttled, echoes are detected via each side's last user scroll timestamp, and the preview's position is never written back into the textarea.
- **Autosave**: the timer is created with the view and cleared in `__cleanup`; `doSave` freezes its payload before the request and snapshots against it, keeps `state.detail.files[lang]` in sync on success, and autosave never calls `navigate` (which would rebuild the editor and lose the caret and undo stack).
- The ids `#md-editor` / `#btn-save` / `#btn-delete` / `#dirty-badge` / `#f-*` are used by `smoke.mjs` — do not rename them; icon hints go through `data-tip` + `setupTooltip()` (the same text is written to `aria-label`), popovers through `createPopover()`, every dropdown uses `createSelect()` / `createComboSelect()` from `select.ts` and every date field `createDatePicker()` from `date-picker.ts`, never a native `<select>` / `<input type="date">`.

## Tests

`smoke.mjs` is a jsdom end-to-end smoke suite: it really clicks "new post" → fills title / path / custom category → edits → previews (body / full-article switch + desktop / phone viewport) → saves → deletes, and also covers the language switch, config page search + themeReveal row, the bulk-mode toggle, media library rendering and upload dialog, the editor's media picker and post info dialog (private toggle / password, category combo), the memos page (create → preview → edit → delete), and the preview image-group metadata plus the pure reorder rewrite functions. It pins `cms-locale` to `zh-cn` because the assertions use Chinese copy. `pnpm --filter cms test` runs the no-network unit tests (`test/*.test.mjs`: shared validation / timezone, config field path mapping, config constraints, preview footer data/rules). Start the server first:

```bash
pnpm cms --no-blog        # terminal 1: start the server
pnpm --filter cms smoke   # terminal 2: run the suite
# non-default port: CMS_SMOKE_URL=http://localhost:5189/ pnpm --filter cms smoke
```

jsdom never really loads `srcdoc`, so "did the preview update" assertions accept either a rebuilt `srcdoc` or a `cms-render` message. Autosave needs a full 60 seconds and is left out of the suite (lower `AUTOSAVE_INTERVAL` temporarily when verifying it). The memos section only runs the full flow when `siteConfig.memos.enable` is on with `provider: local`; under the default config it asserts the "not editable" notice instead, so the suite passes either way.
