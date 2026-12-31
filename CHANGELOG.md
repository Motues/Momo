# 更新日志 · Changelog

本文件按版本倒序记录每次发布的内容。中文版在前，英文版紧随其后；本次发布没有内容的分区整块省略。

版本与 `package.json` 的 `version` 一致。

## Unreleased Change

#### 新增功能

- CMS 编辑器从媒体库选图时可分组浏览并引用其他文章的图片，自动生成相对当前文章的引用路径（封面选图仍只列本文与 public 图片）。

### English

#### Added

- The CMS editor's media picker now lists images from other posts grouped by post and inserts a relative reference to the current post (cover selection still lists only this post and public images).

## [26.12.31]

#### 新增功能

- 文章底部新增相关文章列表，按同分类与标题 / 描述词重叠推荐 3 篇同语言文章，可用 `siteConfig.relatedPosts.enable` 开启（默认关闭）。
- 悬浮菜单新增阅读设置面板，可调整正文字号、行高、正文宽度、字间距、段间距、字体、首行缩进、两端对齐与代码块自动换行，可用 `siteConfig.readingPrefs.enable` 开启（默认关闭）。
- Markdown 新增 `:::collage` / `:::stack` 显式图片容器，连续 3 张及以上图片可按 `siteConfig.theme.imageCollage.style` 自动折叠为网格拼图或堆叠轮播，CMS 预览同步支持。
- 音乐卡片支持网易云、QQ 音乐、酷狗、酷我与千千音乐，并新增悬浮播放器、播放列表与上下首切换。
- Markdown 新增 `::video{url="..." title="..." ratio="16 / 9"}` 视频嵌入指令，支持 B 站、YouTube、Vimeo、TikTok、Instagram、X 与常见视频直链，无法识别时保留外链兜底；CMS 的「在线视频」弹窗可直接解析并插入该指令。
- 订阅源新增 Atom 与 JSON Feed（`/atom.xml`、`/feed.json` 及对应语言版本）。
- 新增可配置的站点统计 `siteConfig.analytics`，可整段替换统计脚本并选择站内换页后是否补报 PV（仅 Umami 生效），关闭后不输出脚本与预连接。
- CMS 媒体库支持图床上传，可把图片上传到 S3 兼容存储（R2 / MinIO / OSS）、兰空图床或 PicGo 风格自定义接口并返回外链，配置只保存在本地且可用环境变量覆盖。
- CMS 媒体库与编辑器支持视频：可上传、替换、移动、重命名、查询引用与扫描未引用视频，编辑器可从媒体库插入 HTML5 视频，视频可拖动进度条播放。
- CMS 新增编辑历史与回收站，文章、媒体与碎碎念删除后可恢复，编辑器同时提供离开保护、紧急草稿与保存冲突处理。
- 文章日期支持精确到秒（`YYYY-MM-DD HH:mm:ss`），并新增自动维护的最后修改时间 `updatedDate`，用于文章页、SEO、站点地图与 RSS。
- 许可卡片新增最后更新时间；CMS 许可协议提供常用协议预设，卡片图标会按协议名称或 URL 自动识别。
- 评论组件同步 Momo-Backend 最近更新：支持 Turnstile / hCaptcha / Cap 第三方人机验证、置顶、精选、博主赞角标、评论哈希锚点定位与深层回复自动展开。
- 新增 `pnpm momo check` 检查文章 frontmatter、slugId 唯一性、翻译覆盖、图片与链接、未引用图片及发行说明一致性；`pnpm momo audit --max-increase` 支持按基线检查体积增长预算。
- 终端脚本与 CMS 界面支持中英文切换：终端可用 `pnpm momo lang` 或 `MOMO_LANG`，CMS 可在顶栏切换界面语言。
- 移动端归档页新增分类筛选浮窗。
- 文章页新增阅读进度记忆：开启 `siteConfig.readingMemory.enable` 后记录阅读进度，再次打开文章时在页面底部弹出「继续上次阅读」提示（滑动超过一定距离自动隐藏，可跳转或选择不再显示），不干扰前进 / 后退滚动恢复；默认关闭。
- Markdown 新增半透明主题色渐变高亮语法 `^^文字^^`，支持嵌套，CMS 预览同步支持且在工具栏下划线后新增高亮按钮。
- CMS 首页新增近 52 周写作热力图（综合每日字数与文章数）以及宽屏下两列的最近文章布局。
- CMS 配置页保存前新增逐行 diff 预览，并支持查看历史快照与一键回滚（回滚前自动备份当前配置）。

#### 体验优化

- 正文特殊样式按功能拆分为独立文件并按页面实际用到的语法加载，减少无关页面加载的样式。
- 站内搜索在空闲时预取当前语言索引，开发环境也支持站内搜索。
- 归档页年份折叠动画时长随列表高度调整；换页加载动画改为主题色轨迹环，支持淡入淡出与减弱动效。
- 按钮与链接的按下反馈统一为只改变颜色或描边、不再缩放位移，导航与语言菜单的悬停动画更自然。
- 私密文章锁面板与 `:::encrypt` 加密块统一为居中的锁卡片，包含图标、标题、说明与密码表单。
- 文章底部导航在缺少上一篇或下一篇时布局更均衡。
- 无障碍改进：浮窗、搜索与灯箱完善键盘焦点管理与关闭后的焦点归还，归档、卡片与时间补全读屏语义。
- CMS 配置页支持关键词搜索并联动目录，配置项增加最小 / 最大 / 步进约束与内联校验，图片路径字段可从媒体库选图。
- CMS 编辑器支持正文 / 完整文章与桌面 / 手机视口预览，编辑区新增行号，工具栏链接可搜索已发布文章，下拉选项直接应用并支持撤销重做，日期时间改用下拉选择。
- CMS 编辑器底栏支持调整编辑区字号，可步进、直接输入或重置，选择自动记忆，行号随字号重新对齐。
- CMS 列表页在会话内保留筛选与排序，主题按钮改为按「跟随系统 → 浅色 → 深色」循环切换，文章信息弹窗底部可直接保存。
- CMS 媒体库与编辑器交互优化：工具栏控件高度统一，预览增量更新会执行新增脚本并刷新社交嵌入。
- 评论回复框打开后自动聚焦、按 Esc 关闭，并补齐评论区的无障碍属性。
- CMS 视频上传上限从 512MB 调整为 100MB，并在媒体库与上传流程中明确提示视频原样保存、建议先转码 / 压缩。

