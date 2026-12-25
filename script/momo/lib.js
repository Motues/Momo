// lib.js — momo CLI 的通用工具：输出、参数解析、交互确认、子进程、文件操作
import { spawnSync } from 'node:child_process'
import { createInterface } from 'node:readline/promises'
import { existsSync } from 'node:fs'
import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { msg } from './i18n.js'

// 仓库根目录（script/momo/ -> ../../）
export const ROOT = fileURLToPath(new URL('../../', import.meta.url))

// 用户配置：普通备份只包含它
export const USER_CONFIG_PATHS = ['src/config.ts']

// 配置文件：与网站结构/布局相关，升级时通常需要按 release 说明手工合并
export const CONFIG_PATHS = [
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'astro.config.mjs',
  'ec.config.mjs',
  'svelte.config.js',
  'tsconfig.json',
  'src/config.ts',
  'src/content.config.ts',
  'src/i18n',
  'src/types',
  'cms/package.json',
]

export const CONTENT_PATHS = ['src/content', 'src/assets', 'public']

// 默认备份目录
export const BACKUP_DIR = '.backup'

// ---------------- 输出 ----------------
//
// 观感约定（cli 与构建脚本共用）：
//   · 标题 = 空行 + 粗体 + 等宽细线；步骤 = 青色 ›，可带 [1/3] 序号
//   · 缩进统一 2 列（info / hint），表格列宽按「显示宽度」对齐，中文不会歪
//   · 颜色只是语义补充：非 TTY / NO_COLOR 下逐字符退化为纯文本，缩进与对齐不变
//   · 不画方框、不用多套颜色：一行只承担一件事，方便 CI 日志里 grep

const useColor = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR
const paint = (code) => (text) => (useColor ? `\u001b[${code}m${text}\u001b[0m` : String(text))

export const c = {
  bold: paint('1'),
  dim: paint('2'),
  red: paint('31'),
  green: paint('32'),
  yellow: paint('33'),
  blue: paint('34'),
  cyan: paint('36'),
  gray: paint('90'),
}

