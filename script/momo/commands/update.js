// update.js — pnpm momo update：同步模板新代码并更新依赖
// 默认对比 GitHub 最新 Release；加 --commit <分支/标签/SHA> 则同步某个提交的代码。
// 两种模式都不依赖本地 git，用户内容（src/content、src/assets、public、src/config.ts 等）一律保留。
import { readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  BACKUP_DIR,
  CONFIG_PATHS,
  CONTENT_PATHS,
  USER_CONFIG_PATHS,
  c,
  confirm,
  copyPath,
  ensureDir,
  fail,
  fromRoot,
  gitInfo,
  log,
  pathExists,
  pruneEmptyDirs,
  readJson,
  relPath,
  removePath,
  runPnpm,
  writeJson,
} from '../lib.js'
import {
  DEFAULT_REPO,
  compareTree,
  compareVersions,
  downloadRelease,
  fetchTree,
  findRelease,
  listReleases,
  listTreeFiles,
  planChanges,
  resolveCommit,
  verifyTree,
} from '../release.js'
import { BUILTIN_MIRRORS, DIRECT_SOURCE, createSourcePlan, sourceLabel } from '../mirrors.js'
import backupCommand from './backup.js'
import { formatDate, locale, msg } from '../i18n.js'

// 构建产物与依赖：永远跳过
const BUILD_SKIP = ['node_modules', 'dist', '.astro', '.backup', '.git']

// 用户自己的仓库配置：永远不参与更新（需要新模板内容时请手动对比）
const REPO_SKIP = ['.github', '.vscode', '.idea']

export const ALWAYS_SKIP = [...BUILD_SKIP, ...REPO_SKIP, '.momo']

// 模板文件清单：记录一次更新后源码包里的文件列表，用于下次判断哪些文件已被删除
// （用户自己新增的文件不在清单里，不会被误删）。属于本机状态，已加入 .gitignore。
const MANIFEST_FILE = '.momo/manifest.json'

// 默认保留的用户内容：文章与图片、用户自己的配置、本地 AI 工具说明与环境变量
export const DEFAULT_KEEP = [
  ...CONTENT_PATHS, // src/content、src/assets、public
  ...USER_CONFIG_PATHS, // src/config.ts
  'AGENTS.md',
  'cms/AGENTS.md',
  '.env',
  '.env.local',
  '.env.production',
]

const LIST_LIMIT = 12

function stamp(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0')
  return (
    `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}` +
    `-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`
  )
}

const fmtDate = (value) => (value ? formatDate(value) : '')
const fileCount = (count) => msg(`${count} 个文件`, `${count} ${count === 1 ? 'file' : 'files'}`)

function printList(title, files, color = c.gray) {
  if (!files.length) return
  log.info(msg(`${title}：${c.bold(String(files.length))} 个`, `${title}: ${c.bold(String(files.length))}`))
  for (const file of files.slice(0, LIST_LIMIT)) log.info(`  ${color('•')} ${file}`)
  if (files.length > LIST_LIMIT) {
    log.info(c.gray(msg(`  …还有 ${files.length - LIST_LIMIT} 个`, `  …and ${files.length - LIST_LIMIT} more`)))
  }
}

/** 变更预览（release 模式读源码包、commit 模式读远端文件树，两者的清单结构一致） */
function showPreview(plan, { empty = msg('没有需要改动的文件', 'No files need changing') } = {}) {
  log.raw()
  log.title(msg('变更预览', 'Change preview'))
  printList(msg('新增', 'Added'), plan.added, c.green)
  printList(msg('修改', 'Modified'), plan.modified, c.yellow)
  printList(msg('删除', 'Removed'), plan.removed, c.red)
  if (!plan.added.length && !plan.modified.length && !plan.removed.length) log.info(c.gray(empty))
}

/** 说明「删除」是依据哪份清单判断的 */
function printPreviousInfo(previous) {
  if (previous.label) {
    log.info(msg(`删除判断依据：${c.gray(previous.label)}`, `Deletion is based on: ${c.gray(previous.label)}`))
    log.info(
      c.gray(
        msg(
          `  （上一版模板有 ${previous.files.length} 个文件，只有这份清单里的路径才可能被删除）`,
          `  (The previous template had ${previous.files.length} files; only paths in this list can be deleted)`,
        ),
      ),
    )
    if (previous.truncated) {
      log.warn(
        msg(
          '文件清单被 GitHub 截断，个别删除可能被漏掉，可稍后再执行一次 update',
          'The file list was truncated by GitHub; some deletions may be missed. Run update again later.',
        ),
      )
    }
  } else {
    log.info(msg(`删除判断依据：${c.gray('无')}`, `Deletion is based on: ${c.gray('none')}`))
    log.warn(
      msg(
        '读取不到上一版模板的文件清单（首次使用 momo update，或远端文件树暂时不可用），' +
          '本次不删除任何文件；更新后会自动记录，下次更新起生效',
        'Could not read the previous template file list (first momo update, or the remote file tree is temporarily unavailable). ' +
          'No files will be deleted this time; it is recorded after the update and applies from the next update.',
      ),
    )
  }
}

// 下载进度：单行原地刷新，最多每 400ms 一次
const PROGRESS_INTERVAL = 400
function progressReporter() {
  let last = 0
  return ({ bytes, elapsed }) => {
    const now = Date.now()
    if (now - last < PROGRESS_INTERVAL) return
    last = now
    const mb = bytes / 1024 / 1024
    const rate = elapsed > 0 ? mb / (elapsed / 1000) : 0
    log.progress(
      msg(
        `  ${c.cyan('↓')} 已下载 ${mb.toFixed(1)} MB（${rate.toFixed(2)} MB/s）`,
        `  ${c.cyan('↓')} Downloaded ${mb.toFixed(1)} MB (${rate.toFixed(2)} MB/s)`,
      ),
    )
  }
}

