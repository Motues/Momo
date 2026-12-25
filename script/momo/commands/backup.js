// backup.js — pnpm momo backup：默认只备份 src/config.ts（--config 全部配置，--all 再加文章）
import { join } from 'node:path'
import { readdir, stat } from 'node:fs/promises'
import {
  BACKUP_DIR,
  CONFIG_PATHS,
  CONTENT_PATHS,
  USER_CONFIG_PATHS,
  c,
  copyPath,
  ensureDir,
  fail,
  formatBytes,
  fromRoot,
  gitInfo,
  isInsideRoot,
  listFiles,
  log,
  pathExists,
  pathSize,
  pnpmVersion,
  readJson,
  relPath,
  writeJson,
  capture,
} from '../lib.js'
import { formatDateTime, msg } from '../i18n.js'

/** 备份目录名：可按名称排序的时间戳 */
function stamp(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0')
  return (
    `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}` +
    `-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`
  )
}

// 备份模式 → 列表展示名称（config / all 兼容旧备份的 manifest）
const MODE_LABELS = {
  user: () => msg('仅 config.ts', 'config.ts only'),
  config: () => msg('全部配置', 'All config'),
  all: () => msg('配置+内容', 'Config + content'),
}

const MODE_TITLES = {
  user: () => 'src/config.ts',
  config: () => msg('全部配置文件', 'All configuration files'),
  all: () => msg('全部配置与文章内容', 'All configuration files and content'),
}

const MODE_PATHS = {
  user: USER_CONFIG_PATHS,
  config: CONFIG_PATHS,
  all: [...CONFIG_PATHS, ...CONTENT_PATHS],
}

/** 列出已有备份（按时间倒序） */
export async function listBackups(outDir) {
  const names = await readdir(outDir, { withFileTypes: true }).catch(() => [])
  const backups = []
  for (const entry of names) {
    if (!entry.isDirectory()) continue
    const dir = join(outDir, entry.name)
    const manifest = await readJson(join(dir, 'manifest.json'))
    backups.push({
      name: entry.name,
      dir,
      manifest,
      createdAt: manifest?.createdAt ?? (await stat(dir)).mtime.toISOString(),
      mode: manifest?.mode ?? 'unknown',
      files: manifest?.files ?? null,
      bytes: manifest?.bytes ?? (await pathSize(dir)),
    })
  }
  return backups.sort((a, b) => b.name.localeCompare(a.name))
}

export function printBackups(backups, outDir) {
  if (!backups.length) {
    log.info(msg(`${c.gray('（空）')} 还没有任何备份`, `${c.gray('(empty)')} No backups yet`))
    return
  }
  const count = backups.length
  log.info(
    msg(
      `${count} 个备份，位于 ${c.cyan(relPath(outDir))}`,
      `${count} ${count === 1 ? 'backup' : 'backups'} in ${c.cyan(relPath(outDir))}`,
    ),
  )
  log.table(
    backups.map((item) => [
      c.bold(item.name),
      c.gray(formatDateTime(item.createdAt)),
      c.gray(MODE_LABELS[item.mode]?.() ?? msg('未知', 'unknown')),
      item.files == null
        ? msg('? 个文件', '? files')
        : msg(`${item.files} 个文件`, `${item.files} ${item.files === 1 ? 'file' : 'files'}`),
      c.gray(formatBytes(item.bytes)),
    ]),
    { aligns: ['left', 'left', 'left', 'right', 'right'] },
  )
}

