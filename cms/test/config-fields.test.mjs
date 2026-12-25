import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { JSDOM } from 'jsdom'
import { NUMERIC_RULES } from '../server/config-validation.mjs'
import { siteConfig, profileConfig, licenseConfig, i18nConfig } from '../../src/config.ts'

// ConfigPage 间接引入主题模块，模块加载时会访问 window / document；测试里用 jsdom 提供最小全局对象
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' })
globalThis.window = dom.window
globalThis.document = dom.window.document
globalThis.localStorage = dom.window.localStorage
const { buildSections, validateConfigValuesClient } = await import('../src/pages/ConfigPage.ts')

const CONFIG_SOURCE = fileURLToPath(new URL('../../src/config.ts', import.meta.url))
const ROOT_KEYS = new Set(['siteConfig', 'profileConfig', 'licenseConfig', 'i18nConfig'])

function sourceLeafPaths() {
  const source = readFileSync(CONFIG_SOURCE, 'utf8')
  const sf = ts.createSourceFile('config.ts', source, ts.ScriptTarget.Latest, true)
  const paths = new Set()
  const collect = (node, prefix) => {
    if (ts.isObjectLiteralExpression(node)) {
      for (const prop of node.properties) {
        if (!ts.isPropertyAssignment(prop)) continue
        let name = null
        if (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)) name = prop.name.text
        if (!name) continue
        const next = `${prefix}.${name}`
        const init = prop.initializer
        if (ts.isObjectLiteralExpression(init)) collect(init, next)
        else paths.add(next)
      }
    }
  }
  for (const stmt of sf.statements) {
    if (!ts.isVariableStatement(stmt)) continue
    for (const decl of stmt.declarationList.declarations) {
      if (!ts.isIdentifier(decl.name) || !ROOT_KEYS.has(decl.name.text) || !decl.initializer) continue
      collect(decl.initializer, decl.name.text)
    }
  }
  return paths
}

function cmsFieldPaths() {
  const values = { siteConfig, profileConfig, licenseConfig, i18nConfig }
  const paths = new Set()
  const fields = new Map()
  for (const section of buildSections(values)) {
    for (const field of section.fields || []) {
      const path = field.path.join('.')
      if (path.includes('__preset')) continue
      paths.add(path)
      fields.set(path, field)
    }
  }
  return { paths, fields }
}

test('src/config.ts 的每个叶子配置项都有 CMS 字段映射', () => {
  const { paths } = cmsFieldPaths()
  const missing = [...sourceLeafPaths()].filter((path) => !paths.has(path))
  assert.deepEqual(missing, [], `CMS 缺少配置字段映射：${missing.join(', ')}`)
})

test('CMS 字段映射没有多余的死路径', () => {
  const { paths } = cmsFieldPaths()
  const sourcePaths = sourceLeafPaths()
  // memos.options 是注释掉的可选配置（启用 memos-api 时再填），CMS 预先提供字段
  const extra = [...paths].filter(
    (path) => !sourcePaths.has(path) && !path.startsWith('siteConfig.memos.options.'),
  )
  assert.deepEqual(extra, [], `CMS 存在配置里不存在的字段路径：${extra.join(', ')}`)
})

test('前端数值约束与服务端校验规则一致', () => {
  const { fields } = cmsFieldPaths()
  for (const [path, rule] of Object.entries(NUMERIC_RULES)) {
    const field = fields.get(path)
    assert.ok(field, `CMS 缺少数值字段 ${path}`)
    assert.equal(field.min, rule.min, `${path} min 不一致`)
    assert.equal(field.max, rule.max, `${path} max 不一致`)
    assert.equal(!!field.integer, !!rule.integer, `${path} integer 不一致`)
  }
})

test('越界数值与非法语言列表会被前端校验拦截', () => {
  const base = { siteConfig: structuredClone(siteConfig), profileConfig: structuredClone(profileConfig), licenseConfig: structuredClone(licenseConfig), i18nConfig: structuredClone(i18nConfig) }
  assert.equal(validateConfigValuesClient(base).length, 0)
  const badNumber = structuredClone(base)
  badNumber.siteConfig.toc.depth = 9
  assert.ok(validateConfigValuesClient(badNumber).some((err) => err.path === 'siteConfig.toc.depth'))
  const badLang = structuredClone(base)
  badLang.i18nConfig.supportedLanguages = ['fr']
  badLang.i18nConfig.defaultLanguage = 'zh-cn'
  const errors = validateConfigValuesClient(badLang)
  assert.ok(errors.some((err) => err.path === 'i18nConfig.supportedLanguages'))
  assert.ok(errors.some((err) => err.path === 'i18nConfig.defaultLanguage'))
})
