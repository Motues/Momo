---
title: 测试外部视频导入
pubDate: 2025-09-09
description: 文章功能测试
category: 测试
image: ""
draft: false
slugId: momo/test/video
---

## 视频卡片

使用 `::video{url="..." title="..." ratio="16 / 9"}` 指令插入视频，无需手写 iframe。无法静态识别或需要联网解析的链接会保留可点击的外链兜底。

::video{url="https://www.bilibili.com/video/BV1n281ePEd9/" title="Bilibili 示例视频" ratio="16 / 9"}

::video{url="https://www.youtube.com/watch?v=dQw4w9WgXcQ" title="YouTube 示例视频"}
