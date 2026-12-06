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

Typst rendering based on [Typst.ts](https://myriad-dreamin.github.io/typst.ts/).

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

Just write ` ```mermaid ` directly in the body text. Diagrams are rendered on demand in the browser, and their colors follow the light/dark theme. They are automatically redrawn when the theme is switched; if the script has not loaded or rendering fails, it falls back to displaying the source code, so no blank space is left. Hold Ctrl/⌘ and scroll (or pinch on touch) to zoom in place, then drag to pan; hover the button in the top-right corner or click the diagram to open it in a floating viewer.

````markdown
```mermaid
flowchart LR
  A[Writing] --> B{Build}
  B -->|Pass| C[Publish]
  B -->|Fail| D[Troubleshoot]
```
````

The effect is as follows:

```mermaid
flowchart LR
  A[Writing] --> B{Build}
  B -->|Pass| C[Publish]
  B -->|Fail| D[Troubleshoot]
```

Other Mermaid diagram types are also available, such as sequence diagrams:

```mermaid
sequenceDiagram
  participant U as Reader
  participant S as Site
  U->>S: Open article
  S-->>U: Return page
  U->>S: Switch theme
  S-->>U: Redraw diagram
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

Code blocks are rendered by [Expressive Code](https://expressive-code.com/). Options can be appended after the language (see [Markdown Basic Features](/blog/markdown) for the full syntax):

````
```js title="src/app.js" {3} ins={4} del={5} showLineNumbers
function greet(name) {
  // Highlight line 3
  console.log(`Hello, ${name}!`)
  return true // Added
  return false // Deleted
}
```
````

The effect is as follows:

```js title="src/app.js" {3} ins={4} del={5} showLineNumbers
function greet(name) {
  // Highlight line 3
  console.log(`Hello, ${name}!`)
  return true // Added
  return false // Deleted
}
```

### Terminal Window and Collapse

`frame="terminal"` displays a terminal window (three dots), and `collapse={3-6}` collapses the specified lines. Click “N lines collapsed” to expand:

```bash frame="terminal" collapse={3-6}
pnpm install
pnpm build
# The following content is collapsed
echo "hello"
echo "world"
echo "again"
echo "more"
```

### Auto Wrap and No Title Bar

`wrap` makes overly long code wrap automatically, and `frame="none"` hides the title bar:

```text wrap frame="none"
In the dark forest, every civilization is an armed hunter, stalking through the trees like a ghost, trying to make no sound with every step, and even holding its breath carefully.
```

[^1]: This is the specific content of the first citation; click the arrow in front to jump back to the main text.
[^2]: This is the content of the second citation, supporting [links](#).