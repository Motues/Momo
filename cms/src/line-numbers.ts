// 编辑器行号：在 textarea 左侧加一列不可交互的行号，跟随滚动并处理软换行。
//
// 行号按「源码逻辑行」编号：长行自动折行时，行号停在第一视觉行。
// 换行位置用与 textarea 同字体 / 同宽度的隐藏镜像测量，避免软换行后行号错位。
// textarea 本身只增加左侧内边距，不改 value、选区、输入法或拖拽排序逻辑。

export interface LineNumbersHandle {
  refresh(): void
  destroy(): void
}

const NOOP: LineNumbersHandle = { refresh: () => {}, destroy: () => {} }

export function attachLineNumbers(textarea: HTMLTextAreaElement): LineNumbersHandle {
  const parent = textarea.parentElement
  if (!parent || textarea.dataset.lineNumbers === '1') return NOOP
  const view = textarea.ownerDocument.defaultView
  if (!view) return NOOP
  const win: Window = view
  const doc = textarea.ownerDocument
  textarea.dataset.lineNumbers = '1'

  const initial = win.getComputedStyle(textarea)
  const basePadLeft = parseFloat(initial.paddingLeft) || 16

  const wrapper = doc.createElement('div')
  wrapper.className = 'ln-editor'
  wrapper.style.setProperty('--ln-pad-left', basePadLeft + 'px')

  const gutter = doc.createElement('div')
  gutter.className = 'ln-gutter'
  gutter.setAttribute('aria-hidden', 'true')
  const inner = doc.createElement('div')
  inner.className = 'ln-gutter-inner'
  gutter.append(inner)

  const mirror = doc.createElement('div')
  mirror.className = 'ln-mirror'
  mirror.setAttribute('aria-hidden', 'true')

  parent.insertBefore(wrapper, textarea)
  wrapper.append(gutter, mirror, textarea)

  let pending = false
  let destroyed = false
  let timer = 0
  let lastValue = textarea.value
  let lastWidth = -1

  function updateTransform() {
    inner.style.transform = 'translateY(' + (-textarea.scrollTop) + 'px)'
  }

  function refresh() {
    if (destroyed) return
    const lines = textarea.value.split('\n')
    const digits = Math.max(2, String(lines.length).length)
    const gutterWidth = Math.max(40, 22 + digits * 8)
    wrapper.style.setProperty('--ln-width', gutterWidth + 'px')

    // 行号槽宽度可能刚变过，先写好再读 paddingLeft / 内容宽度，镜像才不会差几像素
    const style = win.getComputedStyle(textarea)
    const fontSize = parseFloat(style.fontSize) || 13.5
    const lineHeight = parseFloat(style.lineHeight) || fontSize * 1.8
    const paddingTop = parseFloat(style.paddingTop) || 16
    const paddingLeft = parseFloat(style.paddingLeft) || 0
    const paddingRight = parseFloat(style.paddingRight) || 0

    const width = Math.max(0, textarea.clientWidth - paddingLeft - paddingRight)
    lastWidth = width
    lastValue = textarea.value

    mirror.style.width = width + 'px'
    mirror.style.fontFamily = style.fontFamily
    mirror.style.fontSize = style.fontSize
    mirror.style.fontWeight = style.fontWeight
    mirror.style.fontStyle = style.fontStyle
    mirror.style.lineHeight = style.lineHeight
    mirror.style.letterSpacing = style.letterSpacing
    mirror.style.tabSize = style.tabSize
    mirror.style.whiteSpace = style.whiteSpace || 'pre-wrap'
    mirror.style.overflowWrap = style.overflowWrap || 'break-word'
    mirror.style.wordBreak = style.wordBreak || 'break-word'

    mirror.textContent = ''
    const rows = doc.createDocumentFragment()
    for (const line of lines) {
      const row = doc.createElement('div')
      row.className = 'ln-mirror-line'
      // 空行也要占一个行高，否则后续行号会整体上移
      row.textContent = line || '\u200b'
      row.style.minHeight = lineHeight + 'px'
      rows.append(row)
    }
    mirror.append(rows)

    const fragment = doc.createDocumentFragment()
    const children = mirror.children
    for (let index = 0; index < children.length; index++) {
      const row = children[index] as HTMLElement
      const number = doc.createElement('span')
      number.className = 'ln-number'
      number.textContent = String(index + 1)
      number.style.top = paddingTop + row.offsetTop + 'px'
      number.style.lineHeight = lineHeight + 'px'
      number.style.fontSize = Math.min(fontSize, 13) + 'px'
      fragment.append(number)
    }
    inner.textContent = ''
    inner.append(fragment)
    updateTransform()
  }

  function scheduleRefresh() {
    if (destroyed || pending) return
    pending = true
    timer = win.setTimeout(() => {
      pending = false
      if (!destroyed) refresh()
    }, 0)
  }

  function onInput() {
    scheduleRefresh()
  }
  function onScroll() {
    updateTransform()
  }
  function onResize() {
    if (textarea.clientWidth !== lastWidth || textarea.value !== lastValue) refresh()
    else updateTransform()
  }

  textarea.addEventListener('input', onInput)
  textarea.addEventListener('scroll', onScroll, { passive: true })
  win.addEventListener('resize', onResize)

  let observer: ResizeObserver | null = null
  const ResizeObserverCtor = (win as Window & { ResizeObserver?: typeof ResizeObserver }).ResizeObserver
  if (typeof ResizeObserverCtor !== 'undefined') {
    observer = new ResizeObserverCtor(onResize)
    observer.observe(textarea)
  }

  refresh()

  return {
    refresh,
    destroy() {
      destroyed = true
      if (timer) win.clearTimeout(timer)
      textarea.removeEventListener('input', onInput)
      textarea.removeEventListener('scroll', onScroll)
      win.removeEventListener('resize', onResize)
      observer?.disconnect()
      delete textarea.dataset.lineNumbers
    },
  }
}
