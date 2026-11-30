# Momo CMS

一个极简的本地 CMS 管理后台，用于直接管理 Momo 博客的文章内容（`src/content/blog/**/*.md`）。

## 快速开始

```bash
# 1. 安装依赖（cms 是 pnpm workspace 成员，根目录安装即可）
pnpm install

# 2. 启动 CMS（根目录执行）
pnpm cms
```

启动后访问 **http://localhost:5188**（单端口，前端与 API 由 Hono + Vite 一体提供，支持 HMR）。

> 启动完成后 Vite 会用系统默认浏览器自动打开该地址（`cms/vite.config.ts` 的 `server.open`），不需要再手动复制链接；不想被打开时用 `BROWSER=none pnpm cms`（跨平台写法见 Vite 文档）。

> 保存文章即直接写入博客内容目录，博客 dev server（`pnpm dev`）会实时热更新。

> `pnpm cms` 会**顺带检测并拉起博客 dev**（根目录的 `script/cms.mjs`）：`http://localhost:4321` 没在跑就自动 `pnpm dev`，CMS 不等它就绪（首次约 15s），就绪后终端只打一行提示并预热一次首页，所以编辑页右上角的「在博客中打开」不用再自己先开 dev server；退出 CMS（Ctrl+C / 关终端）只关掉**自己拉起的**那个，另一个终端里手动开的 `pnpm dev` 不动。**博客 dev 的输出默认不进终端**，全部写进 `.momo/blog-dev.log`（启动失败时会把末尾贴出来）；想在终端直接看就加 `--blog-logs`（或 `CMS_BLOG_LOGS=1`）。跳过自动拉起用 `pnpm cms --no-blog` 或 `CMS_NO_BLOG=1`。

## 功能

