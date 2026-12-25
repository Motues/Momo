// doctor.js — pnpm momo doctor：检查本地环境与项目状态
import { readFile } from 'node:fs/promises'
import {
  CONFIG_PATHS,
  c,
  formatBytes,
  fromRoot,
  gitInfo,
  hasCommand,
  listFiles,
  log,
  pathExists,
  pathSize,
  pnpmVersion,
  readJson,
} from '../lib.js'
import { msg } from '../i18n.js'

// 最低 Node 版本跟 package.json 的 engines 保持一致
const MIN_NODE_MAJOR = 24
const LANGS = ['zh-cn', 'en']

/** 统计博客文章（按文件夹分组，与 CMS 一致） */
async function countArticles() {
  const base = fromRoot('src/content/blog')
  if (!(await pathExists(base))) return { articles: 0, files: 0, bytes: 0 }
  const files = (await listFiles(base)).filter((f) => {
    const lang = f.split(/[\\/]/).pop().replace(/\.md$/, '')
    return f.endsWith('.md') && LANGS.includes(lang)
  })
  const paths = new Set(files.map((f) => f.slice(base.length).replace(/\\/g, '/').replace(/\/[^/]+\.md$/, '')))
  return { articles: paths.size, files: files.length, bytes: await pathSize(base) }
}

/** 找出还在用 <ClientRouter />（Astro View Transitions）的模板文件 */
async function findClientRouter() {
  const base = fromRoot('src')
  if (!(await pathExists(base))) return []
  const files = (await listFiles(base)).filter((f) => f.endsWith('.astro') || f.endsWith('.ts'))
  const hits = []
  for (const file of files) {
    const text = await readFile(file, 'utf8').catch(() => '')
    if (/<ClientRouter\b/.test(text)) hits.push(file.slice(base.length + 1).replace(/\\/g, '/'))
  }
  return hits
}

