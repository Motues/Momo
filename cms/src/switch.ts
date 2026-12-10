// switch.ts —— 统一的开关控件：网站配置页与文章信息弹窗共用同一套样式。
// 原生 checkbox 铺满整个开关（绝对定位、透明），点击、键盘焦点、表单值都还是它自己的；
// 外层用 <label> 包住时，点标题也能切换。
import { el } from './dom'

export function cmsSwitch(input: HTMLInputElement): HTMLElement {
  return el('span', { class: 'cms-switch' }, [
    input,
    el('span', { class: 'cms-switch-track', 'aria-hidden': 'true' }),
  ])
}
