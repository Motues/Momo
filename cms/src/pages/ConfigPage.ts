// ConfigPage.ts — 网站配置（src/config.ts）可视化编辑：保存时服务端只写回真正改动过的字段，注释与排版保持不变
import { api } from '../api'
import type { ConfigDoc, ConfigValues, FriendLinkItem } from '../types'
import { el, escapeHtml } from '../dom'
import { createSelect } from '../select'
import { createConfigToc, type ConfigToc } from './config-toc'
import { openMediaPicker } from './media-picker'
import { pageHeader, updateMemosNav } from './header'
import { loadMemoStatus } from '../memo-status'
import { toast } from '../ui'
import { cmsSwitch } from '../switch'

// ---------------- 表单描述 ----------------

type FieldType = 'text' | 'number' | 'bool' | 'select' | 'tags' | 'textarea'

interface FieldDef {
  path: (string | number)[]
  label: string
  // 缺省为单行文本输入
  type?: FieldType
  // 界面上的简短说明（一行说完）；detail 是省略掉的完整说明，悬停可见
  hint?: string
  detail?: string
  options?: string[]
  mono?: boolean
  placeholder?: string
  wide?: boolean
  // textarea 的行数（type 为 textarea 时生效）
  rows?: number
  // 图片路径字段：输入框旁边多一个「从媒体库选图」按钮（只列 public 图片，路径写成 /xxx）
  media?: boolean
  // 同名的连续字段算一组：组前显示小标题，把「主题与动效」「Cover 文案」按语义分段
  group?: string
  // 仅当另一个字段等于指定值时才显示（例如 memos.options 只在 provider 为 memos-api 时显示）
  showWhen?: { path: (string | number)[]; equals: string }
}

interface SectionDef {
  id: string
  title: string
  desc?: string
  fields?: FieldDef[]
  kind?: 'friendLinks'
}

interface ConfigState {
  values: ConfigValues
  source: string
  snapshot: string
  dirty: boolean
  saving: boolean
  // 本次删掉、但还留在文件里的友链（它们在原文数组里的下标）：保存时交给服务端改写成注释
  removedLinks: number[]
  toc: ConfigToc
}

// 各页面 Cover 文案的字段（与 i18nConfig.translations 结构对应）
const COVER_PAGES = [
  { key: 'home', label: '首页' },
  { key: 'archive', label: '归档页' },
  { key: 'about', label: '关于页' },
  { key: 'friends', label: '友链页' },
  { key: 'memos', label: '碎碎念页' },
]

