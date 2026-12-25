// restore.js — pnpm momo restore：从备份恢复配置文件（可选连同内容）
import { join } from 'node:path'
import { readdir } from 'node:fs/promises'
import {
  BACKUP_DIR,
  c,
  confirm,
  copyPath,
  fail,
  formatBytes,
  fromRoot,
  log,
  pathExists,
  readJson,
  relPath,
} from '../lib.js'
import { formatDateTime, msg } from '../i18n.js'
import { listBackups, printBackups } from './backup.js'

/** 从备份目录推断要恢复的条目（没有 manifest 时退化为扫描顶层） */
async function entriesOf(dir, manifest) {
  if (Array.isArray(manifest?.entries) && manifest.entries.length) return manifest.entries
  const items = await readdir(dir, { withFileTypes: true }).catch(() => [])
  return items.filter((e) => e.name !== 'manifest.json').map((e) => e.name)
}

export default {
  name: 'restore',
  summary: msg('从备份恢复文件（默认最近一次备份）', 'Restore files from a backup (latest backup by default)'),
  usage: msg(
    'pnpm momo restore [备份名称] [--out <目录>] [--list] [--yes]',
    'pnpm momo restore [backup-name] [--out <dir>] [--list] [--yes]',
  ),
  details: msg(
    '恢复会用备份中的文件覆盖当前文件；不会删除备份里没有的文件。',
    'Restoring overwrites current files with the backup; files absent from the backup are not deleted.',
  ),
  options: {
    out: { type: 'string', desc: msg(`备份根目录，默认 ${BACKUP_DIR}`, `Backup root directory (default: ${BACKUP_DIR})`) },
    list: { alias: 'l', type: 'boolean', desc: msg('只列出已有备份', 'List existing backups only') },
    yes: { alias: 'y', type: 'boolean', desc: msg('跳过确认', 'Skip confirmation') },
    'dry-run': { type: 'boolean', desc: msg('只显示将要恢复的文件，不写入', 'Show files to restore without writing') },
  },

  async run({ positional, flags }) {
    const outDir = fromRoot(flags.out ?? BACKUP_DIR)
    const backups = await listBackups(outDir)

    if (flags.list) {
      log.title(msg('已有备份', 'Existing backups'))
      printBackups(backups, outDir)
      return
    }
    if (!backups.length) fail(msg('还没有任何备份，先执行 pnpm momo backup', 'No backups yet. Run pnpm momo backup first.'))

    const name = positional[0]
    const target = name ? backups.find((b) => b.name === name) : backups[0]
    if (!target) {
      log.fail(msg(`找不到备份：${name}`, `Backup not found: ${name}`))
      printBackups(backups, outDir)
      process.exitCode = 1
      return
    }

    const manifest = target.manifest ?? (await readJson(join(target.dir, 'manifest.json')))
    const entries = await entriesOf(target.dir, manifest)

    log.title(msg('从备份恢复', 'Restore from backup'))
    log.table([
      [msg('备份', 'Backup'), c.bold(target.name)],
      [msg('时间', 'Time'), c.gray(formatDateTime(target.createdAt))],
      ...(manifest?.git?.commit
        ? [[msg('来源版本', 'Source version'), c.gray(`${manifest.git.branch}@${manifest.git.commit}`)]]
        : []),
      [msg('恢复项', 'Items'), msg(`${entries.length} 项`, `${entries.length} ${entries.length === 1 ? 'item' : 'items'}`)],
      ...(target.bytes ? [[msg('备份大小', 'Backup size'), formatBytes(target.bytes)]] : []),
    ])
    log.raw()
    log.warn(msg('当前同名文件会被覆盖', 'Existing files with the same paths will be overwritten'))

    if (flags['dry-run']) {
      log.raw()
      const rows = []
      for (const rel of entries) {
        const exists = await pathExists(join(target.dir, ...rel.split('/')))
        rows.push([
          exists ? c.green('✓') : c.yellow('⚠'),
          rel,
          exists ? '' : c.gray(msg('备份中不存在，跳过', 'Not in backup, skipped')),
        ])
      }
      log.table(rows)
      log.raw()
      log.hint(msg('（--dry-run：未写入任何文件）', '(--dry-run: no files were written)'))
      return
    }

    if (!flags.yes) {
      const ok = await confirm(msg('确认恢复？', 'Restore now?'), { default: false })
      if (!ok) {
        log.dim(msg('已取消', 'Cancelled'))
        return
      }
    }

    let restored = 0
    for (const rel of entries) {
      const source = join(target.dir, ...rel.split('/'))
      if (!(await pathExists(source))) {
        log.warn(msg(`${rel} 在备份中不存在，已跳过`, `${rel} is missing from the backup, skipped`))
        continue
      }
      await copyPath(source, fromRoot(rel))
      restored++
      log.info(`${c.green('✓')} ${rel}`)
    }

    log.raw()
    log.ok(
      msg(
        `恢复完成，共 ${restored} 项（备份位于 ${relPath(target.dir)}）`,
        `Restore complete: ${restored} ${restored === 1 ? 'item' : 'items'} (backup at ${relPath(target.dir)})`,
      ),
    )
    const depFiles = ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'cms/package.json']
    if (entries.some((rel) => depFiles.includes(rel))) {
      log.hint(msg('建议执行 pnpm install 让依赖与配置保持一致', 'Run pnpm install to keep dependencies in sync with the configuration'))
    }
  },
}