#### 问题修复

- 修复移动端连续行内代码撑宽页面的问题。
- 修复点击代码块复制按钮导致页面元素错位的问题。
- 修复 CMS 顶栏宽度不足与媒体详情弹窗消失的问题。
- 修复构建步骤 `--dist` 路径解析不统一的问题。
- 修复 `pnpm momo update` 更新时会删除 `cms/AGENTS.md` 的问题。
- 修复发布包解压时可能接受绝对路径的安全问题。
- 修复构建期访问 `localStorage` 导致报错的问题。
- 修复页脚设计规范图标被裁剪并去除多余留白的问题。
- 修复 `pnpm momo new` 新建文章的日期使用 UTC 而非本地时间的问题。
- 升级 domutils 与 serialize-javascript 修复依赖中的高危安全问题。

#### 其他变更

- 站点图标默认改用 SVG（`public/favicon/favicon.svg`），`siteConfig.favicon` 同步更新。
- 站点与 CMS 预览共用同一份 Markdown 管线定义，保证两边的语法输出一致。
- 构建后自动清理产物中的注释；搜索索引与 LQIP 生成增加磁盘缓存。
- 新增 `pnpm test` 与 `pnpm check` 脚本，补充仓库与 CMS 的单元测试、类型检查与语法检查，并新增 `@astrojs/check` 开发依赖。
- 移除未使用的 `ProfileConfig.links` 字段。
- 同步更新 README、配置文档、设计文档与 Markdown 示例文章。
- 本次改动涉及配置文件 `src/config.ts`（新增 `relatedPosts`、`readingPrefs`、`readingMemory`、`analytics`，扩展 `imageCollage` 的 `style` / `stack` 并更新默认 favicon）、`astro.config.mjs`、`src/content.config.ts`（新增 `updatedDate`，`pubDate` 支持精确到秒）与 `src/i18n/`，覆盖后请按提示合并并运行 `pnpm install`。

### English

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

## [26.12.10]

#### 新增功能

- 新增自定义 Logo，开启 `siteConfig.logo.enable` 后可用图片替代顶栏左上角的站点标题，支持明暗主题与移动端抽屉，图片缺失时自动退回标题文字。
- 新增深浅色圆形扩散切换动画，开启 `siteConfig.theme.themeReveal` 后点击主题按钮时新主题以按钮为圆心铺满视口，不支持 View Transitions 或开启减少动态效果时直接切换。
- 评论同步 Momo-Backend 最新更新：支持按后端返回的排序项排序并记住访客选择，后端开启点赞时显示点赞按钮并乐观更新。
- CMS 顶栏与编辑页新增主题按钮，可在「跟随系统 / 浅色 / 深色」间选择并记住，实时预览同步所选主题。

#### 体验优化

- 头部导航、主题提示、灯箱工具条、代码块复制按钮与 Mermaid 工具条统一使用毛玻璃底，按下可交互元素时只改变颜色并统一时长。
- 代码块复制按钮在悬停、键盘聚焦与触屏设备上常显，单行无标题代码块垂直居中，复制成功后叠出绿色对勾反馈。
- Mermaid 图表卡片新增「代码 / 图表」切换，代码视图收起缩放工具，宽图在窄屏下保留设计宽度并可横向滑动。
- 评论主表单与回复表单共用一套校验规则并在表单内联提示、聚焦第一个非法字段。
- CMS 配置页重排为一行一个配置项，按主题分组并支持悬停查看完整说明，图片路径字段可从媒体库选图。
- CMS 开关统一为一个整行可点击的控件，配置页与文章信息弹窗共用。
- GitHub 卡片把语言与协议改为点分隔的一行，许可卡片的长链接与作者名可以换行，窄屏下不再撑破卡片。

#### 问题修复

- 修复跳转到父评论时高亮范围过大的问题，高亮现在只落在作者 / 时间一行并渐隐。

#### 其他变更

- 根目录的 `build.mjs` 移到 `script/build.mjs`，构建收尾脚本移到 `script/build/`，`pnpm build` 用法不变，直接调用 `node build.mjs` 的脚本需改路径。
- 更新涉及配置文件 `src/config.ts`（新增 `siteConfig.logo` 与 `siteConfig.theme.themeReveal`）与 `src/i18n/`，覆盖后按提示合并；依赖未变，不必重跑 `pnpm install`。
- 设计规范、README、关于页与示例页同步更新。

### English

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

## [26.12.6]

#### 新增功能

- 新增碎碎念（Memos）页面 `/memos/` 与 `/en/memos/`，开启 `siteConfig.memos.enable` 后生成，支持本地 Markdown 与自建 Memos 实例两种数据源，卡片显示日期、字数与阅读时间；碎碎念暂不进入站内搜索。
- 正文中的 `mermaid` 代码块会在浏览器渲染为图表并跟随深浅色重绘，支持缩放、拖拽平移与浮动查看器，渲染失败时保留源码。
- 站内搜索支持拼音与首字母检索，输入 `zhang`、`zg` 或整串拼音都能命中，无结果时按 TF-IDF 相似度推荐文章并回退到最近发布。
- CMS 新增碎碎念页面，可新建、编辑、删除、上传图片并实时预览；发布日期改用自研日历，支持多种日期格式并拒绝非法日期。

#### 体验优化

- 目录高亮改为缓动追到列表 1/3 处，目标中途变化只更换终点，手动滚动目录时立即停止跟随。
- 首屏更轻：引用块字体、图片灯箱与 `:::encrypt` 解锁脚本只在需要的页面加载，搜索弹窗逻辑改为交互或深链时再加载，悬浮目录定位器与归档筛选测量也更省。
- 灯箱顶栏改为跟随主题色的圆角卡片，代码块复制按钮统一使用圆角。

