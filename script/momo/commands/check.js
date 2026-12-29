// check.js — pnpm momo check：检查文章内容、链接与发行说明的一致性
import { c, fromRoot, log } from '../lib.js'
import { CONTENT_CHECKS, readSiteConfig, runContentCheck, shouldFail } from '../content-check.js'
import { msg } from '../i18n.js'

function printReport(result, { strict }) {
  log.title(msg('内容检查', 'Content check'))

  for (const check of CONTENT_CHECKS) {
    const items = result.findings.filter((item) => item.check === check.id)
    const errors = items.filter((item) => item.level === 'error')
    const warnings = items.filter((item) => item.level === 'warn')
    log.raw()
    log.raw(
      `${c.bold(msg(check.title[0], check.title[1]))} ${c.gray(msg(`（${errors.length} 个错误，${warnings.length} 个警告）`, `(${errors.length} errors, ${warnings.length} warnings)`))}`,
    )
    if (!items.length) {
      log.info(`${c.green('✓')} ${msg('通过', 'OK')}`)
      continue
    }
    for (const [list, mark] of [
      [errors, c.red('✗')],
      [warnings, c.yellow('⚠')],
    ]) {
      for (const item of list) {
        const location = item.line ? `${item.file}:${item.line}` : item.file
        log.info(`${mark} ${location}${c.gray(' — ')}${item.message}`)
      }
    }
  }

  log.raw()
  log.rule()
  if (result.errorCount === 0) {
    const detail = result.warningCount ? msg(`（${result.warningCount} 个警告）`, ` (${result.warningCount} warnings)`) : ''
    log.ok(msg('内容检查通过', 'Content check passed') + c.gray(detail))
  } else {
    log.raw(
      `${c.red('✗')} ${msg(`发现 ${result.errorCount} 个错误、${result.warningCount} 个警告`, `Found ${result.errorCount} errors and ${result.warningCount} warnings`)}`,
    )
    if (!strict) log.hint(msg('加 --strict 可在有错误时返回非零退出码', 'Run with --strict to exit non-zero when errors are found'))
  }
}

export default {
  name: 'check',
  summary: msg(
    '检查文章 frontmatter、slugId、翻译覆盖、图片 / 链接、未引用图片与发行说明',
    'Check post frontmatter, slugId, translations, images / links, unused images, and release notes',
  ),
  usage: 'pnpm momo check [--strict] [--json]',
  details: msg(
    '检查 src/content/blog 的 frontmatter 字段与日期、slugId 唯一性、各文章目录的翻译覆盖；\n' +
      '检查 blog / spec / memos 中 Markdown 图片与站内链接是否存在；\n' +
      '提示文章目录里未被引用的图片（仅警告）；\n' +
      '以及四份发行说明的版本章节是否一致。默认只报告，--strict 在有错误时返回退出码 1。',
    'Check src/content/blog frontmatter fields and dates, slugId uniqueness, translation coverage per post folder;\n' +
      'verify Markdown images and internal links in blog / spec / memos;\n' +
      'warn about unreferenced images in post folders;\n' +
      'and compare the four release-note files. Reports only by default; --strict exits 1 on errors.',
  ),
  options: {
    strict: {
      type: 'boolean',
      desc: msg('有错误时返回退出码 1（只有警告时仍返回 0）', 'Exit with code 1 when errors are found (warnings alone still exit 0)'),
    },
    json: {
      type: 'boolean',
      desc: msg('以 JSON 输出检查结果（便于脚本消费）', 'Output findings as JSON (for scripts)'),
    },
  },

  run({ flags }) {
    const root = fromRoot()
    const result = runContentCheck({ root, ...readSiteConfig(root) })

    if (flags.json) {
      log.raw(
        JSON.stringify(
          {
            ok: result.errorCount === 0,
            errorCount: result.errorCount,
            warningCount: result.warningCount,
            findings: result.findings,
          },
          null,
          2,
        ),
      )
    } else {
      printReport(result, { strict: Boolean(flags.strict) })
    }

    if (shouldFail(result, flags.strict)) process.exitCode = 1
  },
}
