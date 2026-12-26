---
title: Markdown
pubDate: 2025-09-21
description: Testing basic Markdown functionality
image: "./cover.jpg"
draft: false
slugId: momo/markdown
---

## Headings

Typically, use 1-6 hash symbols `#` to denote headings, for example:

```markdown
# This is a Level 1 heading

## This is a Level 2 heading

### This is a Level 3 heading

#### This is a Level 4 heading

#### This is a Level 5 heading
```

Displayed as:
![heading](./heading_en.png)

## Paragraphs

### Paragraph

Separate paragraphs with blank lines. Do not use spaces or indentation before paragraphs.

```markdown
This is the first paragraph

This is the second paragraph
```

### Line Breaks

Add two or more spaces at the end of a line to force a line break.

```markdown
This is the first line  
This is the second line
```

## Emphasis

### Bold

Enclose words or phrases with two asterisks `**` or underscores `__` to make them bold.

```markdown
I like **listening to music**, **traveling**...
```

Displays as:  
I like **listening to music**, **traveling**...

### Italics

Enclose words or phrases with one asterisk `*` or underscore `_` for italics.

```markdown
I like *listening to music*, _traveling_...
```

Displays as:  
I like *listening to music*, _traveling_...

### Bold and Italic

Enclose words or phrases with three asterisks `***` or three underscores `___` to apply both bold and italic formatting.

```markdown
I love **_listening to music_**, **_traveling_**...
```

Displayed as:  
I love **_listening to music_**, **_traveling_**...

## Block Quotes

### Block Quotes

Precede words or phrases with a right arrow `>` to create block quotes, ensuring they are separated by spaces.

```markdown
> What you dwell on will echo back!
```

Displays as:

> What you dwell on will echo back!

### Nested Block Quotes

Precede paragraphs with double right arrows `>>` to create nested quotes.

```markdown
> What you dwell on
>
> > will resonate
```

Displays as:

> What you dwell on
>
> > will resonate

## Code

### Code

Enclose words or phrases with backticks ` to denote code.

```
In C++, use `cout` to print Hello World!
```

Displays as:  
In C++, use `cout` to print Hello World!

### Code Blocks

Enclose code blocks with three backticks (``) or three tilde symbols (~~~) on both sides, and specify the language type after the first line for syntax highlighting.

````
```c++
#include <iostream>
using namespace std;

int main() {
  cout<<“Hello World!”<<endl;
  return 0;
}
```
````

Result as shown below

```cpp
#include <iostream>
using namespace std;

int main() {
  cout<<“Hello World!”<<endl;
  return 0;
}
```

### Enhanced Code Blocks (Expressive Code)

Syntax highlighting is powered by [Expressive Code](https://expressive-code.com/). Add options after the language:

- `title="path/to/file"` shows a title bar; `frame="terminal"` renders a terminal window
- `{2,4-5}` highlights lines; `ins={2}` / `del={1}` add diff markers
- `showLineNumbers` / `startLineNumber=10` show line numbers
- `collapse={3-10}` collapses lines (a collapse control stays at the start / end of the expanded section, so you can fold it again); `wrap` wraps long lines; `frame="none"` hides the frame

````
```js title="src/app.js" {3} ins={4} del={5} showLineNumbers
function greet(name) {
  // highlighted line 3
  console.log(`Hello, ${name}!`)
  return true // added
  return false // removed
}
```
````

Result:

```js title="src/app.js" {3} ins={4} del={5} showLineNumbers
function greet(name) {
  // highlighted line 3
  console.log(`Hello, ${name}!`)
  return true // added
  return false // removed
}
```

Terminal frame with a collapsible section:

````
```bash frame="terminal" collapse={3-6}
pnpm install
pnpm build
# collapsed content below
echo "hello"
echo "world"
echo "again"
echo "more"
```
````

```bash frame="terminal" collapse={3-6}
pnpm install
pnpm build
# collapsed content below
echo "hello"
echo "world"
echo "again"
echo "more"
```

`wrap` makes overly long code wrap automatically, and `frame="none"` hides the title bar:

```text wrap frame="none"
In the dark forest, every civilization is an armed hunter, stalking through the trees like a ghost, trying to make no sound with every step, and even holding its breath carefully.
```

## Lists

### Ordered Lists

Precede paragraphs with a number followed by a period `.` to create an ordered list. Numbers don't need to be sequential, but the list will display with numbers at the beginning.

```markdown
1. First item
1. Second item
1. Third item
```

Displayed as:

1. First item
2. Second item
3. Third item

### Unordered Lists

Precede a paragraph with an asterisk `*`, hyphen `-`, or period `.` to create an unordered list.

```markdown
- First item