const ANSI_RE = /\u001b\[[0-9;]*m/g
// 全角 / 中日韩字符在终端里占两列：表格对齐必须按显示宽度算，不能只看 .length
const WIDE_RE =
  /[\u1100-\u115f\u2e80-\u303e\u3041-\u33ff\u3400-\u4dbf\u4e00-\u9fff\ua000-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]/

export function stripAnsi(text) {
  return String(text).replace(ANSI_RE, '')
}

/** 终端显示宽度：全角字符算 2 列 */
export function displayWidth(text) {
  let width = 0
  for (const char of stripAnsi(text)) width += WIDE_RE.test(char) ? 2 : 1
  return width
}

function padDisplay(text, width, align = 'left') {
  const gap = Math.max(0, width - displayWidth(text))
  if (!gap) return text
  return align === 'right' ? ' '.repeat(gap) + text : text + ' '.repeat(gap)
}

/** 终端列数；非 TTY（pipe / CI）时按 80 列排 */
export function terminalWidth() {
  return process.stdout.columns || 80
}

/** 可组成「词」的 ASCII 字符：折行时尽量不把一个单词 / URL 拆开 */
const WORD_CHAR_RE = /[A-Za-z0-9_@#$%&*+\-./:?=~\\^{}[\]]/

/** 纯文本按显示宽度折行（中文按字、英文按词；彩色文本不折，避免把 ANSI 序列截断） */
function wrapPlain(text, width) {
  // 先切成「词 / 单字」单元：CJK 每字一个单元，连续的 ASCII 算一个词
  const units = []
  let word = ''
  for (const char of Array.from(text)) {
    if (/\s/.test(char)) {
      if (word) {
        units.push(word)
        word = ''
      }
      units.push(char)
      continue
    }
    if (WORD_CHAR_RE.test(char)) {
      word += char
      continue
    }
    if (word) {
      units.push(word)
      word = ''
    }
    units.push(char)
  }
  if (word) units.push(word)

  const lines = []
  let line = ''
  let used = 0
  const flush = () => {
    if (!line) return
    lines.push(line.trimEnd())
    line = ''
    used = 0
  }

  for (const unit of units) {
    const unitWidth = displayWidth(unit)
    // 比整行还宽的词（长 URL / 长英文）只好按字符拆
    if (unitWidth > width) {
      for (const char of Array.from(unit)) {
        const charWidth = displayWidth(char)
        if (used + charWidth > width) flush()
        line += char
        used += charWidth
      }
      continue
    }
    if (used + unitWidth > width) {
      flush()
      if (/^\s/.test(unit)) continue
    }
    line += unit
    used += unitWidth
  }
  flush()
  return lines.length ? lines : ['']
}

/**
 * 渲染对齐表格（返回字符串，便于 formatOptions 之类需要拼接的场景）
 * @param {Array<Array<string>>} rows 每行若干单元格；单元格可含颜色
 * @param {{indent?: number, gap?: number, aligns?: Array<'left'|'right'>}} options
 */
export function renderTable(rows, { indent = 2, gap = 2, aligns = [] } = {}) {
  const list = rows.filter((row) => Array.isArray(row) && row.length > 0)
  if (!list.length) return ''

  const columns = Math.max(...list.map((row) => row.length))
  const widths = []
  for (let index = 0; index < columns; index++) {
    widths[index] = Math.max(...list.map((row) => displayWidth(row[index] ?? '')))
  }

  const prefix = ' '.repeat(indent)
  const gapText = ' '.repeat(gap)
  const maxWidth = terminalWidth()
  const lines = []

  for (const row of list) {
    const last = row.length - 1
    const lastAlign = aligns[last]
    const cells = row.map((cell, index) => {
      if (index !== last) return padDisplay(cell ?? '', widths[index], aligns[index] ?? 'left')
      // 末列默认不补齐（避免行尾空格）；只有数字列显式右对齐时才向左补
      return lastAlign === 'right' ? padDisplay(cell ?? '', widths[index], 'right') : (cell ?? '')
    })

    const line = prefix + cells.join(gapText)
    const plainLast = typeof row[last] === 'string' && !row[last].includes('\u001b[')
    const headWidth = last === 0 ? 0 : widths.slice(0, last).reduce((sum, width) => sum + width + gap, 0)
    const available = maxWidth - indent - headWidth

    // 只有末列是自由文本时才折行；数字列（右对齐）从不折
    if (lastAlign !== 'right' && plainLast && available > 12 && displayWidth(line) > maxWidth) {
      const wrapped = wrapPlain(row[last], available)
      lines.push((prefix + cells.slice(0, last).join(gapText) + gapText + wrapped[0]).trimEnd())
      for (const extra of wrapped.slice(1)) lines.push((prefix + ' '.repeat(headWidth) + extra).trimEnd())
      continue
    }
    lines.push(line.trimEnd())
  }

  return lines.join('\n')
}

// 单行进度：只在 TTY 下原地刷新
let progressActive = false

/** 毫秒 → 便于阅读的耗时 */
export function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '0ms'
  if (ms < 1000) return `${Math.round(ms)}ms`
  return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`
}

/**
 * 长文本按终端宽度折行；每行自身的缩进保留，续行对齐到同样位置
 * @param {string} text 可含换行
 * @param {{indent?: number}} options 外层还会再加的缩进
 */
export function wrapBlock(text, { indent = 0 } = {}) {
  const limit = Math.max(24, terminalWidth() - indent)
  const lines = []
  for (const raw of String(text).split('\n')) {
    if (!raw.trim()) {
      lines.push('')
      continue
    }
    const leading = /^\s*/.exec(raw)[0].length
    const width = Math.max(12, limit - leading)
    for (const piece of wrapPlain(raw.slice(leading), width)) lines.push(' '.repeat(leading) + piece)
  }
  return lines
}

export const log = {
  /** 分组标题：空行 + 粗体 + 等宽细线 */
  title: (text) => {
    console.log(`\n${c.bold(text)}`)
    console.log(c.gray('─'.repeat(displayWidth(text))))
  },
  /** 细线；用于收尾 / 摘要前的分隔 */
  rule: ({ indent = 0 } = {}) => {
    const width = Math.max(12, Math.min(terminalWidth() - 2, 72) - indent)
    console.log(c.gray(' '.repeat(indent) + '─'.repeat(width)))
  },
  /** 步骤行：可选 [index/total] 序号（构建链用） */
  step: (text, { index, total, indent = 0 } = {}) => {
    const order = index ? `${c.gray(`[${index}/${total}]`)} ` : ''
    console.log(`${' '.repeat(indent)}${c.cyan('›')} ${order}${text}`)
  },
  /** 正文行，默认缩进 2 列 */
  info: (text = '', { indent = 2 } = {}) => console.log(`${' '.repeat(indent)}${text}`),
  /** 次要说明：整行降为灰色 */
  hint: (text = '', { indent = 2 } = {}) => console.log(`${' '.repeat(indent)}${c.gray(text)}`),
  /** 成功行；带 ms 时追加耗时 */
  ok: (text, { indent = 0, ms } = {}) => {
    const cost = ms === undefined ? '' : c.dim(`  ${formatDuration(ms)}`)
    console.log(`${' '.repeat(indent)}${c.green('✓')} ${text}${cost}`)
  },
  warn: (text, { indent = 0 } = {}) => console.log(`${' '.repeat(indent)}${c.yellow('⚠')} ${text}`),
  fail: (text, { indent = 0 } = {}) => console.error(`${' '.repeat(indent)}${c.red('✗')} ${text}`),
  /** 状态图标（表格单元格用） */
  mark: (level) => (level === 'ok' ? c.green('✓') : level === 'warn' ? c.yellow('⚠') : c.red('✗')),
  dim: (text) => console.log(c.gray(text)),
  /** 对齐表格：见 renderTable */
  table: (rows, options) => {
    const text = renderTable(rows, options)
    if (text) console.log(text)
  },
  raw: (text = '') => console.log(text),
  progress: (text) => {
    if (!process.stdout.isTTY) return
    progressActive = true
    process.stdout.write(`\r\u001b[2K${text}`)
  },
  progressEnd: () => {
    if (!progressActive) return
    progressActive = false
    process.stdout.write('\r\u001b[2K')
  },
}

// 面向用户的错误：只打印消息，不打印堆栈
export class CliError extends Error {}

export function fail(message) {
  throw new CliError(message)
}

// ---------------- 参数解析 ----------------

/**
 * 解析命令行参数
 * @param {string[]} argv 位置参数与选项混合的原始参数
 * @param {Record<string, {type?: 'boolean'|'string', alias?: string, default?: boolean|string, desc?: string}>} spec 选项定义
 * @returns {{positional: string[], flags: Record<string, string|boolean>}}
 */
export function parseArgs(argv, spec = {}) {
  const aliasMap = new Map()
  for (const [name, def] of Object.entries(spec)) {
    if (def.alias) aliasMap.set(def.alias, name)
  }

  const positional = []
  const flags = {}
  for (const [name, def] of Object.entries(spec)) {
    if ((def.type ?? 'boolean') === 'boolean') flags[name] = def.default ?? false
  }

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--') {
      positional.push(...argv.slice(i + 1))
      break
    }
    if (arg === '-h' || arg === '--help') {
      flags.help = true
      continue
    }
    if (!arg.startsWith('-')) {
      positional.push(arg)
      continue
    }

    const isLong = arg.startsWith('--')
    let key = isLong ? arg.slice(2) : arg.slice(1)
    let value = null
    const eq = key.indexOf('=')
    if (eq >= 0) {
      value = key.slice(eq + 1)
      key = key.slice(0, eq)
    }

    // --no-xxx 取消布尔选项
    let negated = false
    if (isLong && key.startsWith('no-')) {
      key = key.slice(3)
      negated = true
    }

    const name = aliasMap.get(key) ?? key
    const def = spec[name]
    if (!def) fail(msg(`未知选项：${arg}（用 --help 查看可用选项）`, `Unknown option: ${arg} (use --help to see available options)`))

    const type = def.type ?? 'boolean'
    if (type === 'boolean') {
      flags[name] = !negated
      continue
    }
    if (negated) fail(msg(`选项 --no-${key} 不适用于 ${name}`, `Option --no-${key} cannot be used with ${name}`))
    if (value === null) {
      value = argv[++i]
      if (value === undefined) fail(msg(`选项 ${arg} 需要一个值`, `Option ${arg} requires a value`))
    }
    flags[name] = value
  }

  return { positional, flags }
}

// 生成选项说明（用于 --help）：左列 -a, --name <value>，右列描述，按显示宽度对齐
export function formatOptions(spec) {
  const rows = Object.entries(spec).map(([name, def]) => {
    const type = def.type ?? 'boolean'
    const parts = []
    if (def.alias) parts.push(`${c.cyan(`-${def.alias}`)}${c.dim(',')}`)
    parts.push(c.cyan(`--${name}`))
    if (type !== 'boolean') parts.push(c.dim('<value>'))
    return [parts.join(' '), def.desc ?? '']
  })
  return rows.length ? renderTable(rows) : ''
}

// ---------------- 交互 ----------------

/** 询问是否继续；非交互环境（CI、管道）下按默认值处理 */
export async function confirm(question, { default: def = true } = {}) {
  if (!process.stdin.isTTY) {
    log.warn(
      msg(
        `非交互环境，${question} 默认按「${def ? '是' : '否'}」处理`,
        `Non-interactive environment; using the default (${def ? 'yes' : 'no'}) for: ${question}`,
      ),
    )
    return def
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  try {
    const answer = (await rl.question(`${question} ${def ? '[Y/n]' : '[y/N]'} `)).trim().toLowerCase()
    if (!answer) return def
    return ['y', 'yes', '是'].includes(answer)
  } finally {
    rl.close()
  }
}

// ---------------- 子进程 ----------------

// Windows 下 pnpm 是 .cmd，需要通过 shell 调用；优先复用当前 pnpm 的 JS 入口
// （`script/cms.mjs` 也用它来拉起 pnpm 子进程）
export function pnpmCommand(args) {
  const execPath = process.env.npm_execpath
  if (execPath && /\.(c?js|mjs)$/i.test(execPath)) {
    return { cmd: process.execPath, args: [execPath, ...args] }
  }
  return { cmd: process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm', args }
}

const needsShell = (cmd) => process.platform === 'win32' && /\.(cmd|bat)$/i.test(cmd)
const quoteArg = (arg) => (/[\s"&|<>^]/.test(arg) ? `"${arg.replace(/"/g, '\\"')}"` : arg)

// Windows 下 .cmd/.bat 必须通过 shell 执行：参数拼进命令字符串，不能用「shell + args 数组」（会触发 DEP0190 且不转义）
function spawnTarget(cmd, args) {
  if (!needsShell(cmd)) return { command: cmd, args, shell: false }
  return { command: [cmd, ...args.map(quoteArg)].join(' '), args: [], shell: true }
}

/** 执行命令并继承 stdio（可直接看到输出）；返回退出码 */
export function run(cmd, args, { cwd = ROOT, allowFail = false, quiet = false } = {}) {
  if (!quiet) log.dim(`$ ${cmd} ${args.join(' ')}`)
  const { command, args: spawnArgs, shell } = spawnTarget(cmd, args)
  const result = spawnSync(command, spawnArgs, { cwd, shell, stdio: 'inherit' })
  if (result.error) fail(msg(`执行 ${cmd} 失败：${result.error.message}`, `Failed to run ${cmd}: ${result.error.message}`))
  if (result.status !== 0 && !allowFail) {
    fail(msg(`命令执行失败（退出码 ${result.status}）：${cmd} ${args.join(' ')}`, `Command failed (exit code ${result.status}): ${cmd} ${args.join(' ')}`))
  }
  return result.status ?? 0
}

/** 执行命令并捕获标准输出（失败返回 null，不打印输出） */
export function capture(cmd, args, { cwd = ROOT } = {}) {
  const { command, args: spawnArgs, shell } = spawnTarget(cmd, args)
  const result = spawnSync(command, spawnArgs, {
    cwd,
    shell,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  if (result.error || result.status !== 0) return null
  return (result.stdout ?? '').trim()
}

/** 运行 pnpm 子命令（自动适配 npm_execpath / Windows） */
export function runPnpm(args, options) {
  const { cmd, args: full } = pnpmCommand(args)
  return run(cmd, full, options)
}

/** 运行 git 命令并返回输出；失败返回 null */
export function git(args, options) {
  return capture('git', args, options)
}

/** 检测命令是否可用 */
export function hasCommand(cmd) {
  const probe = process.platform === 'win32' ? 'where' : 'which'
  return capture(probe, [cmd]) !== null
}

// ---------------- 文件操作 ----------------

export async function ensureDir(dir) {
  await mkdir(dir, { recursive: true })
}

export async function pathExists(target) {
  return existsSync(target)
}

export async function isDirectory(target) {
  const info = await stat(target).catch(() => null)
  return Boolean(info?.isDirectory())
}

/** 递归列出目录下所有文件（返回绝对路径） */
export async function listFiles(dir) {
  const out = []
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...(await listFiles(full)))
    else if (entry.isFile()) out.push(full)
  }
  return out
}

/** 递归统计目录/文件大小（字节） */
export async function pathSize(target) {
  const info = await stat(target).catch(() => null)
  if (!info) return 0
  if (info.isFile()) return info.size
  const files = await listFiles(target)
  let total = 0
  for (const file of files) total += (await stat(file)).size
  return total
}

export function formatBytes(bytes) {
  if (!bytes) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  const value = bytes / 1024 ** i
  return `${i === 0 ? value : value.toFixed(value >= 100 ? 0 : 1)} ${units[i]}`
}

export async function readJson(file, fallback = null) {
  try {
    // 去掉 BOM：Windows 记事本等编辑器保存的 JSON 会带 BOM，JSON.parse 会直接失败
    return JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''))
  } catch {
    return fallback
  }
}

