// ConfigPage.ts — 网站配置（src/config.ts）可视化编辑：保存时服务端只写回真正改动过的字段，注释与排版保持不变
import { api } from '../api'
import type { CommentedFriendLink, ConfigDoc, ConfigValues, FriendLinkItem } from '../types'
import { el, escapeHtml } from '../dom'
import { createSelect } from '../select'
import type { SelectControl } from '../select'
import { createConfigToc, type ConfigToc } from './config-toc'
import { openMediaPicker } from './media-picker'
import { openConfigDiffDialog } from '../config-diff'
import { openHistoryDialog } from '../history-dialog'
import { icon } from './editor/icons'
import { pageHeader, updateMemosNav } from './header'
import { loadMemoStatus } from '../memo-status'
import { toast } from '../ui'
import { cmsSwitch } from '../switch'
import { onBeforeLocaleChange, t } from '../i18n'
import { clearActiveLeaveGuard, confirmUnsaved, setActiveLeaveGuard, type LeaveGuard } from '../leave-guard'

// ---------------- 表单描述 ----------------

type FieldType = 'text' | 'number' | 'bool' | 'select' | 'tags' | 'textarea' | 'licensePreset'

interface ShowCondition {
  path: (string | number)[]
  equals: string
}

export interface FieldDef {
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
  // 仅当这些字段等于指定值时才显示（可传数组表示同时满足，例如 memos.options 需要 memos 启用且 provider 为 memos-api）
  showWhen?: ShowCondition | ShowCondition[]
  // 数字字段约束：范围 / 步长（integer 同时要求整数）
  min?: number
  max?: number
  step?: number
  integer?: boolean
  // 文本字段正则（需要时使用）
  pattern?: string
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
  // 本次恢复的已注释友链下标（按读取时 commentedFriendLinks 顺序）：保存时交给服务端取消注释
  restoredLinks: number[]
  // 文件里仍被注释保留的友链（保存 / 重载后由服务端返回）
  commentedLinks: CommentedFriendLink[]
  toc: ConfigToc
  // 配置搜索：当前关键词、当前可见分区（联动右侧目录）与表单容器引用
  query: string
  tocSections: { id: string; title: string }[]
  main: HTMLElement | null
}

// 常用许可协议：选择后自动填入 name / url；手动改 name / url 会回到「自定义」
const LICENSE_PRESET_CUSTOM = '__custom'
let licensePresetControl: SelectControl | null = null