- **概览页**（`#/`）：文章总数 / 已发布 / 草稿 / 置顶 / 分类数 / 正文总字数统计，分类分布条形图，语言版本覆盖（中英双语），最近文章列表
- **新建文章弹窗**（列表页 / 概览页右上角，`src/pages/new-article.ts`）：标题（必填）/ 路径（留空按 `yyyy/yyyy-mm-dd` 生成）/ 语言 / 分类一次填完即创建并直接进编辑器；分类用自研**可输入下拉**（`createComboSelect`），既能从已有分类里选，也能直接输入新分类；标题与分类随模板一起写进 frontmatter（`POST /api/articles` 接收 `{ path, lang, title?, category? }`），不再创建后再补一次保存。Enter 创建、Esc / 点遮罩关闭，关闭后焦点回到「新建文章」按钮。
- **网站配置页**（`#/config`）：`src/config.ts` 的可视化编辑器（站点信息、阅读与目录、外链提示、评论、主题、个人信息、许可协议、国际化、各语言 Cover 文案、友链列表；支持增删与上下移动友链），可展开查看文件源码；右侧**悬浮目录栏**（贴住表单右边缘，只列分区，点击平滑滚动到位、滚动时自动高亮当前分区，可收起，窄窗口默认收起）；「主题与动效」按语义分组、组间用浅色横线分隔；保存时**只改写真正改动过的字段**，文件里的注释与排版保持不变
- **文章列表**（`#/list`）：搜索、分类筛选、草稿/已发布筛选、语言徽章；支持**卡片 / 表格**两种视图模式（localStorage 记忆选择）与**多种排序**（默认置顶+日期 / 发布日期升降序 / 标题 / 路径 / 分类，中文按拼音排序）；表格**列宽按内容自动分配**（宽裕时按内容比例铺满整行，狭窄时压缩标题/路径并保底最小宽度，窗口变化自动重算），表格右侧**行内操作**（置顶/取消置顶、草稿/发布切换、删除）
- **批量操作**（列表页）：默认**关闭**，列表里没有任何多选框；顶部「批量操作」按钮开启后才显示批量操作条与卡片/表格多选框（表格多选列也随开关出现/消失），再点「退出批量」清空选中并收起。批量操作条支持全选当前筛选结果、改分类（含「未分类」）、置顶 / 取消置顶、设为草稿 / 发布、批量删除（二次确认并显示数量）与**导出 Markdown**（ZIP，包含每篇文章的全部语言版本）；没有选中时动作按钮禁用。操作成功后局部刷新列表，失败项逐条列出并保持选中以便重试；切换筛选 / 视图后选中集合只保留当前可见项
- **媒体库**（`#/media`）：统一浏览 `src/content/blog/**` 与 `public/**` 下的图片，按文章目录（blog）或目录（public）分组，显示相对路径、宽高、大小与修改时间；blog 分组顺序可在**博客顺序**（置顶优先 → 发布日期倒序，与文章列表默认排序一致）与 **ID 顺序**（文章路径字母序）之间切换，选择记在 localStorage。上传采用**图床式弹窗**：选择目标文章（图片统一保存到 `<文章目录>/images/`，引用写作 `./images/xxx.png`）或 public 目录后，把图片拖进弹窗（也可点击选择、或在弹窗里粘贴外链直接生成引用），逐张显示上传状态与可复制的 Markdown；目标文章列表与文章列表页的默认顺序一致（置顶优先、发布日期倒序），下拉面板顶部带搜索框（同时匹配标题与目录）；**压缩质量可在弹窗里拖动滑块调整（40-100，默认 82），并按同一套 sharp 参数实时预估压缩后大小（总大小 / 单张节省比例）**；上传仍会压缩长边 > 2400px 的图片并按内容 sha256 跨同 scope 去重。**卡片本身不再放操作按钮**：点缩略图 / 卡片打开大图详情，详情里统一提供复制 Markdown / alt / 路径、原路径替换、移动到其他博客或 public 目录（会提示受影响的引用文件，但不会自动改写引用）、重命名与删除。其它已有能力包括搜索、**批量选择删除**、**未引用图片扫描清理**（扫描 `src/**` 与根目录配置后列出可确认删除的图片）
- **编辑器从媒体库选图**：Markdown 工具栏的「媒体库」与封面图旁的「媒体库」都会打开选图弹窗；「本文图片 / public 图片」两个标签只列出当前文章目录与 `public` 下的图片（本文没有图片时提示先去媒体库上传/移动）。**正文选图默认开启「多选」**：点选多张后点「插入 N 张」，按点选顺序一次写入正文（多张之间空一行）；关掉「多选」则恢复点一张即插入并关闭。封面选图不支持多选，点击即回填封面（选中文字会作为单张图片的 alt）
- **Markdown 编辑器**：正文源码在左、**实时预览**在右（防抖 500ms），整页固定在 100vh、两栏各自内部滚动（顶栏与工具栏永远可见）。**预览是增量更新**：首次加载后不再重写 `srcdoc`，只把新正文 HTML 打补丁进现有文档，所以输入时不会整篇闪一下重载（详见下方「预览的增量更新」）。编辑区上方是**单行 icon 工具栏**（hover 才出文字提示 + 语法示例）：加粗 / 斜体 / 下划线 ｜ 链接 / 图片 / 媒体库 ｜ 引用（`> `）/ 自定义引用（`:::quote`）｜ 行内代码 / 代码块 ｜ 行内公式 / 块公式 ｜ 提示块，随后「更多」菜单收 **Typst / GitHub / 音乐 / 注音 / 折叠 / 彩虹** 6 个博客专属语法。**链接与提示块都是拆分按钮**：主按钮用当前模式插入、箭头换模式（链接可选是否带 `target="_blank"`，提示块可选 note / tip / important / caution / warning），下拉菜单锚在整颗按钮上，面板左边与按钮左边对齐；支持选中文本包裹与光标定位
- **文章信息弹窗**：frontmatter 不再占左侧栏，改成顶栏「文章信息」icon 打开的弹窗（标题 / 发布日期 / 分类 / slugId / 封面 / 描述 / 草稿 / 置顶），**封面带缩略图**，点缩略图即可从媒体库换图；修改即时写入编辑器，关掉弹窗后记得保存文章
- **顶栏三段式**：左（返回 icon + 文章标题 + `草稿` / `已发布` / `置顶` 小标签 + 路径）、中（语言版本 tabs）、右（未保存状态 + 文章信息 / 打开博客 / 打开文件夹 / 预览开关 / 删除 / 保存）；除了「未保存」提示，**全部是 icon 按钮**（hover 出提示），保存是唯一的蓝色实心按钮
- **预览里拖拽调整图片顺序**：右侧预览中，连续放置的多张图片（拼图组）可以直接按住拖动重排；拖动时**其它图片一律不动**，只在目标位置显示插入标记（目标格子描边 + 插入侧竖线），松手后按新顺序改写左侧 Markdown 里这几段 `![]()`、预览立即重绘，并标记未保存（保存/自动保存后生效；拖完可直接 **Ctrl+Z** 一步撤回这次换位）。悬停在组内图片上会出现抓手光标与「拖动排序」提示；拖动中 Esc 可取消，触屏需长按起拖。只改图片本身的先后，不移动图片之间的空行、不动图片文件与媒体库
- **自动保存**：编辑页每 60 秒自动写盘一次（`EditorPage.ts` 的 `AUTOSAVE_INTERVAL`），只在「有改动且没有保存在进行」时保存；提示做在顶栏（`已自动保存 HH:MM`），不弹 toast，也**不重建界面**（`navigate` 会重建编辑器、丢掉光标与撤销栈），只有 slugId 改名真的移动了文件夹时才静默对齐地址栏
- **完整自定义语法预览**：与博客渲染管线一致（见下方语法表）
- **多语言版本**：同路径 `zh-cn.md` / `en.md` 标签页切换，可新建缺失的语言版本
- **在文件夹中打开**：文章编辑页右上角按钮，用系统默认的文件管理器打开当前文章所在文件夹（Windows `explorer.exe` / macOS `open` / Linux `xdg-open`）
- **slugId**：文章/评论标识元数据（如 `momo/xxx`），与文件夹位置解耦，保存时**不会**改变文件夹；仅当 slugId 与当前文件夹路径一致（CMS 新建的文章）且被修改时才整体移动文件夹
- **封面图上传**：图片直接保存到文章文件夹，自动填写 `image: ./xxx.png`
- **删除保护**：删除前二次确认，未保存内容离开页面时提醒
- **深色模式**：跟随系统

## 技术架构