function buildSections(values: ConfigValues): SectionDef[] {
  const langs: string[] = Array.isArray(values?.i18nConfig?.supportedLanguages)
    ? values.i18nConfig.supportedLanguages
    : []
  const sections: SectionDef[] = [
    {
      id: 'site',
      title: '站点信息',
      desc: '站点的名称、域名与图标；改完需要重新构建博客才会生效',
      fields: [
        { path: ['siteConfig', 'title'], label: '站点标题 title', hint: '浏览器标签栏与搜索结果里显示的名字' },
        { path: ['siteConfig', 'subTitle'], label: '副标题 subTitle', hint: '留空时标签栏只显示站点标题' },
        {
          path: ['siteConfig', 'description', 'zh-cn'],
          label: '站点描述（中文）',
          wide: true,
          hint: '页面没有自己的描述时作为兜底，建议 80-160 字',
          detail: '写进 meta description / og:description，搜索引擎与分享卡片都用它',
        },
        {
          path: ['siteConfig', 'description', 'en'],
          label: '站点描述（英文）',
          wide: true,
          hint: '英文页面使用；description 写成单个字符串时留空即可',
        },
        {
          path: ['siteConfig', 'rootSiteUrl'],
          label: '站点根地址 rootSiteUrl',
          mono: true,
          wide: true,
          hint: '用来生成 SEO 与分享的绝对链接',
        },
        { path: ['siteConfig', 'favicon'], label: 'favicon 路径', mono: true, hint: '相对 /public，如 /favicon/favicon.ico' },
        {
          path: ['siteConfig', 'logo', 'enable'],
          label: '自定义 Logo logo.enable',
          type: 'bool',
          hint: '用图片替代顶栏左上角的站点标题',
          detail: '顶栏与移动端抽屉一起生效；关闭时与原来完全一致（需重新构建博客）',
        },
        {
          path: ['siteConfig', 'logo', 'image'],
          label: 'Logo 图片 logo.image',
          mono: true,
          wide: true,
          media: true,
          hint: '以 / 开头相对 /public，否则相对 /src（如 assets/logo.svg）',
          detail: '支持 png / jpg / webp / svg；SVG 会内联，用 currentColor 可跟随深浅色',
          showWhen: { path: ['siteConfig', 'logo', 'enable'], equals: 'true' },
        },
        {
          path: ['siteConfig', 'logo', 'text'],
          label: '图片旁保留站点标题 logo.text',
          type: 'bool',
          hint: '关闭时只显示 Logo 图片',
          showWhen: { path: ['siteConfig', 'logo', 'enable'], equals: 'true' },
        },
        { path: ['siteConfig', 'pageSize'], label: '每页文章数 pageSize', type: 'number', hint: '首页与归档页每页显示的文章数量' },
      ],
    },
    {
      id: 'page',
      title: '阅读与目录',
      desc: '文章页右侧的目录，以及文章底部的上下篇导航',
      fields: [
        { path: ['siteConfig', 'toc', 'enable'], label: '目录 toc.enable', type: 'bool', hint: '文章页显示可跳转的标题目录' },
        { path: ['siteConfig', 'toc', 'depth'], label: '目录最大层级 toc.depth', type: 'number', hint: '1 - 4，越大目录越深' },
        { path: ['siteConfig', 'blogNavi', 'enable'], label: '底部文章导航 blogNavi', type: 'bool', hint: '文章底部显示上一篇 / 下一篇' },
      ],
    },
    {
      id: 'external',
      title: '外链提示',
      desc: '点击站外链接时先弹窗确认「继续前往 / 留在本站」',
      fields: [
        {
          path: ['siteConfig', 'externalLink', 'enable'],
          label: '外链提示弹窗 externalLink.enable',
          type: 'bool',
          hint: '关闭后点击站外链接直接跳转',
          detail: '同一根域名下的子域名（如 www.example.com）不算站外；改动需重新构建博客才生效',
        },
      ],
    },
    {
      id: 'comments',
      title: '评论',
      desc: '评论组件与它背后的服务地址',
      fields: [
        { path: ['siteConfig', 'comments', 'enable'], label: '启用评论', type: 'bool', hint: '文章页底部显示评论区' },
        {
          path: ['siteConfig', 'comments', 'platform'],
          label: '评论平台 platform',
          type: 'select',
          options: ['default', 'twikoo'],
          hint: 'default：Momo 后端；twikoo：Twikoo',
        },
        { path: ['siteConfig', 'comments', 'backendUrl'], label: '后端地址 backendUrl', mono: true, wide: true, hint: '评论服务的接口地址' },
      ],
    },
    {
      id: 'analytics',
      title: '网站统计',
      desc: '统计脚本总开关与自定义脚本；改动需要重新构建博客才会生效',
      fields: [
        {
          path: ['siteConfig', 'analytics', 'enable'],
          label: '启用统计 analytics.enable',
          type: 'bool',
          hint: '关闭后页面不输出任何统计脚本，也不做统计域名的预连接',
          detail: '脚本只插入 <head> 一次；站内换页不会重复加载，PV 由下面的 spaPageView 补报',
        },
        {
          path: ['siteConfig', 'analytics', 'script'],
          label: '统计脚本 analytics.script',
          type: 'textarea',
          rows: 4,
          wide: true,
          mono: true,
          placeholder: '<script defer src="https://umami.example.com/script.js"></script>',
          hint: '粘贴完整的 <script> 标签，可以写多条',
          detail:
            '默认是 Umami；换成 Plausible / Google Analytics / 百度统计等时整段替换即可。' +
            '保存时新起一行只是排版，脚本会被写成一行转义字符串，不影响执行',
          showWhen: { path: ['siteConfig', 'analytics', 'enable'], equals: 'true' },
        },
        {
          path: ['siteConfig', 'analytics', 'spaPageView'],
          label: '站内换页补报 PV spaPageView',
          type: 'bool',
          hint: '只对 Umami 生效（调用 window.umami.track）',
          detail:
            'swup 不整页刷新，统计脚本的自动 PV 不会触发，打开后每次站内换页补报一次；' +
            '自定义脚本自己处理了 SPA 上报时请关闭，避免重复计数',
          showWhen: { path: ['siteConfig', 'analytics', 'enable'], equals: 'true' },
        },
      ],
    },
    {
      id: 'memos',
      title: '碎碎念',
      desc: '默认关闭；开启后生成 /memos/ 页并在顶栏出现入口',
      fields: [
        {
          path: ['siteConfig', 'memos', 'enable'],
          label: '启用碎碎念 memos.enable',
          type: 'bool',
          hint: '开启后生成 /memos/ 页并在顶栏出现入口',
          detail: '关闭时与原来完全一致；改动需重新构建博客才会生效',
        },
        {
          path: ['siteConfig', 'memos', 'provider'],
          label: '数据源 provider',
          type: 'select',
          options: ['local', 'memos-api'],
          hint: 'local：内容放在仓库里，可在 CMS 编辑；memos-api：运行时请求自建 Memos',
          detail:
            'local：一个 Markdown 文件一条（文件名 YYYY-MM-DD 是发布时间，同一天多条用 -2、-3 后缀）；' +
            'memos-api：浏览器直接请求自建 Memos 实例，新增内容不需要重新构建，但在 CMS 里只读',
        },
        {
          path: ['siteConfig', 'memos', 'options', 'apiUrl'],
          label: 'Memos 地址 options.apiUrl',
          mono: true,
          wide: true,
          hint: '如 https://memos.example.com（也可以写到 /api）',
          showWhen: { path: ['siteConfig', 'memos', 'provider'], equals: 'memos-api' },
        },
        {
          path: ['siteConfig', 'memos', 'options', 'filter'],
          label: '列表过滤 options.filter',
          mono: true,
          wide: true,
          hint: 'CEL 表达式，默认 visibility == "PUBLIC"',
          detail: '新版 Memos 可再加 parent == null 排除评论',
          showWhen: { path: ['siteConfig', 'memos', 'provider'], equals: 'memos-api' },
        },
        {
          path: ['siteConfig', 'memos', 'options', 'pageSize'],
          label: '每页条数 options.pageSize',
          type: 'number',
          hint: '默认 50，脚本会按 nextPageToken 继续翻页',
          showWhen: { path: ['siteConfig', 'memos', 'provider'], equals: 'memos-api' },
        },
        {
          path: ['siteConfig', 'memos', 'options', 'token'],
          label: '访问令牌 options.token',
          mono: true,
          wide: true,
          hint: '建议留空，改用环境变量 MEMOS_TOKEN',
          detail: '运行时模式下 token 会出现在前端页面里，请使用可随时撤销的专用 token',
          showWhen: { path: ['siteConfig', 'memos', 'provider'], equals: 'memos-api' },
        },
      ],
    },
    {
      id: 'theme',
      title: '主题与动效',
      desc: '博客前端的入场动画、图片与滚动条；改动基本都需要重新构建博客',
      // group：同名连续字段算一组，组前显示小标题
      // （动效基础 / 图片拼图 / 卡片封面 / 首页照片封面 / 悬浮滚动条）
      fields: [
        { path: ['siteConfig', 'theme', 'AOS'], label: '入场动画（滚动显现）', type: 'bool', group: '动效基础', hint: '内容滚动进入视口时淡入上浮' },
        { path: ['siteConfig', 'theme', 'LQIP'], label: '图片占位 LQIP', type: 'bool', group: '动效基础', hint: '图片加载前先显示一张模糊小图' },
        { path: ['siteConfig', 'theme', 'PhotoSwipe'], label: '图片查看器 PhotoSwipe', type: 'bool', group: '动效基础', hint: '点击正文图片时全屏查看' },
        {
          path: ['siteConfig', 'theme', 'readingProgress'],
          label: '顶部阅读进度条 readingProgress',
          type: 'bool',
          group: '动效基础',
          hint: '文章页顶部显示 2px 阅读进度条',
        },
        {
          path: ['siteConfig', 'theme', 'imageCollage', 'enable'],
          label: '连续图片自动拼图 imageCollage',
          type: 'bool',
          group: '图片拼图',
          hint: '正文里连续放置的多张图片自动排成网格',
          detail:
            '不显示图注；每行高度由该行最宽的图片决定并让它完整显示，其余按这个高度裁切（需重新构建博客）',
        },
        {
          path: ['siteConfig', 'theme', 'imageCollage', 'maxColumns'],
          label: '拼图每行最多几张 maxColumns',
          type: 'number',
          group: '图片拼图',
          hint: '2 - 6，实际每行张数按图片数量自动选',
        },
        {
          path: ['siteConfig', 'theme', 'postCard', 'imageMode'],
          label: '卡片封面模式',
          type: 'select',
          options: ['top', 'background'],
          group: '卡片封面',
          hint: 'top：封面在上方；background：封面作为卡片背景',
        },
        {
          path: ['siteConfig', 'theme', 'photoCover', 'enable'],
          label: '首页照片封面 photoCover',
          type: 'bool',
          group: '首页照片封面',
          hint: '首页第一页用整屏照片做背景',
          detail: '标题与副标题居中显示；向下滚动时标题落回正常位置、照片淡成底色（需重新构建博客）',
        },
        {
          path: ['siteConfig', 'theme', 'photoCover', 'image'],
          label: '照片路径 photoCover.image',
          mono: true,
          group: '首页照片封面',
          hint: '以 / 开头相对 /public，否则相对 /src（如 assets/cover.jpg）',
          detail:
            '模糊底图由构建期自动生成，无需自己准备；想换成自己挑的小图，可在 public 下同名目录的 preview/ 里放一张（存在时优先用它）',
        },
        {
          path: ['siteConfig', 'theme', 'photoCover', 'mask'],
          label: '蒙版浓度 photoCover.mask',
          type: 'number',
          group: '首页照片封面',
          hint: '0 - 1，越大白色标题越清楚',
        },
        {
          path: ['siteConfig', 'theme', 'overlayScrollbars', 'enable'],
          label: '悬浮滚动条 overlayScrollbars',
          type: 'bool',
          group: '悬浮滚动条',
          hint: '用悬浮式滚动条替换浏览器默认滚动条',
        },
        {
          path: ['siteConfig', 'theme', 'overlayScrollbars', 'autoHide'],
          label: '滚动条自动隐藏 autoHide',
          type: 'select',
          options: ['never', 'scroll', 'move', 'leave'],
          group: '悬浮滚动条',
          hint: 'never：常显；scroll：滚动时显示；move：指针移入或滚动时显示；leave：指针离开且不滚动时隐藏',
        },
        {
          path: ['siteConfig', 'theme', 'overlayScrollbars', 'size'],
          label: '滚动条粗细 size',
          type: 'number',
          group: '悬浮滚动条',
          hint: '单位 px',
        },
      ],
    },
    {
      id: 'code',
      title: '代码块',
      desc: 'Expressive Code 代码高亮；保存后需重新构建博客，CMS 预览会自动跟随',
      fields: [
        {
          path: ['siteConfig', 'expressiveCode', 'enable'],
          label: '启用 Expressive Code',
          type: 'bool',
          hint: '关闭后代码块回退为纯文本',
        },
        {
          path: ['siteConfig', 'expressiveCode', 'theme'],
          label: '代码主题 theme',
          type: 'select',
          options: [
            'one-dark-pro',
            'one-light',
            'github-dark',
            'github-light',
            'vitesse-dark',
            'vitesse-light',
            'dracula',
            'nord',
            'monokai',
            'solarized-dark',
            'solarized-light',
          ],
          hint: 'Shiki 主题名，深浅色共用同一套主题',
        },
      ],
    },
    {
      id: 'profile',
      title: '个人信息',
      desc: '页脚版权与文章署名里用到的作者信息',
      fields: [
        {
          path: ['profileConfig', 'avatar'],
          label: '头像 avatar',
          mono: true,
          hint: '相对 /src；以 / 开头则相对 /public',
        },
        { path: ['profileConfig', 'name'], label: '昵称 name' },
        { path: ['profileConfig', 'description'], label: '简介 description', wide: true },
        { path: ['profileConfig', 'indexPage'], label: '个人主页 indexPage', mono: true, wide: true },
        { path: ['profileConfig', 'startYear'], label: '建站年份 startYear', type: 'number', hint: '用于计算建站时长' },
      ],
    },
    {
      id: 'license',
      title: '许可协议',
      desc: '文章底部的版权声明',
      fields: [
        { path: ['licenseConfig', 'enable'], label: '启用许可信息', type: 'bool', hint: '文章底部显示许可信息' },
        { path: ['licenseConfig', 'name'], label: '协议名称', wide: true },
        { path: ['licenseConfig', 'url'], label: '协议地址', mono: true, wide: true },
      ],
    },
    {
      id: 'i18n',
      title: '国际化',
      desc: '支持的语种与默认语言；各页面的 Cover 文案见下方分区',
      fields: [
        { path: ['i18nConfig', 'defaultLanguage'], label: '默认语言 defaultLanguage', type: 'select', options: langs },
        {
          path: ['i18nConfig', 'supportedLanguages'],
          label: '支持的语言 supportedLanguages',
          type: 'tags',
          wide: true,
          hint: '用逗号分隔，如 zh-cn, en',
        },
      ],
    },
    {
      id: 'friends',
      title: '友情链接',
      desc: '每项包含名称、头像、地址与描述；删除时整项会注释保留在 src/config.ts 里，取消注释即可恢复',
      kind: 'friendLinks',
    },
  ]

  // 每种语言的 Cover 文案（首页 / 归档 / 关于 / 友链 / 碎碎念 的大标题与副标题），按页面分组
  for (const lang of langs) {
    const fields: FieldDef[] = []
    for (const page of COVER_PAGES) {
      const base = ['i18nConfig', 'translations', lang, 'Cover']
      fields.push({
        path: [...base, 'title', page.key],
        label: `标题 ${page.key}.title`,
        group: page.label,
      })
      fields.push({
        path: [...base, 'subTitle', page.key],
        label: `副标题 ${page.key}.subTitle`,
        group: page.label,
        hint: page.key === 'archive' ? '支持 {count} 占位符' : undefined,
      })
    }
    sections.push({
      id: `cover-${lang}`,
      title: `Cover 文案 · ${lang}`,
      desc: '各页面的大标题与副标题；改完需重新构建博客',
      fields,
    })
  }

  return sections
}

