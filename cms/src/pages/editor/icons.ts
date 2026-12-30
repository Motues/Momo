import { el } from '../../dom'

// ---------------- 图标 ----------------
// 顶栏 / 工具栏是纯 icon 按钮（hover 出文字），图标统一 24 视口的线性描边，
// 只有 GitHub 是实心剪影。字形类图标（B / I / fx / ∑ / “）用文字，和参考图一致。
export const SVG_NS = 'http://www.w3.org/2000/svg'

export const ICONS: Record<string, string> = {
  back: '<path d="M14.5 5.5 8 12l6.5 6.5"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  info: '<path d="M14 3.5H7.5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V8z"/><path d="M14 3.5V8h4"/><path d="M9 12.5h6M9 16.5h4"/>',
  external:
    '<path d="M14 4.5h5.5V10"/><path d="M19 5 12 12"/><path d="M18.5 14v4.5a1.5 1.5 0 0 1-1.5 1.5H6a1.5 1.5 0 0 1-1.5-1.5V8A1.5 1.5 0 0 1 6 6.5h4.5"/>',
  folder:
    '<path d="M3.5 7.5A1.5 1.5 0 0 1 5 6h4l2 2.5h8A1.5 1.5 0 0 1 20.5 10v8A1.5 1.5 0 0 1 19 19.5H5A1.5 1.5 0 0 1 3.5 18z"/>',
  eye: '<path d="M3.5 12S6.8 6 12 6s8.5 6 8.5 6-3.2 6-8.5 6S3.5 12 3.5 12Z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff:
    '<path d="M3.5 12S6.8 6 12 6s8.5 6 8.5 6-3.2 6-8.5 6S3.5 12 3.5 12Z"/><circle cx="12" cy="12" r="3"/><path d="m4.5 4.5 15 15"/>',
  trash:
    '<path d="M4 7h16"/><path d="M9.5 7V4.5h5V7"/><path d="m6.5 7 .9 12.6a1.5 1.5 0 0 0 1.5 1.4h6.2a1.5 1.5 0 0 0 1.5-1.4L17.5 7"/><path d="M10.5 11v6M13.5 11v6"/>',
  save: '<path d="M5.5 4.5h10l3 3v12a1.5 1.5 0 0 1-1.5 1.5H6.5A1.5 1.5 0 0 1 5 19.5v-13.5A1.5 1.5 0 0 1 6.5 4.5z"/><path d="M9 4.5v5h5.5v-5"/><path d="M9 20v-5.5h6V20"/>',
  code: '<path d="m9 8.5-4 3.5 4 3.5"/><path d="m15 8.5 4 3.5-4 3.5"/><path d="m13.5 6.5-3 11"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  image:
    '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="8.5" cy="9.5" r="1.4"/><path d="m4 17 3.9-3.9a1.6 1.6 0 0 1 2.2 0l5.4 5.4"/><path d="m13.6 14.2 2-2a1.6 1.6 0 0 1 2.2 0l2.6 2.6"/>',
  images:
    '<rect x="3" y="7" width="12.5" height="12.5" rx="2"/><path d="M7.5 3.5h9A4 4 0 0 1 20.5 7.5v9"/><circle cx="6.8" cy="10.8" r="1.1"/><path d="m3 16 3-2.8 2.7 2.4"/>',
  stack:
    '<rect x="6.5" y="5.5" width="11" height="14" rx="2"/><path d="M4 8.5v8"/><path d="M20 8.5v8"/>',
  video:
    '<rect x="3" y="5.5" width="13" height="13" rx="2.5"/><path d="m16 10 5-3v10l-5-3"/>',
  quote: '<path d="M6.5 5.5v13"/><path d="M11 7.5h9M11 12h9M11 16.5h5.5"/>',
  codeblock: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="m9.5 10.5-2.2 2 2.2 2"/><path d="m14.5 10.5 2.2 2-2.2 2"/>',
  underline: '<path d="M7 4.5v6.5a5 5 0 0 0 10 0V4.5"/><path d="M5.5 20h13"/>',
  highlight: '<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>',
  callout: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11.2v5.3"/><path d="M12 7.9h.01"/>',
  chevronDown: '<path d="m7 10 5 5 5-5"/>',
  article:
    '<path d="M6 4.5h8.5L18 8v11.5H6z"/><path d="M14.5 4.5V8H18"/><path d="M9 12h6M9 15.5h4.5"/>',
  // 字形类图标也画成同一套线性路径：衬线字体的 em 框会带上下留白，和其他图标对不齐
  bold: '<path d="M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8"/>',
  italic: '<path d="M19 4.5h-8.5"/><path d="M13.5 19.5H5"/><path d="M15 4.5 9 19.5"/>',
  dollar: '<path d="M12 4.5v15"/><path d="M16 7H10.2a2.7 2.7 0 0 0 0 5.4h3.6a2.7 2.7 0 0 1 0 5.4H8"/>',
  sigma: '<path d="M18.5 8.5v-3h-13l6.5 6.5-6.5 6.5h13v-3"/>',
  quoteMark:
    '<circle class="ic-solid" cx="7.9" cy="9.6" r="2.7"/><path class="ic-solid" d="M5.8 11.2 4.9 15.6 8.3 12.8z"/><circle class="ic-solid" cx="16.9" cy="9.6" r="2.7"/><path class="ic-solid" d="M14.8 11.2 13.9 15.6 17.3 12.8z"/>',
  more: '<circle class="ic-solid" cx="6" cy="12" r="1.35"/><circle class="ic-solid" cx="12" cy="12" r="1.35"/><circle class="ic-solid" cx="18" cy="12" r="1.35"/>',
  typst: '<path d="M5 5.5h14"/><path d="M12 5.5v13"/>',
  ruby: '<rect x="5" y="10.5" width="14" height="7.5" rx="2"/><path d="M8.5 6.8h7"/>',
  arrowRight: '<path d="M4.5 12h14"/><path d="m12.5 6 6 6-6 6"/>',
  github:
    '<path d="M12 .3a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2.2c-3.3.7-4-1.6-4-1.6-.6-1.4-1.4-1.8-1.4-1.8-1.1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1.1 1.8 2.8 1.3 3.5 1 .1-.8.4-1.3.8-1.6-2.7-.3-5.5-1.3-5.5-5.9 0-1.3.5-2.4 1.2-3.2-.1-.3-.5-1.5.1-3.2 0 0 1-.3 3.3 1.2a11.5 11.5 0 0 1 6 0C17.3 4.7 18.3 5 18.3 5c.6 1.7.2 2.9.1 3.2.8.8 1.2 1.9 1.2 3.2 0 4.6-2.8 5.6-5.5 5.9.4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6A12 12 0 0 0 12 .3"/>',
  music: '<path d="M9 17.5V6.5l10-2v11"/><circle cx="6.8" cy="17.8" r="2.3"/><circle cx="16.8" cy="15.8" r="2.3"/>',
  rainbow: '<path d="M3.5 17.5a8.5 8.5 0 0 1 17 0"/><path d="M7.5 17.5a4.5 4.5 0 0 1 9 0"/><path d="M10.8 17.5a1.2 1.2 0 0 1 2.4 0"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4.5V11h-6.5"/>',
  history: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
}