function licensePresets() {
  return [
    { id: 'cc-by-4.0', label: 'CC BY 4.0', name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' },
    { id: 'cc-by-sa-4.0', label: 'CC BY-SA 4.0', name: 'CC BY-SA 4.0', url: 'https://creativecommons.org/licenses/by-sa/4.0/' },
    { id: 'cc-by-nd-4.0', label: 'CC BY-ND 4.0', name: 'CC BY-ND 4.0', url: 'https://creativecommons.org/licenses/by-nd/4.0/' },
    { id: 'cc-by-nc-4.0', label: 'CC BY-NC 4.0', name: 'CC BY-NC 4.0', url: 'https://creativecommons.org/licenses/by-nc/4.0/' },
    { id: 'cc-by-nc-sa-4.0', label: 'CC BY-NC-SA 4.0', name: 'CC BY-NC-SA 4.0', url: 'https://creativecommons.org/licenses/by-nc-sa/4.0/' },
    { id: 'cc-by-nc-nd-4.0', label: 'CC BY-NC-ND 4.0', name: 'CC BY-NC-ND 4.0', url: 'https://creativecommons.org/licenses/by-nc-nd/4.0/' },
    { id: 'cc0-1.0', label: 'CC0 1.0', name: 'CC0 1.0', url: 'https://creativecommons.org/publicdomain/zero/1.0/' },
    { id: 'mit', label: 'MIT', name: 'MIT', url: 'https://opensource.org/license/mit' },
    { id: 'apache-2.0', label: 'Apache 2.0', name: 'Apache 2.0', url: 'https://www.apache.org/licenses/LICENSE-2.0' },
    { id: 'gpl-3.0', label: 'GPL-3.0', name: 'GPL-3.0', url: 'https://www.gnu.org/licenses/gpl-3.0.html' },
    { id: 'lgpl-3.0', label: 'LGPL-3.0', name: 'LGPL-3.0', url: 'https://www.gnu.org/licenses/lgpl-3.0.html' },
    { id: 'agpl-3.0', label: 'AGPL-3.0', name: 'AGPL-3.0', url: 'https://www.gnu.org/licenses/agpl-3.0.html' },
    { id: 'bsd-3-clause', label: 'BSD-3-Clause', name: 'BSD-3-Clause', url: 'https://opensource.org/license/bsd-3-clause' },
    { id: 'mpl-2.0', label: 'MPL-2.0', name: 'MPL-2.0', url: 'https://www.mozilla.org/MPL/2.0/' },
    { id: 'unlicense', label: 'Unlicense', name: 'Unlicense', url: 'https://unlicense.org/' },
    { id: 'wtfpl', label: 'WTFPL', name: 'WTFPL', url: 'https://www.wtfpl.net/' },
    { id: 'all-rights', label: t('config.licensePresetAllRights'), name: t('config.licensePresetAllRights'), url: '' },
  ]
}

function licensePresetId(name: string, url: string): string {
  const match = licensePresets().find((preset) => preset.name === name && preset.url === url)
  return match ? match.id : LICENSE_PRESET_CUSTOM
}

// 各页面 Cover 文案的字段（与 i18nConfig.translations 结构对应）
const COVER_PAGES = [
  { key: 'home', label: () => t('config.coverPageHome') },
  { key: 'archive', label: () => t('config.coverPageArchive') },
  { key: 'about', label: () => t('config.coverPageAbout') },
  { key: 'friends', label: () => t('config.coverPageFriends') },
  { key: 'memos', label: () => t('config.coverPageMemos') },
]

export function buildSections(values: ConfigValues): SectionDef[] {
  const langs: string[] = Array.isArray(values?.i18nConfig?.supportedLanguages)
    ? values.i18nConfig.supportedLanguages
    : []
  const sections: SectionDef[] = [
    {
      id: 'site',
      title: t('config.siteSectionTitle'),
      desc: t('config.siteSectionDesc'),
      fields: [
        { path: ['siteConfig', 'title'], label: t('config.siteTitleLabel'), hint: t('config.siteTitleHint') },
        { path: ['siteConfig', 'subTitle'], label: t('config.siteSubTitleLabel'), hint: t('config.siteSubTitleHint') },
        {
          path: ['siteConfig', 'description', 'zh-cn'],
          label: t('config.siteDescZhLabel'),
          wide: true,
          hint: t('config.siteDescZhHint'),
          detail: t('config.siteDescZhDetail'),
        },
        {
          path: ['siteConfig', 'description', 'en'],
          label: t('config.siteDescEnLabel'),
          wide: true,
          hint: t('config.siteDescEnHint'),
        },
        {
          path: ['siteConfig', 'rootSiteUrl'],
          label: t('config.siteRootLabel'),
          mono: true,
          wide: true,
          hint: t('config.siteRootHint'),
        },
        { path: ['siteConfig', 'favicon'], label: t('config.siteFaviconLabel'), mono: true, media: true, hint: t('config.siteFaviconHint') },
        {
          path: ['siteConfig', 'logo', 'enable'],
          label: t('config.siteLogoEnableLabel'),
          type: 'bool',
          hint: t('config.siteLogoEnableHint'),
          detail: t('config.siteLogoEnableDetail'),
        },
        {
          path: ['siteConfig', 'logo', 'image'],
          label: t('config.siteLogoImageLabel'),
          mono: true,
          wide: true,
          media: true,
          hint: t('config.siteLogoImageHint'),
          detail: t('config.siteLogoImageDetail'),
          showWhen: { path: ['siteConfig', 'logo', 'enable'], equals: 'true' },
        },
        {
          path: ['siteConfig', 'logo', 'text'],
          label: t('config.siteLogoTextLabel'),
          type: 'bool',
          hint: t('config.siteLogoTextHint'),
          showWhen: { path: ['siteConfig', 'logo', 'enable'], equals: 'true' },
        },
        { path: ['siteConfig', 'pageSize'], label: t('config.sitePageSizeLabel'), type: 'number', min: 1, max: 500, step: 1, integer: true, hint: t('config.sitePageSizeHint') },
      ],
    },
    {
      id: 'profile',
      title: t('config.profileSectionTitle'),
      desc: t('config.profileSectionDesc'),
      fields: [
        {
          path: ['profileConfig', 'avatar'],
          label: t('config.profileAvatarLabel'),
          mono: true,
          hint: t('config.profileAvatarHint'),
        },
        { path: ['profileConfig', 'name'], label: t('config.profileNameLabel') },
        { path: ['profileConfig', 'description'], label: t('config.profileDescriptionLabel'), wide: true },
        { path: ['profileConfig', 'indexPage'], label: t('config.profileIndexPageLabel'), mono: true, wide: true },
        { path: ['profileConfig', 'startYear'], label: t('config.profileStartYearLabel'), type: 'number', min: 1970, max: 9999, step: 1, integer: true, hint: t('config.profileStartYearHint') },
      ],
    },
    {
      id: 'theme',
      title: t('config.themeSectionTitle'),
      desc: t('config.themeSectionDesc'),
      // group：同名连续字段算一组，组前显示小标题
      // （图片折叠 / 卡片封面 / 首页照片封面 / 动效基础 / 悬浮滚动条）
      fields: [
        {
          path: ['siteConfig', 'theme', 'imageCollage', 'enable'],
          label: t('config.themeCollageEnableLabel'),
          type: 'bool',
          group: t('config.themeGroupCollage'),
          hint: t('config.themeCollageEnableHint'),
          detail:
            t('config.themeCollageEnableDetail'),
        },
        {
          path: ['siteConfig', 'theme', 'imageCollage', 'style'],
          label: t('config.themeCollageStyleLabel'),
          type: 'select',
          options: ['collage', 'stack'],
          group: t('config.themeGroupCollage'),
          hint: t('config.themeCollageStyleHint'),
          detail: t('config.themeCollageStyleDetail'),
          showWhen: { path: ['siteConfig', 'theme', 'imageCollage', 'enable'], equals: 'true' },
        },
        {
          path: ['siteConfig', 'theme', 'imageCollage', 'maxColumns'],
          label: t('config.themeCollageMaxColumnsLabel'),
          type: 'number',
          min: 2,
          max: 6,
          step: 1,
          integer: true,
          group: t('config.themeGroupCollage'),
          hint: t('config.themeCollageMaxColumnsHint'),
          showWhen: [
            { path: ['siteConfig', 'theme', 'imageCollage', 'enable'], equals: 'true' },
            { path: ['siteConfig', 'theme', 'imageCollage', 'style'], equals: 'collage' },
          ],
        },
        {
          path: ['siteConfig', 'theme', 'imageCollage', 'stack', 'ratio'],
          label: t('config.themeStackRatioLabel'),
          mono: true,
          group: t('config.themeGroupCollage'),
          hint: t('config.themeStackRatioHint'),
          showWhen: [
            { path: ['siteConfig', 'theme', 'imageCollage', 'enable'], equals: 'true' },
            { path: ['siteConfig', 'theme', 'imageCollage', 'style'], equals: 'stack' },
          ],
        },
        {
          path: ['siteConfig', 'theme', 'imageCollage', 'stack', 'desktopSides'],
          label: t('config.themeStackDesktopSidesLabel'),
          type: 'number',
          min: 0,
          max: 3,
          step: 1,
          integer: true,
          group: t('config.themeGroupCollage'),
          hint: t('config.themeStackDesktopSidesHint'),
          showWhen: [
            { path: ['siteConfig', 'theme', 'imageCollage', 'enable'], equals: 'true' },
            { path: ['siteConfig', 'theme', 'imageCollage', 'style'], equals: 'stack' },
          ],
        },
        {
          path: ['siteConfig', 'theme', 'imageCollage', 'stack', 'mobileSides'],
          label: t('config.themeStackMobileSidesLabel'),
          type: 'number',
          min: 0,
          max: 2,
          step: 1,
          integer: true,
          group: t('config.themeGroupCollage'),
          hint: t('config.themeStackMobileSidesHint'),
          showWhen: [
            { path: ['siteConfig', 'theme', 'imageCollage', 'enable'], equals: 'true' },
            { path: ['siteConfig', 'theme', 'imageCollage', 'style'], equals: 'stack' },
          ],
        },
        {
          path: ['siteConfig', 'theme', 'imageCollage', 'stack', 'cardWidth'],
          label: t('config.themeStackCardWidthLabel'),
          mono: true,
          group: t('config.themeGroupCollage'),
          hint: t('config.themeStackCardWidthHint'),
          showWhen: [
            { path: ['siteConfig', 'theme', 'imageCollage', 'enable'], equals: 'true' },
            { path: ['siteConfig', 'theme', 'imageCollage', 'style'], equals: 'stack' },
          ],
        },
        {
          path: ['siteConfig', 'theme', 'imageCollage', 'stack', 'mobileCardWidth'],
          label: t('config.themeStackMobileCardWidthLabel'),
          mono: true,
          group: t('config.themeGroupCollage'),
          hint: t('config.themeStackMobileCardWidthHint'),
          showWhen: [
            { path: ['siteConfig', 'theme', 'imageCollage', 'enable'], equals: 'true' },
            { path: ['siteConfig', 'theme', 'imageCollage', 'style'], equals: 'stack' },
          ],
        },
        {
          path: ['siteConfig', 'theme', 'postCard', 'imageMode'],
          label: t('config.themeCardImageModeLabel'),
          type: 'select',
          options: ['top', 'background'],
          group: t('config.themeGroupCardCover'),
          hint: t('config.themeCardImageModeHint'),
        },
        {
          path: ['siteConfig', 'theme', 'photoCover', 'enable'],
          label: t('config.themePhotoCoverEnableLabel'),
          type: 'bool',
          group: t('config.themeGroupPhotoCover'),
          hint: t('config.themePhotoCoverEnableHint'),
          detail: t('config.themePhotoCoverEnableDetail'),
        },
        {
          path: ['siteConfig', 'theme', 'photoCover', 'image'],
          label: t('config.themePhotoCoverImageLabel'),
          mono: true,
          group: t('config.themeGroupPhotoCover'),
          hint: t('config.themePhotoCoverImageHint'),
          detail:
            t('config.themePhotoCoverImageDetail'),
          showWhen: { path: ['siteConfig', 'theme', 'photoCover', 'enable'], equals: 'true' },
        },
        {
          path: ['siteConfig', 'theme', 'photoCover', 'mask'],
          label: t('config.themePhotoCoverMaskLabel'),
          type: 'number',
          min: 0,
          max: 1,
          step: 0.05,
          group: t('config.themeGroupPhotoCover'),
          hint: t('config.themePhotoCoverMaskHint'),
          showWhen: { path: ['siteConfig', 'theme', 'photoCover', 'enable'], equals: 'true' },
        },
        { path: ['siteConfig', 'theme', 'AOS'], label: t('config.themeAosLabel'), type: 'bool', group: t('config.themeGroupMotion'), hint: t('config.themeAosHint') },
        { path: ['siteConfig', 'theme', 'LQIP'], label: t('config.themeLqipLabel'), type: 'bool', group: t('config.themeGroupMotion'), hint: t('config.themeLqipHint') },
        { path: ['siteConfig', 'theme', 'PhotoSwipe'], label: t('config.themePhotoSwipeLabel'), type: 'bool', group: t('config.themeGroupMotion'), hint: t('config.themePhotoSwipeHint') },
        {
          path: ['siteConfig', 'theme', 'readingProgress'],
          label: t('config.themeReadingProgressLabel'),
          type: 'bool',
          group: t('config.themeGroupMotion'),
          hint: t('config.themeReadingProgressHint'),
        },
        {
          path: ['siteConfig', 'theme', 'themeReveal', 'enable'],
          label: t('config.themeRevealLabel'),
          type: 'bool',
          group: t('config.themeGroupMotion'),
          hint: t('config.themeRevealHint'),
          detail: t('config.themeRevealDetail'),
        },
        {
          path: ['siteConfig', 'theme', 'overlayScrollbars', 'enable'],
          label: t('config.themeScrollbarsEnableLabel'),
          type: 'bool',
          group: t('config.themeGroupScrollbars'),
          hint: t('config.themeScrollbarsEnableHint'),
        },
        {
          path: ['siteConfig', 'theme', 'overlayScrollbars', 'autoHide'],
          label: t('config.themeScrollbarsAutoHideLabel'),
          type: 'select',
          options: ['never', 'scroll', 'move', 'leave'],
          group: t('config.themeGroupScrollbars'),
          hint: t('config.themeScrollbarsAutoHideHint'),
          showWhen: { path: ['siteConfig', 'theme', 'overlayScrollbars', 'enable'], equals: 'true' },
        },
        {
          path: ['siteConfig', 'theme', 'overlayScrollbars', 'size'],
          label: t('config.themeScrollbarsSizeLabel'),
          type: 'number',
          min: 1,
          max: 32,
          step: 1,
          integer: true,
          group: t('config.themeGroupScrollbars'),
          hint: t('config.themeScrollbarsSizeHint'),
          showWhen: { path: ['siteConfig', 'theme', 'overlayScrollbars', 'enable'], equals: 'true' },
        },
      ],
    },
    {
      id: 'page',
      title: t('config.pageSectionTitle'),
      desc: t('config.pageSectionDesc'),
      fields: [
        { path: ['siteConfig', 'toc', 'enable'], label: t('config.pageTocEnableLabel'), type: 'bool', hint: t('config.pageTocEnableHint') },
        {
          path: ['siteConfig', 'toc', 'depth'],
          label: t('config.pageTocDepthLabel'),
          type: 'number',
          min: 1,
          max: 4,
          step: 1,
          integer: true,
          hint: t('config.pageTocDepthHint'),
          showWhen: { path: ['siteConfig', 'toc', 'enable'], equals: 'true' },
        },
        { path: ['siteConfig', 'blogNavi', 'enable'], label: t('config.pageBlogNaviLabel'), type: 'bool', hint: t('config.pageBlogNaviHint') },
        {
          path: ['siteConfig', 'relatedPosts', 'enable'],
          label: t('config.pageRelatedPostsLabel'),
          type: 'bool',
          hint: t('config.pageRelatedPostsHint'),
        },
        {
          path: ['siteConfig', 'readingPrefs', 'enable'],
          label: t('config.pageReadingPrefsLabel'),
          type: 'bool',
          hint: t('config.pageReadingPrefsHint'),
        },
        {
          path: ['siteConfig', 'readingMemory', 'enable'],
          label: t('config.pageReadingMemoryLabel'),
          type: 'bool',
          hint: t('config.pageReadingMemoryHint'),
          detail: t('config.pageReadingMemoryDetail'),
        },
      ],
    },
    {
      id: 'comments',
      title: t('config.commentsSectionTitle'),
      desc: t('config.commentsSectionDesc'),
      fields: [
        { path: ['siteConfig', 'comments', 'enable'], label: t('config.commentsEnableLabel'), type: 'bool', hint: t('config.commentsEnableHint') },
        {
          path: ['siteConfig', 'comments', 'platform'],
          label: t('config.commentsPlatformLabel'),
          type: 'select',
          options: ['default', 'twikoo'],
          hint: t('config.commentsPlatformHint'),
          showWhen: { path: ['siteConfig', 'comments', 'enable'], equals: 'true' },
        },
        {
          path: ['siteConfig', 'comments', 'backendUrl'],
          label: t('config.commentsBackendLabel'),
          mono: true,
          wide: true,
          hint: t('config.commentsBackendHint'),
          showWhen: { path: ['siteConfig', 'comments', 'enable'], equals: 'true' },
        },
      ],
    },
    {
      id: 'code',
      title: t('config.codeSectionTitle'),
      desc: t('config.codeSectionDesc'),
      fields: [
        {
          path: ['siteConfig', 'expressiveCode', 'enable'],
          label: t('config.codeEnableLabel'),
          type: 'bool',
          hint: t('config.codeEnableHint'),
        },
        {
          path: ['siteConfig', 'expressiveCode', 'theme'],
          label: t('config.codeThemeLabel'),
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
          hint: t('config.codeThemeHint'),
          showWhen: { path: ['siteConfig', 'expressiveCode', 'enable'], equals: 'true' },
        },
      ],
    },
    {
      id: 'memos',
      title: t('config.memosSectionTitle'),
      desc: t('config.memosSectionDesc'),
      fields: [
        {
          path: ['siteConfig', 'memos', 'enable'],
          label: t('config.memosEnableLabel'),
          type: 'bool',
          hint: t('config.memosEnableHint'),
          detail: t('config.memosEnableDetail'),
        },
        {
          path: ['siteConfig', 'memos', 'provider'],
          label: t('config.memosProviderLabel'),
          type: 'select',
          options: ['local', 'memos-api'],
          hint: t('config.memosProviderHint'),
          detail: t('config.memosProviderDetail'),
          showWhen: { path: ['siteConfig', 'memos', 'enable'], equals: 'true' },
        },
        {
          path: ['siteConfig', 'memos', 'options', 'apiUrl'],
          label: t('config.memosApiUrlLabel'),
          mono: true,
          wide: true,
          hint: t('config.memosApiUrlHint'),
          showWhen: [
            { path: ['siteConfig', 'memos', 'enable'], equals: 'true' },
            { path: ['siteConfig', 'memos', 'provider'], equals: 'memos-api' },
          ],
        },
        {
          path: ['siteConfig', 'memos', 'options', 'filter'],
          label: t('config.memosFilterLabel'),
          mono: true,
          wide: true,
          hint: t('config.memosFilterHint'),
          detail: t('config.memosFilterDetail'),
          showWhen: [
            { path: ['siteConfig', 'memos', 'enable'], equals: 'true' },
            { path: ['siteConfig', 'memos', 'provider'], equals: 'memos-api' },
          ],
        },
        {
          path: ['siteConfig', 'memos', 'options', 'pageSize'],
          label: t('config.memosPageSizeLabel'),
          type: 'number',
          min: 1,
          max: 500,
          step: 1,
          integer: true,
          hint: t('config.memosPageSizeHint'),
          showWhen: [
            { path: ['siteConfig', 'memos', 'enable'], equals: 'true' },
            { path: ['siteConfig', 'memos', 'provider'], equals: 'memos-api' },
          ],
        },
        {
          path: ['siteConfig', 'memos', 'options', 'token'],
          label: t('config.memosTokenLabel'),
          mono: true,
          wide: true,
          hint: t('config.memosTokenHint'),
          detail: t('config.memosTokenDetail'),
          showWhen: [
            { path: ['siteConfig', 'memos', 'enable'], equals: 'true' },
            { path: ['siteConfig', 'memos', 'provider'], equals: 'memos-api' },
          ],
        },
      ],
    },
    {
      id: 'analytics',
      title: t('config.analyticsSectionTitle'),
      desc: t('config.analyticsSectionDesc'),
      fields: [
        {
          path: ['siteConfig', 'analytics', 'enable'],
          label: t('config.analyticsEnableLabel'),
          type: 'bool',
          hint: t('config.analyticsEnableHint'),
          detail: t('config.analyticsEnableDetail'),
        },
        {
          path: ['siteConfig', 'analytics', 'script'],
          label: t('config.analyticsScriptLabel'),
          type: 'textarea',
          rows: 4,
          wide: true,
          mono: true,
          placeholder: '<script defer src="https://umami.example.com/script.js"></script>',
          hint: t('config.analyticsScriptHint'),
          detail: t('config.analyticsScriptDetail'),
          showWhen: { path: ['siteConfig', 'analytics', 'enable'], equals: 'true' },
        },
        {
          path: ['siteConfig', 'analytics', 'spaPageView'],
          label: t('config.analyticsSpaLabel'),
          type: 'bool',
          hint: t('config.analyticsSpaHint'),
          detail: t('config.analyticsSpaDetail'),
          showWhen: { path: ['siteConfig', 'analytics', 'enable'], equals: 'true' },
        },
      ],
    },
    {
      id: 'external',
      title: t('config.externalSectionTitle'),
      desc: t('config.externalSectionDesc'),
      fields: [
        {
          path: ['siteConfig', 'externalLink', 'enable'],
          label: t('config.externalEnableLabel'),
          type: 'bool',
          hint: t('config.externalEnableHint'),
          detail: t('config.externalEnableDetail'),
        },
      ],
    },
    {
      id: 'i18n',
      title: t('config.i18nSectionTitle'),
      desc: t('config.i18nSectionDesc'),
      fields: [
        { path: ['i18nConfig', 'defaultLanguage'], label: t('config.i18nDefaultLanguageLabel'), type: 'select', options: langs },
        {
          path: ['i18nConfig', 'supportedLanguages'],
          label: t('config.i18nSupportedLanguagesLabel'),
          type: 'tags',
          wide: true,
          hint: t('config.i18nSupportedLanguagesHint'),
        },
      ],
    },
    {
      id: 'license',
      title: t('config.licenseSectionTitle'),
      desc: t('config.licenseSectionDesc'),
      fields: [
        { path: ['licenseConfig', 'enable'], label: t('config.licenseEnableLabel'), type: 'bool', hint: t('config.licenseEnableHint') },
        {
          path: ['licenseConfig', '__preset'],
          label: t('config.licensePresetLabel'),
          type: 'licensePreset',
          hint: t('config.licensePresetHint'),
          showWhen: { path: ['licenseConfig', 'enable'], equals: 'true' },
        },
        {
          path: ['licenseConfig', 'name'],
          label: t('config.licenseNameLabel'),
          wide: true,
          showWhen: { path: ['licenseConfig', 'enable'], equals: 'true' },
        },
        {
          path: ['licenseConfig', 'url'],
          label: t('config.licenseUrlLabel'),
          mono: true,
          wide: true,
          showWhen: { path: ['licenseConfig', 'enable'], equals: 'true' },
        },
      ],
    },
    {
      id: 'friends',
      title: t('config.friendsSectionTitle'),
      desc: t('config.friendsSectionDesc'),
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
        label: t('config.coverTitleLabel', { key: page.key }),
        group: page.label(),
      })
      fields.push({
        path: [...base, 'subTitle', page.key],
        label: t('config.coverSubtitleLabel', { key: page.key }),
        group: page.label(),
        hint: page.key === 'archive' ? t('config.coverArchiveHint') : undefined,
      })
    }
    sections.push({
      id: `cover-${lang}`,
      title: t('config.coverSectionTitle', { lang }),
      desc: t('config.coverSectionDesc'),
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
    restoredLinks: [],
    commentedLinks: doc.commentedFriendLinks || [],
    toc: createConfigToc(),
    query: '',
    tocSections: [],
    main: null,
  }
  tagLinkOrigins(state)
  state.snapshot = snapshotOf(state)

  const badge = el('span', { class: 'dirty-badge', hidden: true }, [t('config.unsavedBadge')])
  const main = el('main', { class: 'cms-main cms-config' })

  const iconButton = (
    id: string,
    iconName: string,
    label: string,
    onclick: () => void,
    primary = false,
  ) =>
    el(
      'button',
      {
        class: 'icon-btn' + (primary ? ' primary' : ''),
        id,
        type: 'button',
        title: label,
        'aria-label': label,
        onclick,
      },
      [icon(iconName)],
    )
  const historyBtn = iconButton('cfg-history-btn', 'history', t('config.history'), () =>
    openConfigHistory(state, main, badge),
  )
  const saveBtn = iconButton('cfg-save-btn', 'save', t('config.save'), () => {
    void doSave(state, main, badge)
  }, true)
  const reloadBtn = iconButton('cfg-reload-btn', 'refresh', t('config.reload'), () => {
    void doReload(state, main, badge)
  })

  const leaveGuard: LeaveGuard = {
    isDirty: () => state.dirty,
    save: () => doSave(state, main, badge),
    discard: () => {
      clearConfigDraft()
      state.snapshot = snapshotOf(state)
      state.dirty = false
      badge.hidden = true
    },
  }
  setActiveLeaveGuard(leaveGuard)
  const removeLocaleGuard = onBeforeLocaleChange(() =>
    state.dirty ? confirmUnsaved(leaveGuard) : true,
  )

  root.append(
    pageHeader('config', el('div', { class: 'editor-actions' }, [badge, historyBtn, reloadBtn, saveBtn])),
    state.toc.el,
    main,
  )
  renderBody(main, state, badge)
  checkConfigDraft(state, main, badge)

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
  const onVisibility = () => {
    if (document.hidden) writeConfigDraft(state)
  }
  const onPageHide = () => writeConfigDraft(state)
  document.addEventListener('keydown', onKey)
  window.addEventListener('beforeunload', onBeforeUnload)
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('pagehide', onPageHide)
  ;(root as HTMLElement & { __cleanup?: () => void }).__cleanup = () => {
    document.removeEventListener('keydown', onKey)
    window.removeEventListener('beforeunload', onBeforeUnload)
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('pagehide', onPageHide)
    removeLocaleGuard()
    clearActiveLeaveGuard(leaveGuard)
    state.toc.destroy()
  }
}

// ---------------- 应急草稿 -------------

const CONFIG_DRAFT_KEY = 'cms-emergency-config'

function clearConfigDraft() {
  try {
    localStorage.removeItem(CONFIG_DRAFT_KEY)
  } catch {
    /* ignore */
  }
}

function writeConfigDraft(state: ConfigState) {
  if (!state.dirty || state.saving) return
  try {
    localStorage.setItem(
      CONFIG_DRAFT_KEY,
      JSON.stringify({
        values: state.values,
        removedLinks: state.removedLinks,
        restoredLinks: state.restoredLinks,
        savedAt: Date.now(),
      }),
    )
  } catch {
    /* ignore */
  }
}

function checkConfigDraft(state: ConfigState, main: HTMLElement, badge: HTMLElement) {
  let raw: string | null = null
  try {
    raw = localStorage.getItem(CONFIG_DRAFT_KEY)
  } catch {
    return
  }
  if (!raw) return
  let draft: { values?: ConfigValues; removedLinks?: number[]; restoredLinks?: number[] }
  try {
    draft = JSON.parse(raw)
  } catch {
    clearConfigDraft()
    return
  }
  const draftSnap = JSON.stringify({
    values: draft.values,
    removedLinks: draft.removedLinks || [],
    restoredLinks: draft.restoredLinks || [],
  })
  if (draftSnap === snapshotOf(state)) {
    clearConfigDraft()
    return
  }
  window.setTimeout(() => {
    if (!window.confirm(t('config.emergencyFound'))) {
      clearConfigDraft()
      return
    }
    if (draft.values) state.values = draft.values
    state.removedLinks = Array.isArray(draft.removedLinks) ? draft.removedLinks : []
    state.restoredLinks = Array.isArray(draft.restoredLinks) ? draft.restoredLinks : []
    tagLinkOrigins(state)
    markDirty(state, badge)
    renderBody(main, state, badge)
    toast(t('config.emergencyRestored'))
  }, 0)
}

// ---------------- 渲染 ----------------

function renderBody(main: HTMLElement, state: ConfigState, badge: HTMLElement) {
  const scrollY = window.scrollY
  main.innerHTML = ''
  state.main = main
  const intro = t('config.intro', { path: '\u0000' }).split('\u0000')
  const searchInput = el('input', {
    class: 'input cfg-search-input',
    id: 'cfg-search-input',
    type: 'search',
    placeholder: t('config.searchPlaceholder'),
    'aria-label': t('config.searchLabel'),
    value: state.query,
    autocomplete: 'off',
    spellcheck: false,
  }) as HTMLInputElement
  const searchClear = el('button', {
    class: 'cfg-search-clear',
    type: 'button',
    title: t('config.searchClear'),
    'aria-label': t('config.searchClear'),
    hidden: !state.query,
  }, ['×'])
  const searchCount = el('span', { class: 'cfg-search-count' })
  searchInput.addEventListener('input', () => {
    state.query = searchInput.value
    applyConfigSearch(state)
  })
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && searchInput.value) {
      e.preventDefault()
      searchInput.value = ''
      state.query = ''
      applyConfigSearch(state)
    }
  })
  searchClear.addEventListener('click', () => {
    searchInput.value = ''
    state.query = ''
    applyConfigSearch(state)
    searchInput.focus()
  })
  const searchBar = el('div', { class: 'cfg-search' }, [
    el('div', { class: 'cfg-search-box' }, [searchInput, searchClear]),
    searchCount,
  ])
  main.append(searchBar)
  main.append(
    el('div', { class: 'cfg-intro' }, [
      intro[0],
      el('code', {}, ['src/config.ts']),
      intro[1] ?? '',
    ]),
  )
  const sections = buildSections(state.values)
  for (const section of sections) {
    main.append(renderSection(section, state, main, badge))
  }
  main.append(renderSource(state))
  state.tocSections = sections.map((s) => ({ id: s.id, title: s.title }))
  // 有 showWhen 的字段（如开关的从属配置项）按当前条件决定显隐；有搜索词时一起过滤
  syncFieldVisibility(state)
  updateConfigValidation(state)
  window.scrollTo(0, scrollY)
}