```
cms/
├── package.json          # 独立 workspace 包（依赖：hono、@hono/vite-dev-server、sharp、unified 插件链…）
├── vite.config.ts        # devServer 插件：Hono 应用作为 SSR 入口，单端口一体运行
├── index.html            # SPA 外壳
├── server/               # Hono 服务端（Node ESM，由 Vite SSR 加载）
│   ├── index.mjs         # 应用入口：/api/* 路由 + SPA 回退 + 静态资源
│   ├── store.mjs         # 博客文章文件统一读写层（CRUD / slugId 元数据 / 分类统计 / 解析缓存）
│   ├── articles.mjs      # GET/POST/PUT/DELETE /api/articles/*
│   ├── config-file.mjs   # src/config.ts 的解析与「只改写改动字段」的写回（保留注释）
│   ├── config.mjs        # GET/PUT /api/config：站点配置可视化编辑
│   ├── reveal.mjs        # POST /api/reveal：用系统文件管理器打开文章文件夹
│   ├── preview.mjs       # POST /api/preview：复用博客全部 remark/rehype 插件
│   ├── preview-images.mjs # 预览图片分组标注：data-cms-gid / idx + 对应正文的字符区间
│   ├── preview-drag.js   # 预览内联的图片拖拽排序脚本（微信朋友圈式）
│   ├── preview-sync.js   # 预览内联的滚动同步 + 增量更新脚本（新正文打补丁进现有文档，不重建）
│   ├── upload.mjs        # POST /api/upload：封面图上传（multipart）
│   ├── meta.mjs          # GET /api/meta：分类统计
│   ├── stats.mjs         # GET /api/stats：概览页统计（字数 / 语言覆盖 / 最近文章）
│   ├── media.mjs         # /api/media：图片列表（sharp 读宽高）/ 上传压缩去重 / 压缩预估 / 删除 / 重命名 / 替换 / 移动 / 引用查询 / 未引用扫描
│   ├── batch.mjs         # /api/batch：批量改 frontmatter + 零依赖 ZIP 导出 Markdown
│   ├── blog-content.mjs  # GET /blog-content/*：文章文件夹静态资源（预览图片）
│   ├── fonts.mjs         # GET /blog-fonts/*：博客正文字体（Noto Serif SC / LXGW Bright / JetBrains Mono）
│   └── prose.css         # 预览文档自身的排版（body / 列宽）+ CMS 拖拽样式；正文样式直接内联博客的 markdown.css
└── src/                  # 前端（纯 TypeScript SPA，hash 路由，无框架）
    ├── main.ts / router.ts / api.ts / types.ts / styles.css
    ├── dom.ts / ui.ts（toast）/ select.ts（自研下拉组件：createSelect / 可输入的 createComboSelect）/ media-shared.ts（引用路径 + 弹窗工具）/ image-order.ts（拖拽排序的源码改写纯函数）
    └── pages/ OverviewPage.ts（概览）、ListPage.ts（列表：卡片/表格 + 批量模式）、
              MediaPage.ts（媒体库：网格 / 图床上传弹窗 / 批量选择 / 详情 / 替换 / 移动 / 未引用清理）、
              media-picker.ts（编辑器选图弹窗）、EditorPage.ts、
              ConfigPage.ts（网站配置）、config-toc.ts（配置页悬浮目录栏）、header.ts（顶栏导航）、
              new-article.ts（新建文章弹窗）
```

- **API 端口**：5188（唯一端口，Vite dev server 内嵌 Hono）
- **预览管线**：直接复用 `../src/plugins/*.ts`（remark-typst、remark-directive-rehype、remark-combined、admonition、github/music/quote 卡片、figure 插件）+ KaTeX，与博客 astro.config.mjs 的插件顺序一致，跳过仅构建期需要的 reading-time 与 LQIP 插件。`server/` 在 `cms/vite.config.ts` 里整体外部化，由 **Node 原生加载**，因此插件是 `.ts` 就要靠 Node 的类型擦除（**Node ≥ 22.18**）与 import 里的显式 `.ts` 扩展名。
- **预览样式与博客同源**：`server/preview.mjs` 把博客的 `src/styles/variables.css`（设计 token）与 `src/styles/markdown.css`（正文样式，含脚注）**原样内联**进 iframe（按 mtime 缓存，改完博客 CSS 不用重启 CMS），并注入一段脚本按 `prefers-color-scheme` 写 `<html data-theme>`（博客的深色规则都是 `[data-theme="dark"]`）。`prose.css` 只保留预览文档自己的排版（body / 列宽 / 关闭 `content-visibility`）与 CMS 图片拖拽样式，**不要再把 markdown.css 的规则抄进去**；只有博客靠 Tailwind 工具类 / preflight 提供的部分（图注、`hidden`、`figure` 外边距）才在那里补。字体由 `server/fonts.mjs` 从根目录 `node_modules`（`@fontsource/noto-serif-sc`、`@chinese-fonts/lxgwwenkaibright`、`@fontsource-variable/jetbrains-mono`）读出来改写 `url()` 后提供，iframe 跨源加载需要 CORS 头。
- **代码块**：使用官方 **Expressive Code**（`rehype-expressive-code`）渲染，配置与博客共用根目录 `ec.config.mjs`（折叠 / 行号插件、`defaultProps` 与中文文案），通过 `customCreateRenderer` 复用同一个渲染器（shiki 主题只加载一次）；主题与开关取自 `src/config.ts` 的 `siteConfig.expressiveCode`（用 `config-file.mjs` 的 `readConfig()` 解析，按文件 mtime 缓存，改完配置无需重启 CMS），`enable: false` 时预览退化为纯文本代码块（与博客关闭语法高亮一致）；`/api/preview` 的 `lang` 字段用于让代码块内的界面文案跟随文章语言。样式与复制 / 折叠脚本由 EC 随代码块内联注入，无需在 `prose.css` 中重复实现。

