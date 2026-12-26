# Momo

<div align="center">
    <img src="./images/index-light-en.jpg">
    <p>A minimal blog template build with <a href="https://astro.build/">Astro</a></p>
    <small><a href="../README.md">简体中文</a></small> <small><ins>English</ins></small>
</div>

Momo is taken from the initial nickname of every new user on Xiaohongshu, symbolizing a new beginning. The blog's design philosophy also comes from this: starting from simplicity and achieving a balance between complex features and minimalist design.

## ✨ Features

* **Minimalist design**: Simple page design, mainly black and white with blue accents, supports dark mode, custom top-left logo
* **Mobile adaptation**: Components are optimized for mobile, offering a smooth experience comparable to desktop browsers
* **Rich Markdown syntax**: KaTeX, Typst (compiled to SVG at build time), Mermaid diagrams, Alert blocks, GitHub / multi-platform music cards, video embeds (`::video{url="..."}`), quote components, ruby annotations, collapsible sections, rainbow text, underline, new-tab links, explicit image collage / stacked carousel (`:::collage` / `:::stack`, always active with 2+ images), automatic image folding (3+ consecutive images use the `style` default of grid collage or stacked carousel, with configurable switch, style, ratio, side counts and card widths), encrypted blocks within body text, Expressive Code, etc.
* **Local search**: Self-developed index, generated per language at build time, supports Chinese word segmentation, pinyin, and initials search; when there are no results, recommends posts by semantic similarity and jumps directly to the matched body paragraph; no external service required
* **Internationalization (i18n)**: Supports language switching; currently supports Simplified Chinese and English
* **Comment feature**: Supports local deployment and Cloudflare deployment; see [Backend](https://github.com/Motues/Momo-Backend) for details; supports seamless verification, custom emojis, and comment sorting and likes when the backend enables them.
* **Private posts**: Body text is encrypted with AES-GCM; titles and excerpts are uniformly displayed externally as "Password required"; excluded from search, RSS, and sitemap; restored after unlocking
* **Memos**: Optional `/memos/` page for casual one-entry-per-paragraph notes; the data source can switch from local Markdown (editable via CMS) to a self-hosted Memos instance; cards show date, word count, and reading time; long content automatically collapses
* **Local CMS admin panel**: Start with `pnpm cms`; visually edit posts, live preview, and site configuration; includes a media library (image hosting upload, adjustable compression quality, content-based deduplication, queryable references) and batch operations on lists
* **Command-line tool**: `pnpm momo` provides config backup/restore, one-click updates, new post creation, environment checks, build-output audits and content linting, etc.; terminal output supports Chinese and English
* Other basic features: post categories, image lightbox, table of contents, RSS / Atom / JSON Feed subscriptions, word count, reading time, reading progress bar on post pages, archive page collapsible by year, etc.

## 🚀 Quick Start

> Environment requirements: Node.js **>= 24**, use [pnpm](https://pnpm.io/zh/) as the package manager

1. Clone this project
    ```bash
    git clone https://github.com/Motues/Momo.git
    cd Momo
    ```
2. Run `pnpm install` to install dependencies (install `pnpm` with `npm install -g pnpm`)
3. Run `pnpm dev` to start the development server

## 🔧 Configuration

Refer to the [Configuration Guide](./config_en.md). For more details, visit [Momo](https://momo.motues.top/en/blog/intro/config/) and read the corresponding article.

## 📚 Updates

Refer to the [Update Guide](./release_en.md). For more details, visit [Momo](https://momo.motues.top/en/blog/intro/release/).

It is recommended to use the automated script for updates. Running `pnpm momo update` automatically performs "check GitHub Release → download new version source → back up → overwrite code → delete old files removed in the new version → install dependencies" and prompts for configuration files that need manual merging in this update.

> The script compares against the **latest Release** by default; if you need to update to unreleased new code, you can sync to a specific commit by adding `--commit <branch/tag/SHA>` (e.g., `pnpm momo update --commit main` to update to the latest commit)

## 🍃 Branches

Below are some branches that are no longer maintained

* `memos`: Implements the Memos card feature, now merged into the `main` branch
* `v5`: Astro v5 version archive

## ⚡ Commands

All the following commands can be executed in the root directory

| Command | Purpose |
| --- | --- |
| `pnpm install` | Install dependencies |
| `pnpm dev` | Start the local server, running at `http://localhost:4321` |
| `pnpm build` | Build the release version to the `./dist` directory |
| `pnpm preview` | Preview the built release version |
| `pnpm cms` | Start the local CMS admin panel, running at `http://localhost:5188` (run `pnpm install` first before initial use); it also detects and starts the blog dev server (`pnpm dev`) and automatically shuts it down on exit |
| `pnpm momo ...` | Run the `momo` command, e.g. `pnpm momo update` |


## 📚 References

* [Astro](https://astro.build/)
* [Fuwari](https://github.com/saicaca/fuwari)
* [Tyndall](https://github.com/moyuin-aka/tyndall-public)
* [astro-koharu](https://github.com/cosZone/astro-koharu)
* [Design System](https://flowersink.com/design)

> Made with 💓 by Motues
