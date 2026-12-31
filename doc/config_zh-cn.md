# Momo 配置指南

## 配置文件一览

| 文件 | 作用 |
| --- | --- |
| `src/config.ts` | **主要配置入口**：站点信息、主题开关、个人资料、License、友链、多语言与各页面的 Cover 文案 |
| `src/content.config.ts` | 文章 frontmatter 与碎碎念日期的 schema（只有在新增/修改字段时才需要改动） |
| `src/i18n/` | 界面文案翻译（除 Cover 之外的部分） |
| `src/types/` | 上述配置的 TypeScript 类型定义 |

## `src/config.ts`

### `siteConfig`

* `title`: 网站的标题
* `subTitle`: 网站的副标题；**留空时浏览器标签栏（以及 RSS 标题）只显示 `title`**，不会出现多余的 ` - ` 分隔符
* `description`: 站点描述，作为 meta description / og:description 的兜底文案。可以写成一个字符串（所有语言共用），也可以按语言写成对象（`{ "zh-cn": "...", en: "..." }`），推荐后者，否则英文页会沿用中文描述
* `rootSiteUrl`: 网站的根地址，用于生成 SEO 与社交分享的绝对链接；`astro.config.mjs` 的 `site` 默认取该值
* `favicon`: 网站的图标
* `logo`: 左上角 Logo，**默认关闭**（关闭时显示站点标题文字）；顶栏与移动端抽屉同时生效
    * `enable`: 是否用自定义 Logo 替代站点标题
    * `image`: 图片路径，以 `/` 开头相对 `public/` 目录，否则相对 `src/` 目录（如 `assets/logo.svg`）；支持 png / jpg / webp / gif / ico / svg
    * `text`: 是否在图片旁保留站点标题文字（默认 `false`，只显示图片）；图片缺失或读不出来时自动退回文字
    * SVG 会直接内联进页面，写 `fill="currentColor"` 就能跟随深浅色主题、并在照片封面上自动变白；位图按原色显示。Logo 高度跟随标题字号（约 1.2em），不需要单独调尺寸
* `pageSize`: 每页显示的文章数量
* `toc`
    * `enable`: 是否启用目录
    * `depth`: 目录的深度
* `blogNavi`
    * `enable`: 是否启用博客底部的页面导航
* `relatedPosts`
    * `enable`: 是否在文章底部列出 3 篇相关文章，**默认关闭**；按同分类与标题 / 描述词重叠推荐同语言文章，始终排除草稿、私密文章与当前文章，数量不足时用最近发布补齐
* `readingPrefs`
    * `enable`: 是否在悬浮菜单显示「阅读设置」面板，**默认关闭**；可用 ± 步进或直接输入调整正文字号（12–24px）、行高（1.4–2.4em）、文章页正文宽度（480–1000px，默认 776px）、字间距（0–0.2em）与段间距（0.4–2em），选择正文字体（宋体 / 系统黑体 / 系统楷体），并切换首行缩进、两端对齐与代码块自动换行；偏好保存在浏览器 localStorage，由首屏内联脚本提前恢复
* `readingMemory`
    * `enable`: 是否记录文章阅读进度，并在再次打开文章时于页面底部弹出「继续上次阅读」提示（滑动超过一定距离自动隐藏，可跳转或选择不再显示），**默认关闭**；关闭后不记录进度也不显示提示，已有的本地记录会保留，重新开启后仍可使用；前进 / 后退时由滚动恢复接管，不会重复提示
* `externalLink`
    * `enable`: 点击站外链接时是否先弹出确认框（「继续前往 / 留在本站」，默认开启）；同一根域名下的子域名（如 `www.example.com` 之于 `example.com`）不算站外，中键 / Ctrl 点击、`download` 链接与 `mailto:` / `tel:` 不拦截
* `comments`
    * `enable`: 是否启用评论功能
    * `platform`: 评论平台，`default` 使用 Momo-backend，也支持 `twikoo`
    * `backendUrl`: 后端的地址
* `analytics`
    * `enable`: 是否启用网站统计，**默认开启**；关闭后页面不输出任何统计脚本，也不为统计域名做 `dns-prefetch` / `preconnect`
    * `script`: 插入 `<head>` 的完整统计脚本，可以写多条 `<script>`；默认是 Umami，换成 Plausible / Google Analytics / 百度统计等时整段替换即可，标签属性（`defer`、`data-website-id` 等）原样输出
    * `spaPageView`: 站内换页后是否补报一次 PV，**只对 Umami 生效**（调用 `window.umami.track()`）。swup 只替换正文容器，统计脚本不会重新执行；自定义脚本自己处理了换页上报时请关闭，避免重复计数
    * > 脚本只在首次进入站点时加载一次；留空 `script` 等同关闭统计
