// preview-images.mjs — 预览里的图片分组标注（编辑器拖拽排序用）
//
// 在 mdast 阶段找出「连续放置、且段落里除空白外只有图片」的图片组（与拼图插件的分组规则一致），
// 给组内每张 image 节点打上 data-cms-gid / data-cms-idx，并记录它在正文 Markdown 里的字符区间。
// 前端据此把「预览里拖动后的顺序」精确写回源码：只在这些区间内换位，中间的空行与其它文字不动。
import { visit } from 'unist-util-visit'

const MIN_IMAGES = 2
const BLANK = /^\s*$/

/** 段落里除空白文本外只有图片 → 返回图片节点数组，否则 null（与拼图插件的判定一致） */
function imagesInParagraph(node) {
  if (!node || node.type !== 'paragraph' || !Array.isArray(node.children)) return null
  const children = node.children.filter(
    (child) => !(child.type === 'text' && BLANK.test(child.value)),
  )
  if (!children.length) return null
  return children.every((child) => child.type === 'image') ? children : null
}

/**
 * 图片在原始 Markdown 里的区间。
 * position 相对「含 frontmatter 的整篇」计费，需要减去 frontmatter 前缀长度 offset。
 */
function spanOf(node, offset) {
  const pos = node.position
  if (!pos || typeof pos.start?.offset !== 'number' || typeof pos.end?.offset !== 'number') return null
  const start = pos.start.offset - offset
  const end = pos.end.offset - offset
  return start >= 0 && end > start ? { start, end } : null
}

/** 把分组信息写到 hast 属性上（拼图 / figure 插件会原样保留 img 节点） */
function annotate(node, gid, idx) {
  const data = node.data || (node.data = {})
  const props = data.hProperties || (data.hProperties = {})
  props['data-cms-gid'] = String(gid)
  props['data-cms-idx'] = String(idx)
}

/**
 * remark 插件：标注图片组，并把分组元数据追加进 options.groups。
 * options.offset 为正文在整篇 Markdown 中的起始偏移（拿不到时传负数 → 完全不标注）。
 */
export function annotatePreviewImages(options = {}) {
  const { offset = 0, minImages = MIN_IMAGES, groups = [] } = options

  return (tree) => {
    if (offset < 0) return
    let gid = 0

    const walk = (node) => {
      const children = node.children
      if (!Array.isArray(children) || !children.length) return

      // 收集「连续的纯图片段落」：mdast 里块级节点之间没有空白文本节点，直接看相邻即可
      let index = 0
      while (index < children.length) {
        const images = imagesInParagraph(children[index])
        if (!images) {
          index += 1
          continue
        }

        const run = [images]
        let last = index
        let cursor = index + 1
        while (cursor < children.length) {
          const more = imagesInParagraph(children[cursor])
          if (!more) break
          run.push(more)
          last = cursor
          cursor += 1
        }

        const all = run.flat()
        if (all.length >= minImages) {
          const spans = all.map((image) => spanOf(image, offset))
          // 位置拿不到就不标注：宁可不能拖，也不能写坏源码
          if (spans.every(Boolean)) {
            gid += 1
            const meta = all.map((image, idx) => {
              annotate(image, gid, idx)
              return {
                idx,
                start: spans[idx].start,
                end: spans[idx].end,
                src: String(image.url || ''),
                alt: String(image.alt || ''),
              }
            })
            groups.push({ gid, images: meta })
          }
        }

        index = last + 1
      }

      for (const child of children) walk(child)
    }

    walk(tree)
  }
}

/** 把 gid 复制到拼图容器上，预览脚本据此找可拖拽的组（没有拼图容器时不支持拖动） */
export function tagPreviewCollage() {
  return (tree) => {
    visit(tree, 'element', (node) => {
      if (node.tagName !== 'div') return
      const className = node.properties?.className
      if (!Array.isArray(className) || !className.includes('image-collage')) return
      const image = findImage(node)
      const gid = image?.properties?.['data-cms-gid']
      if (gid !== undefined) node.properties['data-cms-gid'] = gid
    })
  }
}

function findImage(node) {
  if (!node || !Array.isArray(node.children)) return null
  for (const child of node.children) {
    if (child.type !== 'element') continue
    if (child.tagName === 'img') return child
    const found = findImage(child)
    if (found) return found
  }
  return null
}