function showConditions(field: FieldDef): ShowCondition[] {
  if (!field.showWhen) return []
  return Array.isArray(field.showWhen) ? field.showWhen : [field.showWhen]
}

// showWhen 可以是一个条件，也可以是必须同时满足的多个条件
function conditionsMet(conditions: ShowCondition[], values: ConfigValues): boolean {
  return conditions.every(
    (condition) => String(getByPath(values, condition.path) ?? '') === condition.equals,
  )
}

// 把 showWhen 写成 data 属性，供改值时原地切换（不用整页重建，不丢焦点）
function applyShowWhen(node: HTMLElement, field: FieldDef, state: ConfigState) {
  const conditions = showConditions(field)
  if (!conditions.length) return
  node.dataset.showWhen = JSON.stringify(conditions)
  node.hidden = !conditionsMet(conditions, state.values)
}

function syncFieldVisibility(state: ConfigState) {
  applyConfigSearch(state)
}

// 搜索前的 showWhen 约束：由于中文全角空格等输入，按 dataset 里记录的条件重新判断
function rowAllowedByShowWhen(node: HTMLElement, state: ConfigState): boolean {
  if (!node.dataset.showWhen) return true
  let conditions: ShowCondition[] = []
  try {
    conditions = JSON.parse(node.dataset.showWhen || '[]')
  } catch {
    return true
  }
  return conditionsMet(conditions, state.values)
}

