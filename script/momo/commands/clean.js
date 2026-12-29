// clean.js — pnpm momo clean：清理构建产物与缓存
import {
  c,
  confirm,
  fail,
  formatBytes,
  fromRoot,
  isInsideRoot,
  log,
  pathExists,
  pathSize,
  relPath,
  removePath,
} from '../lib.js'
import { msg } from '../i18n.js'

const CACHE_TARGETS = [
  { path: 'dist', desc: () => msg('Astro 构建产物', 'Astro build output') },
  { path: '.momo/cache', desc: () => msg('构建缓存（LQIP 颜色与搜索拼音）', 'Build cache (LQIP colors and search pinyin)') },
  { path: '.astro', desc: () => msg('Astro 生成的类型与内容缓存', 'Astro generated types and content cache') },
  {
    path: 'node_modules/.astro',
    desc: () =>
      msg(
        'Astro 内容层缓存（markdown 的渲染结果，改了 remark / rehype 插件必须清）',
        'Astro content layer cache (rendered Markdown; clear after changing remark / rehype plugins)',
      ),
  },
  { path: 'node_modules/.vite', desc: () => msg('Vite 依赖预构建缓存', 'Vite dependency pre-bundling cache') },
  { path: 'cms/dist', desc: () => msg('CMS 构建产物', 'CMS build output') },
  { path: 'cms/node_modules/.vite', desc: () => msg('CMS 的 Vite 缓存', 'CMS Vite cache') },
]

const ALL_TARGETS = [
  { path: 'node_modules', desc: () => msg('根项目依赖（需重新 pnpm install）', 'Root dependencies (requires pnpm install afterwards)') },
  { path: 'cms/node_modules', desc: () => msg('CMS 依赖（需重新 pnpm install）', 'CMS dependencies (requires pnpm install afterwards)') },
]

export default {
  name: 'clean',
  summary: msg('清理构建产物与缓存（--all 连同 node_modules）', 'Clean build output and caches (--all also removes node_modules)'),
  usage: 'pnpm momo clean [--all] [--dry-run] [--yes]',
  options: {
    all: { alias: 'a', type: 'boolean', desc: msg('同时删除 node_modules（需重新安装依赖）', 'Also remove node_modules (dependencies must be reinstalled)') },
    'dry-run': { type: 'boolean', desc: msg('只显示将要删除的内容，不实际删除', 'Show what would be removed without deleting') },
    yes: { alias: 'y', type: 'boolean', desc: msg('跳过确认', 'Skip confirmation') },
  },

  async run({ flags }) {
    const targets = [...CACHE_TARGETS, ...(flags.all ? ALL_TARGETS : [])]

    const found = []
    for (const target of targets) {
      const dir = fromRoot(target.path)
      if (!isInsideRoot(dir)) fail(msg(`拒绝删除仓库外的路径：${dir}`, `Refusing to delete a path outside the repository: ${dir}`))
      if (await pathExists(dir)) found.push({ ...target, dir, bytes: await pathSize(dir) })
    }

    log.title(msg('清理目标', 'Clean targets'))
    if (!found.length) {
      log.info(msg('没有需要清理的内容', 'Nothing to clean'))
      return
    }
    let total = 0
    for (const item of found) total += item.bytes
    log.table(
      found.map((item) => [c.yellow('•'), item.path, formatBytes(item.bytes), c.gray(item.desc())]),
      { aligns: ['left', 'left', 'right', 'left'] },
    )
    log.raw()
    log.info(msg(`合计可释放 ${c.bold(formatBytes(total))}`, `Total reclaimable: ${c.bold(formatBytes(total))}`))

    if (flags['dry-run']) {
      log.raw()
      log.dim(msg('（--dry-run：未删除任何文件）', '(--dry-run: nothing was deleted)'))
      return
    }

    if (!flags.yes) {
      const ok = await confirm(msg('确认删除？', 'Delete these now?'), { default: !flags.all })
      if (!ok) {
        log.dim(msg('已取消', 'Cancelled'))
        return
      }
    }

    log.raw()
    for (const item of found) {
      await removePath(item.dir)
      log.info(`${c.green('✓')} ${msg(`已删除 ${relPath(item.dir)}`, `Deleted ${relPath(item.dir)}`)}`)
    }
    log.raw()
    log.ok(msg(`清理完成，释放 ${formatBytes(total)}`, `Cleanup complete, freed ${formatBytes(total)}`))
    if (flags.all) {
      log.info(c.gray(msg('已删除 node_modules，请执行 pnpm install 重新安装依赖', 'node_modules removed; run pnpm install to reinstall dependencies')))
    }
  },
}