export default {
  name: 'backup',
  summary: msg(
    '备份 src/config.ts（--config 全部配置，--all 再加文章内容）',
    'Back up src/config.ts (--config for all config, --all for content too)',
  ),
  usage: msg(
    'pnpm momo backup [--config] [--all] [--name <名称>] [--out <目录>] [--list]',
    'pnpm momo backup [--config] [--all] [--name <name>] [--out <dir>] [--list]',
  ),
  details: [
    msg('默认只备份需要你自己修改的配置文件：', 'By default, only the config file you edit yourself is backed up:'),
    msg(`  ${USER_CONFIG_PATHS.join('、')}`, `  ${USER_CONFIG_PATHS.join(', ')}`),
    msg('加上 --config 会备份全部配置文件：', 'Add --config to back up all configuration files:'),
    msg(`  ${CONFIG_PATHS.join('、')}`, `  ${CONFIG_PATHS.join(', ')}`),
    msg(
      '加上 --all 会备份全部配置文件，并连同文章与图片：',
      'Add --all to back up all configuration files plus posts and images:',
    ),
    msg(`  ${CONTENT_PATHS.join('、')}`, `  ${CONTENT_PATHS.join(', ')}`),
  ].join('\n'),
  options: {
    config: {
      alias: 'c',
      type: 'boolean',
      desc: msg(
        '备份全部配置文件（默认只备份 src/config.ts）',
        'Back up all configuration files (default: only src/config.ts)',
      ),
    },
    all: {
      alias: 'a',
      type: 'boolean',
      desc: msg('备份全部配置文件，并连同文章内容与图片', 'Back up all configuration files plus posts and images'),
    },
    name: { type: 'string', desc: msg('自定义备份名称（默认按时间戳）', 'Custom backup name (default: timestamp)') },
    out: { type: 'string', desc: msg(`备份根目录，默认 ${BACKUP_DIR}`, `Backup root directory (default: ${BACKUP_DIR})`) },
    list: { alias: 'l', type: 'boolean', desc: msg('只列出已有备份', 'List existing backups only') },
  },

  async run({ flags }) {
    const outDir = fromRoot(flags.out ?? BACKUP_DIR)

    if (flags.list) {
      log.title(msg('已有备份', 'Existing backups'))
      printBackups(await listBackups(outDir), outDir)
      return
    }

    // 模式优先级：--all > --config > 默认（仅 src/config.ts）
    const mode = flags.all ? 'all' : flags.config ? 'config' : 'user'
    const wanted = MODE_PATHS[mode]

    const entries = []
    for (const rel of wanted) {
      if (await pathExists(fromRoot(rel))) entries.push(rel)
    }
    if (!entries.length) {
      fail(msg('没有找到任何可备份的文件，请在项目根目录执行', 'No files found to back up. Run this from the project root.'))
    }

    const dest = join(outDir, flags.name || stamp())
    if (await pathExists(dest)) {
      fail(msg(`备份目录已存在：${relPath(dest)}`, `Backup directory already exists: ${relPath(dest)}`))
    }

    log.title(msg(`备份 ${MODE_TITLES[mode]()}`, `Back up ${MODE_TITLES[mode]()}`))
    await ensureDir(dest)

    let files = 0
    let bytes = 0
    const rows = []
    for (const rel of entries) {
      const source = fromRoot(rel)
      await copyPath(source, join(dest, ...rel.split('/')))
      const size = await pathSize(source)
      const info = await stat(source)
      const count = info.isDirectory() ? (await listFiles(source)).length : 1
      files += count
      bytes += size
      rows.push([
        c.green('✓'),
        rel,
        msg(`${count} 个文件`, `${count} ${count === 1 ? 'file' : 'files'}`),
        formatBytes(size),
      ])
    }
    log.table(rows, { aligns: ['left', 'left', 'right', 'right'] })

    const git = gitInfo()
    const manifest = {
      tool: 'momo',
      createdAt: new Date().toISOString(),
      mode,
      entries,
      files,
      bytes,
      git: git ? { branch: git.branch, commit: git.commit, dirty: git.dirty } : null,
      env: { node: process.version, pnpm: pnpmVersion() },
    }
    await writeJson(join(dest, 'manifest.json'), manifest)

    log.raw()
    log.ok(msg(`备份完成：${c.bold(relPath(dest))}`, `Backup complete: ${c.bold(relPath(dest))}`))
    log.hint(msg(`共 ${files} 个文件 / ${formatBytes(bytes)}`, `${files} ${files === 1 ? 'file' : 'files'} / ${formatBytes(bytes)}`))
    log.hint(msg(`恢复：pnpm momo restore ${flags.name || ''}`, `Restore: pnpm momo restore ${flags.name || ''}`).trim())

    // 备份目录在仓库内且未被忽略时会污染 git status，进而影响 momo update
    if (isInsideRoot(outDir)) {
      const ignored = capture('git', ['check-ignore', '-q', relPath(outDir)]) !== null
      if (!ignored && git) {
        log.warn(
          msg(
            `${relPath(outDir)} 未被 .gitignore 忽略，建议加入以免影响 momo update`,
            `${relPath(outDir)} is not ignored by .gitignore; add it to avoid affecting momo update`,
          ),
        )
      }
    }
  },
}