// 按关键词过滤配置字段（匹配标签 / 说明 / 配置键 / 分组 / 分区标题），联动右侧目录与匹配计数
function applyConfigSearch(state: ConfigState) {
  const main = state.main
  if (!main) return
  const needle = state.query.trim().toLowerCase()
  const searching = !!needle
  const countEl = main.querySelector<HTMLElement>('.cfg-search-count')
  const clearBtn = main.querySelector<HTMLElement>('.cfg-search-clear')
  if (clearBtn) clearBtn.hidden = !state.query
  let matches = 0
  const visibleSections: { id: string; title: string }[] = []
  main.querySelectorAll<HTMLElement>('.cfg-section').forEach((section) => {
    const isSource = section.classList.contains('cfg-source-panel')
    if (isSource) {
      section.hidden = searching
      return
    }
    const headText = (section.querySelector('.cfg-section-head')?.textContent || '').toLowerCase()
    const sectionMatch = searching && headText.includes(needle)
    let sectionVisible = false
    section.querySelectorAll<HTMLElement>('.cfg-row').forEach((row) => {
      const showOk = rowAllowedByShowWhen(row, state)
      const match = !searching || sectionMatch || (row.dataset.search || '').includes(needle)
      row.hidden = !showOk || !match
      if (!row.hidden) matches += 1
    })
    section.querySelectorAll<HTMLElement>('.cfg-link-row').forEach((row) => {
      const parts: string[] = []
      row.querySelectorAll<HTMLInputElement>('input').forEach((input) => {
        parts.push(input.value, input.placeholder)
      })
      const hay = parts.join(' ').toLowerCase()
      const match = !searching || sectionMatch || hay.includes(needle)
      row.hidden = !match
      if (!row.hidden) matches += 1
    })
    section.querySelectorAll<HTMLElement>('.cfg-group-title').forEach((title) => {
      let node = title.nextElementSibling
      let show = false
      while (node && !node.classList.contains('cfg-group-title')) {
        if (node.classList.contains('cfg-row') && !(node as HTMLElement).hidden) {
          show = true
          break
        }
        node = node.nextElementSibling
      }
      title.hidden = searching && !show
    })
    const visibleRows = section.querySelectorAll<HTMLElement>('.cfg-row:not([hidden]), .cfg-link-row:not([hidden])').length
    sectionVisible = !searching || visibleRows > 0 || (sectionMatch && section.querySelectorAll('.cfg-row, .cfg-link-row').length === 0)
    section.hidden = !sectionVisible
    if (sectionVisible) {
      const id = section.id.replace(/^cfg-/, '')
      const tocSection = state.tocSections.find((item) => item.id === id)
      if (tocSection) visibleSections.push(tocSection)
    }
  })
  if (countEl) {
    countEl.textContent = searching
      ? matches > 0
        ? t('config.searchCount', { count: matches })
        : t('config.searchEmpty')
      : ''
  }
  state.toc.setSections(searching ? visibleSections : state.tocSections)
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
// 结尾词必须出现在字段路径里（toc.depth / LQIP / PhotoSwipe / themeReveal），
// 这样 "启用 Expressive Code" 里的 Code 和普通英文词不会被误认成配置键。
function labelParts(label: string, path: (string | number)[]): (string | HTMLElement)[] {
  const matched = /^(.*\S)\s+([A-Za-z][A-Za-z0-9]*(?:\.[A-Za-z0-9]+)*)$/.exec(label)
  if (!matched) return [label]
  const parts = matched[2].split('.')
  const segments = path.map(String)
  const isKey = segments.some((_, index) =>
    parts.every((part, offset) => segments[index + offset] === part),
  )
  if (!isKey) return [label]
  return [matched[1], el('code', { class: 'cfg-key' }, [matched[2]])]
}

// 一行的左侧：标题（主文字色）+ 一句说明（灰）；detail 是省略掉的完整说明，悬停可见
function renderRowInfo(field: FieldDef): HTMLElement {
  return el('div', { class: 'cfg-row-info' }, [
    el('div', { class: 'cfg-label' }, labelParts(field.label, field.path)),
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
    if (field.path[0] === 'licenseConfig' && (field.path[1] === 'name' || field.path[1] === 'url')) {
      if (licensePresetControl) {
        const name = String(getByPath(state.values, ['licenseConfig', 'name']) ?? '')
        const url = String(getByPath(state.values, ['licenseConfig', 'url']) ?? '')
        licensePresetControl.value = licensePresetId(name, url)
      }
    }
    syncFieldVisibility(state)
  }
  const tagSearch = (row: HTMLElement) => {
    row.dataset.search = [field.label, field.hint, field.detail, field.group, field.path.join('.')]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
    return row
  }

  if (field.type === 'bool') {
    // 整行都是 <label>：点标题、点开关都能切换（控件本身不再套一层 label）
    const wrapper = el('label', { class: 'cfg-row cfg-row-check' + (field.wide ? ' wide' : ''), 'data-cfg-path': field.path.join('.') }, [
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
    tagSearch(wrapper)
    applyShowWhen(wrapper, field, state)
    return wrapper
  }

  if (field.type === 'licensePreset') {
    const name = String(getByPath(state.values, ['licenseConfig', 'name']) ?? '')
    const url = String(getByPath(state.values, ['licenseConfig', 'url']) ?? '')
    const presets = licensePresets()
    const control = createSelect({
      class: 'cfg-license-preset',
      options: [
        ...presets.map((preset) => ({ value: preset.id, label: preset.label })),
        { value: LICENSE_PRESET_CUSTOM, label: t('config.licensePresetCustom') },
      ],
      value: licensePresetId(name, url),
      onChange: (next) => {
        if (next === LICENSE_PRESET_CUSTOM) return
        const preset = licensePresets().find((item) => item.id === next)
        if (!preset) return
        setByPath(state.values, ['licenseConfig', 'name'], preset.name)
        setByPath(state.values, ['licenseConfig', 'url'], preset.url)
        markDirty(state, badge)
        if (state.main) renderBody(state.main, state, badge)
      },
    })
    licensePresetControl = control
    const wrapper = el('label', { class: 'cfg-row cfg-row-license-preset', 'data-cfg-path': field.path.join('.') }, [
      renderRowInfo(field),
      el('div', { class: 'cfg-row-control' }, [control]),
    ])
    tagSearch(wrapper)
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
      min: field.min !== undefined ? String(field.min) : undefined,
      max: field.max !== undefined ? String(field.max) : undefined,
      step: field.step !== undefined ? String(field.step) : undefined,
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
          title: t('config.pickImageTitle'),
          onPick: (picked) => {
            const ref = picked[0]?.ref ?? ''
            // 输入框是非受控的（只监听 oninput），选图后得自己把值写回去
            textInput.value = ref
            set(ref)
          },
        })
      },
    }, [t('config.pickFromMedia')])
    const wrapper = el('div', { class: 'cfg-row' + (field.wide ? ' wide' : '') }, [
      renderRowInfo(field),
      el('div', { class: 'cfg-row-control' }, [
        el('div', { class: 'cfg-media-row' }, [control, pickBtn]),
        el('span', { class: 'cfg-error', hidden: true }),
      ]),
    ])
    wrapper.dataset.cfgPath = field.path.join('.')
    tagSearch(wrapper)
    applyShowWhen(wrapper, field, state)
    return wrapper
  }

  const wrapper = el('label', { class: 'cfg-row' + (field.wide ? ' wide' : ''), 'data-cfg-path': field.path.join('.') }, [
    renderRowInfo(field),
    el('div', { class: 'cfg-row-control' }, [
      control,
      el('span', { class: 'cfg-error', hidden: true }),
    ]),
  ])
  tagSearch(wrapper)
  applyShowWhen(wrapper, field, state)
  return wrapper
}

