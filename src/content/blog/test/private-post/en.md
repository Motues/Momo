---
title: Private Post Test
pubDate: 2026-12-01
description: A test post for verifying the private post feature
slugId: test/private-post
category: Test
draft: false
image: ""
password: "momo123"
---

This is a **private post**. If you can read this, the password was correct and the body has been decrypted.

## What to check

1. Before unlocking, the post title, description, list card, archive entry and prev/next navigation should all show as “Password required”;
2. After unlocking, the page heading, browser tab title and License card should switch back to “Private Post Test”;
3. Reloading the page in the same browser tab should unlock automatically; reopening it in a new tab should ask for the password again;
4. Code blocks, alert blocks, math and the GitHub card should all work after unlocking;
5. After unlocking, the desktop table of contents and the mobile “Contents” button appear, with the active heading highlighted while scrolling.

:::note{name="Note"}
This post only exists for testing. Once everything looks right, delete the whole `src/content/blog/test/private-post/` folder.
:::

## Code block

```js
const secret = 'Only visible after entering the password';
console.log(secret);
```

## Math

Inline math $E = mc^2$, and a display formula:

$$
\int_{-\infty}^{+\infty} e^{-x^2} \, dx = \sqrt{\pi}
$$

## GitHub card

::github{repo="Motues/Momo"}