export default {
  name: 'doctor',
  summary: msg('检查环境、依赖与项目状态', 'Check environment, dependencies, and project status'),
  usage: 'pnpm momo doctor [--check]',
  options: {
    check: {
      type: 'boolean',
      desc: msg('顺便检查 GitHub Release 上是否有新版本（需要网络）', 'Also check GitHub Releases for a newer version (requires network)'),
    },
  },

  async run({ flags }) {
    const checks = []
    const add = (level, title, detail = '') => checks.push({ level, title, detail })

    const nodeMajor = Number(process.versions.node.split('.')[0])
    if (nodeMajor >= MIN_NODE_MAJOR) add('ok', `Node.js ${process.version}`)
    else {
      add(
        'fail',
        msg(`Node.js ${process.version} 过低`, `Node.js ${process.version} is too old`),
        msg(`需要 >= ${MIN_NODE_MAJOR}（见 package.json engines）`, `Requires >= ${MIN_NODE_MAJOR} (see package.json engines)`),
      )
    }

    const pnpm = pnpmVersion()
    if (pnpm) add('ok', `pnpm ${pnpm}`)
    else add('warn', msg('未检测到 pnpm', 'pnpm not detected'), msg('执行 npm install -g pnpm 安装', 'Run npm install -g pnpm to install it'))

    for (const [dir, label] of [
      ['node_modules', msg('根项目依赖', 'Root dependencies')],
      ['cms/node_modules', msg('CMS 依赖', 'CMS dependencies')],
    ]) {
      if (await pathExists(fromRoot(dir))) add('ok', msg(`${label}已安装`, `${label} installed`), dir)
      else add('fail', msg(`${label}未安装`, `${label} not installed`), msg('执行 pnpm install', 'Run pnpm install'))
    }

    const missing = []
    for (const rel of CONFIG_PATHS) {
      if (!(await pathExists(fromRoot(rel)))) missing.push(rel)
    }
    if (!missing.length) {
      add(
        'ok',
        msg('配置文件齐全', 'Configuration files present'),
        msg(`共 ${CONFIG_PATHS.length} 项`, `${CONFIG_PATHS.length} items`),
      )
    } else add('warn', msg('缺少配置文件', 'Missing configuration files'), msg(missing.join('、'), missing.join(', ')))

    const blog = await countArticles()
    add(
      'ok',
      msg(`博客文章 ${blog.articles} 篇`, `Blog posts: ${blog.articles}`),
      msg(`${blog.files} 个语言版本 / ${formatBytes(blog.bytes)}`, `${blog.files} language versions / ${formatBytes(blog.bytes)}`),
    )

    if (await pathExists(fromRoot('dist'))) add('ok', msg('已有构建产物 dist/', 'Build output present: dist/'), formatBytes(await pathSize(fromRoot('dist'))))
    else add('warn', msg('还没有构建产物', 'No build output yet'), msg('可执行 pnpm build', 'Run pnpm build'))

    // git 只用于 backup 的版本信息；update 基于 GitHub Release，不依赖本地 git
    if (!hasCommand('git')) {
      add(
        'warn',
        msg('未检测到 git', 'git not detected'),
        msg('pnpm momo backup 不会记录提交信息（update 不受影响）', 'pnpm momo backup will not record commit info (update is unaffected)'),
      )
    }
    const git = gitInfo()
    if (git) {
      const unknown = msg('未知', 'unknown')
      add('ok', msg(`Git 分支 ${git.branch || unknown}`, `Git branch ${git.branch || unknown}`), msg(`提交 ${git.commit || unknown}`, `Commit ${git.commit || unknown}`))
      if (git.dirty) {
        add(
          'warn',
          msg('工作区有未提交的改动', 'Uncommitted changes in the working tree'),
          msg('建议先提交，便于用 git diff 查看 momo update 带来的变化', 'Commit first so you can review momo update changes with git diff'),
        )
      }
    } else if (hasCommand('git')) {
      add(
        'warn',
        msg('当前目录不是 git 仓库', 'Current directory is not a git repository'),
        msg('仍可用 pnpm momo update（它按 GitHub Release 更新）', 'pnpm momo update still works (it updates from GitHub Releases)'),
      )
    }

    // 项目版本；--check 时再查最新 Release（离线静默跳过）
    const pkg = await readJson(fromRoot('package.json'), {})
    if (pkg.version) add('ok', msg(`项目版本 ${pkg.version}`, `Project version ${pkg.version}`))

    // 客户端路由用 @swup/astro：只在 package.json 声明了该依赖时才检查，避免给旧站点报警告
    const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) }
    if (deps['@swup/astro']) {
      if (await pathExists(fromRoot('node_modules/@swup/astro'))) {
        add('ok', msg('客户端路由 @swup/astro 已安装', '@swup/astro client routing installed'), deps['@swup/astro'])
      } else {
        add('fail', msg('@swup/astro 未安装', '@swup/astro not installed'), msg('执行 pnpm install', 'Run pnpm install'))
      }
      const leftovers = await findClientRouter()
      if (leftovers.length) {
        add('warn', msg('仍有 <ClientRouter /> 残留', 'Leftover <ClientRouter /> found'), msg(leftovers.join('、'), leftovers.join(', ')))
      } else add('ok', msg('已无 <ClientRouter /> 残留', 'No leftover <ClientRouter />'), msg('客户端路由由 @swup/astro 接管', 'Client routing is handled by @swup/astro'))
    }

    if (flags.check) {
      try {
        const { listReleases, compareVersions } = await import('../release.js')
        const releases = await listReleases({ repo: process.env.MOMO_REPO || undefined })
        const latest = releases[0]
        if (!latest) add('warn', msg('远端没有可用的 Release', 'No Release available remotely'))
        else if (compareVersions(latest.version, pkg.version) > 0) {
          add('warn', msg(`有新版本 ${latest.tag}`, `New version available: ${latest.tag}`), msg('执行 pnpm momo update 更新（--dry-run 可先预览）', 'Run pnpm momo update to update (use --dry-run to preview)'))
        } else add('ok', msg(`已是最新版本（${latest.tag}）`, `Up to date (${latest.tag})`))
      } catch (error) {
        add('warn', msg('无法检查新版本', 'Could not check for a new version'), error?.message ?? String(error))
      }
    }

    log.title(msg('环境检查', 'Environment check'))
    log.table(
      checks.map((item) => [log.mark(item.level), item.title, item.detail ? c.gray(item.detail) : '']),
      { gap: 2 },
    )

    const failed = checks.filter((item) => item.level === 'fail')
    const warned = checks.filter((item) => item.level === 'warn')
    log.raw()
    log.rule()
    if (failed.length) {
      log.fail(msg(`${failed.length} 项需要处理`, `${failed.length} ${failed.length === 1 ? 'item needs' : 'items need'} attention`))
      process.exitCode = 1
    } else if (warned.length) {
      log.warn(msg(`${warned.length} 项提示，其余正常`, `${warned.length} ${warned.length === 1 ? 'warning' : 'warnings'}, everything else OK`))
    } else {
      log.ok(msg(`一切正常（${checks.length} 项检查）`, `All good (${checks.length} checks)`))
    }
  },
}