// ---------------- 入口 ----------------

export async function renderConfig(root: HTMLElement) {
  let doc: ConfigDoc
  try {
    doc = await api.getConfig()
  } catch (e) {
    root.append(el('div', { class: 'cms-error' }, [escapeHtml((e as Error).message)]))
    return
  }

  const state: ConfigState = {
    values: doc.values || {},
    source: doc.source || '',
    snapshot: '',
    dirty: false,
    saving: false,
    removedLinks: [],
    toc: createConfigToc(),
  }
  tagLinkOrigins(state)
  state.snapshot = snapshotOf(state)

  const badge = el('span', { class: 'dirty-badge', hidden: true }, ['● 未保存'])
  const main = el('main', { class: 'cms-main cms-config' })

  const saveBtn = el('button', { class: 'btn btn-primary', onclick: () => doSave(state, main, badge) }, [
    '保存配置',
  ])
  const reloadBtn = el('button', { class: 'btn', onclick: () => doReload(state, main, badge) }, ['重新加载'])

  root.append(
    pageHeader('config', el('div', { class: 'editor-actions' }, [badge, reloadBtn, saveBtn])),
    state.toc.el,
    main,
  )
  renderBody(main, state, badge)

  // Ctrl+S 保存 / 离开页面前提醒
  const onKey = (e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault()
      doSave(state, main, badge)
    }
  }
  const onBeforeUnload = (e: BeforeUnloadEvent) => {
    if (state.dirty) {
      e.preventDefault()
      e.returnValue = ''
    }
  }
  document.addEventListener('keydown', onKey)
  window.addEventListener('beforeunload', onBeforeUnload)
  ;(root as HTMLElement & { __cleanup?: () => void }).__cleanup = () => {
    document.removeEventListener('keydown', onKey)
    window.removeEventListener('beforeunload', onBeforeUnload)
    state.toc.destroy()
  }
}

