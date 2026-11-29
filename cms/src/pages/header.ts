import { el } from '../dom'

export type PageKey = 'overview' | 'list' | 'media' | 'config'

// 顶栏：Logo + 页面导航 + 右侧操作区
// ⚠️ 右侧操作区单独包一层 .cms-header-right：顶栏用 grid 三段布局（1fr auto 1fr），
// 导航才能始终居中；操作区直接是 <button> 时两侧列宽对不上，导航会随按钮数量左右平移。
export function pageHeader(active: PageKey, right: HTMLElement) {
  return el('header', { class: 'cms-header' }, [
    el('div', { class: 'cms-header-inner cms-page-header' }, [
      el('h1', { class: 'cms-logo' }, [
        'Momo ',
        el('span', { class: 'cms-logo-sub' }, ['CMS']),
      ]),
      el('nav', { class: 'cms-nav' }, [
        el('a', { class: 'cms-nav-link' + (active === 'overview' ? ' active' : ''), href: '#/' }, ['概览']),
        el('a', { class: 'cms-nav-link' + (active === 'list' ? ' active' : ''), href: '#/list' }, ['文章列表']),
        el('a', { class: 'cms-nav-link' + (active === 'media' ? ' active' : ''), href: '#/media' }, ['媒体库']),
        el('a', { class: 'cms-nav-link' + (active === 'config' ? ' active' : ''), href: '#/config' }, ['网站配置']),
      ]),
      el('div', { class: 'cms-header-right' }, [right]),
    ]),
  ])
}
