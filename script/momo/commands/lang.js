// lang.js — pnpm momo lang：查看或设置终端界面语言
import { c, fail, log } from '../lib.js'
import { getLocaleState, initLocale, msg, setLocalePreference } from '../i18n.js'

const LOCALE_NAMES = { 'zh-cn': '简体中文', en: 'English' }

function sourceLabel(source) {
  if (source === 'env') return msg('MOMO_LANG 环境变量', 'MOMO_LANG environment variable')
  if (source === 'setting') return msg('用户设置（.momo/preferences.json）', 'User setting (.momo/preferences.json)')
  if (source === 'system') return msg('系统语言', 'System locale')
  return msg('英文回退（系统语言无法识别）', 'English fallback (system locale not recognized)')
}

function localeLabel(code) {
  return `${LOCALE_NAMES[code] ?? code} (${code})`
}

export default {
  name: 'lang',
  summary: msg('查看或设置终端界面语言', 'View or set the terminal interface language'),
  usage: 'pnpm momo lang [zh-cn|en|auto]',
  details: [
    msg('不带参数时，显示当前界面语言及其来源。', 'With no argument, shows the current interface language and where it comes from.'),
    msg('zh-cn / en 会保存到 .momo/preferences.json，之后所有终端脚本都按它显示。', 'zh-cn / en is saved to .momo/preferences.json and used by all terminal scripts from then on.'),
    msg('MOMO_LANG=zh-cn|en 只对本次运行生效，优先级高于已保存的设置。', 'MOMO_LANG=zh-cn|en applies to the current run only and takes precedence over the saved setting.'),
    msg('auto 会删除已保存的设置，恢复自动识别；系统语言既非中文也非英文时回退英文。', 'auto removes the saved setting and restores automatic detection; system locales other than Chinese or English fall back to English.'),
  ].join('\n'),

  async run({ positional }) {
    if (positional.length > 1) {
      fail(msg('只需提供一个语言参数（zh-cn / en / auto）', 'Provide only one language argument (zh-cn / en / auto)'))
    }

    const requested = positional[0]
    if (!requested) {
      const state = initLocale({ refresh: true })
      log.title(msg('界面语言', 'Interface language'))
      log.table([
        [msg('当前语言', 'Current'), c.bold(localeLabel(state.locale))],
        [msg('选择来源', 'Source'), sourceLabel(state.source)],
      ])
      log.raw()
      log.hint(msg('切换语言：pnpm momo lang zh-cn | en', 'Switch language: pnpm momo lang zh-cn | en'))
      log.hint(msg('恢复自动识别：pnpm momo lang auto', 'Restore automatic detection: pnpm momo lang auto'))
      return
    }

    const result = setLocalePreference(requested)
    if (!result.ok) {
      fail(
        msg('不支持的语言：{value}（可选 zh-cn / en / auto）', 'Unsupported language: {value} (choose zh-cn / en / auto)', {
          value: requested,
        }),
      )
    }

    if (result.auto) {
      log.ok(msg('已删除语言设置，恢复自动识别系统语言', 'Saved language removed; automatic system language detection restored'))
    } else {
      log.ok(msg('已保存界面语言：{locale}', 'Saved interface language: {locale}', { locale: localeLabel(result.locale) }))
    }

    const active = getLocaleState()
    if (active.source === 'env') {
      log.warn(
        msg('当前 MOMO_LANG={value} 会覆盖已保存的设置，本次仍显示 {locale}', 'MOMO_LANG={value} overrides the saved setting for this run, so {locale} is still shown', {
          value: process.env.MOMO_LANG ?? '',
          locale: localeLabel(active.locale),
        }),
      )
      return
    }
    if (result.auto) {
      log.hint(msg('当前界面语言：{locale}', 'Current interface language: {locale}', { locale: localeLabel(active.locale) }))
    }
  },
}