/** 把镜像设置翻译成一句人话（打印给用户看） */
function describeMirror(mode) {
  if (mode.mode === 'direct') return msg('只用 GitHub 直连（--mirror direct）', 'GitHub direct only (--mirror direct)')
  if (mode.mode === 'custom') {
    const names = mode.custom.map((source) => source.name)
    return msg(
      `优先使用 ${names.join('、')}，失败时回退内置镜像`,
      `Prefer ${names.join(', ')}; fall back to built-in mirrors on failure`,
    )
  }
  return msg(
    '自动选择最快的源（GitHub 直连 + 内置镜像）',
    'Automatically pick the fastest source (GitHub direct + built-in mirrors)',
  )
}

/** 从更新指南（doc/release_zh-cn.md）里截取某个版本的段落 */
function notesFrom(text, version) {
  if (!text || !version) return null
  const lines = text.split(/\r?\n/)
  const pattern = new RegExp(`^###\\s+v?${version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`)
  const start = lines.findIndex((line) => pattern.test(line))
  if (start < 0) return null
  let end = lines.length
  for (let i = start + 1; i < lines.length; i++) {
    if (/^#{1,3}\s/.test(lines[i])) {
      end = i
      break
    }
  }
  return lines.slice(start, end).join('\n').trim()
}

/** 备份目录名：同秒内多次更新时自动加序号，避免与已有备份冲突 */
async function nextBackupName() {
  const base = `update-${stamp()}`
  let name = base
  let index = 2
  while (await pathExists(join(fromRoot(BACKUP_DIR), name))) {
    name = `${base}-${index}`
    index += 1
  }
  return name
}

/**
 * 取「上一版模板」的文件清单，用于判断哪些文件在新版本里被删掉了：优先读上次更新写下的
 * 本地清单，没有时退回读取当前版本 tag 在 GitHub 上的文件树（不下载文件内容）。
 */
async function previousTemplateFiles({ repo, version, releases = [], token, plan, onStatus }) {
  const manifest = await readJson(fromRoot(MANIFEST_FILE), null)
  if (Array.isArray(manifest?.files) && manifest.files.length) {
    // commit 模式的清单记的是分支 + SHA，没有版本号可说
    const label = manifest.sha
      ? msg(
          `本地清单（${manifest.ref ?? 'commit'} @ ${String(manifest.sha).slice(0, 7)}）`,
          `Local manifest (${manifest.ref ?? 'commit'} @ ${String(manifest.sha).slice(0, 7)})`,
        )
      : msg(
          `本地清单（${manifest.tag ?? manifest.version ?? '未知版本'}）`,
          `Local manifest (${manifest.tag ?? manifest.version ?? 'unknown version'})`,
        )
    return { files: manifest.files, label, truncated: false }
  }

  if (!version) return { files: [], label: null, truncated: false }

  // 优先用 Release 列表里的正式标签，其次按常见写法猜 tag
  const candidates = []
  const hit = releases.find((item) => String(item.version) === String(version))
  if (hit) candidates.push(hit.tag)
  candidates.push(`v${version}`, String(version))

  for (const ref of [...new Set(candidates)]) {
    try {
      const { files, truncated } = await listTreeFiles({ repo, ref, token, plan, onStatus })
      if (files.length) {
        return { files, label: msg(`远端文件树（${ref}）`, `Remote file tree (${ref})`), truncated }
      }
    } catch {
      // 该 ref 不存在或接口不可用：换下一个候选，全部失败时按「没有清单」处理
    }
  }
  return { files: [], label: null, truncated: false }
}

/** 记下本次更新后源码里的文件清单，供下次更新判断删除 */
async function writeManifest({ repo, kind = 'release', tag = null, ref = null, sha = null, version, files }) {
  await writeJson(fromRoot(MANIFEST_FILE), {
    tool: 'momo',
    repo,
    kind,
    tag,
    ref,
    sha,
    version,
    updatedAt: new Date().toISOString(),
    files,
  })
}