* Second item
  . Third item
```

Displays as:

- First item
- Second item
- Third item

### Nesting List Items

To nest another element (paragraph, blockquote, etc.) within a list item, indent it by four spaces or one tab.

```markdown
1. First item
   > Early to bed, early to rise
2. Second item
```

Displays as:

1. First item
   > Early to bed, early to rise
2. Second item

## Links

### Linking

Enclose text in square brackets (e.g., [Motues]), then add the URL in parentheses to create a link.

```markdown
Welcome to Motues' [Blog](https://motues.top)!
```

Displays as:  
Welcome to Motues' [Blog](https://motues.top)!

### Link Titles

Add a title in the brackets after the URL. This will display as a tooltip when users hover over the link.

```markdown
Welcome to Motues' [Blog](https://motues.top “Motues' Blog”)!
```

Displayed as:  
Welcome to Motues' [Blog](https://motues.top “Motues' Blog”)!

### Opening in a New Tab

Links open in the current tab by default. Write `{target="_blank"}` immediately after a link to open it in a new tab; a small arrow icon is appended to the link text.

```markdown
Welcome to Motues' [Blog](https://motues.top){target="_blank"}!
```

Displayed as:  
Welcome to Motues' [Blog](https://motues.top){target="_blank"}!

## Images

Start with an exclamation mark (!), then add alternative text in parentheses. Include the image resource path or URL within the parentheses. Optionally, add a title after the URL in the parentheses.The title will be displayed below the image.

```markdown
![Motues](./Motues.png "This is my avatar")
```

Displayed as:  
![Motues](./Motues.png "This is my avatar")
<!-- <img src="./Motues.png" alt="Motues" title="This is my avatar" width="256" height="256"> -->

## Tables

### Table

To add a table, use three or more hyphens (`---`) to create each column header, and separate columns with vertical bars (`|`) (rows and columns do not need to be aligned).

```markdown
| Fruit      | Color    | Taste      |
| ------ | ---- | ---- |
| Watermelon🍉 | Green | Sweet  |
| Grapes🍇 | Purple | Tart  |
```

Displayed as:
| Fruit      | Color      | Taste      |
| ---------- | ---------| ----|
| Watermelon🍉 | Green | Sweet |
| Grapes🍇 | Purple | Tart |

### Alignment

You can align text within a column to the left, right, or center by adding a colon `:` to the left, right, or both sides of the hyphen in the header row.

```markdown
| Fruit   | Color | Taste |
| :----- | :--: | ---: |
| Watermelon🍉 | Green | Sweet |
| Grapes🍇 | Purple | Tart |
```

Displayed as:
| Fruit | Color | Taste |
| :------ | :-----:| ----:|
| Watermelon🍉 | Green | Sweet |
| Grapes🍇 | Purple | Tart |

### Escape Characters

Use the HTML character code `&#124;` to display the vertical bar `|` character in tables.

## Task Lists

Precede each task item with a hyphen `-` and square brackets `[]`, inserting a space between them. To mark a task as completed, add an `x` inside the brackets.

```markdown
- [x] Eat
- [ ] Sleep
- [ ] Play Beans
```

- [x] Eat
- [ ] Sleep
- [ ] Play Beans

## Other Features

### Strikethrough

Enclose words or phrases with two tildes `~~` to create a strikethrough.

```markdown
I don't like eating ~~grapes~~
```