#### 问题修复

- 修复在最后一个配置成员后追加配置时逗号位置错误的问题。
- 修复一页存在多个正文容器时灯箱与入场动画只处理一个的问题。
- 修复在媒体弹窗里拖选文字并在遮罩上释放时误关闭弹窗的问题。
- 修复 RSS 正文套用站点样式表的问题，订阅器不再加载站点 CSS。
- 修复未启用外链提示时仍下载弹窗脚本的问题。
- 修复归档页折叠年份后展开箭头不可见的问题。

#### 其他变更

- 更新涉及配置文件 `astro.config.mjs`、`src/config.ts`（新增 `siteConfig.memos` 与各语言 Cover 文案）、`src/content.config.ts`（新增 `memos` 集合）与 `src/i18n/`，覆盖后按提示合并；新增 `mermaid` 与 `pinyin-pro` 依赖，需运行 `pnpm install`。

### English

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

## [26.12.3]

#### 新增功能

- 新增私密文章：在 frontmatter 写 `password` 即可加密整篇正文，未解锁时卡片、归档、上下篇与 404 统一显示「需要密码访问」，搜索、RSS、站点地图与结构化数据均不收录。
- 新增正文局部加密 `:::encrypt{password="..."}`，可只锁住正文中的一段内容，解锁后原地展开并恢复块内标题。

#### 体验优化

- 直接打开 `/rss.xml` 不再显示裸 XML，改为频道信息加文章卡片并跟随系统深浅色。
- CMS 编辑页改为三段式顶栏，文章信息收进弹窗，封面缩略图可直接打开媒体库，实时预览改为增量打补丁且正文样式与线上一致。
- CMS 使用体验改进：`pnpm cms` 自动拉起并在退出时关闭博客 dev 服务，正常日志只写进 `.momo/*.log`；删除友链改为按行注释并可取消注释恢复；配置页右侧目录收起后不再变窄；分类下拉可搜索并直接新建。
- 页脚署名链接改为悬停展开下划线，搜索结果高亮的标题去掉圆角背景。

#### 问题修复

- 修复 CMS 选图弹窗、下拉菜单与提示互相遮挡层级的问题。

#### 其他变更

- 归档页与目录交互改用原生脚本实现，不再依赖 Svelte hydration（分类筛选、按年折叠、目录高亮与自动滚动行为保持不变）。
- 环境要求提高到 Node >= 24 并升级依赖；`pnpm momo` 与构建脚本的终端输出改为对齐表格与步骤序号，非 TTY 和 `NO_COLOR` 下退化为纯文本；Release 页面不再附带源码 zip。
- 更新涉及配置文件 `astro.config.mjs`（新增正文加密插件）、`src/content.config.ts`（新增 `password`，仅空白字符视为未设置）与 `src/i18n/`，覆盖后按提示合并；需要 Node >= 24，并运行 `pnpm install` 更新依赖。

### English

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

## [26.11.29]

#### 新增功能

- 新增外链提示：点击站外链接时先弹出确认框，可选择「继续前往」或「留在本站」，同一根域名的子域名不算站外；默认开启，可用 `siteConfig.externalLink.enable` 关闭。
- 归档页可按年折叠：年份标题变为按钮，可收起 / 展开该年的文章列表。
- CMS 编辑页的实时预览支持直接拖动图片调整顺序（带插入位置提示与 `Ctrl+Z` 撤回）。

#### 体验优化

- CMS 媒体库可在「博客顺序 / ID 顺序」之间切换分组，选图时一次可插入多张；`pnpm cms` 启动后自动用默认浏览器打开后台。

#### 问题修复

- 修复 CMS 顶栏导航在切页时左右跳动的问题。

#### 其他变更

- 更新涉及配置文件 `src/config.ts`（新增 `siteConfig.externalLink`）与 `src/i18n/`（新增外链提示文案），覆盖后按提示合并。

### English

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

## [26.11.25]

#### 新增功能

- CMS 媒体库支持粘贴外链直接生成 Markdown，图片详情可统一替换、移动、重命名、删除并查看被哪些文章引用。
- CMS 新建文章弹窗可一次填写标题、路径、语言与分类，分类既可选已有也能直接输入新的。

#### 体验优化

- CMS 上传改为图床式弹窗，支持拖拽 / 多选图片、拖动压缩质量并实时预估体积；上传目标按文章列表默认顺序排列且下拉可搜索标题或目录。
- 搜索弹窗移除分类筛选与搜索历史，保留按文章聚合、命中段落跳转与无结果时推荐最近文章。

#### 问题修复

- 修复图片引用查询未按完整路径匹配，导致不同文章目录下同名图片互相算引用的问题。
- 修复评论区表情按钮与输入框左边缘未对齐的问题。
- 修复友链头像加载失败时未回退到内置默认头像的问题（从站内切换进入友链页时同样生效）。

### English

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

## [26.11.23]

#### 新增功能

- 站内搜索全面升级：索引在构建期按语言生成，不再依赖 Pagefind，支持中文分词、中英混排与整段长句，结果按文章聚合并可跳到命中段落，支持分类筛选、搜索历史与无结果推荐，`/` 或 `?q=` 可直接打开。
- 文章页顶部新增 2px 阅读进度条，可用 `siteConfig.theme.readingProgress` 关闭。
- RSS 输出全文并按语言各一份（`/rss.xml` 与 `/en/rss.xml`），站内链接与图片转为绝对地址。
- 站点描述支持按语言配置（`siteConfig.description`）。
- CMS 新增媒体库（浏览文章与 `public` 图片、上传自动压缩按内容去重、复制 Markdown、重命名与删除）与文章列表批量操作（改分类 / 置顶 / 草稿 / 删除 / 导出 ZIP）。

#### 体验优化