// ---------------- 渲染 ----------------

function renderBody(main: HTMLElement, state: ConfigState, badge: HTMLElement) {
  const scrollY = window.scrollY
  main.innerHTML = ''
  main.append(
    el('div', { class: 'cfg-intro' }, [
      '配置文件 ',
      el('code', {}, ['src/config.ts']),
      '：修改后点击右上角「保存配置」写回文件（只改写改动过的字段，注释与排版保持不变）。',
    ]),
  )
  const sections = buildSections(state.values)
  for (const section of sections) {
    main.append(renderSection(section, state, main, badge))
  }
  main.append(renderSource(state))
  // 有 showWhen 的字段（如 memos.options）按当前 provider 决定显隐
  syncFieldVisibility(state)
  // 悬浮目录栏跟着分区列表走（保存 / 重新加载 / 改了语种都会重建表单）
  state.toc.setSections(sections.map((s) => ({ id: s.id, title: s.title })))
  window.scrollTo(0, scrollY)
}

// 字段是否应该显示：showWhen 为空时永远显示，否则比较目标路径的当前值
function fieldVisible(field: FieldDef, state: ConfigState): boolean {
  if (!field.showWhen) return true
  return String(getByPath(state.values, field.showWhen.path) ?? '') === field.showWhen.equals
}

