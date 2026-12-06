// ec.config.mjs — Expressive Code
import { pluginCollapsibleSections, pluginCollapsibleSectionsTexts } from '@expressive-code/plugin-collapsible-sections'
import { pluginLineNumbers } from '@expressive-code/plugin-line-numbers'

pluginCollapsibleSectionsTexts.addLocale('zh-CN', {
  collapsedLines: '已折叠 {lineCount} 行',
})

export const DEFAULT_EC_THEME = 'one-dark-pro'

export function ecThemeOptions(settings) {
  return { themes: [settings?.theme || DEFAULT_EC_THEME] }
}

/** @type {import('astro-expressive-code').AstroExpressiveCodeOptions} */
export default {
  plugins: [pluginCollapsibleSections(), pluginLineNumbers()],

  defaultProps: {
    wrap: false,
    showLineNumbers: false,
    collapseStyle: 'collapsible-auto',
  },

  frames: {
    extractFileNameFromCode: true,
  },

  styleOverrides: {
    codeFontFamily: "'JetBrains Mono Variable', ui-monospace, monospace",
    codeFontSize: '0.9rem',
    borderRadius: '8px',
    collapsibleSections: {
      openBackgroundColorCollapsible: 'transparent',
    },
  },
}