export default {
  name: 'update',
  summary: msg('从 GitHub Release 或指定 commit 更新模板代码', 'Update template code from a GitHub Release or a specific commit'),
  usage: msg(
    'pnpm momo update [--check] [--dry-run] [--version <标签>] [--commit <分支/标签/SHA>] [--keep <路径>] [--keep-config] [--no-delete]',
    'pnpm momo update [--check] [--dry-run] [--version <tag>] [--commit <branch/tag/SHA>] [--keep <path>] [--keep-config] [--no-delete]',
  ),
  details: [
    msg(
      `数据源：默认对比 https://github.com/${DEFAULT_REPO}/releases 里的最新 Release，` +
        '用 package.json 的版本号判断是否需要更新（不需要本地 git）。',
      `Data source: by default, compares against the latest Release at https://github.com/${DEFAULT_REPO}/releases ` +
        'and uses the package.json version to decide whether an update is needed (no local git required).',
    ),
    msg(
      '加 --commit <分支/标签/SHA> 则改为同步某个提交的代码，例如 --commit main 取 main 的最新提交，',
      'Add --commit <branch/tag/SHA> to sync a specific commit instead, e.g. --commit main takes the latest commit on main;',
    ),
    msg(
      '也可以写 --commit v26.10.10 或 --commit 1a2b3c4；适合第一时间用上尚未发版的新代码。',
      'you can also use --commit v26.10.10 or --commit 1a2b3c4, useful for trying unreleased code early.',
    ),
    msg(
      'commit 模式先读远端文件树、与本地文件逐个算 blob 哈希比对，因此 --check / --dry-run 不用下载源码包，',
      'Commit mode reads the remote file tree and compares blob hashes with local files one by one, so --check / --dry-run do not download an archive;',
    ),
    msg(
      '真正下载时也按解析出来的不可变 SHA 取包，并用这份哈希清单校验解压结果（镜像给了旧内容会自动换源）。',
      'actual downloads use the resolved immutable SHA and verify extracted files against that hash list (a stale mirror is retried automatically).',
    ),
    msg(
      '解析分支名时会带一个时间戳绕开镜像的 API 缓存；如果解析出来的提交看起来偏旧，可以用 --mirror direct 再试一次。',
      'Resolving a branch name includes a timestamp to bypass mirror API caches; if the resolved commit looks old, try again with --mirror direct.',
    ),
    '',
    msg(
      '国内直连 GitHub 经常超时，因此下载 Release 列表与源码包时会先探测「GitHub 直连 + 公共镜像」，',
      'GitHub is often slow from mainland China, so downloading the Release list and archives probes GitHub direct plus public mirrors,',
    ),
    msg(
      '按实测速度挑最快的源；连不上、超时或返回错误内容就自动换下一个（每个源还会换几种 URL 形式），',
      'picks the fastest measured source, and switches on connection failures, timeouts, or bad content (trying several URL forms per source).',
    ),
    msg(
      '上次成功的源记在 .momo/mirror.json 里，一小时内直接复用。全部失败时会列出每个源的失败原因。',
      'The last working source is cached in .momo/mirror.json for one hour. If all sources fail, each source error is listed.',
    ),
    msg(
      `内置镜像：${BUILTIN_MIRRORS.map((source) => source.name).join('、')}`,
      `Built-in mirrors: ${BUILTIN_MIRRORS.map((source) => source.name).join(', ')}`,
    ),
    msg(
      '用 --mirror <镜像前缀>（可逗号分隔多个）或环境变量 MOMO_MIRROR 指定镜像；--mirror direct 强制只走直连。',
      'Choose mirrors with --mirror <prefix> (comma-separated) or the MOMO_MIRROR environment variable; --mirror direct forces a direct-only connection.',
    ),
    msg(
      '经第三方镜像请求源码包时不会携带 GITHUB_TOKEN（token 只发给 GitHub 直连），介意的话请用 --mirror direct。',
      'Archive requests through third-party mirrors never include GITHUB_TOKEN (tokens go only to GitHub direct); use --mirror direct if that matters.',
    ),
    '',
    msg('更新时保留用户自己的内容：', 'Your own content is preserved during updates:'),
    msg(`  ${[...CONTENT_PATHS, ...USER_CONFIG_PATHS].join('、')}`, `  ${[...CONTENT_PATHS, ...USER_CONFIG_PATHS].join(', ')}`),
    msg(
      `以下目录永远不更新（保留你自己的仓库配置）：${REPO_SKIP.join('、')}`,
      `These directories are never updated (your repository config stays): ${REPO_SKIP.join(', ')}`,
    ),
    msg(
      '其余文件按源码包覆盖（新增 + 修改 + 删除）；被覆盖或被删除的旧文件备份到 .backup/update-<时间戳>/overwritten/，配置文件另有一份完整备份。',
      'All other files are overwritten from the archive (add/modify/delete); overwritten or deleted old files are backed up under .backup/update-<timestamp>/overwritten/, with a full config backup as well.',
    ),
    msg(
      '只差行尾（Windows 检出的 CRLF 与仓库里的 LF）不算修改，不会为了行尾重写文件。',
      'Line-ending-only differences (CRLF from a Windows checkout vs LF in the repo) are not treated as modifications, so files are not rewritten just for line endings.',
    ),
    msg(
      '删除只针对「上一版模板里有、新版本已移除」的文件：依据上次更新写下的 .momo/manifest.json，',
      'Deletion only covers files present in the previous template and removed upstream, based on .momo/manifest.json written by the last update;',
    ),
    msg(
      '第一次更新时改为读取当前版本 tag 的文件树，你自己新增的文件不在任何清单里，不会被删除。',
      "on the first update it reads the current version tag's file tree instead. Files you added are not in any manifest and are never deleted.",
    ),
    msg(
      '没有把握时可以先执行 pnpm momo update --dry-run 预览，或用 --no-delete 只覆盖不删除。',
      'When unsure, preview with pnpm momo update --dry-run, or use --no-delete to overwrite without deleting.',
    ),
  ].join('\n'),
  options: {
    check: { type: 'boolean', desc: msg('只检查是否有新版本，不下载（commit 模式还会列出会改动哪些文件）', 'Only check for a newer version without downloading (commit mode also lists changed files)') },
    'dry-run': { type: 'boolean', desc: msg('下载并列出将要变更的文件，但不写入任何文件', 'Download and list files that would change without writing anything') },
    version: { type: 'string', desc: msg('更新到指定 Release 版本（标签，如 v26.9.26）', 'Update to a specific Release tag (e.g. v26.9.26)') },
    commit: { type: 'string', desc: msg('改为同步某个 commit 的代码：分支名 / 标签 / commit SHA，如 --commit main', 'Sync a specific commit instead: branch / tag / commit SHA, e.g. --commit main') },
    repo: { type: 'string', desc: msg(`数据源仓库，默认 ${DEFAULT_REPO}（也可用环境变量 MOMO_REPO）`, `Source repository (default: ${DEFAULT_REPO}; can also use MOMO_REPO)`) },
    mirror: { type: 'string', desc: msg('下载源：auto（默认）/ direct（只用直连）/ <镜像前缀>（也可用环境变量 MOMO_MIRROR）', 'Download source: auto (default) / direct (direct only) / <mirror prefix> (or MOMO_MIRROR)') },
    keep: { type: 'string', desc: msg('额外保留的路径，逗号分隔，如 src/components/Header.astro', 'Extra paths to preserve, comma-separated, e.g. src/components/Header.astro') },
    'keep-config': { type: 'boolean', desc: msg('保留全部配置文件，只更新代码与文档（自己按说明合并配置）', 'Preserve all config files and update only code and docs (merge config manually)') },
    delete: { type: 'boolean', default: true, desc: msg('删除源码中已移除的旧文件（--no-delete 保留它们）', 'Delete old files removed from the source tree (--no-delete keeps them)') },
    backup: { type: 'boolean', default: true, desc: msg('更新前备份配置与被覆盖的文件（--no-backup 关闭）', 'Back up config and overwritten files before updating (disable with --no-backup)') },
    install: { type: 'boolean', default: true, desc: msg('更新后自动 pnpm install（--no-install 关闭）', 'Run pnpm install after updating (disable with --no-install)') },
    yes: { alias: 'y', type: 'boolean', desc: msg('跳过确认', 'Skip confirmation') },
  },

  async run({ flags }) {
    const repo = flags.repo || process.env.MOMO_REPO || DEFAULT_REPO
    const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN
    const localVersion = (await readJson(fromRoot('package.json'), {}))?.version ?? null

    // 数据源：默认最新 Release；--commit 时改为某个分支 / 标签 / commit 的最新代码
    const commitRef = flags.commit ? String(flags.commit).trim() : null
    if (flags.commit !== undefined && !commitRef) {
      fail(msg('--commit 需要一个值：分支名 / 标签 / commit SHA，如 --commit main', '--commit needs a value: branch / tag / commit SHA, e.g. --commit main'))
    }
    if (commitRef && flags.version) {
      fail(
        msg(
          '--commit 与 --version 不能同时使用：--version 指定 Release 标签，--commit 从分支 / 标签 / commit 同步代码',
          '--commit and --version cannot be used together: --version picks a Release tag, --commit syncs from a branch / tag / commit',
        ),
      )
    }

    // 下载源：auto（默认，探测后挑最快的）/ direct / 自定义镜像前缀
    const mirror = flags.mirror || process.env.MOMO_MIRROR || 'auto'
    /** 状态行统一走这里：先擦掉进度行，避免两条输出叠在一起；连续重复的状态只打一次 */
    let lastStatus = null
    const status = (text) => {
      if (text === lastStatus) return
      lastStatus = text
      log.progressEnd()
      log.step(text)
    }
    const sourcePlan = createSourcePlan({ mirror, onStatus: status })

    const unknown = msg('未知', 'unknown')
    log.title(msg(commitRef ? '检查更新（从 commit 同步）' : '检查更新', commitRef ? 'Check for updates (sync from commit)' : 'Check for updates'))
    const sourceUrl = c.cyan(commitRef ? `https://github.com/${repo}/commits/${commitRef}` : `https://github.com/${repo}/releases`)
    log.info(msg(`数据源：${sourceUrl}`, `Source: ${sourceUrl}`))
    log.info(msg(`本地版本：${c.bold(localVersion ?? unknown)}`, `Local version: ${c.bold(localVersion ?? unknown)}`))
    const mirrorText = describeMirror(sourcePlan.mode)
    log.info(msg(`下载源：${mirrorText}`, `Download source: ${mirrorText}`))

    // 保留用户自己的内容（两种模式共用）
    const keep = [...DEFAULT_KEEP]
    if (flags['keep-config']) keep.push(...CONFIG_PATHS)
    if (flags.keep) {
      keep.push(
        ...String(flags.keep)
          .split(',')
          .map((item) => item.trim().replace(/^\.?[\\/]/, ''))
          .filter(Boolean),
      )
    }

    let release = null // release 模式：目标 Release
    let commit = null // commit 模式：远端提交
    let remote = null // commit 模式：远端文件树（含每个文件的 blob 哈希）
    let previous = null // 上一版模板的文件清单（判断删除的依据）
    let releases = []
    let pending = [] // release 模式：本次跨过的版本（用于打印更新说明）

    if (commitRef) {
      // ---- commit 模式：解析 ref，比对远端文件树与本地文件哈希 ----
      log.raw()
      log.step(msg(`解析 ${commitRef} …`, `Resolving ${commitRef} …`))
      commit = await resolveCommit({ repo, ref: commitRef, token, plan: sourcePlan, onStatus: status })
      const commitDate = fmtDate(commit.date)
      log.ok(
        msg(
          `远端提交 ${c.bold(commit.shortSha)}` + c.gray(`（${commit.ref}${commitDate ? `，${commitDate} 提交` : ''}）`),
          `Remote commit ${c.bold(commit.shortSha)}` + c.gray(` (${commit.ref}${commitDate ? `, committed ${commitDate}` : ''})`),
        ),
      )
      if (commit.subject) log.info(c.gray(commit.subject))

      previous = await previousTemplateFiles({ repo, version: localVersion, token, plan: sourcePlan, onStatus: status })
      const tree = await fetchTree({ repo, ref: commit.sha, token, plan: sourcePlan, onStatus: status })
      remote = tree.entries
      const compared = await compareTree(remote, {
        root: fromRoot('.'),
        preserve: keep,
        skip: ALWAYS_SKIP,
        previous: previous.files,
      })

      const plannedWrites = compared.added.length + compared.modified.length
      const plannedRemovals = flags.delete ? compared.removed.length : 0
      // 文件树被 GitHub 截断时比对结果不完整，不能再据此下「已是最新」的结论
      const complete = !tree.truncated
      if (!complete) {
        log.warn(
          msg(
            '远端文件树被 GitHub 截断，本次比对可能漏掉个别文件，改为下载源码包后再确认变更',
            'The remote file tree was truncated by GitHub; this comparison may miss some files, so changes will be confirmed after downloading the archive',
          ),
        )
      }

      if (flags.check) {
        showPreview(compared, { empty: msg(`本地代码与 ${commit.shortSha} 完全一致`, `Local code matches ${commit.shortSha}`) })
        log.raw()
        log.dim(msg('（--check：只比对远端文件树与本地文件的哈希，未下载任何文件）', '(--check: only compared remote file tree hashes with local files; nothing was downloaded)'))
        if (plannedWrites || plannedRemovals) {
          log.info(
            c.gray(
              msg(
                `执行 pnpm momo update --commit ${commit.ref} 直接同步，或加 --dry-run 预览`,
                `Run pnpm momo update --commit ${commit.ref} to sync, or add --dry-run to preview`,
              ),
            ),
          )
        }
        return
      }

      if (complete && !plannedWrites && !plannedRemovals) {
        // 记下提交与文件清单，供下次判断「哪些文件已被移除」；
        // --no-delete 保留下来的文件继续留在清单里，下次更新还会提醒你
        const files = flags.delete ? compared.files : [...new Set([...compared.files, ...compared.removed])].sort()
        await writeManifest({
          repo,
          kind: 'commit',
          ref: commit.ref,
          sha: commit.sha,
          version: localVersion,
          files,
        })
        log.raw()
        log.ok(
          msg(
            `本地代码已与 ${commit.ref} 的最新提交一致（${c.bold(commit.shortSha)}），无需更新`,
            `Local code already matches the latest commit of ${commit.ref} (${c.bold(commit.shortSha)}); no update needed`,
          ),
        )
        if (!flags.delete && compared.removed.length) {
          log.info(
            c.gray(
              msg(
                `  （--no-delete：保留了 ${compared.removed.length} 个该提交中已移除的文件）`,
                `  (--no-delete: kept ${fileCount(compared.removed.length)} removed in this commit)`,
              ),
            ),
          )
        }
        log.info(c.gray(msg('需要已发布的版本时，请执行不带 --commit 的 pnpm momo update', 'For a published version, run pnpm momo update without --commit')))
        return
      }

      if (flags['dry-run'] && complete) {
        showPreview(compared)
        printPreviousInfo(previous)
        log.raw()
        log.dim(msg('（--dry-run：只比对远端文件树，未下载或写入任何文件）', '(--dry-run: only compared the remote file tree; nothing was downloaded or written)'))
        return
      }

      // 文件树不完整时 --dry-run 也走下面的下载流程（那样预览才是完整的）
      if (complete && !plannedWrites) {
        log.raw()
        log.info(
          c.gray(
            msg(
              `本地代码与该提交一致，只有 ${plannedRemovals} 个文件已被该提交移除`,
              `Local code matches this commit; only ${fileCount(plannedRemovals)} removed by it`,
            ),
          ),
        )
      }
    } else {
      // ---- release 模式：默认对比最新 Release ----
      releases = await listReleases({ repo, token, plan: sourcePlan, onStatus: status })
      const latest = releases[0] ?? null
      if (flags.version) {
        release = await findRelease({ repo, version: flags.version, releases, token, plan: sourcePlan, onStatus: status })
      } else if (latest && compareVersions(latest.version, localVersion ?? '0') > 0) {
        release = latest
      }

      if (!release) {
        log.raw()
        if (!latest) {
          log.ok(msg('远端还没有发布任何 Release', 'No Release has been published remotely yet'))
          log.info(c.gray(msg('可以直接用 pnpm momo update --commit main 从代码仓库同步最新代码', 'Use pnpm momo update --commit main to sync the latest code from the repository')))
        } else if (!flags.version && compareVersions(localVersion ?? '0', latest.version) > 0) {
          log.ok(
            msg(
              `本地版本 ${c.bold(localVersion)} 高于最新 Release ${c.bold(latest.tag)}，没有需要更新的发布版本`,
              `Local version ${c.bold(localVersion)} is newer than the latest Release ${c.bold(latest.tag)}; no release to update to`,
            ),
          )
          log.info(c.gray(msg('想和代码仓库对齐时，可用 pnpm momo update --commit main 同步最新提交', 'To align with the repository, use pnpm momo update --commit main to sync the latest commit')))
        } else {
          const latestDate = fmtDate(latest.publishedAt)
          log.ok(
            msg(
              `已是最新版本（最新 release：${c.bold(latest.tag)}${latestDate ? c.gray(`，${latestDate}`) : ''}）`,
              `Up to date (latest release: ${c.bold(latest.tag)}${latestDate ? c.gray(`, ${latestDate}`) : ''})`,
            ),
          )
          log.info(c.gray(msg('想用上尚未发版的最新代码时，可用 pnpm momo update --commit main', 'To use unreleased code, run pnpm momo update --commit main')))
          log.info(c.gray(msg('也可以用 --version <标签> 指定版本，或 --dry-run 预览变更', 'You can also pick a version with --version <tag>, or preview changes with --dry-run')))
        }
        return
      }

      const knownTarget = releases.some((item) => item.tag === release.tag)
      const newer = releases
        .filter((item) => compareVersions(item.version, localVersion ?? '0') > 0)
        .sort((a, b) => compareVersions(a.version, b.version))
      // 只有目标本身就是 Release 时才能列出「跨过的版本」，否则只提示目标版本
      pending = knownTarget ? newer.filter((item) => compareVersions(item.version, release.version) <= 0) : []
      if (!pending.length) pending.push(release)

      const isDowngrade = compareVersions(release.version, localVersion ?? '0') <= 0 && Boolean(flags.version)
      log.raw()
      if (isDowngrade) {
        log.warn(
          msg(
            `指定版本 ${c.bold(release.tag)} 不高于本地版本 ${c.bold(localVersion ?? unknown)}，将按你的要求覆盖`,
            `Requested version ${c.bold(release.tag)} is not newer than local version ${c.bold(localVersion ?? unknown)}; it will be applied as requested`,
          ),
        )
      } else {
        const releaseDate = fmtDate(release.publishedAt)
        log.ok(
          msg(
            `${c.bold(localVersion ?? unknown)} → ${c.bold(release.version)}` +
              c.gray(`（${release.tag}${releaseDate ? `，${releaseDate} 发布` : ''}）`),
            `${c.bold(localVersion ?? unknown)} → ${c.bold(release.version)}` +
              c.gray(` (${release.tag}${releaseDate ? `, released ${releaseDate}` : ''})`),
          ),
        )
      }
      if (!knownTarget) {
        log.info(
          c.gray(
            msg(
              `Release 列表里没有 ${release.tag}，将直接下载该标签的源码（没有更新说明）`,
              `${release.tag} is not in the Release list; its source archive will be downloaded directly (no release notes)`,
            ),
          ),
        )
      } else if (pending.length > 1) {
        const tags = pending.map((item) => item.tag).join(' → ')
        log.info(
          msg(
            `跨越 ${pending.length} 个版本：${tags}`,
            `Across ${pending.length} ${pending.length === 1 ? 'version' : 'versions'}: ${tags}`,
          ),
        )
      }

      if (flags.check) {
        log.raw()
        log.dim(msg('（--check：只检查版本，未下载任何文件）', '(--check: only checked versions; nothing was downloaded)'))
        log.info(c.gray(msg('执行 pnpm momo update 直接更新，或用 pnpm momo update --dry-run 预览变更', 'Run pnpm momo update to update, or pnpm momo update --dry-run to preview changes')))
        log.info(c.gray(msg('想用上尚未发版的最新代码时，可用 pnpm momo update --commit main', 'To use unreleased code, run pnpm momo update --commit main')))
        return
      }

      // 上一版模板的文件清单：用于判断新版本删掉了哪些文件
      previous = await previousTemplateFiles({ repo, version: localVersion, releases, token, plan: sourcePlan, onStatus: status })
    }

    // 1) 下载并解压源码：release 按标签，commit 按解析出来的不可变 SHA
    const target = commit
      ? {
          kind: 'commit',
          ref: commit.sha,
          tag: null,
          version: null,
          label: msg(`${commit.shortSha}（${commit.ref}）`, `${commit.shortSha} (${commit.ref})`),
        }
      : { kind: 'release', ref: release.tag, tag: release.tag, version: release.version, label: release.tag }

    const dir = join(tmpdir(), `momo-update-${Date.now()}`)
    await ensureDir(dir)
    let source
    try {
      log.raw()
      source = await downloadRelease({
        target,
        repo,
        token,
        dir,
        plan: sourcePlan,
        onStatus: status,
        onProgress: progressReporter(),
        // commit 模式：解压结果必须与远端文件树逐个哈希一致，镜像给了旧内容就自动换源
        verify: commit ? (extracted) => verifyTree(extracted, remote) : undefined,
      })
      log.progressEnd()
    } catch (error) {
      log.progressEnd()
      await rm(dir, { recursive: true, force: true })
      throw error
    }

    if (release && source.version && compareVersions(source.version, release.version) !== 0) {
      await rm(dir, { recursive: true, force: true })
      fail(
        msg(
          `源码包里的版本（${source.version}）与标签（${release.tag}）不一致，可能下载到了错误的分支，请稍后重试`,
          `Archive version (${source.version}) does not match tag (${release.tag}); it may have downloaded the wrong branch. Try again later.`,
        ),
      )
    }
    if (source.source !== DIRECT_SOURCE.name) {
      const mirrorName = sourceLabel(source.source)
      log.info(
        c.gray(
          msg(
            `  下载源：${mirrorName}（自定义镜像可用 --mirror <前缀> 或环境变量 MOMO_MIRROR）`,
            `  Download source: ${mirrorName} (use --mirror <prefix> or MOMO_MIRROR for custom mirrors)`,
          ),
        ),
      )
    }
    if (commit && source.version) {
      const advanced = compareVersions(source.version, localVersion ?? '0') > 0
      log.info(
        c.gray(
          msg(
            `  ${commit.shortSha} 的 package.json 版本：${source.version}${advanced ? '（高于本地版本）' : ''}`,
            `  package.json version at ${commit.shortSha}: ${source.version}${advanced ? ' (newer than local)' : ''}`,
          ),
        ),
      )
    }

    // 2) 生成变更清单（保留用户内容）
    const plan = await planChanges(dir, {
      root: fromRoot('.'),
      preserve: keep,
      skip: ALWAYS_SKIP,
      previous: previous.files,
    })
    const writes = [...plan.added, ...plan.modified]
    // --no-delete 时只在预览里列出，不真正删除
    const removals = flags.delete ? plan.removed : []
    const keptRemovals = flags.delete ? [] : plan.removed

    showPreview(plan, {
      empty: commit
        ? msg('没有需要改动的文件（本地代码与该提交一致）', 'No files need changing (local code matches the commit)')
        : msg('没有需要改动的文件（本地内容与 release 一致）', 'No files need changing (local content matches the release)'),
    })

    log.raw()
    printPreviousInfo(previous)
    if (keptRemovals.length) {
      log.warn(
        msg(
          `已按 --no-delete 保留 ${keptRemovals.length} 个源码中已移除的文件（下次更新仍会再次提示，想永久保留请用 --keep <路径>）`,
          `Kept ${fileCount(keptRemovals.length)} removed from the source tree because of --no-delete (you will be warned again on the next update; use --keep <path> to keep them permanently)`,
        ),
      )
    }

    log.info(msg(`保留自己的文件：${c.gray(keep.join('、'))}`, `Your preserved files: ${c.gray(keep.join(', '))}`))
    if (plan.preserved.length) {
      log.info(
        c.gray(
          msg(
            `  （源码包里有 ${plan.preserved.length} 个同名文件被跳过，属于你自己的内容）`,
            `  (${fileCount(plan.preserved.length)} with the same paths were skipped from the archive; they are your own content)`,
          ),
        ),
      )
    }
    log.info(
      c.gray(
        msg(
          `不参与更新的目录：${[...REPO_SKIP, '.momo'].join('、')}`,
          `Directories excluded from updates: ${[...REPO_SKIP, '.momo'].join(', ')}`,
        ),
      ),
    )

    const configChanged = writes.filter((file) => CONFIG_PATHS.some((p) => file === p || file.startsWith(`${p}/`)))
    if (configChanged.length) {
      log.raw()
      log.warn(
        msg(
          `本次更新改动了 ${configChanged.length} 个配置文件，更新后请按更新说明检查是否需要手工合并：`,
          `This update changes ${fileCount(configChanged.length)} of configuration; check the release notes afterwards to see if any need manual merging:`,
        ),
      )
      for (const file of configChanged) log.info(`  ${c.yellow('•')} ${file}`)
    }

    if (flags['dry-run']) {
      await rm(dir, { recursive: true, force: true })
      log.raw()
      log.dim(msg('（--dry-run：未写入任何文件）', '(--dry-run: no files were written)'))
      return
    }

    // 写进清单的文件；--no-delete 保留下来的文件继续留在清单里，下次更新还会提醒
    const manifestFiles = keptRemovals.length
      ? [...new Set([...plan.files, ...keptRemovals])].sort()
      : plan.files
    const manifest = {
      repo,
      kind: commit ? 'commit' : 'release',
      tag: release?.tag ?? null,
      ref: commit?.ref ?? null,
      sha: commit?.sha ?? null,
      version: source.version ?? release?.version ?? null,
      files: manifestFiles,
    }

    if (!writes.length && !removals.length) {
      await writeManifest(manifest)
      await rm(dir, { recursive: true, force: true })
      log.raw()
      log.ok(
        keptRemovals.length
          ? msg(
              `代码已是最新（已保留 ${keptRemovals.length} 个已移除的文件）`,
              `Code is up to date (kept ${fileCount(keptRemovals.length)} that were removed upstream)`,
            )
          : msg('代码已是最新，无需写入', 'Code is up to date; nothing to write'),
      )
      return
    }

    // 3) 确认
    log.progressEnd()
    if (!flags.yes) {
      log.raw()
      const todoZh = [`写入 ${fileCount(writes.length)}`]
      const todoEn = [`write ${fileCount(writes.length)}`]
      if (removals.length) {
        todoZh.push(`删除 ${fileCount(removals.length)}`)
        todoEn.push(`delete ${fileCount(removals.length)}`)
      }
      const fromZh = commit ? `本地代码 / ${commit.shortSha}` : `${localVersion ?? unknown} → ${release.version}`
      const fromEn = commit ? `local code / ${commit.shortSha}` : `${localVersion ?? unknown} → ${release.version}`
      const ok = await confirm(msg(`确认${todoZh.join('、')}（${fromZh}）？`, `Confirm: ${todoEn.join(', ')} (${fromEn})?`), { default: true })
      if (!ok) {
        await rm(dir, { recursive: true, force: true })
        log.dim(msg('已取消', 'Cancelled'))
        return
      }
    }

    // 4) 备份：配置文件走 backup 命令，被覆盖 / 被删除的文件另存到同一个备份目录下
    let backupName = null
    if (flags.backup) {
      log.raw()
      backupName = await nextBackupName()
      const backupDir = join(fromRoot(BACKUP_DIR), backupName)

      log.step(msg('备份配置文件…', 'Backing up configuration files…'))
      await backupCommand.run({ flags: { all: false, config: true, list: false, name: backupName, out: undefined } })

      const risky = [...writes, ...removals]
      log.step(msg(`备份将被覆盖或删除的 ${risky.length} 个文件…`, `Backing up ${fileCount(risky.length)} to be overwritten or deleted…`))
      for (const file of risky) {
        if (!(await pathExists(fromRoot(file)))) continue // 新增文件无需备份
        await copyPath(fromRoot(file), join(backupDir, 'overwritten', ...file.split('/')))
      }
      await writeJson(join(backupDir, 'update.json'), {
        tool: 'momo',
        createdAt: new Date().toISOString(),
        repo,
        kind: manifest.kind,
        from: localVersion,
        to: commit ? commit.sha : release.version,
        tag: release?.tag ?? null,
        commit: commit ? { ref: commit.ref, sha: commit.sha } : null,
        preservedPaths: keep,
        previousFiles: previous.label,
        added: plan.added,
        modified: plan.modified,
        removed: plan.removed,
      })
      log.ok(msg(`已备份到 ${c.bold(relPath(backupDir))}`, `Backed up to ${c.bold(relPath(backupDir))}`))
    } else {
      log.raw()
      log.warn(
        msg(
          '已跳过备份（--no-backup），被覆盖或被删除的文件无法通过 pnpm momo restore 找回',
          'Backup skipped (--no-backup); overwritten or deleted files cannot be recovered with pnpm momo restore',
        ),
      )
    }

    // 5) 写入文件
    log.raw()
    log.step(msg(`写入 ${writes.length} 个文件…`, `Writing ${fileCount(writes.length)}…`))
    for (const file of writes) {
      await copyPath(join(dir, ...file.split('/')), fromRoot(file))
    }

    // 5.1) 删除源码中已移除的旧文件（只删上面认定的模板文件）
    if (removals.length) {
      log.step(msg(`删除 ${removals.length} 个源码中已移除的文件…`, `Removing ${fileCount(removals.length)} that were removed upstream…`))
      for (const file of removals) await removePath(fromRoot(file))
      await pruneEmptyDirs(removals, fromRoot('.'))
      for (const file of removals.slice(0, LIST_LIMIT)) log.info(`  ${c.red('•')} ${file}`)
      if (removals.length > LIST_LIMIT) {
        log.info(c.gray(msg(`  …还有 ${removals.length - LIST_LIMIT} 个`, `  …and ${removals.length - LIST_LIMIT} more`)))
      }
    }

    // 记下本次的文件清单，供下次更新判断删除
    await writeManifest(manifest)
    await rm(dir, { recursive: true, force: true })
    log.ok(
      commit
        ? msg(`代码已同步到 ${c.bold(commit.shortSha)}（${commit.ref}）`, `Code synced to ${c.bold(commit.shortSha)} (${commit.ref})`)
        : msg(`代码已更新到 ${c.bold(release.version)}`, `Code updated to ${c.bold(release.version)}`),
    )

    // 6) 同步依赖
    if (flags.install) {
      log.raw()
      log.step(msg('安装依赖…', 'Installing dependencies…'))
      runPnpm(['install'])
      log.ok(msg('依赖已同步', 'Dependencies installed'))
    } else {
      log.raw()
      log.warn(msg('已跳过 pnpm install（--no-install），依赖可能不一致', 'Skipped pnpm install (--no-install); dependencies may be out of sync'))
    }

    // 7) 更新说明：release 用 release 自带说明 / 本地更新指南，commit 则只在版本号前进时才有说明
    const notesFile = locale() === 'zh-cn' ? 'doc/release_zh-cn.md' : 'doc/release_en.md'
    const fallbackNotesFile = locale() === 'zh-cn' ? 'doc/release_en.md' : 'doc/release_zh-cn.md'
    const localNotes =
      (await readFile(fromRoot(notesFile), 'utf8').catch(() => null)) ??
      (await readFile(fromRoot(fallbackNotesFile), 'utf8').catch(() => null))
    const sections = []
    if (commit) {
      const version = source.version
      if (version && compareVersions(version, localVersion ?? '0') > 0) {
        const text = notesFrom(localNotes, version)
        if (text) sections.push({ version, text })
      }
    } else {
      for (const item of pending) {
        const text = item.body || notesFrom(localNotes, item.version)
        if (text) sections.push({ version: item.version, text })
      }
    }
    if (sections.length) {
      log.raw()
      log.title(msg('更新说明', 'Release notes'))
      for (const section of sections) {
        log.raw(c.bold(`### ${section.version}`))
        log.raw(section.text)
        log.raw()
      }
    }

    if (gitInfo()?.dirty) {
      log.info(c.gray(msg('工作区有未提交改动，可用 git diff 查看本次更新带来的变化', 'Uncommitted changes in the working tree; use git diff to review what this update changed')))
    }

    log.raw()
    if (commit) {
      log.ok(
        msg(
          `同步完成：已对齐 ${c.bold(commit.ref)} 的提交 ${c.bold(commit.shortSha)}`,
          `Sync complete: aligned to commit ${c.bold(commit.shortSha)} on ${c.bold(commit.ref)}`,
        ),
      )
      log.info(
        c.gray(
          msg(
            '本次同步的是代码仓库的提交，不是正式 Release，遇到问题可用 pnpm momo restore <备份名> 回滚配置',
            'This sync is from a repository commit, not a Release; if anything breaks, roll back config with pnpm momo restore <backup-name>',
          ),
        ),
      )
    } else {
      log.ok(msg(`更新完成：${localVersion ?? unknown} → ${release.version}`, `Update complete: ${localVersion ?? unknown} → ${release.version}`))
    }
    if (backupName) log.info(c.gray(msg(`回滚配置：pnpm momo restore ${backupName}`, `Roll back config: pnpm momo restore ${backupName}`)))
    if (backupName && removals.length) {
      log.info(
        c.gray(
          msg(
            `已删除的 ${removals.length} 个文件也备份在 .backup/${backupName}/overwritten/ 下，需要时可以手动复制回来`,
            `The ${fileCount(removals.length)} removed here are also backed up under .backup/${backupName}/overwritten/ and can be copied back manually if needed`,
          ),
        ),
      )
    }
    log.info(c.gray(msg('建议执行 pnpm build 验证构建，或 pnpm dev 本地预览', 'Run pnpm build to verify the build, or pnpm dev for local preview')))
  },
}
