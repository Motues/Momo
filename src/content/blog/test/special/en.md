---
title: Testing Special Markdown
pubDate: 2026-01-12
description: Article functionality test
category: Test
image: ""
draft: false
slugId: momo/test/special
---

## Quote Test

### Plain Text

:::quote

The universe is a dark forest. Every civilization is an armed hunter stalking through the trees like a ghost, gently pushing aside branches that block the path, trying to make no sound with every step, and even holding its breath carefully. It must be careful, because there are hunters like itself stalking everywhere in the forest. If it discovers another life, there is only one thing it can do: open fire and eliminate it.

<br><right>— *The Dark Forest*</right>
:::

### Math Formula

:::quote
$E = mc^2$
:::

## Card Test

### Music Card

::music{id="30431366"}

### GitHub Card

::github{repo="Motues/Momo"}

## Special Syntax

### Blur Effect

This is a !!blurred!! effect.

On desktop, moving the mouse over it removes the blur effect, and clicking it keeps it clearly visible for 3 seconds; on mobile devices, clicking removes the blur effect, and it only becomes blurred again after more than 3 seconds have passed since the click and the page is scrolled.

### Pinyin

The following words will display pinyin:

{拼音}(pīn|yīn), {君の名は}(きみ||な|)

### Rainbow Text

This is a ==rainbow== text effect.

### Underline

This text has a ++underline++ effect.

### Nested Effects

The styles above can be nested, for example:

This is a !!==blurred {拼音}(pīn|yīn) and {rainbow}(cǎi|hóng) text==!!.

### Link Opening

Links in the body text open in the current tab by default. If you **immediately follow** a link with an attribute block `{target="_blank"}`, the link will open in a new tab, and an upper-right arrow icon will be appended after the text. Only `target`, `rel`, and `class` are recognized in the attribute block; if you write any other attribute, the whole block will be discarded and left in the body as ordinary text; `rel` will always retain `noopener` and `noreferrer`.

```markdown
Welcome to Motues' [Blog](https://motues.top){target="_blank"}!
```

It displays as follows:

Welcome to Motues' [Blog](https://motues.top){target="_blank"}!

## Footnotes

This is a sentence in the article, and I need to add a citation superscript here[^1].

This is another sentence, citing another reference[^2].

## Typst Test

[Typst](https://typst.app/) rendering based on [Typst.ts](https://myriad-dreamin.github.io/typst.ts/).

The image may not look very good in dark mode.

```typst
#set page(width: auto, height: auto, margin: 10pt)
#set text(fill: rgb("#2f61eb"), size: 20pt)

$ cal(A) = pi r^2 $

Hello from *Typst*!
```

```typst *Waves*
// Code from https://github.com/typst/packages/blob/main/packages/preview/cetz/0.4.2/gallery/waves.typ
#import "@preview/cetz:0.4.2": canvas, draw, vector, matrix

#set page(width: auto, height: auto, margin: .5cm)

#canvas({
  import draw: *

  ortho(y: -30deg, x: 30deg, {
    on-xz({
      grid((0,-2), (8,2), stroke: gray + .5pt)
    })

    // Draw a sine wave on the xy plane
    let wave(amplitude: 1, fill: none, phases: 2, scale: 8, samples: 100) = {
      line(..(for x in range(0, samples + 1) {
        let x = x / samples
        let p = (2 * phases * calc.pi) * x
        ((x * scale, calc.sin(p) * amplitude),)
      }), fill: fill)

      let subdivs = 8
      for phase in range(0, phases) {
        let x = phase / phases
        for div in range(1, subdivs + 1) {
          let p = 2 * calc.pi * (div / subdivs)
          let y = calc.sin(p) * amplitude
          let x = x * scale + div / subdivs * scale / phases
          line((x, 0), (x, y), stroke: rgb(0, 0, 0, 150) + .5pt)
        }
      }
    }

    on-xy({
      wave(amplitude: 1.6, fill: rgb(84, 219, 219, 80))
    })
    on-xz({
      wave(amplitude: 1, fill: rgb(216, 219, 90, 80))
    })
  })
})
```

## Mermaid Diagram Test

Supports [Mermaid](https://mermaid.js.org/) rendering. The color scheme adapts to light and dark themes, and supports zooming by holding down Ctrl/⌘ and scrolling the mouse wheel (or pinching with two fingers on a touchscreen), as well as panning and floating windows.

```mermaid
flowchart LR
  A[Writing] --> B{Build}
  B -->|Pass| C[Publish]
  B -->|Fail| D[Troubleshoot]
```

```mermaid
gantt
    title Website Redesign Project Demo Gantt (2025)
    dateFormat YYYY-MM-DD
    axisFormat %m-%d
    excludes weekends

    section Planning
    Requirement Research    :done, p1, 2025-03-03, 3d
    Solution Review         :done, p2, after p1, 2d
    Project Kick-off        :milestone, m1, after p2, 0d

    section Design
    Interactive Prototype   :active, d1, after m1, 5d
    Visual Design           :d2, after d1, 4d
    Design Sign-off         :milestone, m2, after d2, 0d

    section Development
    Frontend Development    :crit, active, dev1, after m2, 7d
    Backend API Development :crit, dev2, after m2, 8d
    Integration Testing     :dev3, after dev2, 3d

    section Testing & Launch
    Functional Testing      :test1, after dev3, 4d
    Performance Tuning      :crit, test2, after test1, 2d
    Go Live                 :milestone, m3, after test2, 0d

    section Operations
    Write User Docs         :doc1, after m3, 24h
    Data Monitoring         :ops1, after doc1, 5d
    Version Iteration       :ops2, after ops1, 4d
```

## Alert Component Test

### Single-line Content Test

:::note
This is a note.
:::

:::tip
This is a tip.
:::

:::important
This is an important matter.
:::

:::warning
This is a warning.
:::

:::caution
This is a danger.
:::

### Nested Content Test

:::warning
Alert boxes can contain lists, code blocks, and other elements.

- Supports list items
- Can contain multiple paragraphs

**Key content**: It can also contain bold text and other Markdown elements.

```javascript
console.log('Hello World');
```
:::

### Custom Title Test

:::important[Custom Title]
This is an alert box with a custom title. The title will display as “Custom Title” instead of the default “IMPORTANT”.
:::

## Encrypted Block Test

A small encrypted block can be embedded in the body text, using the same algorithm as private articles (PBKDF2 + AES-GCM). In `pnpm dev` and CMS preview, plaintext is displayed; it is actually encrypted only during `pnpm build`.

Demo password: `momo123`

:::encrypt{password="momo123"}
### A title that only appears after unlocking

An encrypted block can contain any Markdown: paragraphs, lists, code, images...

- Before unlocking, there is only a compact prompt bar
- After unlocking, the content expands in place without navigating to another page
- Refreshing the page in the same tab retains the unlocked state

```js
console.log('This code is inside the encrypted block')
```
:::

> To nest a container such as `:::note` inside an encrypted block, the outer fence must use four colons (`::::encrypt` … `::::`), otherwise the fence will close early.

## Expressive Code Test

Code blocks are rendered by [Expressive Code](https://expressive-code.com/), see [Markdown Basic Features](/blog/markdown) for the full syntax.

```js title="src/app.js" {3} ins={4} del={5} showLineNumbers
function greet(name) {
  // Highlight line 3
  console.log(`Hello, ${name}!`)
  return true // Added
  return false // Deleted
}
```

[^1]: This is the specific content of the first citation; click the arrow in front to jump back to the main text.
[^2]: This is the content of the second citation, supporting [links](#).