// 同一个 18px 盒子里，各图标自带的留白并不一致：链接画得偏大、行内代码偏小，
// 按比例收放一下（只缩放绘制内容，盒子不变）才和其他图标看起来一样重
export const ICON_SCALE: Record<string, number> = {
  link: 0.87,
  code: 1.14,
  // GitHub 剪影本身画满 24 视口，比同菜单里的线性图标大一圈
  github: 0.86,
  // 荧光笔图标右上角到 x=22 / 左下角到 x=3，按比例收一档才和其余线性图标齐平
  highlight: 0.86,
}

export function icon(name: string, opts: { filled?: boolean } = {}) {
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('class', 'cms-ic' + (opts.filled ? ' cms-ic--fill' : ''))
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  const scale = ICON_SCALE[name]
  if (scale) svg.style.transform = `scale(${scale})`
  svg.innerHTML = ICONS[name] || ''
  return svg
}

// 顶栏图标按钮：提示文案同时作为 aria-label（按钮本身没有可见文字）
export function iconBtn(
  id: string,
  iconName: string,
  tip: string,
  onClick: () => void,
  extra = '',
) {
  const btn = el(
    'button',
    {
      class: 'icon-btn' + (extra ? ' ' + extra : ''),
      id,
      type: 'button',
      'data-tip': tip,
      'aria-label': tip,
      onclick: onClick,
    },
    [],
  )
  btn.append(icon(iconName))
  return btn
}
