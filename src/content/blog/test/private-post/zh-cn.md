---
title: 私密文章测试
pubDate: '2026-12-01'
description: 这是一篇用于验证私密文章功能的测试文章
slugId: test/private-post
category: 测试
draft: false
image: ''
pinTop: 0
password: momo123
---

这是一篇**私密文章**。看到这段文字，说明密码输入正确，正文已经成功解密。

## 测试点

1. 解锁前，文章标题、摘要、列表卡片、归档、上下篇导航都应显示为「需要密码访问」；
2. 解锁后，页头标题、浏览器标签标题与 License 卡片标题应恢复为「私密文章测试」；
3. 同一浏览器标签页内刷新页面应自动免密，关闭标签页后重新打开需要再次输入密码；
4. 正文里的代码块、提示块、公式和 GitHub 卡片在解锁后应正常工作；
5. 解锁后左侧目录与移动端「目录」按钮出现，滚动时高亮跟随当前章节。

:::note{name="提示"}
这篇文章只用于测试，确认功能正常后可以直接删除 `src/content/blog/test/private-post/` 整个目录。
:::

## 代码块

```js
const secret = '只有输入密码后才能看到这行代码';
console.log(secret);
```

## 公式

行内公式 $E = mc^2$，块公式：

$$
\int_{-\infty}^{+\infty} e^{-x^2} \, dx = \sqrt{\pi}
$$

## GitHub 卡片

::github{repo="Motues/Momo"}