Displays as:  
I don't like eating ~~grapes~~

### Horizontal Lines

Use three or more asterisks (`***`), hyphens (`---`), or underscores (`___`) on a line to create a horizontal line.

```markdown
---
---

---
```

Displays as:

---

---

---

## Special Syntax

Besides standard Markdown and GFM, the site supports the following extended syntax through plugins. Some features are processed at build time (such as Typst and encrypted blocks), while others are rendered in the browser when the page opens (such as Mermaid diagrams and card data).

### Callouts

Wrap content with `:::note`, `:::tip`, `:::important`, `:::warning`, or `:::caution` to create different callout styles. Add `[Title]` after the type on the opening line to customize the title; the body supports lists, code blocks, math, and other Markdown.

```markdown
:::note
This is a note.
:::

:::warning[Custom Title]

Callouts can contain lists, inline code, and **emphasis**:

- First item
- Second item
:::
```

Displays as:

:::note
This is a note.
:::

:::warning[Custom Title]

Callouts can contain lists, inline code, and **emphasis**:

- First item
- Second item
:::

### Centered Quotes

For single-line content use `::quote[text]`; for multiple lines or block-level content wrap it in `:::quote`. It centers the content and differs from a regular `>` blockquote.

```markdown
::quote[What you dwell on will echo back.]

:::quote
The universe is a dark forest.

$E = mc^2$
:::
```

Displays as:

::quote[What you dwell on will echo back.]

:::quote
The universe is a dark forest.

$E = mc^2$
:::

### Cards

Put each card directive on its own line; no closing marker is needed:

```markdown
::github{repo="Motues/Momo"}
::music{id="30431366"}
::music{server="tencent" id="0039MnYb0qxYhV"}
```

- `::github{repo="owner/repo"}`: GitHub repository card; `repo` must be in `owner/repo` format.
- `::music{id="song ID"}`: Music card; `server` defaults to NetEase when omitted, and accepts `netease` / `tencent` (alias `qq`) / `kugou` / `kuwo` / `baidu`, with `id` being the song ID on that platform. When inserting a music card in the CMS editor, you can also paste a song link from one of these platforms to detect the platform and ID automatically; unsupported links show a notice.
- The card fetches song info, cover and a playback URL asynchronously, with the platform icon in the top-right corner (falling back to a default music note when no icon exists). Hovering (or keyboard-focusing) the cover reveals a play button; clicking it plays in the background and shows a spinning floating album disc at the bottom-left. Clicking the disc smoothly expands it into a horizontal playback popover: the cover moves to the left and keeps spinning, while the right side shows the title, artist · album (when available), a seekable progress bar, timestamps, pause / resume, collapse and close-player controls. Some platforms or tracks may have no playable URL; the card still links to the platform's song page. When playback-link requests are rate limited, the card asks you to try again later and stops retrying during the cooldown.
- Card data is requested in the browser after the page opens; when offline, scripts are disabled, or the API is unavailable, the card stays in a waiting or error state without affecting the rest of the page.
- These are leaf directives: they cannot contain child content, and you should not add a closing `:::` after them.

### Videos

Put a leaf directive on its own line to embed an external video without writing an iframe by hand:

```markdown
::video{url="https://www.bilibili.com/video/BV1n281ePEd9/" title="Demo video" ratio="16 / 9"}
```

- `url` is required; `title` is used as the iframe title and the no-JS fallback link text, and `ratio` sets the aspect ratio (default `16 / 9`).
- Supported providers include Bilibili, YouTube (privacy-enhanced `youtube-nocookie.com`), Vimeo, TikTok, Instagram, X and direct video URLs; iframes load lazily, while social platforms use their official script embeds.
- Short links or platforms that need a network lookup fall back to a clickable external link; the CMS online-video dialog inserts this directive after resolving a link.
- This is a leaf directive: it cannot contain child content, and you should not add a closing `:::` after it.

### Encrypted Blocks

Wrap the content to protect with `:::encrypt{password="password"}`; the rest of the post stays public:

```markdown
:::encrypt{password="momo123"}

This content appears only after the correct password is entered.

- Lists, code blocks, images, and any other Markdown are allowed
:::
```

Notes:

- `password` is required. Content is encrypted during a production build and expands in place after unlocking. Refreshing keeps it unlocked in the same tab; closing the tab requires entering the password again. Failed attempts are stored in `localStorage` and shared across tabs; repeated failures trigger a temporary lockout.
- The dev server (`pnpm dev`) and CMS preview show plaintext for easier editing; only the `pnpm build` output is encrypted.
- Inside the block, content is excluded from local search, and RSS only shows a notice without outputting plaintext or ciphertext; headings inside the block are kept out of the table of contents until unlocked, then restored as normal headings.
- When nesting another container such as a callout inside the block, the outer container must use four colons (`::::encrypt` … `::::`). Otherwise the inner `:::` closes the encrypted block early and the rest falls outside it; the build reports an error to warn you.
- This is lightweight partial encryption, not strong security: the password lives in the Markdown source and the ciphertext is in the generated HTML, and the frontend failure limit can be bypassed. Do not use it for highly sensitive information or weak passwords.

### Math

Use `$...$` for inline math and `$$...$$` on their own lines for display math:

```markdown
Inline math $E = mc^2$.

$$
\int_{-\infty}^{+\infty} e^{-x^2} \, dx = \sqrt{\pi}
$$
```

Displays as:

Inline math $E = mc^2$.

$$
\int_{-\infty}^{+\infty} e^{-x^2} \, dx = \sqrt{\pi}
$$

- Math is rendered by KaTeX; symbols such as `_` and `*` inside formulas are not treated as Markdown emphasis.
- To show a literal dollar sign in normal text, write `\$` so it is not treated as a math delimiter.
- Inline `$...$` should be paired on the same line or paragraph; display `$$` is best placed on its own lines.

### Typst Diagrams

Write Typst in a `typst` code block and it is compiled to SVG at build time; you can add a title after the language (text wrapped in `*...*` in the title renders in italics):

````markdown
```typst *Area of a circle*
#set page(width: auto, height: auto, margin: 10pt)

$ A = pi r^2 $
```
````

Displays as:

```typst *Area of a circle*
#set page(width: auto, height: auto, margin: 10pt)

$ A = pi r^2 $
```

- Compilation happens at build time, and the page receives a static SVG; browser-side interaction is not supported.
- Set `#set page(width: auto, height: auto, margin: ...)` at the start to control page size; otherwise the default page leaves large margins around the diagram.
- Using Typst packages such as `@preview/...` requires the build environment to fetch them; if compilation fails, the plugin logs an error to the console and falls back to showing the original code block.

### Mermaid Diagrams

Use a `mermaid` code block to draw Mermaid diagrams:

````markdown
```mermaid
flowchart LR
  A[Write] --> B{Build}
  B -->|Pass| C[Publish]
  B -->|Fail| D[Debug]
```
````

- Diagrams render in the browser and follow light/dark theme changes. Once rendered, hovering or focusing shows tool buttons: the top-left buttons switch between the diagram and its source; hold Ctrl/⌘ and scroll or pinch to zoom, and drag to pan after zooming in; click a diagram or the button in its top-right corner to open a floating viewer for a closer look.
- Mermaid syntax is not validated at build time; if there is an error, only the browser console reports it and the source stays on the page as a fallback.
- If the browser script fails to load or run, the source is shown instead. To display Mermaid source as ordinary code, use another language tag (such as `text`).

### Inline Effects

Ruby annotations, spoilers, rainbow text, and underlines are supported, and they can be nested:

```markdown
{汉字}(hàn|zì), {君の名は}(きみ||な|)

!!spoiler!!, ==rainbow==, ++underline++

Nested: !!=={彩虹}(cǎi|hóng)==!!
```

Displays as:

{汉字}(hàn|zì), {君の名は}(きみ||な|)

!!spoiler!!, ==rainbow==, ++underline++