// ---------------- 友情链接 ----------------

// 友链的「原文下标」用不可枚举属性挂在对象上：JSON.stringify（脏标记快照 / 保存载荷）看不到它，
// 所以不会写进 config.ts；对象在数组里上下移动时它跟着走，删除时才知道该注释文件里的哪一项。
const LINK_ORIGIN = '__origin'
const COMMENT_ORIGIN = '__commentId'
const RESTORE_POSITION = '__restorePosition'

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
  return JSON.stringify({
    values: state.values,
    removedLinks: state.removedLinks,
    restoredLinks: state.restoredLinks,
  })
}

function hideProp(target: object, key: string, value: unknown) {
  Object.defineProperty(target, key, {
    value,
    enumerable: false,
    configurable: true,
    writable: true,
  })
}

// 把恢复的友链插回原数组位置：已知原文下标的项按 origin 排序，同位置的已恢复项按原注释顺序排
function insertRestoredLink(list: FriendLinkItem[], item: any, position: number, commentIndex: number) {
  let insertAt = list.length
  for (let i = 0; i < list.length; i++) {
    const current = list[i] as any
    const origin = typeof current?.[LINK_ORIGIN] === 'number' ? current[LINK_ORIGIN] : null
    const restoredPos = typeof current?.[RESTORE_POSITION] === 'number' ? current[RESTORE_POSITION] : null
    const restoredId = typeof current?.[COMMENT_ORIGIN] === 'number' ? current[COMMENT_ORIGIN] : null
    const comesAfter =
      (origin !== null && origin >= position) ||
      (restoredPos !== null &&
        (restoredPos > position ||
          (restoredPos === position && restoredId !== null && restoredId > commentIndex)))
    if (comesAfter) {
      insertAt = i
      break
    }
  }
  if (insertAt === list.length) {
    let lastKnown = -1
    for (let i = 0; i < list.length; i++) {
      const current = list[i] as any
      if (
        typeof current?.[LINK_ORIGIN] === 'number' ||
        typeof current?.[RESTORE_POSITION] === 'number'
      ) {
        lastKnown = i
      }
    }
    insertAt = lastKnown + 1
  }
  list.splice(insertAt, 0, item)
}