export async function writeJson(file, value) {
  await ensureDir(dirname(file))
  await writeFile(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
}

/** 复制文件或目录到目标位置（保留相对结构） */
export async function copyPath(source, dest) {
  await ensureDir(dirname(dest))
  await cp(source, dest, { recursive: true, force: true })
}

export async function removePath(target) {
  await rm(target, { recursive: true, force: true })
}

/**
 * 删除若干相对路径的文件后，自底向上清理留下的空目录（不会删除 root 本身）
 * @param {string[]} rels 已删除文件的相对路径（/ 分隔）
 * @returns {Promise<string[]>} 实际删掉的空目录
 */
export async function pruneEmptyDirs(rels, root = ROOT) {
  const dirs = new Set()
  for (const rel of rels) {
    const parts = String(rel).split('/').filter(Boolean)
    parts.pop()
    while (parts.length) {
      dirs.add(parts.join('/'))
      parts.pop()
    }
  }

  // 越深的目录越先判断：只有子目录先空掉，父目录才可能变空
  const ordered = [...dirs].sort((a, b) => b.split('/').length - a.split('/').length)
  const removed = []
  for (const dir of ordered) {
    const full = join(root, ...dir.split('/'))
    const entries = await readdir(full).catch(() => null)
    if (!entries || entries.length > 0) continue
    await rm(full, { recursive: true, force: true })
    removed.push(dir)
  }
  return removed
}

/** 相对仓库根目录的路径（统一用 / 分隔，便于展示与比较） */
export function relPath(target) {
  return relative(ROOT, target).split(sep).join('/')
}

/** 目标是否位于仓库目录内 */
export function isInsideRoot(target) {
  const rel = relPath(target)
  return rel === '' || !rel.startsWith('../')
}

/** 仓库根目录下的绝对路径 */
export function fromRoot(...parts) {
  return resolve(ROOT, ...parts)
}

/** 读取当前仓库信息（非 git 仓库时返回 null） */
export function gitInfo() {
  if (!existsSync(join(ROOT, '.git'))) return null
  return {
    branch: git(['rev-parse', '--abbrev-ref', 'HEAD']) ?? '',
    commit: git(['rev-parse', '--short', 'HEAD']) ?? '',
    dirty: (git(['status', '--porcelain']) ?? '') !== '',
  }
}

export function pnpmVersion() {
  const { cmd, args } = pnpmCommand(['--version'])
  return capture(cmd, args)
}
