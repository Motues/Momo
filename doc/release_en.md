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

### 26.12.10

* **Custom logo**: turn on `siteConfig.logo.enable` to replace the site title in the top-left with an image — the mobile drawer follows too, and with it off nothing changes. `image` is relative to `public/` when it starts with `/`, otherwise relative to `src/` (such as `assets/logo.svg`); png / jpg / webp / gif / ico / svg all work, and `text` keeps the site title next to the image. An SVG is inlined into the page, so `fill="currentColor"` follows the light/dark theme and turns white over photo covers, while bitmaps keep their own colors; a missing or unreadable image falls back to the title text, and the logo scales with the title font size, so there is no size option
* **Circular light/dark reveal**: new `siteConfig.theme.themeReveal` (off by default) — when on, the new theme expands as a circle from the toggle button; browsers without View Transitions (Firefox < 144, Safari < 18) or with “reduce motion” enabled switch instantly, rapid clicks do not queue, and the animation only plays when the visible light/dark state really changes
* **Glass surfaces and press feedback**: a new set of `--momo-glass-*` tokens puts the header nav, theme toast, image-lightbox toolbar, code-block copy button and Mermaid toolbar on the same frosted background, falling back to an opaque fill under `prefers-reduced-transparency`; pressing an interactive element no longer scales or shifts it — it only changes color with one shared duration, and links, buttons, cards, tags, TOC, search, lightbox and comments all gained `:active`, so touch devices give feedback too; the code block's horizontal scrollbar is hidden on narrow screens and touch devices
* **Code-block copy**: the copy button no longer fades in only on hover — it stays visible on pointer hover, keyboard focus, copy feedback and touch devices, and is vertically centred on single-line blocks without a title; a copy now overlays a green check mark that fades out after 2.5s, centred by the button's padding and only fading in, while the copy icon steps aside immediately so the two glyphs no longer overlap and flicker
* **Mermaid diagrams**: the diagram card gains a “code / diagram” switch in its top-left corner (shown once rendering succeeds) and the zoom tools collapse in code view; the floating viewer's styles moved to their own lazily loaded file, its toolbar copy follows the current language, and wide diagrams keep their design width and scroll horizontally inside the card on narrow screens
* **Comments**: synced with the latest Momo-Backend — the sort options the backend returns (newest / oldest / most liked) are rendered and the visitor's choice is remembered, liking appears when the backend enables it (optimistic update, rolled back on failure), the main and reply forms share one set of validation rules (name, email, content and seamless verification) with an inline message and focus on the first invalid field; jumping to a parent comment now highlights only the author / time row and fades out over 2s
* **Reworked CMS config page**: one row per setting — label and a one-line hint on the left, control on the right, with the rest of longer hints in a hover tooltip; related settings are grouped (motion basics / image collage / photo cover / overlay scrollbars / each page's Cover copy) with hairlines between groups; image-path fields (such as the logo image) gain a pick-from-media-library button that lists `public` images only and writes `/xxx`
* **CMS light/dark choice**: the header and the editor now have a theme button to pick follow-system / light / dark and remember it instead of always following the system; the editor preview follows that choice, is already the right color on its first frame, and switches in place without reloading the document or fonts; toggles became one switch component (shared by the config page and the post info dialog) that can be clicked anywhere on the row
* **Styling and docs**: the GitHub card now shows language and license as one dot-separated line, and the license card lets its long links and author name wrap so it no longer breaks out of the card on narrow screens; the design spec documents the new glass tokens and the “press changes color only” rule, and the README, about page and example posts were updated
* **Build script layout**: the root `build.mjs` moved to `script/build.mjs` and the post-build step scripts to `script/build/`; `pnpm build` is unchanged, but your own CI or scripts that call `node build.mjs` directly need the new path
* This update changes the config files `src/config.ts` (new optional `siteConfig.logo` and `siteConfig.theme.themeReveal`; the build works fine without them) and `src/i18n/` (new comment sorting / liking / form validation and Mermaid view-toggle strings) — merge them as prompted after overwriting; `astro.config.mjs` and `src/content.config.ts` are unchanged and no dependencies were added, so `pnpm install` does not need to run again

### 26.12.6

* **Memos**: new `/memos/` and `/en/memos/` pages, off by default — set `siteConfig.memos.enable` to `true` to generate the page, show the header entry and include it in the sitemap. The data source is `local` (reads `src/content/memos/` at build time, one Markdown file per memo whose file name is the publish date, editable in the CMS) or `memos-api` (requests a self-hosted Memos instance from the browser at runtime, read-only and no rebuild needed for new memos); cards show the date, word count and reading time, long bodies collapse automatically, and the full text shows when JavaScript is disabled; memos stay out of site search for now
* **Mermaid diagrams**: `mermaid` code blocks in the body are rendered into diagrams in the browser so they repaint with the light/dark theme; zoom with Ctrl/⌘ + wheel or a pinch and pan by dragging, and click a diagram or the button in its top-right corner to open a floating viewer; the source stays as a readable fallback when the script has not loaded or rendering fails, and the CMS preview renders diagrams too
* **Pinyin and initial search**: the build writes the pinyin and initials of titles, descriptions and body text into the index, so `zhang`, `zg` or a whole pinyin phrase finds the post and results still highlight the original text (titles and heading trails included); when nothing matches, posts are recommended by TF-IDF semantic similarity and it falls back to the newest posts when nothing is related
* **Smoother TOC highlight**: the selected entry no longer waits to leave the middle safe area before scrolling — the list eases toward the one-third mark and a new target only replaces the endpoint mid-animation; scrolling the TOC yourself stops the follow immediately
* **Lighter first paint**: the quote font, image lightbox and `:::encrypt` unlock script now load only on pages that use them; the search dialog's rendering, keyboard and index logic load on hover, focus, Ctrl+K, `/` or a `?q=` deep link, and the result count and mobile bottom hint are gone; the floating TOC locator loads dynamically once the TOC is ready, and archive filtering takes its measurements in one batch
* **Better CMS**: the publish date now uses a built-in calendar — a text input plus a self-drawn panel that follows the admin theme, accepts `YYYY-MM-DD`, `YYYY/MM/DD` and `YYYY.MM.DD`, and rejects invalid dates; a new Memos page creates, edits and deletes memos, uploads images and previews live, the memos section of the config page follows the data source, and appending a config member after the last one (such as `siteConfig.memos`) no longer puts the comma in the wrong place
* **Styling and fixes**: the lightbox top bar is now a pair of theme-colored rounded cards and the code-block copy button uses the token radius; a collapsed archive year keeps a visible expand arrow; RSS bodies drop the site stylesheet and inline styles so readers no longer apply the site CSS; the external-link dialog script is no longer downloaded when the notice is off; pages with several body containers handle the lightbox and entrance animations one by one, and selecting text in a media dialog and releasing over the mask no longer closes it
* **Build script layout**: the root `build.mjs` moved to `script/build.mjs` and the post-build step scripts to `script/build/`; `pnpm build` is unchanged, but your own CI or scripts that call `node build.mjs` directly need the new path
* This update changes the config files `astro.config.mjs` (new Mermaid and per-page feature plugins, search anchors excluding the memos folder), `src/config.ts` (new `siteConfig.memos` and `Cover.title.memos` / `Cover.subTitle.memos` per language), `src/content.config.ts` (new `memos` collection) and `src/i18n/` (new memos and diagram viewer strings) — merge them as prompted after overwriting; `mermaid` and `pinyin-pro` are new dependencies, so run `pnpm install`

### 26.12.3

* **Private posts**: Add `password` to frontmatter to encrypt the entire post by password. After build, the body is encrypted with PBKDF2-SHA256 + AES-256-GCM; the title, excerpt, word count, and reading time are delivered together with the ciphertext. When locked, cards, archives, previous/next post links, and the 404 page consistently show “Password required”. Search, RSS, sitemap, and structured data do not include it. After unlocking, the title is restored and the table of contents is rebuilt. The CMS post info modal has a “Private post” toggle; if it is enabled but no password is filled in, saving is rejected.
* **Partial body encryption**: Use `:::encrypt{password="..."}` in the body to lock a section separately while the rest remains public. After unlocking, it expands in place, and headings inside the block are restored as well.
* **RSS page beautification**: Opening `/rss.xml` directly is no longer bare XML; it now shows channel information plus post cards and follows the system light/dark mode. Feed readers still receive the original XML.
* **CMS editor page rework**: The top bar is changed to three segments (title and status, language versions, icon actions). Post information is collected into a modal, the cover thumbnail can directly open the media library, and the quick-insert toolbar is changed to single-row icons. Live preview is changed to incremental patching, so typing no longer reloads the whole post. Body styles inline the blog’s `markdown.css` and blog fonts, exactly matching the live site.
* **CMS usability improvements**: `pnpm cms` automatically starts the blog dev server and shuts it down on exit; normal logs are written only to `.momo/*.log`. Deleting friend links now comments out the lines for retention, and uncommenting restores them. The right-hand table of contents on the config page no longer gets narrower when collapsed. The category dropdown is searchable and can also create new categories directly. The image picker modal, dropdowns, and tooltips no longer obscure each other.
* **Archive page and TOC now use native scripts**: They no longer depend on Svelte hydration. Category filtering, collapse by year, TOC highlighting, and auto-scroll behavior remain unchanged. The desktop sidebar TOC and mobile floating TOC share one locator and determine the current section by scroll position (the last section can also be highlighted when scrolled to the bottom). Switching sections only changes the opacity of adjacent items. Auto-scroll now scrolls only when leaving the middle safe area of the list, and no longer chases the animation during fast scrolling.
* **Other**: The environment requirement is raised to Node >= 24 (overall dependency upgrade). Terminal output of `pnpm momo` and build scripts is changed to aligned tables and step numbers, and automatically degrades to plain text under non-TTY and `NO_COLOR`. The footer attribution link is changed to expand an underline on hover. Highlighted titles in search results no longer have a rounded background. The Release page no longer includes an extra source zip.
* This update changes the configuration files `astro.config.mjs` (new body encryption plugin), `src/content.config.ts` (new `password`; only whitespace is treated as unset), and `src/i18n/` (new copy for private posts and encrypted blocks). After overwriting, please merge as prompted. Node >= 24 is required; run `pnpm install` to update dependencies.

### 26.11.29

* **External link notice**: clicking a link to another site now asks for confirmation first — "Continue" or "Stay here" — so visitors don't leave the site by accident; subdomains of the same root domain are not treated as external. It is on by default, can be turned off with `siteConfig.externalLink.enable`, and the CMS has a switch under "Site settings → External link notice"
* **Archive grouped by year collapses**: year headings on the archive page are now buttons that collapse / expand that year's posts, so a long archive no longer runs the whole page in one go
* **CMS refinements**: in the editor's live preview you can drag images to reorder them (with an insertion marker and Ctrl+Z to undo); the media library can group by blog order or ID order and the picker inserts several images at once; `pnpm cms` opens the admin panel in your default browser, and the header navigation no longer shifts when switching pages
* This release changes `src/config.ts` (new `siteConfig.externalLink`) and `src/i18n/` (external link notice strings) — merge them as prompted after overwriting

### 26.11.25

* **A better CMS media library**: uploads now use an image-host style dialog with drag & drop or multi-select, an adjustable compression quality with a live size estimate, and external URLs that become Markdown directly; the image detail view offers replace, move, rename and delete plus a list of referencing posts; upload targets follow the post list's default order (pinned first, then newest) and the dropdown can search titles or folders
* **Faster post creation**: the new-post dialog now takes the title, path, language and category in one go, and the category field accepts both existing and new values
* **More accurate reference counts**: image references are matched by full path, so same-named images in different post folders no longer count each other
* **Fixes**: the emoji button in the comment box aligns with the left edge of the input, and friend-link avatars fall back to the built-in default when they fail to load (including when navigating to the friends page from inside the site)
* **Leaner search dialog**: removed the category filter and search history while keeping per-article grouping, matched-paragraph jumps and recent-post suggestions when nothing matches

### 26.11.23

* **Site search rebuilt**: no more Pagefind — the index is generated per language at build time, matches Chinese by word, and still finds mixed-language or long queries; results group by article and jump straight to the matched paragraph, with category filters, search history and recent-post suggestions when nothing matches, plus `/` or `?q=` to open it directly
* **Lighter pages**: card and article covers are now responsive images sized to the screen, the first-screen cover is preloaded, and images nothing references are no longer emitted; the KaTeX stylesheet only loads on pages that contain math instead of adding 23 KB of blocking CSS to every article
* **Reading progress**: article pages show a 2px progress bar at the top, switchable via `siteConfig.theme.readingProgress`
* **Full-text RSS**: one feed per language (`/rss.xml` and `/en/rss.xml`) with full-text entries whose internal links and images are absolute
* **More accurate sharing and indexing**: the site description can be given per language (`siteConfig.description`), pages without a cover no longer output a default share image, structured data now covers breadcrumbs, the about page and site search, and internal links consistently carry a trailing slash so production no longer adds a redirect
* **Accessibility**: screen-reader labels for the header buttons, lightbox, mobile drawer and pagination follow the page language; opening the drawer or the lightbox traps focus inside and returns it on close; the 404 page offers recent posts and a random one
* **Smoother motion**: lists and image grids reveal row by row with a slight stagger, the trigger line sits lower so short viewports no longer cut the text off early
* **Collapsible code blocks can be collapsed again**: an entry point stays after expanding instead of disappearing for good
* **A friendlier CMS**: a new media library (browse images in post folders and `public`, upload with automatic downscaling and duplicate detection, copy Markdown snippets, rename and delete) and batch actions in the post list (category, pin, draft, delete, export as ZIP)
* **Fixes**: card hover transitions on borders and shadows, and smooth scrolling for footnotes and in-page anchors
* This release touches the config files `src/config.ts` (new `description` and `theme.readingProgress`) and `src/i18n/` (new screen-reader, search, pagination and 404 strings) — merge them as prompted after overwriting; Pagefind has been removed from the dependencies, so just run `pnpm install`

### 26.11.21

* **New design reference page**: the site now has a design system page (`/design`, English `/en/design`) that gathers the colors, type sizes, spacing, radii, motion and components of the whole site in one place, reachable from the footer icon; the values are read straight from the stylesheets, so the docs cannot drift from the UI
* **One visual language across the site**: colors, type, spacing, radii, shadows and motion timings now come from a single set of design tokens shared by cards, buttons, category chips, callouts and the search dialog, with contrast recalibrated in both light and dark mode
* **More reliable entrance animations**: cards and prose now rise with a built-in animation instead of AOS; it keeps working after in-site navigation (no more "only after a refresh"), and content is visible immediately when the animation switch is off or JavaScript is disabled
* **Color and breakpoint tune-up**: the link blue and its dark-mode counterpart were re-picked, the four callout colors are unified, the mobile breakpoint is consistently 776px, and the CMS live preview now follows the site palette
* **Leaner site config**: a few options that never earned their keep are gone (`faviconSvg`, `appleTouchIcon`, `manifest`, `defaultOgImage`, `twitterSite`); the site keeps using the original `favicon`, and pages without a cover no longer emit a default share image
* This update modifies `src/config.ts` (those options were removed — delete the lines if you had set them); keep your own version of everything else, run `pnpm install` after overwriting, and AOS is gone from the dependencies

### 26.11.19

* **Emoji keep themselves up to date**: emoji packs now use "cache first, revalidate in the background" — the panel is instant from cache and only after 6 hours does it quietly check the source when idle, updating only when the content really changed; a refresh button in the panel header pulls the latest right away
* **More reliable emoji rendering**: HTML entities such as `&quot;` in text emoticons are decoded instead of shown literally, emoji panel text no longer turns black in dark mode, and a temporarily failing source keeps the emoji you already have instead of turning the whole panel into an error
* **Fixed human verification failing in some browsers**: browsers without `screen.isExtended` (Firefox, Safari and others) are no longer mistaken for "extended screen / shrunken screen", so verification goes through; the success and failure hints now share one theme-aware color
* **No more broken avatars**: when a custom avatar source is unreachable or Gravatar is blocked, comments fall back to the built-in default avatar
* **A smoother CMS editor**: the editor and the live preview no longer fight over scrolling, and the preview keeps its place when it is rebuilt; the toolbar gained "Quote" and "Custom quote", and inserting a link / image / ruby text leaves the cursor exactly where the parameter goes
* This update modifies the config files `src/i18n/` (new comment translation `comments.emojiRefresh`) — merge them as prompted

### 26.10.24

* **Comments can pull from several emoji sources**: the backend may list multiple emoji pack URLs, which are fetched in parallel and merged into one panel; a failing source leaves the rest usable with a retry hint, and the panel's misaligned layout is fixed
* **Clearer comment messages**: load failures are shown in the current language inside the comment area instead of mixing Chinese and English (network errors get their own wording), loading uses a spinner block, and dormant comment links are no longer clickable — tapping a nickname or avatar just explains why in a popover
* **Lighter, faster pages**: the archive list no longer embeds whole post bodies (431 KB → 78 KB), card and post covers load responsive images sized for the screen (first cover 396 KB → 61 KB), the table of contents initializes when idle, and scroll work is batched into one frame
* **One motion rhythm across the site**: the nav indicator, card entrances, button presses, the drawer and search modal, and the lightbox all share the same durations and spring curves, with a subtle rebound when pressing buttons, and page transitions are quicker
* **Fixed the image lightbox on phones**: pinching no longer overshoots — small finger jitter leaves the zoom untouched and the overall sensitivity is calmer, and lifting your fingers after a pinch no longer flips to the previous or next photo by accident
* This update modifies the config files `src/i18n/` (new comment translations `comments.networkError` / `comments.emojiPartial` / `comments.linkDormantTip`) — merge them as prompted

### 26.10.16

* **The comment area gained an emoji panel**: the comment box and every reply box now have an emoji button in the lower-left corner, with both image emoji and text emoticons; one click inserts it at the cursor and it works while writing a reply too. Emoji are stored as `:name:` shortcodes and rendered as small inline images in the body, so existing plain-text comments are untouched
* **Emoji only go online when you open the panel**: the emoji pack URL is provided by the comment backend (no button is shown when it is not configured), and the browser fetches that URL directly and caches it for 7 days — visitors who only read comments make no extra third-party requests, and emoji already in comments render straight from the local cache
* **Unauthorized domains now say why**: with "source domain binding" enabled on the backend, visitors whose domain is not on the allowlist see "this domain is not authorized, please comment from the original site page" instead of a generic verification failure that invites pointless retries
* **`momo update` can sync a specific commit**: add `--commit <branch/tag/SHA>` (for example `pnpm momo update --commit main`) to use the newest unreleased code, earlier than waiting for the next release; `--check` / `--dry-run` list the differences without downloading any archive
* This update modifies the config files `src/i18n/` (new comment emoji and domain-verification text) — merge them as prompted. The emoji panel requires comment backend support ([Momo-Backend](https://github.com/Motues/Momo-Backend))

### 26.10.10

* **Upgraded silent comment verification**: the quiet human check now uses a HashWX (WebAssembly) proof of work solved in parallel, plus a new "environment challenge" that runs a small random program, so it finishes faster and is much harder to fake; visitors still pass it without solving puzzles or typing codes. **The comment backend must be upgraded as well** ([Momo-Backend](https://github.com/Motues/Momo-Backend)) — an outdated backend is reported in the comment area instead of leaving people waiting
* **Clearer verification failures**: "your browser is too old to complete verification" and "the verification service is outdated, please ask the site owner to upgrade" are now told apart, instead of a generic failure that invites pointless retries
* **The local CMS config page gained a floating table of contents**: the sections are listed along the right edge, clicking one scrolls smoothly to it and the current section highlights as you scroll; it can be collapsed at any time and starts collapsed in narrow windows, and "Theme and effects" is grouped by topic so you no longer scroll through everything
* **Every CMS dropdown is now a custom component**: it matches the site's look, is no longer clipped or covered by toolbars and dialogs, flips upwards near the bottom of the screen, and works with both the keyboard (↑↓ / Home / End / Enter / Esc / first-letter jump) and touch
* **The CMS editor autosaves**: every 60 seconds it saves a changed post and shows "autosaved HH:MM" in the top bar — no dialogs and no editor rebuild, so the cursor and undo history stay put
* **Fixes**: closing the image lightbox no longer blinks away — when its thumbnail has scrolled out of view it now flies back in that direction, and focusing the close button no longer nudges the page; the search modal locks page scrolling while it is open, so the wheel no longer leaks through to the page behind
* This update modifies the config files `src/i18n/` (new comment translations `comments.verifyUnsupported` / `comments.verifyBackendOutdated`) — merge them as prompted. The bundled HashWX component is distributed under LGPL-3.0; see the new `THIRD_PARTY_NOTICES.md` for its origin and licence

### 26.10.8

* **Comments support silent verification**: once the backend turns it on, visitors pass the human check quietly in the background — no puzzles to solve, no codes to type — and then submit as usual. The check runs in batches so the input box and page scrolling stay smooth. Whether it is enabled is decided by the comment backend, so there is nothing to configure on the front end; with it off, the comment area behaves exactly as before
* **A sturdier, safer comment area**: author website links now only allow the `http` / `https` / `mailto` protocols, so `javascript:` links in older data are no longer rendered as clickable addresses; previews and content are sanitized with DOMPurify; when the browser blocks site storage (incognito / private mode) it no longer throws and interrupts, and drafts and input keep working; after submitting a comment the list refreshes silently instead of being replaced by "Loading comments..."
* **`pnpm momo update` picks the fastest download source automatically**: it probes the direct GitHub connection and public mirrors in parallel and uses whichever measures faster, switching sources on timeouts or broken archives, so a blocked GitHub needs no extra setup; the new `--mirror <prefix>` option or the `MOMO_MIRROR` environment variable pins your own, `--mirror direct` forces a direct connection, and downloads show a single-line progress
* **Reworked blue**: the light-mode link colour moves from a near-black navy to a bright theme blue, so a title finally looks different on hover; "blue as a background under text" and "blue as link text" are now two separate colours, lifting dark-mode white-on-blue from 2.48:1 to 7.22:1 (the 404 button and the selected category chips on the archive page and in the mobile drawer), and the footnote jump highlight became a light blue wash instead of putting text on top of its own colour
* **Clearer header glass**: the desktop navigation pill's background drops from 65% to 15% solidity, becoming almost colourless glass (outline, shadow and blur unchanged)
* **Reworked home page scroll arrow**: the circle outline and background are gone, leaving a larger arrow that breathes slowly, and hovering enlarges it with a soft white glow
* **Fixes**: closing the image lightbox now flies back to the thumbnail you are currently viewing (it used to fly to the one you clicked when opening, if you had switched images); the code block copy button no longer stays enlarged on phones and touch devices, back to the desktop size; the floating menu's frosted glass no longer waits for the pop-out animation to finish before appearing
* This update modifies the config files `src/i18n/` (new comment translations `comments.verifying` / `verifySuccess` / `verifyFailed` / `verifyRetry` / `adminKey` / `adminKeyPlaceholder`), and both READMEs were updated accordingly — merge them as prompted

### 26.10.1

> Happy National Day!

* **New photo cover**: the first page of the home page uses a full-screen photo as its background, with the `Cover` title and subtitle centered and enlarged on top of an adjustable black mask; scrolling down smoothly moves the title back to its place, restores its size and colour, and fades the photo into a faint backdrop. Later pagination pages plus the archive / about / friends and post pages all get a very faint version of the photo as their background, and its blurred placeholder is generated at build time — nothing to prepare by hand
* **In-site navigation no longer reloads the page**: [swup](https://swup.js.org/) now handles client-side routing with the same fade as before, plus hover preloading and "back / forward returns to the same spot"; the header / footer / search modal are no longer rebuilt on navigation, and the language menu and active nav state follow the current address
* **The page scrollbar is now [OverlayScrollbars](https://kingsora.github.io/OverlayScrollbars/)**: it floats above the content, hides itself automatically, supports dragging the handle and clicking the track, and follows the theme in both light and dark mode; the search result list uses it too
* **Reworked desktop navigation pill**: nothing but text and the active-page highlight at the top, growing an outline and frosted glass once it docks; with the photo cover it now transitions along the scroll progress instead of switching the moment you scroll
* **The mobile drawer now highlights the current page and filters by category**: the current page gets a background and the accent colour, and the category chips filter the archive page — clicking the selected one again clears the filter
* **Improved link styling in posts**: thinner underlines that sit slightly higher and turn theme blue together with the text on hover; the arrow icon of new-tab links is smaller and changes colour along with the link
* **New config**: `siteConfig.theme.photoCover` (switch / photo path / mask) and `siteConfig.theme.overlayScrollbars` (switch / auto-hide / thickness), editable in `src/config.ts` or in the CMS; new translation `button.scrollDown`
* **CLI**: `pnpm momo update` now also removes files that no longer exist in the new version (add `--no-delete` to only overwrite), `pnpm momo clean` also clears `node_modules/.astro`, and `pnpm momo doctor` flags a leftover `<ClientRouter />`
* A batch of bugs that only surfaced with client-side routing are fixed: broken browser back, the header font flashing after a navigation, out-of-sync TOC and header highlighting, console warnings, and more
* This update modifies the config files `astro.config.mjs` (client-side navigation now uses swup), `src/config.ts` (two new theme switches) and `src/i18n/` (a new `button.scrollDown` translation) — merge them as prompted

### 26.9.29

* New **new-tab link syntax**: put `{target="_blank"}` straight after a link to open it in a new tab, with an arrow icon appended after the link; only `target` / `rel` / `class` are recognised, `rel` always keeps `noopener` / `noreferrer`, and links holding only an image get no icon
* **Reworked content link styling**: links now carry a thin solid underline and turn theme-blue with slight transparency on hover, and the link colour follows its container (so syntax with a colour of its own, such as blockquotes or rainbow text, wins)
* **Image lightbox zoom improvements**: the lightbox opens at 86% on desktop (100% on mobile) and double-click / image switching / the "default scale" button all return to that baseline; fly-in and fly-out use the unscaled, untranslated rect so the animation starts exactly on the thumbnail, and switching images while zoomed no longer jumps back to the default scale first
* Every remark / rehype plugin under `src/plugins/` **moved from `.mjs` to `.ts`** (proper types, trimmed comments), and relative imports between plugins now need an explicit `.ts` extension; the CMS preview loads `.ts` natively in Node, so it needs **Node ≥ 22.18**
* Removed the obsolete `script/newpost.js` and the `pnpm newpost` script (it wrote frontmatter with the long out-of-date `date` / `slug` fields; create posts with `pnpm momo new` or the CMS instead)
* This update modifies the configuration files `astro.config.mjs` (plugin imports use `.ts`) and `package.json` (adds the `@types/hast`, `@types/mdast`, `@types/unist`, `@types/node` and `vfile` dev-dependencies and drops the `newpost` script); overwrite them, run `pnpm install`, and delete the leftover `.mjs` / `.js` files in `src/plugins/`

### 26.9.27

* The collage row height is now **computed per row**: the widest image (largest aspect ratio) decides it and is shown in full, while the other images of the row are cropped to that height
* Collages **no longer show the caption under each image**; the lightbox now reads the image `title` instead
* The collage reads image aspect ratios at build time: relative paths and `/public` paths are read from disk, while remote images are fetched as a header only (512 KB max, 5 s timeout, 6 concurrent); on failure the row height comes from the other images
* The **lightbox can now shrink images down to 50%**, and the matching buttons are disabled at 50% and 800%
* `pnpm momo update` no longer updates `.github`, `.vscode` or `.idea`
* Fixed cover images with an uppercase extension (e.g. `.JPG`) not being found
* This update only changes `astro.config.mjs` (the collage gained the `public` directory lookup), so simply overwrite it

### 26.9.26

* New **automatic image collage**: consecutive images in the content are laid out as a grid and still open full size in the lightbox
* `pnpm momo update` is now **release-based**: it no longer depends on local git and keeps your own posts, images and `src/config.ts`
* Front-end smoothness work: reduced the home page's blocking stylesheet and fixed the listener pile-up and the entrance animation dying after a client-side navigation
* New `pnpm momo audit` command for re-measuring the first-paint cost of a build
* The CMS "Site config" page gained the collage switch and the per-row limit
* This update modifies the `src/config.ts` configuration file by adding the `theme.imageCollage` field; you must add this new field when updating, while every other file can simply be overwritten

### 26.9.25

* Code blocks switched to the official **Expressive Code** integration, with title bars, line highlighting, diff markers, line numbers, collapsible sections and a copy button; the switch and code theme live in `siteConfig.expressiveCode` in `src/config.ts`
* The image lightbox is now self-built (no longer depending on `photoswipe`): wheel / button / double-click / pinch zoom, drag to pan, arrow keys or swipe to switch, Esc to close, with fly-in and fly-out animations
* The CMS gained a "Site config" page (`#/config`) for editing `src/config.ts` visually; the archive page is now server-rendered
* SEO improvements: canonical, hreflang, Open Graph / Twitter Cards, structured data, `sitemap.xml` and `robots.txt`
* This update modifies the `astro.config.mjs` configuration file, adds the new config file `ec.config.mjs` and adds `siteConfig.expressiveCode` to `src/config.ts`; it also changes the dependencies (adds `astro-expressive-code`, removes `photoswipe`), so add the new fields and run `pnpm install` when updating

### 26.9.10

> This update contains **breaking configuration changes**. Please read the release notes below carefully!

* Standardized the `config.ts` configuration file to centrally manage the default language, supported languages, and cover text for each page
* Added the command-line tool `pnpm momo`, which supports functions such as backing up, restoring, and updating configurations
* Redesigned the 404 page; made minor adjustments to the spacing between footer icons
* Standardized the naming convention for utility functions
* Updated the CMS admin panel; fixed the issue of slow article information retrieval; added support for column widths to adapt automatically to content in the article list
* This update made changes to the configuration files `src/config.ts`, `src/i18n/language/*.ts`, and `astro.config.mjs`:
    * `src/config.ts`: Added `i18nConfig` and added `rootSiteUrl` to `siteConfig`
    * `src/i18n/language/*.ts`: Removed the original `cover` field; now referenced from `config.ts`
    * `astro.config.mjs`: Updated the `site` and `i18n` sections to reference the configuration in `src/config.ts`
* After the update, you’ll need to clear the local cache (`node_modules`, `.astro`, `dist`) and run `pnpm install` again. You can use `pnpm momo clean --all` to do this quickly

### 26.8.15

> This is a breaking update. Please read the release notes below carefully!

* This update upgrades the project from Astro5 to Astro7. The old version has been archived to the `v5` branch and will no longer be maintained
* Astro7 requires Node.js version >= 22; we recommend using version 24 LTS. After upgrading, you must clear your local cache (folders such as `/node_modules`) before you can compile and preview locally
* This update modifies the configuration files `content.config.ts` and `astro.config.mjs`
* If you encounter any issues after upgrading, please feel free to submit an issue to provide feedback

### 26.8.12

* Home page post cards now support two image display styles and are optimized for mobile devices
* Fixed an issue where the language selection button was hidden in single-language mode
* This update modifies the `config.ts` configuration file by adding the `theme.postCard` field; you must add this new field when updating

### 26.6.2

* The comments component now supports author badges and admin comments, as well as paginated loading of additional comments and collapsible multi-reply threads.
* Added support for footnote styles
* Fixed color flickering issues during page transitions and optimized certain UI elements
* This update modifies the configuration file `src/i18n/`, adding fields such as `comments.verificationRequired`; all other fields remain unchanged. When making modifications, simply add the new fields

### 26.5.6

* Added the `LQIP` low-quality image placeholder feature
* Added support for a new Markdown style: ++the underscore syntax++
* Added style configuration options
* This update modifies the `astro.config.mjs` configuration file to include the `remarkLqip` plugin; it also modifies the `config.ts` configuration file by adding fields such as `theme.LQIP`. When updating, you must add these new fields.


### 26.5.3

* Added a preview feature for comment replies
* Enhanced comment content security
* Fixed a type error in `astro.config.mjs`
* This update modifies the configuration file `astro.config.mjs` by changing how `AdmonitionComponent` is imported; corresponding changes must be made

### 26.4.27

* The comment system now supports Markdown syntax
* This update modifies the configuration file `src/i18n/`, adding fields such as `comments.write`; all other fields remain unchanged. When making modifications, simply add the new fields

### 26.4.21

* Added AOS animation toggle configuration
* The comment system now supports Twikoo
* This update modifies the `config.ts` configuration file by adding the `theme.AOS` and `comments.platform` fields; these new fields must be added when updating

### 26.4.15

* Added the function for pined posts
* Updated the Music Card API URL
* Fixed some styling issues
* This update modifies the `astro.config.mjs` configuration file and adds a new dependency, `@iconify-json/fluent`. You must add the corresponding fields and run `pnpm install`.

### 26.4.7

* Fixed translation errors
* Changed the color of selected text
* Updated the Mucis Card API URL
* This update modifies the configuration file `src/i18n/language/en.ts` by changing the `themeInfo.system` field; all other fields remain unchanged. When updating, you only need to modify the fields that have changed.

### 26.3.29

* Updated the comment data structure to support the new version of the comment backend
* Optimized the styling of comments on mobile devices
* Fixed an issue where the category menu on the archive page was misaligned
* This update modifies the configuration file `src/i18n/` by adding the `comments.replyTo` field; all other fields remain unchanged. To apply the changes, simply add the new field

### 26.3.17

* Changed the style of comment avatars to circular
* Adjusted the margins of some components
* This update modifies the configuration file `src/i18n/` by adding the `themeInfo` field; all other fields remain unchanged. To apply the changes, simply add the new field

### 26.3.11

* Initial release version `26.3.11`
* Multiple project improvements, including: optimized mobile experience, unified website color scheme
* This update modifies the configuration file `src/i18n/`. We recommend using the latest version and updating the `cover.title` and `cover.subtitle` fields with your own information.