## API 一览

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/articles?q=&category=&draft=` | 文章列表（分组、筛选、搜索） |
| GET | `/api/articles/:path` | 读取文章全部语言版本 |
| POST | `/api/articles` | 新建文章 `{ path, lang?, title?, category? }`（标题缺省取路径最后一段） |
| PUT | `/api/articles/:path/:lang` | 保存 `{ data, body }`；仅当 slugId 与路径一致且被修改时移动文件夹 |
| DELETE | `/api/articles/:path` | 删除整篇文章（文件夹） |
| POST | `/api/preview` | 实时预览 `{ data, body, base, lang }` → `{ doc, html, style, imageGroups }`：`doc` 是首次加载 / 重建时写进 iframe srcdoc 的完整 HTML，`html` 是正文（增量更新时 postMessage 给 iframe 打补丁），`style` 是文档外壳（样式 / 字体 / 主题脚本）指纹（变了才重建），`imageGroups` 是正文里图片组的元数据（`gid` / 每张图的 `idx` 与在正文中的字符区间），供预览拖拽排序后精确改写源码；返回 JSON 而非 `text/html`，避免 dev server 注入 HMR 脚本 |
| POST | `/api/upload` | 上传封面图（multipart: file + path） |
| POST | `/api/reveal` | 用系统默认的文件管理器打开文章文件夹 `{ path }` |
| GET | `/api/meta` | 分类统计 |
| GET | `/api/stats` | 概览统计（总数/发布/草稿/置顶/分类/字数/语言/最近文章） |
| GET | `/api/config` | 读取 `src/config.ts`：`{ path, source, values }` |
| PUT | `/api/config` | 保存配置 `{ values }` -> `{ path, source, values, changed }`；只写回改动过的字段 |
| GET | `/api/media?scope=blog\|public&q=&order=blog\|id` | 媒体库列表，按目录分组，含相对路径 / 宽高 / 大小 / 修改时间 / alt 建议、上传目录候选与 `articles`（文章目录 + 标题，供上传弹窗选目标）；`order=blog` 按文章列表默认顺序（置顶 → 发布日期倒序）给分组排序，`order=id` 按文章路径字母序；最多 2000 个文件 |
| GET | `/api/media/file?scope=&path=` | 读取媒体库图片（缩略图 / 原图，只允许两个根目录内的图片） |
| POST | `/api/media/upload` | 上传图片（multipart: file + scope + dir + quality）：压缩后按 sha256 去重，重复时返回 `{ duplicate }`；博客图片由前端传 `<文章目录>/images` |
| POST | `/api/media/estimate` | 只预估压缩后大小（multipart: file + quality），返回 `{ size, originalSize, width, height, compressed, compressible }`，不写盘 |
| DELETE | `/api/media?scope=&path=` | 删除单张图片（路径经 safeRel 校验，禁止 `..`） |
| PATCH | `/api/media` | 重命名图片 `{ scope, path, name }`（同目录内，不会自动改文章引用） |
| POST | `/api/media/replace` | 原路径替换图片（multipart: file + scope + path）；格式不同时用 sharp 重编码，GIF / SVG / ICO 只能同格式 |
| POST | `/api/media/move` | 移动图片 `{ scope, path, targetScope, targetDir }`（跨 blog / public；不会自动改引用） |
| GET | `/api/media/refs?scope=&path=` | 该图片被哪些 Markdown 引用（`{ path, refs }`，refs 相对 `src/content`） |
| GET | `/api/media/unused?scope=` | 扫描 `src/**` 与根目录配置，返回未被引用的图片 `{ scope, total, unused }` |
| POST | `/api/batch/update` | 批量改 frontmatter `{ paths, action, value? }`；action 为 category / pin / unpin / draft / publish，返回 `{ ok, failed }` |
| GET | `/api/batch/export?paths=a,b,c` | 导出所选文章的 Markdown（含全部语言版本）为 `momo-export-YYYYMMDD-HHmm.zip` |

## 站点配置写回（`server/config-file.mjs`）

`src/config.ts` 是用户需要手工维护的文件（`pnpm momo update` 会提示手工合并），因此 CMS **不整文件重写**：

1. 内置一套极小的扫描器，直接解析源码里的对象字面量（零依赖，`cms/server` 由 Node 原生加载）；
2. 保存时把提交的配置与当前值做 diff，先逐字段、逐数组元素比较，再只替换/插入真正变化的片段——注释、引号风格（单/双引号）、缩进与字段顺序全部保留；
3. 数组只在末尾追加元素、或删除元素（不会整体重写），因此友链里的注释不会被冲掉；
4. 写回前重新解析一遍做校验，任何一个改动字段对不上就整体放弃并报错，绝不写坏文件。

改动字段增删时，只需同步 `cms/src/pages/ConfigPage.ts` 的 `buildSections()`（表单分区描述），服务端无需改动。

## 自定义语法速查（预览与博客一致）

| 语法 | 说明 |
|---|---|
| `:::note{name="提示"}`…`:::`（note/tip/important/caution/warning） | Alert 提示块（块级容器，`{name="..."}` 可选） |
| `::github{repo="owner/repo"}` | GitHub 仓库卡片 |
| `::music{id="歌曲ID"}` | 网易云音乐卡片 |
| `::quote[内容]` / `:::quote`…`:::` | 居中引用组件（两种写法等价；工具栏「自定义引用」用容器写法） |
| `$...$` / `$$...$$` | KaTeX 数学公式 |
| ```` ```typst ```` | Typst 代码块 → SVG 渲染 |
| `{中文}(zhong wen)` | 注音（Ruby） |
| `!!内容!!` | 折叠内容（hover 显示） |
| `==内容==` | 彩虹文字 |
| `++内容++` | 下划线 |
| `![标题图片](./cover.jpg)` | 图片 + figure 标题（`title` 属性作为 figcaption） |
| ` ```js title="a.js" {3} ins={4} collapse={6-9} showLineNumbers ` | Expressive Code 代码块（标题栏 / 行高亮 / diff / 行号 / 折叠 / 换行 / 终端窗口） |

## 注意事项

- 内容为本地可信数据；预览 iframe 使用 `sandbox="allow-scripts"` 沙箱。
- 文章信息读取（列表 / 分类 / 概览统计）由 `server/store.mjs` 统一处理：目录并发遍历、文件并发读取，并按文件 `mtime + size` 缓存解析结果。文件被 CMS 保存或外部修改后缓存会自动失效，无需重启。
- Typst 首次编译需加载原生编译器，约 1-3 秒；失败时预览区显示错误信息。
- 修改 `server/` 目录下的代码后需要重启 `pnpm cms`（服务端模块不参与 HMR）。
- **`/blog-fonts/*` 的样式表地址不带 `.css`**（`/blog-fonts/<id>`）：Vite dev server 会把任何 `.css` 请求当成自己的样式模块截走（实测 `/api/foo.css` 也返回 index.html），请求根本到不了 Hono。字体文件走 `/blog-fonts/files/<id>--<文件名>`，只放行 CSS 里登记过的文件，并带 `Access-Control-Allow-Origin: *`（iframe 的 origin 是 null）。
- **整页滚动条**：`styles.css` 的 `html { scrollbar-gutter: stable }` 常驻预留纵向滚动条槽位。CMS 用原生滚动条，内容高度跨过一屏时滚动条会吃掉约 15px 宽度，居中的 `.cms-main` 与顶栏会整体左右跳一下；删掉这一行就会复现。
- **顶栏三段布局**（`pages/header.ts` 的 `pageHeader()`）：`.cms-page-header` 用 grid `1fr auto 1fr`（Logo / 导航 / 操作区），导航永远落在容器正中；右侧操作区必须包在 `.cms-header-right` 里。⚠️ 不要改回「flex + 导航 `margin: 0 auto`」：那只会在 Logo 与操作区之间的空白里居中，配置页比其它页多一个「重新加载」按钮和「未保存」提示，导航会跟着往左跳。窄屏（≤860px）由媒体查询切回 flex 两行布局。编辑页的 `.editor-header` 是另一套（有自己的 tabs），不受影响。
- **启动后自动打开浏览器**：`vite.config.ts` 的 `server.open: true`，Vite 在服务就绪后调用系统默认浏览器打开 http://localhost:5188。只在启动时打开一次，HMR / 改 `server/` 后的重启不会重复弹窗；临时不想打开用 `BROWSER=none pnpm cms`。
- **不要打开 Vite 的清屏**：`vite.config.ts` 顶层写了 `clearScreen: false`。`pnpm cms` 会在 CMS 启动前打印几行「检查 / 启动博客 dev」的状态，而 Vite 默认在服务就绪时清屏（`allowClearScreen && process.stdout.isTTY && !CI`，走 `readline.clearScreenDown`），会把它们擦掉。⚠️ Vite 8 里这是**顶层**选项，不是 `server.clearScreen`（写进 `server` 会被静默忽略，照样清屏）；Astro 自己也是顶层 `clearScreen: false`（`astro/dist/core/create-vite.js`）。
- **博客 dev 的输出默认不进终端**（`script/cms.mjs` 的 `startBlog()`）：`pnpm dev` 用 `stdio: ['ignore', 'pipe', 'pipe']` 起，stdout / stderr 全部 pipe 进 `.momo/blog-dev.log`（`createWriteStream`，每次启动覆盖）——**必须消费管道**，不读的话子进程缓冲区写满会卡住。启动失败 / 60s 未就绪时把文件末尾 12 行贴到终端，方便定位；想恢复成直接看日志用 `pnpm cms --blog-logs`（或 `CMS_BLOG_LOGS=1`）。
- **「在博客中打开」会先探一下**（`EditorPage.ts` 的 `blogReachable()`）：顶栏按钮先 `fetch(`${origin}/@vite/client`, { mode: 'no-cors' })`（1.2s 超时）——跨源读不到响应，但请求能完成就说明博客 dev 在跑，连接被拒会抛错；没就绪只 toast 提示「稍等几秒再点」，不会开一个空白页。⚠️ 探的是 `/@vite/client` 而不是 `/favicon.ico`：后者会命中 `[...locale]/[...page].astro` 的 catch-all 路由，既刷 router 警告、又要渲染内容集合（实测首次 10s+）。博客地址仍可用 localStorage 键 `cms-blog-base` 覆盖。
- **下拉选择一律用 `src/select.ts` 的 `createSelect()`**（界面里的原生 `<select>` 已全部替换）：返回值就是触发器本身，`.value` / `setOptions(options)` 照旧可用，值变化走 `onChange` 回调。选项面板挂在 `body` 上并用 `position: fixed` 定位（编辑器工具栏 / 弹窗 / 配置网格各有层叠上下文与 overflow，留在原地会被裁掉或压住），靠近视口底部自动向上翻转、超出可用高度时面板内部滚动；键盘支持 ↑↓ / Home / End / Enter / Esc / 首字母跳转，焦点通常留在触发器上；传 `search: true` 时面板顶部出现搜索框（按 label / value 过滤），打开后焦点进入搜索框，↑↓ / Enter / Esc 由输入框接管。样式在 `styles.css` 的 `.cms-select-*`（箭头用两条边框画，颜色跟 `currentColor`，深浅色共用一套变量）。⚠️ 不要用触发器的 `blur` 来收起面板：触屏上点选项会先让按钮失焦，选项就永远选不上。
- **「选已有或自己输入」的字段用 `createComboSelect()`**（同文件，目前是新建弹窗的分类）：外层是 `.input.cms-combo`，里面是真正的 `<input>` + 箭头按钮，`.value` 读写输入框文本、`.input` 拿输入框、`.closePanel()` 在关弹窗时收起面板；面板与 `createSelect` 共用 `.cms-select-*` 类名和同一个定位函数（`placePanel`），输入时按内容过滤，没有完全匹配时在顶部给一行「使用「xxx」」供直接采用。它监听的是输入框 `blur` / 面板项 `mousedown` 的 `preventDefault`——所以点选项不会先失焦。
- **配置页悬浮目录栏**在 `src/pages/config-toc.ts`：目录项必须是 `<button>`，**不能**用 `#anchor` 链接——CMS 是 hash 路由，改 hash 会直接把页面切走；分区列表由 `renderBody` 每次重建表单后调 `setSections()` 刷新；「主题与动效」的分组靠 `FieldDef.group`（同名连续字段为一组，组间一条 `--border-soft` 横线）。
- **编辑页自动保存**在 `src/pages/EditorPage.ts`：定时器跟界面一起建、在 `__cleanup` 里 `clearInterval`（换路由不残留）。`doSave` 三处要点：① 请求前先固化 `payload` 并按它算快照，请求期间的新输入才不会被误标成已保存（手动保存同样受益）；② 成功后同步 `state.detail.files[lang]`，否则切到另一种语言再切回来会读到打开页面时的旧内容，并被自动保存写回磁盘；③ 自动保存不调 `navigate`——那会重建编辑器 DOM、丢掉光标与撤销栈，slugId 改名真的移动文件夹时才用 `history.replaceState` 静默对齐地址栏。
- **编辑页滚动同步**在 `src/pages/EditorPage.ts` 的 `setupScrollSync()` 与 `server/preview-sync.js`：跨源 iframe 只能 postMessage，发送走 rAF 节流、每帧最多一条；用两侧「最近一次主动滚动」的时间戳识别回声，**不把预览回传的位置再写回 textarea**（以前用 80ms 抑制回环，预览每回传一次就重置一次抑制窗口，左侧滚动被压成一段一段的，右侧预览看起来一顿一顿）。文档重建（只有外壳变了才发生）后由 `cms-preview-ready` 与 iframe 的 `load` 各恢复一次滚动比例；日常的增量更新根本不动滚动位置。
- **预览的增量更新**（`server/preview-sync.js` + `EditorPage.ts` 的 `paintPreview()`）：`/api/preview` 同时返回正文 `html` 与外壳指纹 `style`。iframe 就绪且 `style` 没变时，父窗口只 `postMessage({ type: 'cms-render', html })`，iframe 里逐层比对把新 HTML 打补丁进现有 `<article>`（文字改文本节点、属性按需同步、整棵没变就一个节点都不碰），所以输入时不会整篇重载：不闪、字体与图片不重新加载、滚动位置不跳、代码块的横向滚动与复制按钮状态也都留着。**顶层比的是服务端给的 HTML 原文**（不是 DOM——EC 补的 `tabindex`、卡片的 `data-loaded` 会让 `isEqualNode` 永远为 false），先对齐头尾没变的块，再在中间那段识别「整块插入 / 删除」，所以「在文章中间插一段」也不会把后面所有块换一遍。三条必须知道的：
  - **只有文档外壳变了才重写 `srcdoc`**：首次加载、博客 `variables.css` / `markdown.css` / `prose.css` / KaTeX / 字体链接的**内容**变了（`style` 是这些内容的 sha1 前 12 位）、上一次是错误页。⚠️ 只 `touch` 一下 CSS 不会触发重建（指纹算内容，不看 mtime）。
  - **解析出来的 `<script>` 插入文档不会执行**，而 EC 的模块脚本每个文档只该跑一次（它自己用 MutationObserver + 执行时扫一遍 `document` 兜住后加的代码块）。所以打补丁时按脚本正文去重，只补跑「没见过」的：GitHub / 音乐卡片每张都带随机 uuid，正文天然不同，正好各跑各的；EC 脚本正文固定，永远不会重复执行。⚠️ 因此新写的预览内联脚本不能指望随补丁重跑，要像 `preview-drag.js` 那样把入口挂在 `window` 上（`__cmsPreviewDragScan`）由补丁调用，并且**脚本常驻在 `doc` 里**（预览文档不再重建，没在初始文档里的脚本永远加不进来）。
  - **带随机 id 的组件要给稳定键**：GitHub / 音乐卡片的 id 里带随机 uuid，逐节点比对会把它当成「变了」而重置成 Waiting... 并重新请求。`stableKey()` 按根节点的 `data-repo` / `data-song-id` 判断：键没变就整块不动（加载好的标题 / 封面 / `data-loaded` 都留着），键变了才整块换掉（新脚本随之执行）。以后再遇到同类组件，给根节点加一个稳定属性并在 `stableKey()` 里登记。
- 博客根目录相对路径图片（`/images/xxx.png`）在预览中不会加载（仅本地文件相对路径可用）。
- **编辑页布局**（`EditorPage.ts` + `styles.css`）：`.editor-shell` 固定 `height: 100vh`，顶栏与工具栏不随内容滚走，textarea 与预览 iframe 各自在内部滚动。因此 `.md-editor` / `.preview-frame` 只能写 `flex: 1; min-height: 0`，**不要再加 `min-height: 300px` 之类的保底高度**（会撑破左栏或让预览塌掉）；`.editor-main` 的 `min-height: 0` 也不能删，否则 flex 子项拿不到可滚动高度。frontmatter 只在「文章信息」弹窗里改，`#f-title` / `#f-category` / `#f-image` / `#f-draft` 等 id，以及 `#md-editor` / `#btn-save` / `#btn-delete` / `#dirty-badge` 都被 `smoke.mjs` 依赖，改结构时**不要改名**（删除按钮已从 `.btn-danger` 换成 `#btn-delete`）。
- **icon 按钮的提示**：顶栏与工具栏一律用 `data-tip`（可选 `data-tip-hint` 放语法示例），由 `setupTooltip()` 统一画成 `.cms-tip` 气泡，提示文案同时写进 `aria-label`；**不要再用原生 `title`**（延迟长、样式不可控，且和这套气泡会重叠）。弹出菜单（更多语法 / 链接打开方式 / 提示块类型）走 `createPopover()`：节点挂 `body` 上 `position: fixed`，`popItem()` 会先关菜单再执行回调——菜单节点已从 DOM 移除，晚一步操作会把焦点留在孤儿节点上。**拆分按钮（链接 / 提示块）的菜单锚在整颗按钮上**，面板左边才会和按钮左边对齐（锚在箭头上会偏 30px）。
- **图标**：全部是 24 视口、`stroke-width: 1.7` 的线性 path（`ICONS`），**不要再加衬线字体字形**（em 框自带留白，会忽大忽小）。个别图标画出来偏大 / 偏小（链接、行内代码）在 `ICON_SCALE` 里按比例缩放——只缩绘制内容、不动 18px 的盒子；实心零件（⋯ 的三点、引号）走 `.cms-ic .ic-solid` 单独给 fill。
- **封面缩略图**在文章信息弹窗里：`./cover.jpg` 这类相对路径经 `coverUrl()` 拼成 `/blog-content/<文章路径>/<文件>`；以 `/` 开头的 public 资源原样引用（CMS 不托管 `public/`，加载失败时缩略图退化为「无法预览」而不是裂图）。
- **`hidden` 属性统一由 `styles.css` 顶部的 `[hidden] { display: none !important }` 兜底**：组件类里一旦写了 `display: flex/grid`，浏览器对 `hidden` 的默认样式会被作者样式盖掉（批量操作条、拖拽提示都踩过这个坑），所以不要再给需要隐藏的元素单独写 `display` 而指望 `hidden` 生效。
- **编辑器选图**（`pages/media-picker.ts` + `EditorPage.ts`）：工具栏「媒体库」与封面「媒体库」共用 `openMediaPicker()`；弹窗只列「本文图片」（`item.articleDir === state.path`）与 `public 图片`，分别生成 `./images/xxx.png` 与 `/xxx.png`。**正文选图默认开启「多选」**（`multiple: true`）：点选多张后点「插入 N 张」，按点选顺序一次插入，多张之间空一行；关掉「多选」恢复点一张即插入并关闭。选择用 `Map` 按点选顺序保存（键 `scope:path`），因此跨标签页、跨搜索结果也能混选；「全选当前」只作用于当前可见列表，「清空」清掉全部。封面选图传 `multiple: false`：没有多选按钮与操作条，点击即回填 `f-image` 并 markDirty。选中文字仅在只选一张时作为 alt（多张时各用文件名生成的 alt，避免同一段文字重复）。弹窗关闭/Esc/换路由统一走 `media-shared.ts` 的 `createOverlay()` / `closeActiveOverlays()`（编辑器 `__cleanup` 会强制关闭），避免残留 Esc 监听。
- **媒体库**（`server/media.mjs` + `pages/MediaPage.ts`）：blog 图片按「最近的含 `.md` 的目录」归到所属文章，复制 Markdown 时用相对文章目录的 `./...`（上传到 `images/` 后自然是 `./images/xxx.png`），public 图片用 `/...`。分组顺序由 `/api/media?order=blog|id` 决定：`blog`（默认）按 `scanArticles()` 的默认排序（置顶 → 发布日期倒序 → 路径）给分组排序，不在文章目录下的图片（`.`）排最后；`id` 按文章路径字母序（`.` 在最前）。前端顶部「博客顺序 / ID 顺序」分段按钮只对博客图片显示，选择记在 `localStorage` 的 `cms-media-order`。上传统一走**图床式弹窗**：`state.list.articles` 提供目标文章（图片写入 `<文章目录>/images`，目录不存在会自动创建），拖拽 / 选择文件后逐张上传并在弹窗里给出可复制的 Markdown；弹窗还支持粘贴外链，只生成 `![alt](url)`，不落盘。**压缩质量滑块（40-100，默认 82）**通过 `/estimate` 逐个预估（缓存键含 `name:size:lastModified:quality`），队列行与底部汇总显示「预计大小 / 原始大小 / 节省比例」，上传时把同一个 `quality` 传给 `/upload`，因此预估与最终文件大小一致。JPEG / WebP 直接按 quality，AVIF 按 `quality × 0.73` 折算（sharp 的 AVIF 刻度更「高」），PNG 在 `<100` 时用调色板压缩、100 为无损，GIF / SVG / ICO 原样保存；重编码反而变大时保留原图（替换时除外）。上传先压缩再按内容 sha256 与同 scope 已有图片比对，命中重复不写盘并返回 `duplicate`（前端给一键复用）；重名自动加 `-1` / `-2`。宽高优先用 `sharp`，加载失败时退化为内置文件头解析并在响应里标注 `compressed: false`。目录扫描最多 2000 个文件，忽略 `node_modules` / `dist` / `.astro` 等目录。**卡片上不放操作按钮**：点卡片/缩略图打开详情，详情内提供复制 Markdown / alt / 路径、**替换**（保持原路径，格式不同时用 sharp 按目标扩展名重编码，GIF / SVG / ICO 只能同格式）、**移动**（按目录判定同名冲突并自动加后缀，前端会先用 `/refs` 提示受影响的 Markdown，但不会自动改写引用）、重命名与删除；**未引用扫描**把 `src/**` 文本与根目录配置拼成 haystack，按文件名做保守匹配（宁可多报也不误删），结果列成缩略图由用户勾选后删除。**引用查询**（`/refs`，详情与移动弹窗用）与未引用扫描不同，会把 Markdown / HTML 属性 / CSS `url()` / frontmatter `image` 里的引用解析成绝对路径后精确比对，不同目录下的同名图片不会互相算引用；`/` 开头的引用按 `public/` 解析。
- **预览里的图片拖拽排序**（`server/preview-images.mjs` + `server/preview-drag.js` + `src/image-order.ts` + `EditorPage.ts`）：`/api/preview` 返回 `{ doc, html, style, imageGroups }`，`imageGroups` 里每张图带 `idx` 与它在正文里的字符区间 `[start, end)`（mdast 的 `position` 减去 frontmatter 前缀，`matter.stringify` 会补上 frontmatter）。服务端同时给图片打 `data-cms-gid` / `data-cms-idx`，并把 `gid` 复制到拼图容器上；iframe 里的脚本用 Pointer Events 拖出一个幽灵，**拖动期间绝不移动其它图片**——拼图按「行」算高度，图片一旦换行整行高度就重算，下面的图跟着移动、指针又落到别的格子上，会反复抖——只在目标位置画插入标记（`cms-drop-target` 描边 + `cms-drop-before/after` 竖线），松手后 `postMessage({ type: 'cms-image-reorder', gid, order })`（`order` 是 `data-cms-idx` 序列）。因为全程没动预览 DOM，松手后必须立刻重绘一次预览（增量更新，新顺序与新行高一次性出现）：`applyImageReorder()` 会置 `state.previewDirty = true`，紧跟着的 `cms-image-drag-end` 用 `schedulePreview(state, true)` 立刻渲染（同时清掉 500ms 防抖）。另发 `cms-image-drag-start/end` 让父窗口在拖动期间**暂停重建 iframe**（`state.previewHold` / `previewDirty`）。父窗口用 `reorderImageTokens()` 只替换组内图片 token、保留图片之间的空行，再用 `execCommand('insertText')` 写回（**会进 textarea 的原生撤销栈，拖完按 Ctrl+Z 能一步撤回**；`setRangeText` 在 Chromium 里不入栈，只在 execCommand 不可用时兜底），并乐观更新 `previewBody` / `imageGroups`（重建前再拖一次也不会算错）。⚠️ 三个必须同时成立的前提：① 正文在编辑页统一用 **LF** 换行（`normalizeBody()`，textarea 的 `value` 会把 CRLF 归一成 LF，否则区间全部错位）；② `state.body === state.previewBody` 才允许改写（正文刚改过、预览还没刷新时直接放弃并提示）；③ 只有 ≥2 张连续图片（拼图组）才有 `data-cms-gid`。关闭「图片拼图」开关时没有拼图容器，预览里不支持拖动。另外：**拖拽脚本常驻在 `doc` 里**（即使初始正文没有拼图），扫描入口是 `window.__cmsPreviewDragScan`，`EditorPage` 每次打完补丁都会调一次；扫描用 `WeakSet` 跳过已绑定的 grid / item，所以既能补绑新插入的图片，也不会重复绑定（预览文档不再重建，脚本不会重跑）。
- **批量操作**（`server/batch.mjs` + `pages/ListPage.ts`）：列表页默认**不是**批量模式，`state.batchMode` 为 false 时不渲染任何多选框、批量操作条隐藏；顶部「批量操作」按钮切换 `is-batch` 并重绘列表（表格多选列随开关增删，`fitTableColumns` 要传同一份列定义，窗口 resize 时也一样），退出批量会清空选中。动作按钮在没有选中 / 执行中时禁用。`/api/batch/update` 复用 `store.mjs` 的 `readArticle` / `saveArticle` 逐语言写 frontmatter，分类 / 置顶变化不会移动文件夹；批量删除由前端逐篇调 `DELETE /api/articles/:path` 并收集失败项。导出 ZIP 用 STORE（不压缩）+ 手写 CRC32 表，文件名 UTF-8 并置通用标志位 `0x0800`，因此体积等于所有 Markdown 原文之和（未做 deflate）。列表页的选中集合在每次刷新 / 切换筛选 / 切换视图后都与当前可见列表求交集。

## 测试

`smoke.mjs` 是基于 jsdom 的端到端冒烟测试（真实点击「新建文章」→ 填标题 / 路径 / 自定义分类创建 → 编辑 → 实时预览 → 保存 → 删除），并覆盖空路径自动生成日期路径、列表批量模式的开关、媒体库渲染 / 分组顺序切换 / 图床弹窗（含压缩质量控件）/ 外链 Markdown / 大图详情与操作、编辑器从媒体库多选批量插入与关闭多选后的单张插入（上传与删除不放进冒烟，避免改动真实图片）、**预览图片分组元数据（`/api/preview` 的 `imageGroups` 与 `data-cms-gid/idx`）、增量更新用的 `html` / `style` 字段与拖拽排序的源码改写纯函数（含连续两次拖拽的位置映射、非法输入拒绝）**。需先启动服务再运行：

```bash
pnpm cms                  # 终端 1：启动服务（冒烟测试用不到博客 dev，可加 --no-blog 跳过自动拉起）
pnpm --filter cms smoke   # 终端 2：运行冒烟测试
# 服务不在默认端口时：CMS_SMOKE_URL=http://localhost:5189/ pnpm --filter cms smoke
```

⚠️ jsdom 不会真的加载 `srcdoc`，所以「编辑后预览是否更新」的断言同时接受两种结果：`frame.srcdoc` 里有新内容（重建），或 iframe 的 `message` 事件里收到 `{ type: 'cms-render', html }`（增量更新）。改预览流程时别只盯着 `srcdoc`。

自动保存要等满 60 秒才有动作，没有进冒烟测试（会拖慢整个套件），需要验证时可临时把 `EditorPage.ts` 的 `AUTOSAVE_INTERVAL` 改小。