- 卡片与文章封面改为按屏幕宽度加载的响应式图，首屏封面提前预加载，未被引用的图片不再生成产物；KaTeX 样式只在含公式的页面加载。
- 结构化数据补上面包屑、关于页与站内搜索，站内链接统一带尾斜杠，线上不再多一次跳转。
- 无障碍改进：顶栏按钮、图片灯箱、移动端抽屉与分页的读屏文案跟随语言，打开抽屉或灯箱时焦点锁在内部并在关闭后归还原处，404 页提供最近文章与随机一篇入口。
- 列表与图片拼图改为逐行浮出并轻微错开，滚动触发线更靠下，矮屏不再提前截断正文。

#### 问题修复

- 修复折叠代码块展开后无法再次收起的问题。
- 修复卡片悬停时描边与阴影的过渡问题。
- 修复脚注与页内锚点的平滑滚动问题。

#### 其他变更

- 更新涉及配置文件 `src/config.ts`（新增 `description` 与 `theme.readingProgress`）与 `src/i18n/`，覆盖后按提示合并；依赖中已移除 Pagefind，运行 `pnpm install` 即可。

### English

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

## [26.11.21]

#### 新增功能

- 新增设计规范页（`/design` 与 `/en/design`），集中展示全站颜色、字号、间距、圆角、动效与组件用法，数值直接读取样式文件，页脚图标可作为入口。

#### 体验优化

- 全站颜色、字号、间距、圆角、阴影与动效时长统一到同一套设计变量，深浅色对比度重新校准，CMS 实时预览的正文色板同步跟随。
- 卡片与正文的入场动画改为内置实现，不再依赖 AOS，站内换页后照常播放，关闭动画或禁用 JavaScript 时内容直接可见。
- 链接蓝与深色模式下的链接色重新取值，提示块四种语义色统一，移动端断点统一为 776px。

#### 其他变更

- 精简站点配置：移除 `faviconSvg`、`appleTouchIcon`、`manifest`、`defaultOgImage`、`twitterSite` 等选项，站点图标继续使用 `favicon`，无封面的页面不再输出默认分享图。
- 本次改动涉及 `src/config.ts`（删除上述选项）与依赖（移除 AOS），覆盖后请执行 `pnpm install`；其余配置保留自己的版本。

### English

#### Added

- Added a design reference page (`/design`, English `/en/design`) gathering the site's colors, type sizes, spacing, radii, motion and component usage, with values read straight from the stylesheets and an entry from the footer icon.

#### Improved

- Colors, type, spacing, radii, shadows and motion timings now come from one set of design tokens, with contrast recalibrated in light and dark mode and the CMS preview palette following the site.
- Card and prose entrance animations use a built-in implementation instead of AOS, keep working after in-site navigation, and show content immediately when animations are off or JavaScript is disabled.
- The link blue and its dark-mode counterpart were re-picked, the four callout colors unified, and the mobile breakpoint consistently set to 776px.

#### Other changes

- Leaner site config: removed `faviconSvg`, `appleTouchIcon`, `manifest`, `defaultOgImage` and `twitterSite`; the site keeps using `favicon`, and pages without a cover no longer emit a default share image.
- This release modifies `src/config.ts` (delete those options if you set them) and the dependencies (AOS removed) — keep your own version of everything else and run `pnpm install` after overwriting.

## [26.11.19]

#### 体验优化

- 表情包改为「先用缓存、后台校验」：打开评论区立即显示缓存，缓存超过 6 小时才在空闲时静默校验，内容变化才更新；面板新增手动刷新按钮。
- CMS 编辑页与实时预览的滚动不再互相干扰，预览重绘后保持位置；工具栏新增「引用」与「自定义引用」，插入链接 / 图片 / 注音后光标落在参数位置。

#### 问题修复

- 修复颜文字中的 HTML 实体（如 `&quot;`）被原样显示、深色主题下表情面板文字发黑，以及某个表情来源失败时整块变成错误提示的问题。
- 修复不支持 `screen.isExtended` 的浏览器（Firefox / Safari 等）人机验证被误判失败的问题，成功与失败提示色统一跟随主题。
- 修复自定义头像源不可达或 Gravatar 被屏蔽时评论头像破图的问题，自动回退到内置默认头像。

#### 其他变更

- 更新涉及配置文件 `src/i18n/`（新增 `comments.emojiRefresh` 文案），覆盖后按提示合并。

### English

#### Improved

- Emoji packs now use cache first with background revalidation: the panel shows cached emoji immediately, checks the source quietly when idle after 6 hours and updates only when content changed; a refresh button in the panel header pulls the latest on demand.
- The CMS editor and live preview no longer fight over scrolling and the preview keeps its position when rebuilt; the toolbar gained "Quote" and "Custom quote", and inserting a link / image / ruby text leaves the cursor at the parameter.

#### Fixed

- Fixed HTML entities such as `&quot;` in text emoticons displaying literally, emoji panel text turning black in dark mode, and a failing emoji source turning the whole panel into an error.
- Fixed human verification failing on browsers without `screen.isExtended` (Firefox, Safari and others), and unified the success / failure hint color with the theme.
- Fixed broken comment avatars when a custom avatar source is unreachable or Gravatar is blocked, falling back to the built-in default avatar.

#### Other changes

- This release modifies `src/i18n/` (new `comments.emojiRefresh` string) — merge it as prompted.

## [26.10.24]

#### 新增功能

- 评论支持多个表情来源：后端可按顺序配置多个表情包地址，并发生成后合并到同一面板，某个来源失败时其余表情照常可用并提示重试。

#### 体验优化

- 评论提示改为当前语言的页面内提示并区分网络异常，加载中改用旋转图标，已休眠的评论链接不再可点击而是弹窗说明原因。
- 页面更轻更快：归档页不再内嵌整篇正文（431 KB → 78 KB），卡片与文章封面改为按屏幕宽度加载的响应式图（首张封面 396 KB → 61 KB），目录面板空闲时再初始化，滚动事件合并到一帧一次。
- 全站动效节奏统一：导航指示条、卡片入场、按钮按压、抽屉与搜索弹窗、灯箱开合共用同一套时长与回弹曲线，按压按钮有轻微回弹反馈，切页更快。