// 把 showWhen 写成 data 属性，供改值时原地切换（不用整页重建，不丢焦点）
function applyShowWhen(node: HTMLElement, field: FieldDef, state: ConfigState) {
  if (!field.showWhen) return
  node.dataset.showPath = JSON.stringify(field.showWhen.path)
  node.dataset.showEquals = field.showWhen.equals
  node.hidden = !fieldVisible(field, state)
}

function syncFieldVisibility(state: ConfigState) {
  document.querySelectorAll<HTMLElement>('.cfg-row[data-show-path]').forEach((node) => {
    let path: (string | number)[] = []
    try {
      path = JSON.parse(node.dataset.showPath || '[]')
    } catch {
      return
    }
    node.hidden = String(getByPath(state.values, path) ?? '') !== (node.dataset.showEquals ?? '')
  })
}

function renderSection(
  section: SectionDef,
  state: ConfigState,
  main: HTMLElement,
  badge: HTMLElement,
): HTMLElement {
  const body =
    section.kind === 'friendLinks'
      ? renderFriendLinks(state, main, badge)
      : renderFields(section.fields || [], state, badge)

  return el('section', { class: 'panel cfg-section', id: `cfg-${section.id}` }, [
    el('div', { class: 'cfg-section-head' }, [
      el('h2', { class: 'cfg-title' }, [section.title]),
      section.desc ? el('p', { class: 'cfg-desc' }, [section.desc]) : null,
    ]),
    body,
  ])
}

