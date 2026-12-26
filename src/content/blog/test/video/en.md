---
title: Testing External Video Import
pubDate: 2025-09-09
description: Article Functionality Testing
category: Test
image: ""
draft: false
slugId: momo/test/video
---

## Video Cards

Use the `::video{url="..." title="..." ratio="16 / 9"}` directive to embed a video without writing raw iframe HTML. Links that cannot be resolved statically, or need a network lookup, fall back to a clickable external link.

::video{url="https://www.bilibili.com/video/BV1n281ePEd9/" title="Bilibili demo video" ratio="16 / 9"}

::video{url="https://www.youtube.com/watch?v=dQw4w9WgXcQ" title="YouTube demo video"}