function renderFriendLinks(state: ConfigState, main: HTMLElement, badge: HTMLElement): HTMLElement {
  if (!Array.isArray(state.values.friendLinkConfig)) state.values.friendLinkConfig = []
  const list: FriendLinkItem[] = state.values.friendLinkConfig

  const rows = list.map((item, index) =>
    el('div', { class: 'cfg-link-row' }, [
      el('div', { class: 'cfg-link-fields' }, [
        linkInput(item, 'name', t('config.linkName'), state, badge),
        linkInput(item, 'url', t('config.linkUrl'), state, badge, true),
        linkInput(item, 'avatar', t('config.linkAvatar'), state, badge, true),
        linkInput(item, 'description', t('config.linkDescription'), state, badge),
      ]),
      el('div', { class: 'cfg-link-actions' }, [
        el('button', {
          class: 'row-act',
          title: t('config.linkMoveUp'),
          disabled: index === 0,
          onclick: () => moveLink(state, index, -1, main, badge),
        }, ['↑']),
        el('button', {
          class: 'row-act',
          title: t('config.linkMoveDown'),
          disabled: index === list.length - 1,
          onclick: () => moveLink(state, index, 1, main, badge),
        }, ['↓']),
        el('button', {
          class: 'row-act row-act-danger',
          title: t('config.linkRemove'),
          onclick: () => removeLink(state, index, main, badge),
        }, ['✕']),
      ]),
    ]),
  )

  const commented = state.commentedLinks
    .map((entry, index) => ({ entry, index }))
    .filter(({ index }) => !state.restoredLinks.includes(index))

  const commentedRows = commented.map(({ entry, index }) =>
    el('div', { class: 'cfg-link-row is-commented' }, [
      el('div', { class: 'cfg-link-fields' }, [
        ...([
          ['name', t('config.linkName')],
          ['url', t('config.linkUrl')],
          ['avatar', t('config.linkAvatar')],
          ['description', t('config.linkDescription')],
        ] as const).map(([key, label]) =>
          el('input', {
            class: 'input' + (key === 'url' || key === 'avatar' ? ' mono' : ''),
            value: entry.value?.[key] ?? '',
            placeholder: label,
            disabled: true,
            tabindex: '-1',
          }),
        ),
      ]),
      el('div', { class: 'cfg-link-actions' }, [
        el('button', {
          class: 'btn btn-sm cfg-link-restore',
          type: 'button',
          onclick: () => restoreLink(state, index, main, badge),
        }, [t('config.linkRestore')]),
      ]),
    ]),
  )

  return el('div', { class: 'cfg-links' }, [
    list.length ? el('div', { class: 'cfg-links-head' }, [
      el('div', { class: 'cfg-link-fields' }, [
        el('span', {}, [t('config.linkName')]),
        el('span', {}, [t('config.linkUrl')]),
        el('span', {}, [t('config.linkAvatar')]),
        el('span', {}, [t('config.linkDescription')]),
      ]),
      el('span', { class: 'cfg-link-actions cfg-link-actions-head' }, [t('config.linkActions')]),
    ]) : el('div', { class: 'panel-empty' }, [t('config.linkEmpty')]),
    ...rows,
    el('button', {
      class: 'btn btn-sm',
      onclick: () => {
        list.push({ name: '', avatar: '', url: '', description: '' })
        markDirty(state, badge)
        renderBody(main, state, badge)
      },
    }, [t('config.linkAdd')]),
    commentedRows.length
      ? el('div', { class: 'cfg-commented' }, [
          el('div', { class: 'cfg-commented-title' }, [t('config.commentedLinksTitle')]),
          ...commentedRows,
        ])
      : null,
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
  const name = item?.name || t('config.removeLinkNameFallback', { index: index + 1 })
  const ok = window.confirm(t('config.removeLinkConfirm', { name }))
  if (!ok) return
  const commentId = (item as any)?.[COMMENT_ORIGIN]
  if (typeof commentId === 'number') {
    // 刚恢复还没保存的项：取消恢复即可，文件里的注释保持原样
    state.restoredLinks = state.restoredLinks.filter((id) => id !== commentId)
  } else {
    // 文件里已有的项记下原文下标，保存时交给服务端注释掉；本次新加、还没保存过的项直接丢弃
    const origin = (item as any)?.[LINK_ORIGIN]
    if (typeof origin === 'number' && !state.removedLinks.includes(origin)) state.removedLinks.push(origin)
  }
  list.splice(index, 1)
  markDirty(state, badge)
  renderBody(main, state, badge)
}

function restoreLink(state: ConfigState, commentIndex: number, main: HTMLElement, badge: HTMLElement) {
  const entry = state.commentedLinks[commentIndex]
  if (!entry || state.restoredLinks.includes(commentIndex)) return
  const list = state.values.friendLinkConfig as FriendLinkItem[]
  const item: FriendLinkItem = { ...entry.value }
  hideProp(item, COMMENT_ORIGIN, commentIndex)
  hideProp(item, RESTORE_POSITION, entry.position)
  if (!state.restoredLinks.includes(commentIndex)) state.restoredLinks.push(commentIndex)
  insertRestoredLink(list, item, entry.position, commentIndex)
  markDirty(state, badge)
  renderBody(main, state, badge)
}

// ---------------- 源码预览 ----------------

function renderSource(state: ConfigState): HTMLElement {
  const pre = el('pre', { class: 'cfg-source mono' }, [state.source])
  const panel = el('section', { class: 'panel cfg-section cfg-source-panel collapsed' }, [
    el('button', { class: 'form-toggle', onclick: () => panel.classList.toggle('collapsed') }, [
      el('span', { class: 'form-toggle-icon' }, ['<>']),
      el('span', { class: 'form-toggle-text' }, [t('config.sourceToggle')]),
      el('span', { class: 'form-toggle-arrow' }, ['▾']),
    ]),
    pre,
  ])
  return panel
}

// ---------------- 状态与保存 ----------------

const CONFIG_ALLOWED_LANGS = new Set(['zh-cn', 'en'])

export interface ConfigFieldError {
  path: string
  field: FieldDef
  message: string
}

function validateConfigField(field: FieldDef, values: ConfigValues): string {
  const value = getByPath(values, field.path)
  if (field.type === 'number') {
    if (value === undefined || value === null || value === '') return ''
    if (typeof value !== 'number' || !Number.isFinite(value)) return t('config.fieldNumberInvalid')
    if (field.integer && !Number.isInteger(value)) return t('config.fieldIntegerInvalid')
    if (
      (field.min !== undefined && value < field.min) ||
      (field.max !== undefined && value > field.max)
    ) {
      return t('config.fieldRangeInvalid', {
        min: field.min ?? '-∞',
        max: field.max ?? '∞',
      })
    }
    return ''
  }
  const key = field.path.join('.')
  if (key === 'i18nConfig.supportedLanguages') {
    if (!Array.isArray(value) || !value.length) return t('config.langRequired')
    const seen = new Set<string>()
    for (const lang of value) {
      if (typeof lang !== 'string' || !CONFIG_ALLOWED_LANGS.has(lang)) {
        return t('config.langInvalid', { lang: String(lang) })
      }
      if (seen.has(lang)) return t('config.langDuplicate')
      seen.add(lang)
    }
    return ''
  }
  if (key === 'i18nConfig.defaultLanguage') {
    const supported = getByPath(values, ['i18nConfig', 'supportedLanguages'])
    if (Array.isArray(supported) && supported.length && !supported.includes(value)) {
      return t('config.defaultLangNotInList')
    }
  }
  if (field.pattern && typeof value === 'string' && value && !new RegExp(field.pattern).test(value)) {
    return t('config.fieldNumberInvalid')
  }
  return ''
}

export function validateConfigValuesClient(values: ConfigValues): ConfigFieldError[] {
  const errors: ConfigFieldError[] = []
  for (const section of buildSections(values)) {
    for (const field of section.fields || []) {
      if (field.showWhen && !conditionsMet(showConditions(field), values)) continue
      const message = validateConfigField(field, values)
      if (message) errors.push({ path: field.path.join('.'), field, message })
    }
  }
  return errors
}

function updateConfigValidation(state: ConfigState): ConfigFieldError[] {
  const errors = validateConfigValuesClient(state.values)
  const byPath = new Map(errors.map((err) => [err.path, err]))
  const main = state.main
  if (main) {
    main.querySelectorAll<HTMLElement>('.cfg-row').forEach((row) => {
      const path = row.dataset.cfgPath
      const errNode = row.querySelector<HTMLElement>('.cfg-error')
      if (!errNode || !path) return
      const err = byPath.get(path)
      errNode.textContent = err?.message || ''
      errNode.hidden = !err
      row.classList.toggle('is-invalid', !!err)
      if (err) row.setAttribute('aria-invalid', 'true')
      else row.removeAttribute('aria-invalid')
    })
  }
  return errors
}

function markDirty(state: ConfigState, badge: HTMLElement) {
  state.dirty = snapshotOf(state) !== state.snapshot
  badge.hidden = !state.dirty
  updateConfigValidation(state)
}

// 保存 / 重载 / 还原后，用服务端返回的最新配置刷新页面状态
function applyConfigDoc(state: ConfigState, doc: ConfigDoc, main: HTMLElement, badge: HTMLElement) {
  state.values = doc.values || state.values
  state.source = doc.source || state.source
  state.commentedLinks = doc.commentedFriendLinks || []
  state.removedLinks = []
  state.restoredLinks = []
  tagLinkOrigins(state)
  state.snapshot = snapshotOf(state)
  state.dirty = false
  badge.hidden = true
  clearConfigDraft()
  renderBody(main, state, badge)
}

function openConfigHistory(state: ConfigState, main: HTMLElement, badge: HTMLElement) {
  if (state.dirty && !window.confirm(t('config.historyDirtyConfirm'))) return
  openHistoryDialog({
    root: document.body,
    kind: 'config',
    path: 'src/config.ts',
    title: t('config.historyTitle'),
    onRestore: async (snapshot) => {
      const res = await api.restoreConfigHistory(snapshot.id)
      applyConfigDoc(state, res, main, badge)
      // 历史配置可能改变了碎碎念开关 / 数据源，立即刷新顶栏入口
      void loadMemoStatus(true).then(updateMemosNav).catch(() => null)
    },
  })
}

async function doSave(state: ConfigState, main: HTMLElement, badge: HTMLElement): Promise<boolean> {
  if (state.saving) return false
  const errors = updateConfigValidation(state)
  if (errors.length) {
    toast(t('config.saveBlocked', { count: errors.length }), 'error')
    const first = errors[0]
    const row = [...main.querySelectorAll<HTMLElement>('.cfg-row')].find(
      (node) => node.dataset.cfgPath === first.path,
    )
    row?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
    const control = row?.querySelector<HTMLElement>('input, button, [tabindex]')
    control?.focus()
    return false
  }
  state.saving = true
  const removed = state.removedLinks.length
  const restored = state.restoredLinks.length
  try {
    const preview = await api.previewConfig(
      state.values,
      [...state.removedLinks],
      [...state.restoredLinks],
    )
    if (!preview.changed) {
      applyConfigDoc(state, preview, main, badge)
      toast(t('config.toastNoChanges'))
      return true
    }
    if (!(await openConfigDiffDialog(preview.before, preview.source))) return false
    const res = await api.saveConfig(state.values, [...state.removedLinks], [...state.restoredLinks])
    applyConfigDoc(state, res, main, badge)
    // 碎碎念的 enable / provider 刚改过：立即刷新顶栏入口
    void loadMemoStatus(true)
      .then(updateMemosNav)
      .catch(() => null)
    toast(
      res.changed === false
        ? t('config.toastNoChanges')
        : restored
          ? t('config.toastSavedRestored', { count: restored })
          : removed
            ? t('config.toastSavedRemoved', { count: removed })
            : t('config.toastSaved'),
    )
    return true
  } catch (e) {
    toast((e as Error).message, 'error')
    return false
  } finally {
    state.saving = false
  }
}

async function doReload(state: ConfigState, main: HTMLElement, badge: HTMLElement) {
  if (state.dirty && !window.confirm(t('config.reloadConfirm'))) return
  try {
    const doc = await api.getConfig()
    applyConfigDoc(state, doc, main, badge)
    toast(t('config.reloaded'))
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