// 「目录最大层级 toc.depth」：把结尾的配置键拆成等宽小标签，标题本身只留中文。
// 只认小写开头的键（toc.depth / pageSize），所以 "启用 Expressive Code" 里的 Code 不会被拆开。
function labelParts(label: string): (string | HTMLElement)[] {
  const matched = /^(.*\S)\s+([a-z][A-Za-z0-9]*(?:\.[A-Za-z0-9]+)*)$/.exec(label)
  if (!matched) return [label]
  return [matched[1], el('code', { class: 'cfg-key' }, [matched[2]])]
}

// 一行的左侧：标题（主文字色）+ 一句说明（灰）；detail 是省略掉的完整说明，悬停可见
function renderRowInfo(field: FieldDef): HTMLElement {
  return el('div', { class: 'cfg-row-info' }, [
    el('div', { class: 'cfg-label' }, labelParts(field.label)),
    field.hint ? el('div', { class: 'cfg-hint', title: field.detail }, [field.hint]) : null,
  ])
}

// 全部字段排成一列；没有小标题的项之间由 CSS 画横线。
// 有小标题的分组（动效基础 / 图片拼图 / Cover 的各个页面）算「同一小类」，
// 组内各项不再画线，只在组与组之间用一条线 + 小标题隔开。
function renderFields(fields: FieldDef[], state: ConfigState, badge: HTMLElement): HTMLElement {
  const runs: { group?: string; fields: FieldDef[] }[] = []
  for (const field of fields) {
    const last = runs[runs.length - 1]
    if (last && last.group === field.group) last.fields.push(field)
    else runs.push({ group: field.group, fields: [field] })
  }

  const list = el('div', { class: 'cfg-list' })
  for (const run of runs) {
    if (run.group) list.append(el('div', { class: 'cfg-group-title' }, [run.group]))
    for (const field of run.fields) {
      const row = renderField(field, state, badge)
      if (run.group) row.classList.add('cfg-row-grouped')
      list.append(row)
    }
  }
  return list
}

function renderField(field: FieldDef, state: ConfigState, badge: HTMLElement): HTMLElement {
  const value = getByPath(state.values, field.path)
  const set = (v: unknown) => {
    setByPath(state.values, field.path, v)
    markDirty(state, badge)
    syncFieldVisibility(state)
  }

  if (field.type === 'bool') {
    // 整行都是 <label>：点标题、点开关都能切换（控件本身不再套一层 label）
    const wrapper = el('label', { class: 'cfg-row cfg-row-check' + (field.wide ? ' wide' : '') }, [
      renderRowInfo(field),
      el('div', { class: 'cfg-row-control' }, [
        cmsSwitch(
          el('input', {
            type: 'checkbox',
            checked: !!value,
            onchange: (e: Event) => set((e.target as HTMLInputElement).checked),
          }),
        ),
      ]),
    ])
    applyShowWhen(wrapper, field, state)
    return wrapper
  }

  let control: HTMLElement
  if (field.type === 'select') {
    const options = [...(field.options || [])]
    if (value !== undefined && value !== null && !options.includes(String(value))) {
      options.push(String(value))
    }
    control = createSelect({
      options: options.map((o) => ({ value: o, label: o })),
      value: String(value ?? ''),
      onChange: (v: string) => set(v),
    })
  } else if (field.type === 'tags') {
    control = el('input', {
      class: 'input mono',
      value: Array.isArray(value) ? value.join(', ') : '',
      placeholder: field.placeholder || 'zh-cn, en',
      oninput: (e: Event) =>
        set(
          (e.target as HTMLInputElement).value
            .split(/[,，\s]+/)
            .map((s) => s.trim())
            .filter(Boolean),
        ),
    })
  } else if (field.type === 'number') {
    control = el('input', {
      class: 'input',
      type: 'number',
      value: value === undefined || value === null ? '' : String(value),
      oninput: (e: Event) => {
        const raw = (e.target as HTMLInputElement).value
        // 清空时不写回，避免把数字字段变成空字符串
        if (raw === '') return
        set(Number(raw))
      },
    })
  } else if (field.type === 'textarea') {
    // 多行脚本 / 长文本：value 只能当属性写，所以先建节点再赋属性
    const area = el('textarea', {
      class: 'input cfg-textarea' + (field.mono ? ' mono' : ''),
      rows: field.rows || 4,
      placeholder: field.placeholder,
      spellcheck: 'false',
      oninput: (e: Event) => set((e.target as HTMLTextAreaElement).value),
    })
    area.value = value === undefined || value === null ? '' : String(value)
    control = area
  } else {
    control = el('input', {
      class: 'input' + (field.mono ? ' mono' : ''),
      value: value === undefined || value === null ? '' : String(value),
      placeholder: field.placeholder,
      oninput: (e: Event) => set((e.target as HTMLInputElement).value),
    })
  }

  // 图片路径字段：输入框 + 媒体库按钮。不用 <label> 包着，否则按钮文字会被算进输入框的无障碍名称
  if (field.media) {
    const textInput = control as HTMLInputElement
    const pickBtn = el('button', {
      class: 'btn btn-sm',
      type: 'button',
      onclick: () => {
        openMediaPicker({
          root: document.body,
          articleDir: '',
          // 配置里写的是 /xxx（public 下的路径），所以只列 public 图片
          scopes: ['public'],
          multiple: false,
          title: '选择图片',
          onPick: (picked) => {
            const ref = picked[0]?.ref ?? ''
            // 输入框是非受控的（只监听 oninput），选图后得自己把值写回去
            textInput.value = ref
            set(ref)
          },
        })
      },
    }, ['从媒体库选图'])
    const wrapper = el('div', { class: 'cfg-row' + (field.wide ? ' wide' : '') }, [
      renderRowInfo(field),
      el('div', { class: 'cfg-row-control' }, [
        el('div', { class: 'cfg-media-row' }, [control, pickBtn]),
      ]),
    ])
    applyShowWhen(wrapper, field, state)
    return wrapper
  }

  const wrapper = el('label', { class: 'cfg-row' + (field.wide ? ' wide' : '') }, [
    renderRowInfo(field),
    el('div', { class: 'cfg-row-control' }, [control]),
  ])
  applyShowWhen(wrapper, field, state)
  return wrapper
}

