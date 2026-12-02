#!/usr/bin/env node
// index.js — momo CLI 入口：pnpm momo <command> [options]
import { CliError, c, formatOptions, fromRoot, log, parseArgs, readJson, wrapBlock } from './lib.js'
import backup from './commands/backup.js'
import restore from './commands/restore.js'
import update from './commands/update.js'
import newPost from './commands/new.js'
import clean from './commands/clean.js'
import doctor from './commands/doctor.js'
import audit from './commands/audit.js'

const COMMANDS = [backup, restore, update, newPost, clean, doctor, audit]

const ALIASES = {
  b: 'backup',
  up: 'update',
  n: 'new',
  doc: 'doctor',
}

// 帮助页的示例：命令与说明分两列，便于扫读
const EXAMPLES = [
  ['pnpm momo backup', '备份 src/config.ts'],
  ['pnpm momo backup --config', '备份全部配置文件'],
  ['pnpm momo backup --all', '备份全部配置和文章内容'],
  ['pnpm momo update', '从 GitHub Release 更新模板代码'],
  ['pnpm momo update --dry-run', '预览更新会改动哪些文件'],
  ['pnpm momo new my-post', '新建文章'],
]

/** 某个命令的全部别名（帮助页用） */
function aliasesOf(name) {
  return Object.entries(ALIASES)
    .filter(([, target]) => target === name)
    .map(([alias]) => alias)
}

function printHeader(version) {
  log.raw(`${c.bold('Momo CLI')} ${c.gray(`v${version}`)}`)
  log.raw(c.gray('博客与 CMS 的本地工具箱'))
  log.raw()
}

function printHelp(version) {
  printHeader(version)

  log.raw(c.bold('用法'))
  log.raw('  pnpm momo <command> [options]')

  log.raw()
  log.raw(c.bold('命令'))
  log.table(
    [...COMMANDS]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((cmd) => {
        const aliases = aliasesOf(cmd.name)
        return [c.cyan(cmd.name), aliases.length ? c.gray(aliases.join(', ')) : '', cmd.summary]
      }),
  )

  log.raw()
  log.raw(c.bold('示例'))
  log.table(EXAMPLES.map(([command, summary]) => [c.gray(command), summary]))

  log.raw()
  log.raw(c.bold('更多'))
  log.table([
    [c.gray('pnpm momo <command> --help'), '查看某个命令的详细用法'],
    [c.gray('pnpm momo --version'), '查看 CLI 版本'],
  ])
}

function printCommandHelp(command) {
  log.raw()
  log.raw(c.bold(`pnpm momo ${command.name}`))
  log.raw(c.gray(command.summary))

  log.raw()
  log.raw(c.bold('用法'))
  for (const line of wrapBlock(command.usage, { indent: 2 })) log.raw(`  ${line}`)

  if (command.details) {
    log.raw()
    log.raw(c.bold('说明'))
    for (const line of wrapBlock(command.details, { indent: 2 })) log.raw(line ? `  ${line}` : '')
  }

  const options = formatOptions(command.options ?? {})
  if (options) {
    log.raw()
    log.raw(c.bold('选项'))
    log.raw(options)
  }
  log.raw()
}

/** 编辑距离：只用于给拼错的命令一个「你是不是想用」的提示 */
function editDistance(a, b) {
  const rows = Array.from({ length: a.length + 1 }, (_, index) => [index])
  for (let column = 1; column <= b.length; column++) rows[0][column] = column
  for (let row = 1; row <= a.length; row++) {
    for (let column = 1; column <= b.length; column++) {
      const cost = a[row - 1] === b[column - 1] ? 0 : 1
      rows[row][column] = Math.min(
        rows[row - 1][column] + 1,
        rows[row][column - 1] + 1,
        rows[row - 1][column - 1] + cost,
      )
    }
  }
  return rows[a.length][b.length]
}

function suggestCommand(name) {
  const needle = name.toLowerCase()
  let best = null
  for (const candidate of [...COMMANDS.map((cmd) => cmd.name), ...Object.keys(ALIASES)]) {
    const distance = editDistance(needle, candidate)
    const tolerant = Math.max(2, Math.floor(candidate.length / 3))
    if (distance > tolerant) continue
    if (!best || distance < best.distance) best = { candidate, distance }
  }
  return best?.candidate
}

async function main() {
  const argv = process.argv.slice(2)
  const name = argv[0]
  const pkg = await readJson(fromRoot('package.json'), {})
  const version = pkg.version ?? '未知'

  if (!name || name === 'help' || name === '-h' || name === '--help') {
    const target = argv[1] ? COMMANDS.find((cmd) => cmd.name === argv[1]) : null
    if (target) printCommandHelp(target)
    else printHelp(version)
    return
  }

  if (name === 'version' || name === '-v' || name === '--version') {
    log.raw(`momo CLI ${c.bold(version)}`)
    return
  }

  const lookup = ALIASES[name] ?? name
  const command = COMMANDS.find((cmd) => cmd.name === lookup)
  if (!command) {
    log.raw()
    log.fail(`未知命令：${name}`)
    const suggestion = suggestCommand(name)
    if (suggestion) log.hint(`你是不是想用：pnpm momo ${suggestion}`)
    else log.hint(`可用命令：${COMMANDS.map((cmd) => cmd.name).join('、')}`)
    log.hint('执行 pnpm momo --help 查看全部命令')
    process.exitCode = 1
    return
  }

  const { positional, flags } = parseArgs(argv.slice(1), command.options ?? {})
  if (flags.help) {
    printCommandHelp(command)
    return
  }

  await command.run({ positional, flags, argv: argv.slice(1) })
}

try {
  await main()
} catch (error) {
  log.raw()
  if (error instanceof CliError) {
    log.fail(error.message)
    process.exitCode = 1
  } else {
    log.fail(`执行出错：${error?.message ?? error}`)
    if (process.env.MOMO_DEBUG) console.error(error)
    else log.hint('加 MOMO_DEBUG=1 再执行可以打印完整堆栈')
    process.exitCode = 1
  }
}
