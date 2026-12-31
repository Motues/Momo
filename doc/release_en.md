# Update Guide

This project is currently under active maintenance. To update, follow these steps:

First, verify the version number in `package.json` or review the changelog here or at [Release](https://github.com/Motues/Momo/releases).

The project version number is only incremented when the configuration file structure undergoes structural changes. Project configuration files refer to those related to website layout and content, including `astro.config.mjs`, `src/config.ts`, `src/content.config.ts`, and files within the `src/i18n/` folder.

Blog text, images, and other content are stored in the `src/content/`, `src/assets`, and `public` folders.

## Version Number Unchanged

You can directly clone this project, then overwrite the new project with your original configuration files. Run `pnpm install` to install dependencies, followed by `pnpm build` for local compilation. Finally, execute `pnpm preview` to preview the compiled project.

When updating inside this repository, run `pnpm momo update`: it reads the latest [release](https://github.com/Motues/Momo/releases), compares it with the version in `package.json`, downloads that version's source, **keeps your own posts and images** (`src/content`, `src/assets`, `public`) and `src/config.ts`, overwrites the rest of the code, **deletes files the new version no longer ships** and installs dependencies, then lists the **configuration files that need to be merged by hand**. The **latest release** is what it compares against by default; to use code that has not been released yet, add `--commit <branch/tag/SHA>` (for example `pnpm momo update --commit main`) to sync a specific commit instead: it reads the remote file tree first and compares it with your local files one by one, so `--check` / `--dry-run` list the differences without downloading any archive, and the real download fetches that immutable SHA and checks the extracted files against the same hash list. Deletion only covers files that existed in the previous template but were removed upstream (tracked in `.momo/manifest.json`; the first update reads the file list of your current version tag instead), so files you added yourself are never touched, and deleted files are backed up next to the overwritten ones under `.backup/update-<timestamp>/overwritten/`. Run `pnpm momo update --dry-run` first to preview the changes, add `--no-delete` to only overwrite, and `pnpm momo restore <backup name>` rolls the configuration back. If GitHub is slow or blocked, no extra setup is needed: `momo update` **picks the fastest download source by itself** — it probes GitHub and a list of public mirrors (gh-proxy and friends) in parallel, downloads through the quickest one and switches to the next whenever a source times out or returns a broken archive, remembering the last working one in `.momo/mirror.json` for an hour. Pin your own with `--mirror <prefix>` or the `MOMO_MIRROR` environment variable, or force a direct connection with `--mirror direct`.

## Version Number Changed

Whenever the version number changes, the modification log will be updated here. Refer to the specific log entries to modify the corresponding configuration files.

Below are general modification suggestions.

* **`astro.config.mjs` Modifications**: Typically just overwrite the file. Its `site` and `i18n` fields are read from `siteConfig.rootSiteUrl`, `i18nConfig.defaultLanguage` and `i18nConfig.supportedLanguages` in `src/config.ts`.
* **`config.ts` Modifications**: Update `config.ts` by adding or modifying configuration items as required.
* **`content.config.ts` Modifications**: Typically involves adding new frontmatter configurations to articles. Add the required new configuration items to articles as specified.
* **`src/i18n/` Modifications**: Generally involves adding new internationalization translations; simply overwrite the files. Note that the Cover text of each page (`cover.title` / `cover.subTitle`) has moved into `i18nConfig.translations` in `src/config.ts` — edit it there.

## Version Information

> Version numbers follow the `YY.MM.DD` format

### 26.12.31

#### Added

- Added a related posts list at the bottom of articles, recommending three same-language posts by matching category and title / description words; enable it with `siteConfig.relatedPosts.enable` (off by default).
- Added a reading settings panel in the floating menu to adjust body font size, line height, text width, letter spacing, paragraph spacing, font family, first-line indent, justification and code-block wrapping; enable it with `siteConfig.readingPrefs.enable` (off by default).
- Added explicit `:::collage` / `:::stack` image containers to Markdown; three or more consecutive images now fold automatically into a grid collage or a stacked carousel according to `siteConfig.theme.imageCollage.style`, and the CMS preview renders them too.
- Music cards now support NetEase Cloud Music, QQ Music, Kugou, Kuwo and Qianqian Music, with a new floating player, playlist and previous / next track controls.
- Added the `::video{url="..." title="..." ratio="16 / 9"}` Markdown directive for embedding videos from Bilibili, YouTube, Vimeo, TikTok, Instagram, X and direct video URLs, keeping a clickable external link when a link cannot be recognised; the CMS online-video dialog resolves a link and inserts the directive directly.
- Added Atom and JSON feeds (`/atom.xml`, `/feed.json` and their language versions).
- Made site analytics configurable via `siteConfig.analytics`: the whole script block can be replaced and pageview reporting after in-site navigation can be toggled (Umami only), and turning it off outputs no script or preconnect links.
- Added image-bed uploads to the CMS media library, sending images to S3-compatible storage (R2 / MinIO / OSS), Lsky Pro or a PicGo-style custom endpoint and returning external URLs; settings are stored locally and can be overridden by environment variables.
- Added video support to the CMS media library and editor: upload, replace, move, rename, reference lookup and unused-video scanning, insertion of HTML5 video from the media library, and seekable playback.
- Added edit history and a trash bin to the CMS so deleted posts, media and memos can be restored, along with a leave guard, emergency drafts and save-conflict handling in the editor.
- Post dates now support second precision (`YYYY-MM-DD HH:mm:ss`), and a new auto-maintained `updatedDate` feeds the article page, SEO, sitemap and RSS.
- The license card now shows the last updated time; the CMS offers common license presets, and the card icon is recognised automatically from the license name or URL.
- Synced the comment component with recent Momo-Backend updates: Turnstile / hCaptcha / Cap verification, pinned and featured comments, author-like badges, comment hash anchors and automatic expansion of deep replies.
- Added `pnpm momo check` to validate post frontmatter, unique slugIds, translation coverage, images / links, unused images and release-note consistency; `pnpm momo audit --max-increase` adds a size-budget gate against a baseline.
- Terminal scripts and the CMS UI now support Chinese and English: switch the terminal with `pnpm momo lang` or `MOMO_LANG`, and the CMS with the header language button.
- Added a category filter popover to the mobile archive page.
- Post pages now remember reading progress: enable `siteConfig.readingMemory.enable` to record progress and show a bottom continue-reading toast on return (it hides after scrolling a short distance and offers Jump / Don't show again) without affecting back / forward scroll restoration; off by default.
- Markdown now supports translucent theme-colour gradient highlight syntax `^^text^^` with nesting, CMS preview support and a highlight button after underline in the CMS toolbar.
- The CMS overview now has a 52-week writing heatmap (combining daily words and post counts) and a two-column recent-posts layout on wide screens.
- The CMS config page now shows a line diff before saving and supports viewing / restoring config history snapshots, backing up the current config first.

#### Improved

- Special prose styles are split by feature and loaded only when the page actually uses the syntax, cutting unused CSS.
- Site search prefetches the current language's index while idle, and site search now works in the development environment.
- The archive year-collapse animation scales with list height; the page-transition loader became a theme-coloured ring with fade and reduced-motion support.
- Press feedback on buttons and links now only changes colour or outline without scaling or shifting, and the hover animations of the navigation and language menu are smoother.
- The private-post lock panel and the `:::encrypt` block share one centred lock card with an icon, title, description and password form.
- Article footer navigation now balances better when the previous or next post is missing.
- Accessibility: floating menus, search and the lightbox gained keyboard focus management and focus return on close, while the archive, cards and times gained screen-reader semantics.
- The CMS config page gained keyword search that syncs with the section index, per-field min / max / step constraints with inline validation, and a media-library picker for image-path fields.
- The CMS editor preview supports body / full-article and desktop / phone viewports, the editing area has line numbers, the link menu searches published posts, dropdowns apply immediately with undo / redo, and date-time fields use dropdowns.
- The CMS editor status bar adjusts the editing font size with step buttons, direct input or reset; the choice is remembered and line numbers re-align with it.
- The CMS list page remembers its filters and sorting within the session, the theme button cycles follow-system → light → dark, and the post info dialog can save directly from its footer.
- CMS media library and editor interactions were polished: toolbar controls share one height, and incremental preview updates execute new scripts and refresh social embeds.
- Comment reply boxes focus on open and close with Esc, and the comment area gained missing accessibility attributes.
- The CMS video upload limit is reduced from 512MB to 100MB, with clear hints in the media library and upload flow that videos are stored as-is and should be transcoded / compressed first.

#### Fixed

- Fixed inline code runs pushing mobile pages wider than the viewport.
- Fixed clicking the code-block copy button shifting page elements.
- Fixed the CMS header being too narrow and the media detail dialog disappearing.
- Fixed inconsistent `--dist` path handling across build steps.
- Fixed `pnpm momo update` deleting `cms/AGENTS.md`.
- Fixed archive extraction accepting absolute paths as a security issue.
- Fixed `localStorage` being accessed during the build.
- Fixed the design-spec footer icon being clipped and leaving extra space.
- Fixed `pnpm momo new` using UTC instead of local time for the new post date.
- Upgraded domutils and serialize-javascript via overrides to fix high-severity dependency vulnerabilities.

#### Other changes

- The default site icon is now an SVG (`public/favicon/favicon.svg`), with `siteConfig.favicon` updated accordingly.
- The site and CMS preview now share one Markdown pipeline definition so both produce the same syntax output.
- Build output comments are now stripped automatically, and search-index and LQIP generation gained disk caching.
- Added `pnpm test` and `pnpm check` scripts with repository and CMS unit tests, type checking and syntax checks, plus a new `@astrojs/check` dev dependency.
- Removed the unused `ProfileConfig.links` field.
- Updated the README, config docs, design docs and Markdown example posts accordingly.
- This update touches `src/config.ts` (new `relatedPosts`, `readingPrefs`, `readingMemory` and `analytics`, extended `imageCollage.style` / `stack`, new default favicon), `astro.config.mjs`, `src/content.config.ts` (new `updatedDate`, `pubDate` with seconds) and `src/i18n/` — merge them as prompted after overwriting and run `pnpm install`.

### 26.12.10

#### Added

- Added a custom logo: enable `siteConfig.logo.enable` to replace the site title in the top-left with an image, following light/dark themes and the mobile drawer, with a fallback to the title when the image is missing.
- Added a circular light/dark reveal: with `siteConfig.theme.themeReveal` on, switching the theme expands from the toggle button as a circle; browsers without View Transitions or with reduced motion switch instantly.
- Comments sync with the latest Momo-Backend: sorting by the backend's options with the visitor's choice remembered, and likes appear with optimistic updates when the backend enables them.
- The CMS header and editor gained a theme button to choose follow-system / light / dark and remember it, with the live preview following the choice.

#### Improved

- The header nav, theme toast, lightbox toolbar, code-block copy button and Mermaid toolbar share frosted-glass backgrounds, and pressing interactive elements only changes colour with one shared duration.
- The code-block copy button stays visible on hover, keyboard focus and touch devices; single-line blocks without a title are vertically centred, and a successful copy overlays a green check mark.
- Mermaid diagram cards gained a "code / diagram" switch, zoom tools collapse in code view, and wide diagrams keep their design width and scroll horizontally on narrow screens.
- The comment and reply forms share one set of validation rules with inline messages and focus on the first invalid field.
- The CMS config page is reordered to one setting per row, grouped by topic with full hints on hover, and image-path fields can pick from the media library.
- CMS toggles became one full-row clickable switch shared by the config page and post info dialog.
- The GitHub card shows language and license as a dot-separated line, and long links and author names in the license card can wrap on narrow screens.

#### Fixed

- Fixed the comment parent jump highlighting too much: only the author / time row is highlighted now, fading out over 2s.

#### Other changes

- Moved the root `build.mjs` to `script/build.mjs` and the post-build step scripts to `script/build/`; `pnpm build` is unchanged, but scripts calling `node build.mjs` directly need the new path.
- This release changes `src/config.ts` (new `siteConfig.logo` and `siteConfig.theme.themeReveal`) and `src/i18n/` — merge them as prompted; no dependency changes, so no reinstall is needed.
- Updated the design spec, README, about page and example posts accordingly.

### 26.12.6

#### Added

- Added Memos pages at `/memos/` and `/en/memos/`, generated once `siteConfig.memos.enable` is on, with local Markdown or self-hosted Memos data sources; cards show the date, word count and reading time, and memos stay out of site search for now.
- `mermaid` code blocks in the body render as diagrams in the browser and repaint with the light/dark theme, with zoom, pan and a floating viewer; the source stays readable when rendering fails.
- Site search supports pinyin and initials: typing `zhang`, `zg` or a full pinyin phrase finds the post, and empty results recommend posts by TF-IDF similarity, falling back to the newest posts.
- The CMS gained a Memos page to create, edit and delete memos, upload images and preview live; the publish date uses a built-in calendar supporting several date formats and rejecting invalid dates.

#### Improved

- TOC highlighting now eases toward the one-third mark, a new target only replaces the endpoint mid-animation, and scrolling the TOC yourself stops the follow immediately.
- Lighter first paint: the quote font, lightbox and `:::encrypt` script load only on pages that need them, search-dialog logic loads on interaction or deep links, and the floating TOC locator and archive filtering do less work.
- The lightbox top bar is now theme-coloured rounded cards, and the code-block copy button uses the token radius.

#### Fixed

- Fixed the misplaced comma when appending a config member after the last existing one.
- Fixed the lightbox and entrance animations only handling one of several body containers on a page.
- Fixed a media dialog closing by accident when selecting text and releasing over the mask.
- Fixed RSS bodies applying the site stylesheet, so feed readers no longer load the site CSS.
- Fixed the external-link dialog script being downloaded when the notice is off.
- Fixed the expand arrow disappearing after a collapsed archive year.

#### Other changes

- This release changes `astro.config.mjs`, `src/config.ts` (new `siteConfig.memos` and per-language Cover copy), `src/content.config.ts` (new `memos` collection) and `src/i18n/` — merge them as prompted; `mermaid` and `pinyin-pro` are new dependencies, so run `pnpm install`.

### 26.12.3

#### Added

- Added private posts: writing `password` in frontmatter encrypts the whole body; while locked, cards, archives, previous/next links and the 404 page show "Password required", and search, RSS, sitemap and structured data exclude the post.
- Added partial body encryption with `:::encrypt{password="..."}` to lock a single section, expanding in place and restoring headings inside the block after unlock.

#### Improved

- Opening `/rss.xml` directly no longer shows bare XML; it shows channel information and post cards following the system light/dark mode.
- The CMS editor has a three-part top bar, post information in a modal, a cover thumbnail that opens the media library, incremental preview patching and body styles matching the live site.
- CMS usability: `pnpm cms` starts the blog dev server and shuts it down on exit, normal logs go only to `.momo/*.log`, deleted friend links are commented out and can be restored by uncommenting, the config TOC no longer narrows when collapsed, and the category dropdown is searchable and can create categories.
- The footer attribution link now expands its underline on hover, and highlighted titles in search results no longer have a rounded background.

#### Fixed

- Fixed overlapping layers between the image picker, dropdowns and tooltips in the CMS.

#### Other changes

- The archive page and TOC interactions now use native scripts instead of Svelte hydration, with no change to filtering, year collapse, TOC highlight or auto-scroll behaviour.
- The environment requirement is raised to Node >= 24 and dependencies are upgraded; terminal output of `pnpm momo` and build scripts uses aligned tables and step numbers (plain text under non-TTY and `NO_COLOR`), and the Release page no longer includes an extra source zip.
- This release changes `astro.config.mjs` (new body-encryption plugin), `src/content.config.ts` (new `password`; only whitespace counts as unset) and `src/i18n/` — merge them as prompted; Node >= 24 is required, and run `pnpm install` to update dependencies.

### 26.11.29

#### Added

- Added external-link notice: clicking a link to another site asks for confirmation with "Continue" or "Stay here"; subdomains of the same root domain are not treated as external. It is on by default and can be turned off with `siteConfig.externalLink.enable`.
- Archive years can now collapse: each year heading is a button that collapses / expands its posts.
- Images can be dragged to reorder inside the CMS live preview, with an insertion marker and `Ctrl+Z` undo.

#### Improved

- The CMS media library can group by blog order or ID order, and the picker can insert several images at once; `pnpm cms` opens the admin panel in the default browser.

#### Fixed

- Fixed the CMS header navigation shifting horizontally when switching pages.

#### Other changes

- This release changes `src/config.ts` (new `siteConfig.externalLink`) and `src/i18n/` (external-link notice strings) — merge them as prompted.

### 26.11.25

#### Added

- The CMS media library turns pasted external URLs into Markdown directly, and image details offer replace, move, rename and delete plus a list of referencing posts.
- The CMS new-post dialog collects title, path, language and category at once, and the category field accepts existing or new values.

#### Improved

- CMS uploads now use an image-host style dialog with drag & drop or multi-select, an adjustable compression quality and a live size estimate; upload targets follow the post list's default order and the dropdown searches titles or folders.
- The search dialog dropped category filters and search history while keeping per-article grouping, matched-paragraph jumps and recent-post suggestions when nothing matches.

#### Fixed

- Fixed image reference counts matching only by name instead of full path, so same-named images in different folders no longer counted each other.
- Fixed the comment emoji button not aligning with the left edge of the input.
- Fixed friend-link avatars not falling back to the built-in default when loading fails, including when navigating to the friends page from inside the site.

### 26.11.23

#### Added

- Rebuilt site search: the index is generated per language at build time without Pagefind, supports Chinese word matching, mixed-language and long queries, groups results by article with jumps to the matched paragraph, offers category filters, search history and empty-result suggestions, and opens with `/` or `?q=`.
- Article pages gained a 2px reading progress bar, switchable via `siteConfig.theme.readingProgress`.
- RSS now outputs full-text entries per language (`/rss.xml` and `/en/rss.xml`) with internal links and images made absolute.
- The site description can be set per language (`siteConfig.description`).
- The CMS gained a media library (browse post and `public` images, auto-compress uploads with content dedupe, copy Markdown, rename and delete) and post-list batch actions (category, pin, draft, delete, export as ZIP).

#### Improved

- Card and article covers load responsive images sized to the screen, first-screen covers are preloaded and unreferenced images are no longer emitted; the KaTeX stylesheet loads only on pages with math.
- Structured data now covers breadcrumbs, the about page and site search; internal links consistently carry a trailing slash so production no longer adds a redirect.
- Accessibility: screen-reader labels for the header buttons, lightbox, mobile drawer and pagination follow the page language, focus is trapped in the drawer and lightbox and restored on close, and the 404 page offers recent posts and a random post.
- Lists and image grids reveal row by row with a slight stagger, and the trigger line sits lower so short viewports no longer cut text off early.

#### Fixed

- Fixed collapsible code blocks being unable to collapse again after expanding.
- Fixed border and shadow transitions on card hover.
- Fixed smooth scrolling for footnotes and in-page anchors.

#### Other changes

- This release touches `src/config.ts` (new `description` and `theme.readingProgress`) and `src/i18n/` — merge them as prompted; Pagefind has been removed from the dependencies, so just run `pnpm install`.

### 26.11.21

#### Added

- Added a design reference page (`/design`, English `/en/design`) gathering the site's colors, type sizes, spacing, radii, motion and component usage, with values read straight from the stylesheets and an entry from the footer icon.

#### Improved

- Colors, type, spacing, radii, shadows and motion timings now come from one set of design tokens, with contrast recalibrated in light and dark mode and the CMS preview palette following the site.
- Card and prose entrance animations use a built-in implementation instead of AOS, keep working after in-site navigation, and show content immediately when animations are off or JavaScript is disabled.
- The link blue and its dark-mode counterpart were re-picked, the four callout colors unified, and the mobile breakpoint consistently set to 776px.

#### Other changes

- Leaner site config: removed `faviconSvg`, `appleTouchIcon`, `manifest`, `defaultOgImage` and `twitterSite`; the site keeps using `favicon`, and pages without a cover no longer emit a default share image.
- This release modifies `src/config.ts` (delete those options if you set them) and the dependencies (AOS removed) — keep your own version of everything else and run `pnpm install` after overwriting.

### 26.11.19

#### Improved

- Emoji packs now use cache first with background revalidation: the panel shows cached emoji immediately, checks the source quietly when idle after 6 hours and updates only when content changed; a refresh button in the panel header pulls the latest on demand.
- The CMS editor and live preview no longer fight over scrolling and the preview keeps its position when rebuilt; the toolbar gained "Quote" and "Custom quote", and inserting a link / image / ruby text leaves the cursor at the parameter.

#### Fixed

- Fixed HTML entities such as `&quot;` in text emoticons displaying literally, emoji panel text turning black in dark mode, and a failing emoji source turning the whole panel into an error.
- Fixed human verification failing on browsers without `screen.isExtended` (Firefox, Safari and others), and unified the success / failure hint color with the theme.
- Fixed broken comment avatars when a custom avatar source is unreachable or Gravatar is blocked, falling back to the built-in default avatar.

#### Other changes

- This release modifies `src/i18n/` (new `comments.emojiRefresh` string) — merge it as prompted.

### 26.10.24

#### Added

- Comments can pull from several emoji sources: the backend may list multiple pack URLs, which are fetched in parallel and merged into one panel, and a failing source leaves the rest usable with a retry hint.

#### Improved

- Comment messages are shown in the current language inside the comment area with separate wording for network errors, loading uses a spinner, and dormant comment links are no longer clickable but explain why in a popover.
- Lighter, faster pages: the archive list no longer embeds whole post bodies (431 KB → 78 KB), card and post covers load responsive images sized to the screen (first cover 396 KB → 61 KB), the TOC initializes when idle and scroll work is batched into one frame.
- One motion rhythm across the site: the nav indicator, card entrances, button presses, drawer and search modal, and lightbox share the same durations and spring curves, with a subtle rebound on presses and faster transitions.

#### Fixed

- Fixed emoji panel layout misalignment.
- Fixed the mobile image lightbox: pinching no longer overshoots from small finger jitter, lifting fingers after a pinch no longer flips photos, and sensitivity is calmer.

#### Other changes

- This release modifies `src/i18n/` (new comment strings `comments.networkError` / `comments.emojiPartial` / `comments.linkDormantTip`) — merge them as prompted.

### 26.10.16

#### Added

- Added an emoji panel to the comment area: the comment box and every reply box have an emoji button in the lower-left corner supporting image emoji and text emoticons, inserted at the cursor and stored as `:name:` shortcodes that render as small inline images.
- `momo update` can sync a specific commit with `--commit <branch/tag/SHA>` (for example `pnpm momo update --commit main`), and `--check` / `--dry-run` list differences without downloading an archive.

#### Improved

- Emoji packs go online only when the panel opens: the URL comes from the comment backend (no button when unset), the browser fetches it directly and caches for 7 days, visitors who only read comments make no extra third-party requests, and emoji in comments render from the local cache.
- Domains that fail verification now get a clear reason ("this domain is not authorised, please comment from the original site page") instead of a generic verification failure.

#### Other changes

- This release modifies `src/i18n/` (comment emoji and domain-verification strings) — merge them as prompted; the emoji panel requires comment backend support ([Momo-Backend](https://github.com/Motues/Momo-Backend)).

### 26.10.10

#### Improved

- Silent comment verification now uses HashWX (WebAssembly) proof of work solved in parallel plus a random-program "environment challenge", finishing faster and making spoofing harder while visitors still need no puzzles or codes (the comment backend must be upgraded too).
- Verification failure messages now separate "your browser is too old to complete verification" from "the verification service is outdated, please ask the site owner to upgrade".
- The CMS config page gained a floating table of contents on the right that scrolls smoothly to sections and highlights the current one; it can collapse at any time and starts collapsed in narrow windows, and "Theme and effects" is grouped by topic.
- Every CMS dropdown is now a custom component matching the site's look, no longer clipped by toolbars or dialogs, flipping upwards near the bottom of the screen and working with keyboard and touch.
- The CMS editor autosaves: every 60 seconds it saves a changed post and shows "autosaved HH:MM" in the top bar without dialogs or editor rebuilds, so the cursor and undo history stay put.

#### Fixed

- Fixed the image lightbox blinking away when its thumbnail had scrolled out of view, now flying back in that direction; focusing the close button no longer nudges the page.
- Fixed the search modal not locking page scrolling, so the wheel no longer leaks through to the page behind.

#### Other changes

- This release modifies `src/i18n/` (new comment strings `comments.verifyUnsupported` / `comments.verifyBackendOutdated`) — merge them as prompted; the bundled HashWX component is LGPL-3.0, see `THIRD_PARTY_NOTICES.md` for its origin and licence.

### 26.10.8

#### Added

- Comments support silent verification: once the backend enables it, visitors pass the human check quietly in the background and submit as usual, with no puzzles or codes; nothing needs configuring on the front end and behaviour is unchanged when the backend has it off.
- `pnpm momo update` picks the fastest download source automatically: it probes direct GitHub and public mirrors in parallel and uses the fastest, switching on timeouts or broken archives; pin one with `--mirror <prefix>` or `MOMO_MIRROR`, force direct with `--mirror direct`, and downloads show single-line progress.

#### Improved

- Reworked blue: the light-mode link colour is a bright theme blue, "blue as background" and "blue as link text" are now separate colours, dark-mode white-on-blue contrast rises from 2.48:1 to 7.22:1, and footnote jump highlights use a light blue wash.
- The desktop navigation pill's glass background drops from 65% to 15% solidity.
- The home page scroll arrow drops its circle outline and background for a larger breathing arrow that enlarges with a soft white glow on hover.

#### Fixed

- Fixed comment security: author website links now allow only `http` / `https` / `mailto`, so `javascript:` links in older data are no longer clickable; previews and content are sanitized with DOMPurify.
- Fixed comments throwing and interrupting when the browser blocks site storage (incognito / private mode), keeping drafts and input working.
- Fixed the comment list being replaced by "Loading comments..." after submitting, now refreshing silently.
- Fixed the image lightbox flying back to the originally clicked thumbnail instead of the one currently viewed; fixed the code-block copy button staying enlarged on phones and touch devices; fixed the floating menu's frosted glass waiting for its pop-out animation before appearing.

#### Other changes

- This release modifies `src/i18n/` (new comment strings `comments.verifying` / `verifySuccess` / `verifyFailed` / `verifyRetry` / `adminKey` / `adminKeyPlaceholder`) and both READMEs — merge them as prompted.

### 26.10.1

#### Added

- Added a photo cover: the first home page uses a full-screen photo background with an adjustable dark mask and the title scrolling back into place on scroll; later pages plus the archive, about, friends and post pages get a faint version of the photo, with its blurred placeholder generated at build time.
- In-site navigation now uses swup for client-side routing with the same fade, hover preloading and back / forward scroll restoration; the header, footer and search modal are no longer rebuilt on navigation.
- The page scrollbar now uses OverlayScrollbars, floating above the content with auto-hide, draggable handle and track clicks, following the theme; the search result list uses it too.

#### Improved

- The desktop navigation pill shows only text and the active-page highlight at the top, growing an outline and frosted glass when docked, and transitions smoothly with scroll progress over the photo cover.
- The mobile drawer highlights the current page and filters by category; clicking the selected category again clears the filter.
- Content link styling improved: thinner underlines sitting slightly higher turn theme blue with the text on hover, and new-tab link arrows are smaller and follow the link colour.

#### Fixed

- Fixed a batch of issues that only showed up with client-side navigation: broken browser back, the header font flashing after navigation, out-of-sync TOC and header highlighting, console warnings and more.

#### Other changes

- Added `siteConfig.theme.photoCover` and `siteConfig.theme.overlayScrollbars`, editable in `src/config.ts` or the CMS, plus the `button.scrollDown` string.
- `pnpm momo update` now removes files the new version no longer ships (add `--no-delete` to only overwrite), `pnpm momo clean` also clears `node_modules/.astro`, and `pnpm momo doctor` flags a leftover `<ClientRouter />`.
- This release modifies `astro.config.mjs` (swup client routing), `src/config.ts` (two new theme switches) and `src/i18n/` (`button.scrollDown`) — merge them as prompted.

### 26.9.29

#### Added

- Added new-tab link syntax: put `{target="_blank"}` right after a link to open it in a new tab with an arrow icon; only `target` / `rel` / `class` are recognised, `rel` always keeps `noopener` / `noreferrer`, and links containing only an image get no icon.

#### Improved

- Reworked content link styling: a thin solid underline turns theme blue with slight transparency on hover, and the link colour follows its container.
- Image lightbox zoom improvements: it opens at 86% on desktop (100% on mobile), double-click / switching images / "default scale" return to that baseline, fly-in and fly-out use the unscaled rect, and switching images while zoomed no longer jumps back to the default scale first.

#### Other changes

- All remark / rehype plugins under `src/plugins/` moved from `.mjs` to `.ts`, relative imports between plugins need an explicit `.ts` extension, and the CMS preview loads `.ts` natively in Node, so Node ≥ 22.18 is required.
- Removed the obsolete `script/newpost.js` and `pnpm newpost` script; create posts with `pnpm momo new` or the CMS instead.
- This release modifies `astro.config.mjs` (plugin imports use `.ts`) and `package.json` (new type dev-dependencies, `newpost` script removed) — overwrite them, run `pnpm install`, and delete leftover `.mjs` / `.js` files in `src/plugins/`.

### 26.9.27

#### Improved

- Collage row height is now computed per row: the widest (highest aspect ratio) image decides it and is shown in full, while other images in the row are cropped to that height.
- Collages no longer show a caption under each image; the lightbox reads the image `title` instead.
- Collages read image aspect ratios at build time: relative and `/public` paths are read from disk, remote images are fetched as a header only (512 KB max, 5 s timeout, 6 concurrent), and on failure the other images in the row decide the height.
- The lightbox can now zoom out to 50%, and the matching buttons are disabled at 50% and 800%.

#### Fixed

- Fixed cover images with uppercase extensions (such as `.JPG`) not being found.

#### Other changes

- `pnpm momo update` no longer updates `.github`, `.vscode` or `.idea`.
- This release only changes `astro.config.mjs` (collage gained the `public` directory lookup) — simply overwrite it.

### 26.9.26

#### Added

- Added automatic image collage: consecutive images in the content are laid out as a grid and still open full size in the lightbox.
- Added the `pnpm momo audit` command to measure the first-paint cost of a build.

#### Improved

- Front-end smoothness: reduced the home page's blocking stylesheet and fixed the listener pile-up and entrance animations dying after client-side navigation.
- `pnpm momo update` is now release-based, no longer depending on local git, and keeps your own posts, images and `src/config.ts`.
- The CMS "Site config" page gained the collage switch and per-row limit.

#### Other changes

- This release modifies `src/config.ts` (new `theme.imageCollage` field); add the field when updating and simply overwrite everything else.

### 26.9.25

#### Added

- Code blocks switched to the official Expressive Code integration with title bars, line highlighting, diff markers, line numbers, collapsible sections and a copy button; the switch and code theme live in `siteConfig.expressiveCode`.
- The image lightbox is now self-built without `photoswipe`, with wheel / button / double-click / pinch zoom, drag to pan, arrow-key or swipe switching, Esc to close and fly-in / fly-out animations.
- The CMS gained a "Site config" page (`#/config`) for editing `src/config.ts` visually.
- SEO improvements: canonical, hreflang, Open Graph / Twitter Cards, structured data, `sitemap.xml` and `robots.txt`.

#### Other changes

- The archive page is now server-rendered.
- This release modifies `astro.config.mjs`, adds the new `ec.config.mjs` and `siteConfig.expressiveCode` in `src/config.ts`, and changes dependencies (adds `astro-expressive-code`, removes `photoswipe`) — add the fields and run `pnpm install` when updating.

### 26.9.10

#### Added

- Added the `pnpm momo` command-line tool with config backup, restore and update capabilities.

#### Improved

- Unified `config.ts` to manage the default language, supported languages and per-page Cover copy.
- Redesigned the 404 page and tweaked footer icon spacing.
- Updated the CMS admin panel with auto-fitting post list column widths.

#### Fixed

- Fixed slow post-information loading in the CMS.

#### Other changes

- Standardized utility function naming.
- This update contains breaking configuration changes: `src/config.ts` adds `i18nConfig` and `rootSiteUrl`, `src/i18n/language/*.ts` drops the old `cover` field and references `src/config.ts` instead, and `astro.config.mjs` reads `site` / `i18n` from `src/config.ts`; after upgrading, clear `node_modules`, `.astro` and `dist` and run `pnpm install` again (or run `pnpm momo clean --all`).

### 26.8.15

#### Other changes

- Upgraded the project from Astro 5 to Astro 7; the old version is archived on the `v5` branch and no longer maintained.
- Astro 7 requires Node.js >= 22 (24 LTS recommended); after upgrading, clear the local cache (such as `node_modules`) before compiling and previewing again.
- This update modifies `content.config.ts` and `astro.config.mjs`; if you encounter any issues after upgrading, feel free to open an issue.

### 26.8.12

#### Added

- Home page post cards support two image display styles and are adapted for mobile.

#### Fixed

- Fixed the language selector button being hidden in single-language mode.

#### Other changes

- This release modifies `config.ts` (new `theme.postCard` field); add the field when updating.

### 26.6.2

#### Added

- The comment component supports author badges and admin comments, paginated loading of more comments and collapsible multi-reply threads.
- Added footnote style support.

#### Improved

- Polished several UI styles.

#### Fixed

- Fixed colour flickering during page transitions.

#### Other changes

- This release modifies `src/i18n/` (adds fields such as `comments.verificationRequired`); other fields are unchanged, just add the new fields.

### 26.5.6

#### Added

- Added LQIP low-quality image placeholders.
- Added the `++underline++` Markdown syntax.
- Added style configuration options.

#### Other changes

- This release modifies `astro.config.mjs` (adds the `remarkLqip` plugin) and `config.ts` (adds `theme.LQIP` and other fields); add the new fields when updating.

### 26.5.3

#### Added

- Added comment reply preview.

#### Fixed

- Strengthened comment content security.
- Fixed a type error in `astro.config.mjs`.

#### Other changes

- This release modifies `astro.config.mjs` (changed how `AdmonitionComponent` is imported); make the corresponding change.

### 26.4.27

#### Added

- The comment system now supports Markdown syntax.

#### Other changes

- This release modifies `src/i18n/` (adds fields such as `comments.write`); other fields are unchanged, just add the new fields.

### 26.4.21

#### Added

- Added the AOS animation switch.
- The comment system now supports Twikoo.

#### Other changes

- This release modifies `config.ts` (new `theme.AOS` and `comments.platform` fields); add the new fields when updating.

### 26.4.15

#### Added

- Added post pinning.

#### Fixed

- Fixed some styling issues.

#### Other changes

- Updated the music card API URL.
- This release modifies `astro.config.mjs` and adds the `@iconify-json/fluent` dependency — add the corresponding fields and run `pnpm install`.

### 26.4.7

#### Improved

- Changed the selected text colour.

#### Fixed

- Fixed translation errors.

#### Other changes

- Updated the music card API URL.
- This release modifies `src/i18n/language/en.ts` (changes the `themeInfo.system` field); other fields are unchanged, only modify the changed field.

### 26.3.29

#### Improved

- Improved the comment styling on mobile.

#### Fixed

- Fixed the misaligned category menu on the archive page.

#### Other changes

- Updated the comment data structure to support the new comment backend.
- This release modifies `src/i18n/` (adds the `comments.replyTo` field); other fields are unchanged, just add the new field.

### 26.3.17

#### Improved

- Comment avatars are now circular.
- Adjusted spacing in several components.

#### Other changes

- This release modifies `src/i18n/` (adds the `themeInfo` field); other fields are unchanged, just add the new field.

### 26.3.11

#### Added

- Initial release `26.3.11`.

#### Improved

- Optimized the mobile experience and unified the site colour scheme.

#### Other changes

- This release modifies `src/i18n/`; use the latest version and update the `cover.title` and `cover.subtitle` fields with your own information.