#### 问题修复

- 修复表情面板的显示错位问题。
- 修复手机端图片灯箱双指缩放时手指轻微抖动改变缩放、双指放缩后误触发前后切图的问题，整体灵敏度也放缓。

#### 其他变更

- 更新涉及配置文件 `src/i18n/`（评论新增 `comments.networkError` / `comments.emojiPartial` / `comments.linkDormantTip` 文案），覆盖后按提示合并。

### English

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

## [26.10.16]

#### 新增功能

- 评论区新增表情面板：评论框与每个回复框左下角都有表情按钮，支持图片表情与颜文字，点击插入光标处，表情以 `:名称:` 短代码保存并在正文中渲染为小图。
- `momo update` 支持用 `--commit <分支/标签/SHA>` 直接同步某个提交（如 `pnpm momo update --commit main`），`--check` / `--dry-run` 无需下载即可列出差异。

#### 体验优化

- 表情面板只在打开时联网：表情包地址由评论后端下发，未配置时不显示按钮，浏览器直接取包并缓存 7 天，仅浏览评论不会增加第三方请求，评论中的表情直接从本地缓存显示。
- 域名未通过验证时会明确提示原因（当前域名未通过验证，请在本站页面内评论），不再只显示笼统的验证失败。

#### 其他变更

- 更新涉及配置文件 `src/i18n/`（评论新增表情面板与域名校验文案），覆盖后按提示合并；表情面板需要评论后端支持（[Momo-Backend](https://github.com/Motues/Momo-Backend)）。

### English

#### Added

- Added an emoji panel to the comment area: the comment box and every reply box have an emoji button in the lower-left corner supporting image emoji and text emoticons, inserted at the cursor and stored as `:name:` shortcodes that render as small inline images.
- `momo update` can sync a specific commit with `--commit <branch/tag/SHA>` (for example `pnpm momo update --commit main`), and `--check` / `--dry-run` list differences without downloading an archive.

#### Improved

- Emoji packs go online only when the panel opens: the URL comes from the comment backend (no button when unset), the browser fetches it directly and caches for 7 days, visitors who only read comments make no extra third-party requests, and emoji in comments render from the local cache.
- Domains that fail verification now get a clear reason ("this domain is not authorised, please comment from the original site page") instead of a generic verification failure.

#### Other changes

- This release modifies `src/i18n/` (comment emoji and domain-verification strings) — merge them as prompted; the emoji panel requires comment backend support ([Momo-Backend](https://github.com/Motues/Momo-Backend)).

## [26.10.10]

#### 体验优化

- 评论无感验证升级为 HashWX（WebAssembly）工作量证明、多线程并行求解，并新增随机小程序的「环境质询」，验证更快、脚本伪造更难，访客仍无需点选图片或输入验证码（本次需同步升级评论后端）。
- 验证失败提示区分「浏览器版本过低，不支持验证」与「验证服务版本过旧，请联系博主升级」，不再一律显示验证失败。
- CMS 配置页新增悬浮目录栏，右侧列出各配置分区，点击平滑滚动并自动高亮，可随时收起，窄窗口默认收起；「主题与动效」按语义分组。
- CMS 下拉框换成自研组件，外观与站内统一，不再被工具栏或弹窗裁切，贴近底部时向上展开，支持键盘与触屏操作。
- CMS 编辑页支持自动保存：每 60 秒保存有改动的文章并在顶栏显示「已自动保存 HH:MM」，不弹窗、不重建编辑器，光标与撤销记录不受影响。

#### 问题修复

- 修复图片灯箱关闭时缩略图已滚出视口就闪退的问题，改为朝其方向飞回；打开灯箱聚焦关闭按钮不再把页面顶上几像素。
- 修复搜索弹窗打开时页面滚动未锁住、滚轮穿透到后方页面的问题。

#### 其他变更

- 更新涉及配置文件 `src/i18n/`（评论新增 `comments.verifyUnsupported` / `comments.verifyBackendOutdated` 文案），覆盖后按提示合并；所用 HashWX 组件以 LGPL-3.0 分发，来源与许可证见 `THIRD_PARTY_NOTICES.md`。

### English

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

## [26.10.8]

#### 新增功能

- 评论支持无感验证：评论后端开启后，访客在后台静默完成人机校验即可提交评论，无需点选图片或输入验证码；前端无需配置，后端未开启时行为与之前一致。
- `pnpm momo update` 自动挑选最快的下载源：并行探测 GitHub 直连与公共镜像并按实测速度选择，超时或镜像返回错误时自动换源，可用 `--mirror <镜像前缀>` 或 `MOMO_MIRROR` 指定，`--mirror direct` 强制直连，下载显示单行进度。

#### 体验优化

- 重新调整蓝色：浅色链接色改为明亮的主题蓝，蓝色「底色压字」与「链接文字」拆成两套颜色，深色模式蓝底白字对比度由 2.48:1 提升到 7.22:1，脚注跳转高亮改为淡蓝底。
- 桌面端导航胶囊毛玻璃更透，底色由 65% 降到 15%。
- 首页滚动箭头去掉圆形描边与底色，只留放大的呼吸式箭头，悬停时放大并带白色柔光。

#### 问题修复

- 修复评论区安全问题：作者主页链接只放行 `http` / `https` / `mailto` 协议，历史数据中的 `javascript:` 链接不再可点击；预览与正文统一经 DOMPurify 消毒。
- 修复浏览器禁用站点存储（无痕 / 隐私模式）时评论报错中断的问题，草稿与输入框照常工作。
- 修复提交评论后列表被整块「正在加载评论...」顶掉的问题，改为静默刷新。
- 修复关闭图片灯箱后飞向打开时缩略图的问题，改为飞回当前正在看的那张；修复手机与触摸设备上代码块复制按钮放大常显的问题；修复右下角悬浮菜单毛玻璃等弹出动画结束才出现的问题。

#### 其他变更

- 更新涉及配置文件 `src/i18n/`（评论新增 `comments.verifying` / `verifySuccess` / `verifyFailed` / `verifyRetry` / `adminKey` / `adminKeyPlaceholder` 文案），两份 README 同步更新，覆盖后按提示合并。

### English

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

## [26.10.1]

#### 新增功能

- 新增照片封面：首页第 1 页用整屏照片做背景并叠加可调黑色蒙版，滚动时标题平滑回落；分页第 2 页起与归档、关于、友链、文章页铺一层很淡的照片背景，模糊底图构建期自动生成。
- 站内跳转改用 swup 接管客户端路由，保留淡入淡出观感并新增悬停预取与前进 / 后退回到原位置，换页时顶栏、页脚与搜索弹窗不再重建。
- 主页面滚动条改用 OverlayScrollbars，悬浮在内容之上并可自动隐藏，支持拖动手柄与点击轨道跳转，深浅色跟随主题；搜索结果列表同样使用。

#### 体验优化

- 桌面端导航胶囊改版：顶部只留文字与当前页色块，吸顶后淡入描边与毛玻璃，照片封面下随滚动进度平滑过渡。
- 移动端侧边栏支持当前页高亮与分类筛选，分类标签可点选筛选归档页，再点一次取消。
- 正文链接样式优化：下划线更细并略微上提，悬停时连同下划线变为主题蓝，新标签页链接的箭头图标缩小并跟随链接变色。

#### 问题修复

- 修复一批客户端换页暴露的问题：浏览器后退失效、换页后顶栏字体闪烁、目录与顶栏高亮不同步以及控制台告警等。

#### 其他变更

- 新增配置项 `siteConfig.theme.photoCover` 与 `siteConfig.theme.overlayScrollbars`，在 `src/config.ts` 或 CMS 的「主题与动效」中均可修改，并新增文案 `button.scrollDown`。
- `pnpm momo update` 会顺带清理新版本中已移除的旧文件（加 `--no-delete` 可只覆盖不删除），`pnpm momo clean` 补上 `node_modules/.astro`，`pnpm momo doctor` 会提示残留的 `<ClientRouter />`。
- 更新涉及配置文件 `astro.config.mjs`（客户端换页改用 swup）、`src/config.ts`（两个新主题开关）与 `src/i18n/`（新文案 `button.scrollDown`），覆盖后按提示合并。

### English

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

## [26.9.29]

#### 新增功能

- 新增新标签页链接语法：链接后紧跟 `{target="_blank"}` 即在新标签页打开，并在链接后追加右上箭头图标；只识别 `target` / `rel` / `class` 属性，`rel` 始终保留 `noopener` / `noreferrer`，链接里只有图片时不加图标。

#### 体验优化

- 正文链接样式重做：日常显示细实线下划线，悬停时连同下划线变为主题蓝并略微透明，链接颜色跟随所在容器。
- 图片灯箱缩放优化：桌面端打开默认 86%（移动端 100%），双击 / 切图 /「默认比例」统一回到该基准，飞入飞回按未缩放原始框计算，放大状态下切图不再先跳回默认比例。

#### 其他变更

- `src/plugins/` 下的 remark / rehype 插件全部由 `.mjs` 改为 `.ts`，插件间相对导入需要显式 `.ts` 扩展名，CMS 预览由 Node 原生加载 `.ts`，因此需要 Node ≥ 22.18。
- 移除已废弃的 `script/newpost.js` 与 `pnpm newpost` 脚本，新建文章请改用 `pnpm momo new` 或 CMS。
- 更新涉及 `astro.config.mjs`（插件 import 改为 `.ts`）与 `package.json`（新增类型开发依赖并移除 `newpost` 脚本），覆盖后运行 `pnpm install`，并删除 `src/plugins/` 里残留的 `.mjs` / `.js` 文件。

### English

#### Added

- Added new-tab link syntax: put `{target="_blank"}` right after a link to open it in a new tab with an arrow icon; only `target` / `rel` / `class` are recognised, `rel` always keeps `noopener` / `noreferrer`, and links containing only an image get no icon.

#### Improved

- Reworked content link styling: a thin solid underline turns theme blue with slight transparency on hover, and the link colour follows its container.
- Image lightbox zoom improvements: it opens at 86% on desktop (100% on mobile), double-click / switching images / "default scale" return to that baseline, fly-in and fly-out use the unscaled rect, and switching images while zoomed no longer jumps back to the default scale first.

#### Other changes

- All remark / rehype plugins under `src/plugins/` moved from `.mjs` to `.ts`, relative imports between plugins need an explicit `.ts` extension, and the CMS preview loads `.ts` natively in Node, so Node ≥ 22.18 is required.
- Removed the obsolete `script/newpost.js` and `pnpm newpost` script; create posts with `pnpm momo new` or the CMS instead.
- This release modifies `astro.config.mjs` (plugin imports use `.ts`) and `package.json` (new type dev-dependencies, `newpost` script removed) — overwrite them, run `pnpm install`, and delete leftover `.mjs` / `.js` files in `src/plugins/`.

## [26.9.27]

#### 体验优化

- 图片拼图行高改为按行计算：由该行宽高比最大的图片决定并完整显示，同行其它图片按该高度裁切。
- 拼图不再显示图片下方的图注，灯箱改为读取图片的 `title` 作为说明文字。
- 拼图在构建时读取图片宽高比：相对路径与 `/public` 路径直接读文件，网络图片只抓头部字节（最多 512 KB、超时 5 秒、并发 6），失败时用同行其它图片定行高。
- 图片灯箱支持缩小到 50%，到达 50% 或 800% 时对应按钮置灰。

#### 问题修复

- 修复封面图片使用大写后缀（如 `.JPG`）时找不到图片的问题。

#### 其他变更

- `pnpm momo update` 不再更新 `.github`、`.vscode`、`.idea`。
- 本次更新仅修改 `astro.config.mjs`（拼图新增 `public` 目录定位），直接覆盖即可。

### English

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

## [26.9.26]

#### 新增功能

- 新增连续图片自动拼图：正文中连续放置的多张图片自动排成网格，点击仍由灯箱打开大图。
- 新增 `pnpm momo audit` 命令，用于统计构建产物的首屏开销。

#### 体验优化

- 前端流畅度优化：优化首页阻塞样式表，修复事件监听器成倍累积与客户端跳转后入场动画失效的问题。
- `pnpm momo update` 改为基于 GitHub Release 更新，不再依赖本地 git，并保留你自己的文章、图片与 `src/config.ts`。
- CMS 的「网站配置」页新增拼图开关与每行上限。

#### 其他变更

- 更新涉及配置文件 `src/config.ts`（新增 `theme.imageCollage` 字段），更新时需要添加新字段；其余文件直接覆盖即可。

### English

#### Added

- Added automatic image collage: consecutive images in the content are laid out as a grid and still open full size in the lightbox.
- Added the `pnpm momo audit` command to measure the first-paint cost of a build.

#### Improved

- Front-end smoothness: reduced the home page's blocking stylesheet and fixed the listener pile-up and entrance animations dying after client-side navigation.
- `pnpm momo update` is now release-based, no longer depending on local git, and keeps your own posts, images and `src/config.ts`.
- The CMS "Site config" page gained the collage switch and per-row limit.

#### Other changes

- This release modifies `src/config.ts` (new `theme.imageCollage` field); add the field when updating and simply overwrite everything else.

## [26.9.25]

#### 新增功能

- 代码块改用官方 Expressive Code 集成，支持标题栏、行高亮、diff 标记、行号、折叠代码段与复制按钮，开关与代码主题在 `siteConfig.expressiveCode` 中配置。
- 图片灯箱改为自研实现，不再依赖 `photoswipe`，支持滚轮 / 按钮 / 双击 / 双指缩放、拖拽平移、方向键或滑动切换与 Esc 关闭，开合带飞入飞出动画。
- CMS 新增「网站配置」页面（`#/config`），可可视化修改 `src/config.ts`。
- SEO 增强：支持 canonical、hreflang 多语言对照、Open Graph / Twitter Card、结构化数据、`sitemap.xml` 与 `robots.txt`。

#### 其他变更

- 归档页改为服务端渲染。
- 更新涉及 `astro.config.mjs`、新增配置文件 `ec.config.mjs` 与 `src/config.ts` 的 `siteConfig.expressiveCode` 字段，并调整依赖（新增 `astro-expressive-code`、移除 `photoswipe`），更新时需添加字段并运行 `pnpm install`。

### English

#### Added

- Code blocks switched to the official Expressive Code integration with title bars, line highlighting, diff markers, line numbers, collapsible sections and a copy button; the switch and code theme live in `siteConfig.expressiveCode`.
- The image lightbox is now self-built without `photoswipe`, with wheel / button / double-click / pinch zoom, drag to pan, arrow-key or swipe switching, Esc to close and fly-in / fly-out animations.
- The CMS gained a "Site config" page (`#/config`) for editing `src/config.ts` visually.
- SEO improvements: canonical, hreflang, Open Graph / Twitter Cards, structured data, `sitemap.xml` and `robots.txt`.

#### Other changes

- The archive page is now server-rendered.
- This release modifies `astro.config.mjs`, adds the new `ec.config.mjs` and `siteConfig.expressiveCode` in `src/config.ts`, and changes dependencies (adds `astro-expressive-code`, removes `photoswipe`) — add the fields and run `pnpm install` when updating.

## [26.9.10]

#### 新增功能

- 新增命令行工具 `pnpm momo`，支持备份配置、恢复、更新等功能。

#### 体验优化

- 统一配置文件 `config.ts` 管理默认语言、支持语言与各页面 Cover 文案。
- 404 页面重新设计，页脚图标间距微调。
- 更新 CMS 管理后台，文章列表列宽可按内容自适应。

#### 问题修复

- 修复 CMS 读取文章信息缓慢的问题。

#### 其他变更

- 统一工具函数命名方式。
- 本次更新包含破坏性配置变更：`src/config.ts` 新增 `i18nConfig` 与 `rootSiteUrl`，`src/i18n/language/*.ts` 删除原 `cover` 字段改从 `src/config.ts` 引用，`astro.config.mjs` 的 `site` 与 `i18n` 改为引用 `src/config.ts` 的配置；升级后需清除 `node_modules`、`.astro`、`dist` 并重新运行 `pnpm install`（可执行 `pnpm momo clean --all`）。

### English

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

## [26.8.15]

#### 其他变更

- 项目从 Astro 5 升级至 Astro 7，旧版本已归档到 `v5` 分支并不再维护。
- Astro 7 要求 Node.js ≥ 22（建议使用 24 LTS），升级后需清除本地缓存（如 `node_modules`）才能重新编译和预览。
- 本次更新修改了配置文件 `content.config.ts` 与 `astro.config.mjs`；升级后遇到问题欢迎提交 issue。

### English

#### Other changes

- Upgraded the project from Astro 5 to Astro 7; the old version is archived on the `v5` branch and no longer maintained.
- Astro 7 requires Node.js >= 22 (24 LTS recommended); after upgrading, clear the local cache (such as `node_modules`) before compiling and previewing again.
- This update modifies `content.config.ts` and `astro.config.mjs`; if you encounter any issues after upgrading, feel free to open an issue.

## [26.8.12]

#### 新增功能

- 首页文章卡片支持两种图片展示样式，并适配移动端。

#### 问题修复

- 修复单语言情况下语言选择按钮被隐藏的问题。

#### 其他变更

- 更新涉及配置文件 `config.ts`（新增 `theme.postCard` 字段），更新时需要添加新字段。

### English

#### Added

- Home page post cards support two image display styles and are adapted for mobile.

#### Fixed

- Fixed the language selector button being hidden in single-language mode.

#### Other changes

- This release modifies `config.ts` (new `theme.postCard` field); add the field when updating.

## [26.6.2]

#### 新增功能

- 评论组件支持博主徽章标识与管理员评论，支持分页加载更多评论与多条回复折叠。
- 新增脚注样式支持。

#### 体验优化

- 优化部分界面样式。

#### 问题修复

- 修复页面切换时的颜色闪烁问题。

#### 其他变更

- 更新涉及配置文件 `src/i18n/`（新增 `comments.verificationRequired` 等字段），其余字段保持不变，只需添加新字段。

### English

#### Added

- The comment component supports author badges and admin comments, paginated loading of more comments and collapsible multi-reply threads.
- Added footnote style support.

#### Improved

- Polished several UI styles.

#### Fixed

- Fixed colour flickering during page transitions.

#### Other changes

- This release modifies `src/i18n/` (adds fields such as `comments.verificationRequired`); other fields are unchanged, just add the new fields.

## [26.5.6]

#### 新增功能

- 新增 LQIP 低质量图像占位符功能。
- 新增 `++下划线++` Markdown 语法支持。
- 新增样式配置选项。

#### 其他变更

- 更新涉及 `astro.config.mjs`（引入 `remarkLqip` 插件）与 `config.ts`（新增 `theme.LQIP` 等字段），更新时需要添加新字段。

### English

#### Added

- Added LQIP low-quality image placeholders.
- Added the `++underline++` Markdown syntax.
- Added style configuration options.

#### Other changes

- This release modifies `astro.config.mjs` (adds the `remarkLqip` plugin) and `config.ts` (adds `theme.LQIP` and other fields); add the new fields when updating.

## [26.5.3]

#### 新增功能

- 新增评论回复预览功能。

#### 问题修复

- 增强评论内容安全性。
- 修复 `astro.config.mjs` 的类型错误。

#### 其他变更

- 更新涉及配置文件 `astro.config.mjs`（修改 `AdmonitionComponent` 导入方式），需要同步修改对应改动。

### English

#### Added

- Added comment reply preview.

#### Fixed

- Strengthened comment content security.
- Fixed a type error in `astro.config.mjs`.

#### Other changes

- This release modifies `astro.config.mjs` (changed how `AdmonitionComponent` is imported); make the corresponding change.

## [26.4.27]

#### 新增功能

- 评论系统支持 Markdown 语法。

#### 其他变更

- 更新涉及配置文件 `src/i18n/`（新增 `comments.write` 等字段），其余字段保持不变，只需添加新字段。

### English

#### Added

- The comment system now supports Markdown syntax.

#### Other changes

- This release modifies `src/i18n/` (adds fields such as `comments.write`); other fields are unchanged, just add the new fields.

## [26.4.21]

#### 新增功能

- 新增 AOS 动效开关配置。
- 评论系统支持 Twikoo。

#### 其他变更

- 更新涉及配置文件 `config.ts`（新增 `theme.AOS` 与 `comments.platform` 字段），更新时需要添加新字段。

### English

#### Added

- Added the AOS animation switch.
- The comment system now supports Twikoo.

#### Other changes

- This release modifies `config.ts` (new `theme.AOS` and `comments.platform` fields); add the new fields when updating.

## [26.4.15]

#### 新增功能

- 新增文章置顶功能。

#### 问题修复

- 修复部分样式问题。

#### 其他变更

- 更新音乐卡片 API 地址。
- 更新涉及配置文件 `astro.config.mjs` 并新增依赖 `@iconify-json/fluent`，需要添加对应字段并运行 `pnpm install`。

### English

#### Added

- Added post pinning.

#### Fixed

- Fixed some styling issues.

#### Other changes

- Updated the music card API URL.
- This release modifies `astro.config.mjs` and adds the `@iconify-json/fluent` dependency — add the corresponding fields and run `pnpm install`.

## [26.4.7]

#### 体验优化

- 调整选中文本的颜色。

#### 问题修复

- 修复翻译错误。

#### 其他变更

- 更新音乐卡片 API 地址。
- 更新涉及配置文件 `src/i18n/language/en.ts`（修改 `themeInfo.system` 字段），其余字段保持不变，只需修改变化字段。

### English

#### Improved

- Changed the selected text colour.

#### Fixed

- Fixed translation errors.

#### Other changes

- Updated the music card API URL.
- This release modifies `src/i18n/language/en.ts` (changes the `themeInfo.system` field); other fields are unchanged, only modify the changed field.

## [26.3.29]

#### 体验优化

- 优化评论在移动端的样式。

#### 问题修复

- 修复归档页面分类菜单样式错位的问题。

#### 其他变更

- 更新评论数据结构，适配新版本评论后台。
- 更新涉及配置文件 `src/i18n/`（新增 `comments.replyTo` 字段），其余字段保持不变，只需添加新字段。

### English

#### Improved

- Improved the comment styling on mobile.

#### Fixed

- Fixed the misaligned category menu on the archive page.

#### Other changes

- Updated the comment data structure to support the new comment backend.
- This release modifies `src/i18n/` (adds the `comments.replyTo` field); other fields are unchanged, just add the new field.

## [26.3.17]

#### 体验优化

- 评论头像改为圆形。
- 调整部分组件的边距。

#### 其他变更

- 更新涉及配置文件 `src/i18n/`（新增 `themeInfo` 字段），其余字段保持不变，只需添加新字段。

### English

#### Improved

- Comment avatars are now circular.
- Adjusted spacing in several components.

#### Other changes

- This release modifies `src/i18n/` (adds the `themeInfo` field); other fields are unchanged, just add the new field.

## [26.3.11]

#### 新增功能

- 首次发布版本 `26.3.11`。

#### 体验优化

- 优化移动端体验并统一网站色彩。

#### 其他变更

- 更新涉及配置文件 `src/i18n/`，建议使用最新版本并修改 `cover.title` 与 `cover.subtitle` 字段为自己的信息。

### English

#### Added

- Initial release `26.3.11`.

#### Improved

- Optimized the mobile experience and unified the site colour scheme.

#### Other changes

- This release modifies `src/i18n/`; use the latest version and update the `cover.title` and `cover.subtitle` fields with your own information.