// ---------------- 友情链接 ----------------

// 友链的「原文下标」用不可枚举属性挂在对象上：JSON.stringify（脏标记快照 / 保存载荷）看不到它，
// 所以不会写进 config.ts；对象在数组里上下移动时它跟着走，删除时才知道该注释文件里的哪一项。
const LINK_ORIGIN = '__origin'

function tagLinkOrigins(state: ConfigState) {
  const list = state.values?.friendLinkConfig
  if (!Array.isArray(list)) return
  list.forEach((item, index) => {
    if (!item || typeof item !== 'object') return
    if (Object.prototype.hasOwnProperty.call(item, LINK_ORIGIN)) return
    Object.defineProperty(item, LINK_ORIGIN, {
      value: index,
      enumerable: false,
      configurable: true,
      writable: true,
    })
  })
}

// 脏标记要把「已删除待注释的友链」也算进去：只删不增时 values 可能看起来没变
function snapshotOf(state: ConfigState): string {
  return JSON.stringify({ values: state.values, removedLinks: state.removedLinks })
}

function renderFriendLinks(state: ConfigState, main: HTMLElement, badge: HTMLElement): HTMLElement {
  if (!Array.isArray(state.values.friendLinkConfig)) state.values.friendLinkConfig = []
  const list: FriendLinkItem[] = state.values.friendLinkConfig

  const rows = list.map((item, index) =>
    el('div', { class: 'cfg-link-row' }, [
      el('div', { class: 'cfg-link-fields' }, [
        linkInput(item, 'name', '名称', state, badge),
        linkInput(item, 'url', '主页地址', state, badge, true),
        linkInput(item, 'avatar', '头像地址', state, badge, true),
        linkInput(item, 'description', '描述', state, badge),
      ]),
      el('div', { class: 'cfg-link-actions' }, [
        el('button', {
          class: 'row-act',
          title: '上移',
          disabled: index === 0,
          onclick: () => moveLink(state, index, -1, main, badge),
        }, ['↑']),
        el('button', {
          class: 'row-act',
          title: '下移',
          disabled: index === list.length - 1,
          onclick: () => moveLink(state, index, 1, main, badge),
        }, ['↓']),
        el('button', {
          class: 'row-act row-act-danger',
          title: '删除（在 config.ts 里注释保留）',
          onclick: () => removeLink(state, index, main, badge),
        }, ['✕']),
      ]),
    ]),
  )

  return el('div', { class: 'cfg-links' }, [
    list.length ? el('div', { class: 'cfg-links-head' }, [
      el('div', { class: 'cfg-link-fields' }, [
        el('span', {}, ['名称']),
        el('span', {}, ['主页地址']),
        el('span', {}, ['头像地址']),
        el('span', {}, ['描述']),
      ]),
      el('span', { class: 'cfg-link-actions cfg-link-actions-head' }, ['操作']),
    ]) : el('div', { class: 'panel-empty' }, ['暂无友链']),
    ...rows,
    el('button', {
      class: 'btn btn-sm',
      onclick: () => {
        list.push({ name: '', avatar: '', url: '', description: '' })
        markDirty(state, badge)
        renderBody(main, state, badge)
      },
    }, ['＋ 添加友链']),
  ])
}

