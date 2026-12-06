# Momo

<div align="center">
    <img src="./images/index-light-en.jpg">
    <p>A minimal blog template build with <a href="https://astro.build/">Astro</a></p>
    <small><a href="../README.md">简体中文</a></small> <small><ins>English</ins></small>
</div>


## ✨ Features

Momo comes from the default initial nickname given to every new Xiaohongshu user, symbolizing a fresh beginning. The blog’s design philosophy also stems from this: starting from simplicity and striking a balance between complex functionality and minimalist design.

* **Minimalist design**: Minimalist page design with black and white as the primary colors and blue as accents; supports dark mode.
* **Mobile adaptation**: Components are optimized for mobile, delivering a smooth experience comparable to desktop browsers.
* **Rich Markdown syntax**: KaTeX, Typst (compiled to SVG at build time), Mermaid diagrams, Alert callouts, GitHub / NetEase Cloud Music cards, quote components, ruby annotations, collapsible sections, rainbow text, underline, links opening in new tabs, encrypted blocks within post content, Expressive Code, etc.
* **Local search**: A self-developed index generated per language at build time; supports Chinese word segmentation, pinyin, and initial-letter search; when there are no results, recommends articles by semantic similarity; jumps directly to the matched paragraph in the post body; no external services required.
* **Internationalization (i18n)**: Supports language switching; currently supports Simplified Chinese and English.
* **Comments**: Supports local deployment and Cloudflare deployment; see [Backend](https://github.com/Motues/Momo-Backend) for details; supports invisible verification, custom emojis, etc.
* **Private posts**: The post body is encrypted with AES-GCM; titles and summaries are uniformly displayed as “Password required”; excluded from search, RSS, and sitemap; restored after unlocking.
* **Memos**: An optional `/memos/` page for short day-to-day notes; the data source can switch from local Markdown (editable in the CMS) to a self-hosted Memos instance, and cards show the date, word count and reading time with long bodies collapsing automatically.
* **Local CMS admin panel**: Start with `pnpm cms`; visually edit posts, preview in real time, and configure the site; includes a media library (image hosting upload, adjustable compression quality, content-based deduplication, reference lookup) and batch operations for lists.
* **Command-line tool**: `pnpm momo` provides configuration backup/restore, one-click updates, new post creation, environment checks, etc.
* Other basic features: post categories, image lightbox, table of contents, RSS subscription, word count, reading time, reading progress bar on post pages, archive page collapsible by year, etc.

## 🚀 Quick Start

> Requirements: Node.js **>= 24** (declared in `engines`; the local CMS needs it too) and [pnpm](https://pnpm.io/)

1. Clone this project
    ```bash
    git clone https://github.com/Motues/Momo.git
    cd Momo
    ```
2. Run `pnpm install` to install dependencies (use `npm install -g pnpm` to install `pnpm`)
3. Run `pnpm dev` to start the development server

## 🔧 Configuration

Refer to the [Configuration Guide](./config_en.md). For detailed information, visit [Momo](https://momo.motues.top/en/blog/intro/config/) and read the corresponding articles.

Site information, theme switches, languages and the Cover text of each page are configured in `src/config.ts`; the `site` and `i18n` fields of `astro.config.mjs` read from that file automatically.

## 📚 Updating

Refer to the [Update Guide](./release_en.md) for instructions on updating your project. Visit [Momo](https://momo.motues.top/en/blog/intro/release/) for detailed information.

Running `pnpm momo update` automatically performs the following steps: “Check GitHub Release → Download the new version’s source code → Back up → Overwrite the code → Delete old files removed in the new version → Install dependencies,” and prompts you about any configuration files that require manual merging during this update.

> By default, it compares against the **latest release**; if you want to use new code that hasn’t been released yet as soon as possible, add `--commit <branch/tag/SHA>` (for example, `pnpm momo update --commit main`) to sync with a specific commit instead.

## 🍃 Branch

Below are some branches that are maintained on an irregular basis; we cannot guarantee that they will remain in sync with the `main` branch.

* `memos`: Implements the Memos card feature
* `v5`: Version v5—no longer supported

## ⚡ Commands

All commands below can be executed in the root directory

| Command | Function |
| --- | --- |
| `pnpm install` | Install dependencies |
| `pnpm dev` | Starts a local server, accessible at `http://localhost:4321` |
| `pnpm build` | Builds a release version to the `./dist` directory (including the custom search index) |
| `pnpm preview` | Previews the built release version |
| `pnpm astro ...` | Runs `astro` commands, such as `astro add` |
| `pnpm cms` | Starts the local CMS admin panel at `http://localhost:5188` (run `pnpm install` before first use); it also starts the blog dev server when it isn't running, and automatically shut it down when you exit |
| `pnpm momo ...` | Runs `momo` commands, such as `pnpm momo update` |
| `pnpm momo --help` | Displays all `momo` commands and options |


## 📚 References

* [Astro](https://astro.build/)
* [Fuwari](https://github.com/saicaca/fuwari)
* [Tyndall](https://github.com/moyuin-aka/tyndall-public)
* [astro-koharu](https://github.com/cosZone/astro-koharu)
* [Design System](https://flowersink.com/design)
