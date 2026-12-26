# Momo

<div align="center">
    <img src="./doc/images/dark-light.jpg">
    <p>一个极简的Blog模板，使用 <a href="https://astro.build/">Astro</a> 搭建</p>
    <small><ins>简体中文</ins></small> <small><a href="./doc/README_en.md">English</a></small> 
</div>

Momo 取自小红书每个新用户最初的昵称，象征着初始新生。博客的设计理念也来自于此，从简约出发，在复杂功能与简约设计之间达到一种平衡。

## ✨ 特性

* **极简设计**：页面设计简约，黑白为主色调，蓝色进行点缀，支持深色模式，可自定义左上角 Logo
* **移动端适配**：组件针对移动端进行优化，拥有和电脑浏览器一样的流畅体验
* **丰富的 Markdown 语法**：KaTeX、Typst（构建期编译为 SVG）、Mermaid 图表、Alert 提示块、GitHub / 多平台音乐卡片、视频嵌入（`::video{url="..."}`）、引用组件、注音（Ruby）、折叠、彩虹文字、下划线、新标签页链接、显式图片拼图 / 堆叠轮播（`:::collage` / `:::stack`，2 张及以上始终生效）、连续图片折叠（3 张及以上按 `style` 默认排成网格拼图或堆叠轮播；开关、样式及轮播比例 / 两侧张数 / 卡片宽度可配）、正文内加密块、Expressive Code 等
* **本地搜索**：自研索引，构建期按语言生成，支持中文分词、拼音与首字母检索，无结果时按语义相似度推荐文章，直接跳转到命中的正文段落，无需外部服务
* **国际化（i18n）**：支持多语言切换，目前支持简体中文、英文
* **评论功能**：支持本地部署和 Cloudflare 部署，具体参考 [Backend](https://github.com/Motues/Momo-Backend)；支持无感验证、自定义表情，后端开启后还可按最新 / 最早 / 最热门排序并点赞
* **私密文章**：使用用 AES-GCM 加密正文；标题与摘要对外统一显示为“需要密码访问”，搜索、RSS 与站点地图均不收录，解锁后恢复
* **碎碎念**：可选开启的 `/memos/` 页面，一条一段随手记录；数据源可从本地 Markdown（CMS 可编辑）切到自建 Memos 实例，卡片带日期、字数与阅读时间，正文过长自动折叠
* **本地 CMS 管理后台**：`pnpm cms` 启动，可视化编辑文章、实时预览与网站配置；带媒体库（图片 / 视频管理、图床上传、压缩质量可调、按内容去重、可查询引用）与列表批量操作
* **命令行工具**：`pnpm momo` 提供配置备份/恢复、一键更新、新建文章、环境检查、构建产物审计与内容检查等能力，终端输出支持中英文
* 其他基本功能：文章分类，图片灯箱，目录，RSS / Atom / JSON Feed 订阅，字数统计，阅读时间，文章页阅读进度条，归档页按年折叠等

## 🚀 快速开始

> 环境要求：Node.js **>= 24**，包管理使用 [pnpm](https://pnpm.io/zh/)

1. 克隆本项目
    ```bash
    git clone https://github.com/Motues/Momo.git
    cd Momo
    ```
2. 运行 `pnpm install` 安装依赖（使用 `npm install -g pnpm` 安装 `pnpm`）
3. 运行 `pnpm dev` 启动开发服务器

## 🔧 配置

参考 [配置指南](./doc/config_zh-cn.md)，详细信息可以访问 [Momo](https://momo.motues.top/blog/intro/config/)，阅读对应文章获取详细信息。

## 📚 更新

参考 [更新指南](./doc/release_zh-cn.md)，详细信息可以访问 [Momo](https://momo.motues.top/blog/intro/release/)。

建议使用自动化脚本进行更新，执行 `pnpm momo update` 可以自动完成「检查 GitHub Release → 下载新版本源码 → 备份 → 覆盖代码 → 删除新版本已移除的旧文件 → 安装依赖」，并提示本次更新中需要手工合并的配置文件。

> 脚本默认比对**最新 Release**；如果需要更新至尚未发版的新代码时，可以通过加 `--commit <分支/标签/SHA>`同步某个提交（例如 `pnpm momo update --commit main` 更新到最近提交）

## 🍃 分支

下面是一些分支，目前已经停止维护

* `memos`：实现 Memos 卡片功能，目前合并至 `main` 分支
* `v5`：Astro v5 版本归档

## ⚡ 指令

以下所有的指令可以在根目录下面执行

| 指令 | 作用 |
| --- | --- |
| `pnpm install` | 安装依赖 |
| `pnpm dev` | 启动本地服务器，运行在 `http://localhost:4321` |
| `pnpm build` | 构建发布版本到 `./dist` 目录下 |
| `pnpm preview` | 预览构建后的发布版本 |
| `pnpm cms` | 启动本地 CMS 管理后台，运行在 `http://localhost:5188`（首次使用前先执行 `pnpm install`）；会顺带检测并拉起博客 dev（`pnpm dev`），退出时自动关闭 |
| `pnpm momo ...` | 运行 `momo` 命令，例如 `pnpm momo update` |


## 📚 参考

* [Astro](https://astro.build/)
* [Fuwari](https://github.com/saicaca/fuwari)
* [Tyndall](https://github.com/moyuin-aka/tyndall-public)
* [astro-koharu](https://github.com/cosZone/astro-koharu)
* [设计规范](https://flowersink.com/design)

> Made with 💓 by Motues