function linkInput(
  item: FriendLinkItem,
  key: keyof FriendLinkItem,
  placeholder: string,
  state: ConfigState,
  badge: HTMLElement,
  mono = false,
): HTMLElement {
  return el('input', {
    class: 'input' + (mono ? ' mono' : ''),
    value: item[key] ?? '',
    placeholder,
    oninput: (e: Event) => {
      item[key] = (e.target as HTMLInputElement).value
      markDirty(state, badge)
    },
  })
}

function moveLink(state: ConfigState, index: number, delta: number, main: HTMLElement, badge: HTMLElement) {
  const list = state.values.friendLinkConfig as FriendLinkItem[]
  const target = index + delta
  if (target < 0 || target >= list.length) return
  const [item] = list.splice(index, 1)
  list.splice(target, 0, item)
  markDirty(state, badge)
  renderBody(main, state, badge)
}

function removeLink(state: ConfigState, index: number, main: HTMLElement, badge: HTMLElement) {
  const list = state.values.friendLinkConfig as FriendLinkItem[]
  const item = list[index]
  const name = item?.name || `第 ${index + 1} 项`
  const ok = window.confirm(
    `确定删除友链「${name}」？\n\n` +
      '它会整段注释保留在 src/config.ts 里（内容不删除），以后取消注释即可恢复。',
  )
  if (!ok) return
  // 文件里已有的项记下原文下标，保存时交给服务端注释掉；本次新加、还没保存过的项直接丢弃
  const origin = (item as any)?.[LINK_ORIGIN]
  if (typeof origin === 'number' && !state.removedLinks.includes(origin)) state.removedLinks.push(origin)
  list.splice(index, 1)
  markDirty(state, badge)
  renderBody(main, state, badge)
}

// ---------------- 源码预览 ----------------

function renderSource(state: ConfigState): HTMLElement {
  const pre = el('pre', { class: 'cfg-source mono' }, [state.source])
  const panel = el('section', { class: 'panel cfg-section cfg-source-panel collapsed' }, [
    el('button', { class: 'form-toggle', onclick: () => panel.classList.toggle('collapsed') }, [
      el('span', { class: 'form-toggle-icon' }, ['<>']),
      el('span', { class: 'form-toggle-text' }, ['查看文件源码（只读）']),
      el('span', { class: 'form-toggle-arrow' }, ['▾']),
    ]),
    pre,
  ])
  return panel
}

// ---------------- 状态与保存 ----------------

function markDirty(state: ConfigState, badge: HTMLElement) {
  state.dirty = snapshotOf(state) !== state.snapshot
  badge.hidden = !state.dirty
}

async function doSave(state: ConfigState, main: HTMLElement, badge: HTMLElement) {
  if (state.saving) return
  state.saving = true
  const removed = state.removedLinks.length
  try {
    const res = await api.saveConfig(state.values, [...state.removedLinks])
    state.values = res.values || state.values
    state.source = res.source || state.source
    state.removedLinks = []
    tagLinkOrigins(state)
    state.snapshot = snapshotOf(state)
    state.dirty = false
    badge.hidden = true
    renderBody(main, state, badge)
    // 碎碎念的 enable / provider 刚改过：立即刷新顶栏入口
    void loadMemoStatus(true)
      .then(updateMemosNav)
      .catch(() => null)
    toast(
      res.changed === false
        ? '没有需要保存的改动'
        : removed
          ? `配置已保存到 src/config.ts（${removed} 项友链已注释保留）`
          : '配置已保存到 src/config.ts',
    )
  } catch (e) {
    toast((e as Error).message, 'error')
  } finally {
    state.saving = false
  }
}

async function doReload(state: ConfigState, main: HTMLElement, badge: HTMLElement) {
  if (state.dirty && !window.confirm('有未保存的改动，重新加载将丢弃这些改动，继续？')) return
  try {
    const doc = await api.getConfig()
    state.values = doc.values || {}
    state.source = doc.source || ''
    state.removedLinks = []
    tagLinkOrigins(state)
    state.snapshot = snapshotOf(state)
    state.dirty = false
    badge.hidden = true
    renderBody(main, state, badge)
    toast('已重新加载')
  } catch (e) {
    toast((e as Error).message, 'error')
  }
}

// ---------------- 路径读写 ----------------

function getByPath(obj: ConfigValues, path: (string | number)[]): unknown {
  let cur: any = obj
  for (const key of path) {
    if (cur === null || cur === undefined) return undefined
    cur = cur[key as never]
  }
  return cur
}

function setByPath(obj: ConfigValues, path: (string | number)[], value: unknown) {
  let cur: any = obj
  for (let i = 0; i < path.length - 1; i++) {
    const key = path[i]
    const next = path[i + 1]
    if (cur[key as never] === null || typeof cur[key as never] !== 'object') {
      cur[key as never] = typeof next === 'number' ? [] : {}
    }
    cur = cur[key as never]
  }
  cur[path[path.length - 1] as never] = value
}
