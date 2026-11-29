import type { PreviewImage, PreviewImageGroup } from './types'

export interface ImageOrderPatch {
  /** 替换区间（相对正文） */
  start: number
  end: number
  /** 替换后的文本 */
  text: string
  /** 换位后的图片元数据：下标 = 预览里的新位置，idx 跟着图片走 */
  images: PreviewImage[]
}

/**
 * 按拖拽后的顺序重排一组图片在正文里的位置。
 *
 * - `order` 是预览里从新位置 0 开始报上来的 `data-cms-idx` 序列（图片的稳定编号），
 *   这里再换算成元数据数组的下标；
 * - 只替换组内图片 token 本身，图片之间的空白（空行 / 缩进）留在原位，源码排版不乱；
 * - 区间对不上（正文在两次预览之间被改过、不是图片 token、顺序不是排列）时返回 null，
 *   绝不写坏用户内容。
 */
export function reorderImageTokens(
  body: string,
  group: PreviewImageGroup,
  order: number[],
): ImageOrderPatch | null {
  const images = group.images
  if (!Array.isArray(images) || images.length < 2) return null
  if (!Array.isArray(order) || order.length !== images.length) return null

  const positions: number[] = []
  const seen = new Set<number>()
  for (const idx of order) {
    const pos = images.findIndex((image) => image.idx === idx)
    if (pos < 0 || seen.has(pos)) return null
    seen.add(pos)
    positions.push(pos)
  }

  const spans: [number, number][] = []
  for (let i = 0; i < images.length; i++) {
    const { start, end } = images[i]
    if (!Number.isInteger(start) || !Number.isInteger(end)) return null
    if (start < 0 || end > body.length || end <= start) return null
    // 区间必须严格递增且不重叠
    if (i > 0 && start < spans[i - 1][1]) return null
    spans.push([start, end])
  }

  const tokens = spans.map(([start, end]) => body.slice(start, end))
  // 区间必须真的落在图片上：正常情况来自同一次预览渲染，这里兜住「正文在两次预览之间被改过」
  if (!tokens.every((token) => token.startsWith('!['))) return null

  const start = spans[0][0]
  const end = spans[spans.length - 1][1]
  let text = ''
  let cursor = start
  const nextImages: PreviewImage[] = []

  for (let i = 0; i < tokens.length; i++) {
    // 前半段原样保留（第一张之前没有东西；其余是上一张之后的空行 / 缩进）
    text += body.slice(cursor, spans[i][0])
    const newStart = start + text.length
    text += tokens[positions[i]]
    nextImages.push({
      ...images[positions[i]],
      start: newStart,
      end: start + text.length,
    })
    cursor = spans[i][1]
  }

  return { start, end, text, images: nextImages }
}