* `memos`
    * `enable`: 是否启用碎碎念，**默认关闭**；关闭时不生成 `/memos/` 页面，顶栏也没有入口，站点地图不收录
    * `provider`: 数据源，`local`（构建期读取 `src/content/memos/`，可在 CMS 编辑）或 `memos-api`（浏览器运行时请求自建 Memos，只读）；接入其它平台时填新 provider 的 `name`，见下文「碎碎念（memos）」
    * `options`: `memos-api` 的配置（`apiUrl` / `filter` / `pageSize` / `token` 等）；token 建议改用环境变量 `MEMOS_TOKEN`，详见下文「碎碎念（memos）」
* `theme`
    * `AOS`: 是否启用入场动画（滚动显现，自研实现）
    * `LQIP`: 是否启用 LQIP 低质量图片占位
    * `PhotoSwipe`: 是否启用图片灯箱模式
    * `readingProgress`: 是否在文章页顶部显示 2px 阅读进度条（跟手更新，`prefers-reduced-motion` 下不做过渡）
    * `themeReveal.enable`: 深浅色切换是否播放「从按钮扩散的圆形揭示」动画（默认关闭）。新主题以主题按钮所在位置为圆心铺满视口；浏览器不支持 View Transitions（Firefox < 144、Safari < 18）或系统开启「减少动态效果」时直接切换
    * `imageCollage.enable`: 自动折叠开关：开启后正文连续放置的 3 张及以上图片自动合成一组（2 张保持原样）；关闭后只是不再自动折叠。显式 `:::collage` / `:::stack` 语法不受这个开关与 `style` 影响，始终生效
    * `imageCollage.style`: 没有加 `:::` 样式框的连续多图默认用哪种样式：`collage` 为网格拼图，`stack` 为堆叠轮播（默认 `collage`）；显式语法按容器名选择，不读取这个字段
    * `imageCollage.maxColumns`: 网格拼图每行最多放几张图片（2 - 6，默认 4，自动折叠与显式 `:::collage` 都生效）；实际每行张数会按图片数量自动选择，最后一行的图片自动补满整行
    * `imageCollage.stack.ratio`: 堆叠轮播卡片比例（CSS `aspect-ratio`，默认 `4 / 3`，如 `1 / 1`、`16 / 9`；自动折叠 stack 与显式 `:::stack` 共用）
    * `imageCollage.stack.desktopSides`: 桌面端中间图片两侧各显示几张（0 - 3，默认 2）
    * `imageCollage.stack.mobileSides`: 移动端中间图片两侧各显示几张（0 - 2，默认 1）
    * `imageCollage.stack.cardWidth`: 桌面端中间卡片宽度（CSS 长度 / `clamp()`，默认 `clamp(190px, 52%, 380px)`）
    * `imageCollage.stack.mobileCardWidth`: 移动端中间卡片宽度（CSS 长度 / `clamp()`，默认 `clamp(190px, 64%, 340px)`）
    * `postCard.imageMode`: 首页文章卡片封面样式，`top` 为图片在内容上方，`background` 为图片作为卡片背景
    * `photoCover.enable`: 是否启用照片封面（首页第 1 页：整屏照片做背景，`Cover.title` 与 `Cover.subTitle` 居中并放大显示、叠一层黑色蒙版；向下滚动时标题平滑落回它自己的位置、字号缩回常规大小、颜色回到主题色。**其余所有页面**（分页第 2 页起、归档 / 关于 / 友链 / 文章）都会铺一层很淡的照片作为整页背景）
    * `photoCover.image`: 照片路径，以 `/` 开头相对 `public/` 目录，否则相对 `src/` 目录（如 `assets/cover.jpg`）；留空时按关闭处理。
    * `photoCover.mask`: 照片上黑色蒙版的浓度（0 - 1，默认 0.5），保证白色标题清晰，随滚动逐渐消退；照片很亮（日出、天空之类）时可以调高到 0.6 - 0.7
    * `overlayScrollbars.enable`: 是否用 [OverlayScrollbars](https://kingsora.github.io/OverlayScrollbars/) 替换浏览器默认的整页滚动条（悬浮样式，可自动隐藏）；关闭后回退到 `scrollbar.css` 里的原生滚动条样式
    * `overlayScrollbars.autoHide`: 滚动条什么时候隐藏，`never` 一直显示、`scroll` 滚动时才显示、`move` 指针移到页面上或滚动时显示、`leave`（默认）指针离开页面且不滚动时隐藏
    * `overlayScrollbars.size`: 滚动条粗细（像素，默认 8）；写在 `<html>` 的内联 CSS 变量上，改这里即时生效
    * > 接入范围是**整页滚动条 + 搜索结果列表**；代码块、目录面板、移动端导航横滑这些仍是浏览器原生滚动条（样式在 `src/styles/scrollbar.css`，已手工对齐成与悬浮滚动条一致的观感）
* `expressiveCode`
    * `enable`: 是否启用 [Expressive Code](https://expressive-code.com/)（
    * `theme`: 代码块的 Shiki 主题名，如 `one-dark-pro`（默认）、`github-dark`、`vitesse-dark`；深浅色模式共用同一套主题

> 后端项目参考 [Momo-backend](https://github.com/Motues/Momo-Backend) 进行部署，一定需要按照要求进行配置，尤其是跨域的域名认证

### `profileConfig`

* `avatar`: 头像，相对 `src/` 目录；以 `/` 开头时相对 `public/` 目录
* `name`: 名字，展示在页脚
* `description`: 描述，用于 SEO
* `indexPage`: 个人页面首页，展示在页脚
* `startYear`: 建站年份，用于页脚的版权年份区间

### `licenseConfig`

* `enable`: 是否启用 License，展示在文章的最后
* `name`: License 名称
* `url`: License 的 URL

CMS 的许可协议分区提供常用协议下拉（CC 系列、MIT、Apache 2.0、GPL 等），选中后自动填入 `name` 和 `url`，也可以选择「自定义」后手动修改。协议卡片右侧的图标会根据 `name` / `url` 自动识别：CC 系列统一使用 Creative Commons 图标，MIT、Apache、GPL、BSD、MPL、Unlicense 等使用对应图标，无法识别时使用通用许可图标。

### `friendLinkConfig`

* `name`: 友链名称
* `avatar`: 友链图标
* `url`: 友链 URL
* `description`: 友链描述，不需要时填空字符串

在 CMS 配置页删除友链时，整项会以 `// ` 注释保留在 `src/config.ts` 中；被注释的友链仍会以灰色显示在友链列表下方，点击「恢复」并保存即可取消注释还原。

### `i18nConfig`

* `defaultLanguage`: 默认语言，同时决定 `astro.config.mjs` 的 `defaultLocale`（默认语言不会出现在 URL 前缀中）
* `supportedLanguages`: 支持的语言列表，同时决定 `astro.config.mjs` 的 `locales`
* `translations`: 各语言的 **Cover 文案**
    * `translations["zh-cn"].Cover` / `translations["en"].Cover`
    * `Cover.title`: 各页面的大标题，包含 `home`、`archive`、`about`、`friends`、`memos`
    * `Cover.subTitle`: 各页面的副标题，同上；其中 `archive` 支持 `{count}` 占位符，会自动替换为文章总数

## 国际化（i18n）

国际化相关文件位于 `src/i18n/`：

* `key.ts`：`Translation` 接口，是翻译结构的唯一来源
* `language/zh-cn.ts`、`language/en.ts`：各语言的界面文案，字段必须与 `Translation` 一一对应
* `translation.ts`：`i18nit(lang)` 返回 `t(key, params)` 翻译函数，支持 `{name}` 形式的参数替换，缺失时回退默认语言

**各个页面的 Cover 文案（`cover.title` / `cover.subTitle`）已经移动到 `src/config.ts` 的 `i18nConfig.translations` 中**，`src/i18n/language/*.ts` 会直接引用它，因此修改首页、归档、关于、友链、碎碎念页的大标题和副标题时，请改 `src/config.ts`，不需要再改语言文件。

## 碎碎念（memos）

碎碎念默认关闭。把 `siteConfig.memos.enable` 改成 `true` 后，构建时才会生成 `/memos/` 与 `/en/memos/` 页面，顶栏出现「碎碎念」入口，站点地图也会收录；关闭时这些都不存在，直接访问该地址会得到 404。

数据源由 `siteConfig.memos.provider` 决定：

* `local`（默认）：构建期读取 `src/content/memos/`，可以用 CMS（`pnpm cms` → 顶栏「碎碎念」）新建 / 编辑 / 删除
* `memos-api`：浏览器运行时请求自建 [Memos](https://usememos.com/) 实例，新增内容不需要重新构建，也不在 CMS 里显示（只读）

### 本地 Markdown 数据源（`provider: "local"`）

* 内容放在 `src/content/memos/`，**一个 Markdown 文件一条**，文件名 `YYYY-MM-DD.md` 就是发布时间；同一天有多条时依次用 `YYYY-MM-DD-2.md`、`YYYY-MM-DD-3.md`（CMS 会自动命名），也可以在 frontmatter 里写 `date` 覆盖；文件名以 `_` 开头的会被忽略
* 列表按发布时间从新到旧排列，同一天按文件名后缀从大到小
* 正文和文章一样支持全站 Markdown 语法（提示块、图片、音乐卡片、注音等）；图片放在 `src/content/memos/images/`，正文里写成 `./images/xxx.jpg`（CMS 的碎碎念编辑器可以直接上传图片）
* 卡片显示日期、字数与阅读时间；正文超过约 240px 会自动折叠，可展开 / 收起，禁用 JavaScript 时完整显示
* 两种语言共用同一批碎碎念（不按语言区分）；页面标题与副标题在 `i18nConfig` 的 `Cover.title.memos` / `Cover.subTitle.memos` 里改
* 碎碎念暂不进入站内搜索：每条正文单独渲染，搜索锚点 id 会在同一页里重复

### 接入自建 Memos（`provider: "memos-api"`）

```ts
memos: {
    enable: true,
    provider: "memos-api",
    options: {
        apiUrl: "https://memos.example.com", // 实例地址，也可以写成带 /api 的地址
        filter: 'visibility == "PUBLIC"', // 默认值；新版 Memos 可以加 parent == null 排除评论
        pageSize: 50, // 默认 50
        maxPages: 10, // 最多加载多少页，默认 10
        // token: "...", // 不建议写进仓库，优先用环境变量 MEMOS_TOKEN
    },
},
```

* 页面打开时只请求第一页（`GET {apiUrl}/api/v1/memos`，`pageSize` 默认 50），后续页面点击「加载更多」逐页请求，按 `nextPageToken` 翻页，最多 `maxPages` 页（默认 10）；切换页面会中止未完成的请求，回到 `/memos/` 时先用会话内缓存的页面渲染，不重复请求。适用于 Memos v0.22+ 的 API
* 鉴权：优先读环境变量 `MEMOS_TOKEN`，没有时用 `options.token`。**运行时模式下 token 一定会随页面公开**，请使用只读 / 可随时撤销的专用 token；不填 token 则匿名请求（需要实例开启公开访问）。跨域请求还要求实例允许当前站点的来源
* 隐私：默认只请求 `visibility == "PUBLIC"` 的碎碎念。如果服务器不支持 `filter`（旧版本返回 400），会自动退化为不带 filter 拉取，并在浏览器里只保留 PUBLIC 的条目
* 远程正文在前端用 marked + DOMPurify 渲染，只支持基础 Markdown / GFM（标题、列表、链接、图片、代码块、行内代码等）；**KaTeX、Typst、Expressive Code、`::github`、`::music`、`::video`、注音、折叠 / 彩虹 / 高亮等 Momo 扩展语法不支持**，会按普通文本显示。需要完整语法时请使用 `local`
* 远程碎碎念是只读的，不在 CMS 的「碎碎念」页显示；新增 / 修改请到 Memos 实例里操作

### 接入其它平台

数据源被抽成了一层适配器（`src/utils/memos/provider.ts`）：

* 构建期数据源：实现 `loader()`（返回 Astro 的 content loader），把它登记到 `MEMO_PROVIDERS`
* 运行时数据源：把 `mode` 设为 `'runtime'`，在页面脚本里自行取数与渲染（参考 `src/utils/memos/runtime.ts`）
* 最后把 `src/config.ts` 里的 `memos.provider` 改成它的 `name`，需要的话把 API 地址 / token 放进 `memos.options`

构建期数据源的示例（远程 Markdown 用 `renderMarkdown()` 预渲染）：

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

> 构建期数据源在**构建时**拉取：构建机需要能访问对应平台，平台不可用会直接导致构建失败。运行时数据源则要求访客的浏览器能访问实例。

## 文章 frontmatter

文章 frontmatter 的 schema 在 `src/content.config.ts`。除必需的 `title`、`pubDate`、`slugId` 外，还可以使用：

* `pubDate`：发布日期，支持旧版 `YYYY-MM-DD`，也支持精确到秒的 `YYYY-MM-DD HH:mm:ss`（带时间时建议加引号，避免 YAML 按 UTC 解析）；前台文章日期仍只显示到日，排序与 SEO 使用完整时间
* `updatedDate`：最后修改时间（可选），格式同 `pubDate`；CMS 每次保存修改后自动更新，在文章页的许可卡片中展示为「最后更新于」，并用于 SEO 的 `article:modified_time`、结构化数据 `dateModified`、站点地图和 RSS 的最后更新时间
* `draft`：草稿，生产构建不输出
* `description`：文章摘要，用于列表与 SEO
* `image`：封面图，相对文章目录（如 `./cover.jpg`）或以 `/` 开头的 public 路径
* `category`：分类
* `pinTop`：置顶权重，越大越靠前
* `password`：访问密码。