Nested: !!=={彩虹}(cǎi|hóng)==!!

- Ruby: `{base}(reading)` shows one reading above the whole base; separate per-character readings with `|`, e.g. `{汉字}(hàn|zì)`. Leave a slot empty when a character has no reading, e.g. `{君の名は}(きみ||な|)`.
- Spoilers: `!!content!!` is blurred by default. On desktop, hover or click to reveal; a click reveals it for around 3 seconds before blurring again. On mobile, click to reveal, and scrolling about 3 seconds after the click hides it again.
- Rainbow text `==content==` and underline `++content++` only change the styling; copied text stays unchanged.
- These inline markers only apply within plain-text nodes: they cannot span lines or contain links, images, inline code, math, or other nodes (markers inside those, or inside code blocks/inline code, appear literally). Different effects can be nested.

### Image Captions and Groups

An image `title` is displayed as a caption below the image:

```markdown
![Image description](./photo-1.jpg "Image caption")
```

Explicit collages and stacked carousels wrap at least two images in `:::collage` or `:::stack`:

```markdown
:::collage
![Image 1](./photo-1.jpg "Image 1")
![Image 2](./photo-2.jpg)
:::

:::stack
![Image 1](./photo-1.jpg "Image 1")
![Image 2](./photo-2.jpg)
:::
```

- `:::collage` renders a grid collage, with the per-row maximum taken from `siteConfig.theme.imageCollage.maxColumns`. `:::stack` renders a stacked carousel: click the center image to open the lightbox, click a side image, use the arrows, or press the left/right arrow keys to switch; touch swiping is supported.
- Both explicit containers require at least two images and fall back to normal content with fewer; do not wrap images in links, or they will not be collected.
- Explicit containers ignore `imageCollage.enable` and `imageCollage.style` and always work; the card aspect ratio, side counts, card widths, and other `:::stack` settings come from `siteConfig.theme.imageCollage.stack`.
- Captions are not shown below the cards in collages or carousels, but the image `title` is still used as the lightbox caption.
- Without a `:::` wrapper, when `siteConfig.theme.imageCollage.enable` is on, 3 or more consecutive "image-only paragraphs" are automatically folded into one group, using the layout from `imageCollage.style` (`collage` by default, or `stack`); 2 images stay as-is. Text, headings, or other blocks between images, or images wrapped in links, break the continuous group.

### Link Attributes and Footnotes

Append `{target="_blank"}` immediately after a link to open it in a new tab (see "Opening in a New Tab" above for an example):

- The attribute block must directly follow the link's closing parenthesis with no space; only `target`, `rel`, and `class` are recognized. Other attributes or an empty block are shown as plain text.
- Links that open in a new tab automatically get `rel="noopener noreferrer"` and a top-right arrow icon; image-only links do not get the icon.

Use `[^1]` for a footnote reference and define it anywhere with `[^1]: content`:

```markdown
A sentence in the body[^1].

[^1]: Footnote content, supporting Markdown and [links](https://motues.top).
```

Footnote numbers are generated automatically, and clicking the arrow before a footnote jumps back to the body; the custom label only associates the reference with its definition.

### General Notes

- Extended syntax inside inline code or code blocks is shown literally and does not render; wrap syntax in a code block when you need to show it.
- Closing markers `:::` for container directives (`:::note`, `:::quote`, `:::encrypt`, `:::collage`, `:::stack`) must be on their own line. When nesting containers, use more colons on the outer container (e.g. `::::encrypt` … `::::`), or the inner `:::` closes the outer one early.
- With the remote `memos-api` data source, the body is rendered as basic Markdown / GFM only: KaTeX, Typst, Expressive Code, cards, ruby, spoilers, rainbow text, and other extended syntax show up as plain text. Use the `local` data source or the CMS preview for the full feature set.
- `pnpm dev` and the CMS preview reuse the full plugin chain for quick previews; before publishing, rely on the `pnpm build` output (in particular, Typst compiles at build time and encrypted blocks are only encrypted in a production build).
