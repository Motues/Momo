import { el } from '../dom'
import { memosEditable } from '../memo-status'
import { createThemeButton } from '../theme'
import { createLanguageButton, t } from '../i18n'

export type PageKey = 'overview' | 'list' | 'media' | 'memos' | 'config'

// 碎碎念入口只在「已启用 + provider 为 local」时显示；用 hidden 属性而不是不渲染，
// 这样在配置页改完开关后可以立刻更新（见 updateMemosNav）。
function memosLink(active: boolean) {
  const link = el(
    'a',
    {
      class: 'cms-nav-link' + (active ? ' active' : ''),
      href: '#/memos',
      'data-memos-nav': '',
    },
    [t('common.nav.memos')],
  )
  link.hidden = !memosEditable()
  return link
}

/** 配置保存后刷新入口显隐（不重新渲染整个顶栏） */
export function updateMemosNav(): void {
  document.querySelectorAll<HTMLElement>('[data-memos-nav]').forEach((link) => {
    link.hidden = !memosEditable()
  })
}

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
        el('a', { class: 'cms-nav-link' + (active === 'overview' ? ' active' : ''), href: '#/' }, [t('common.nav.overview')]),
        el('a', { class: 'cms-nav-link' + (active === 'list' ? ' active' : ''), href: '#/list' }, [t('common.nav.list')]),
        memosLink(active === 'memos'),
        el('a', { class: 'cms-nav-link' + (active === 'media' ? ' active' : ''), href: '#/media' }, [t('common.nav.media')]),
        el('a', { class: 'cms-nav-link' + (active === 'config' ? ' active' : ''), href: '#/config' }, [t('common.nav.config')]),
      ]),
      el('div', { class: 'cms-header-right' }, [
        right,
        el('span', { class: 'header-sep' }),
        createThemeButton(),
        el('span', { class: 'header-sep' }),
        createLanguageButton(),
      ]),
    ]),
  ])
}
