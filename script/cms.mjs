// script/cms.mjs — `pnpm cms` 的启动器
//
// 1. 检测博客 dev（Astro，默认 http://localhost:4321）是否已经在跑，没跑就顺手拉起；
// 2. CMS（cms/ 的 Vite dev server）照常启动，不等博客就绪（首次启动 astro 要十几秒）；
// 3. 退出 CMS（Ctrl+C / 关终端 / 子进程结束）时，只关掉「自己拉起的」那个博客 dev，
//    本来就在另一个终端里跑的 pnpm dev 不动。
//
// 博客地址可用 CMS_BLOG_URL 覆盖；加 --no-blog（或 CMS_NO_BLOG=1）可完全跳过第 1 步；
// 博客 dev 的输出默认**不进终端**（写进 .momo/blog-dev.log），加 --blog-logs（或 CMS_BLOG_LOGS=1）
// 才会像以前一样直接打到终端。
// 只用 Node 内置模块，与 script/momo 共用 lib.js 的 log / ROOT / pnpmCommand。
import { spawn, spawnSync } from 'node:child_process'
import { createWriteStream, mkdirSync, readFileSync } from 'node:fs'
import { request } from 'node:http'
import { connect } from 'node:net'
import { dirname, join } from 'node:path'
import { ROOT, log, pnpmCommand } from './momo/lib.js'

const CMS_DIR = join(ROOT, 'cms')
const BLOG_URL = process.env.CMS_BLOG_URL || 'http://localhost:4321'
// 博客 dev 的输出落在这里（终端只留 CMS 自己的输出）；失败时会把这个文件的末尾贴出来
const BLOG_LOG = join(ROOT, '.momo', 'blog-dev.log')
const BLOG_LOG_LABEL = '.momo/blog-dev.log'
// 首次启动 astro dev 要重优化依赖 + 同步内容，实测约 15s，留足余量
const BLOG_READY_TIMEOUT = 60_000
const POLL_INTERVAL = 400

const argv = process.argv.slice(2)
const skipBlog = process.env.CMS_NO_BLOG === '1' || argv.includes('--no-blog')
const showBlogLogs = process.env.CMS_BLOG_LOGS === '1' || argv.includes('--blog-logs')
// 其余参数原样透传给 cms 的 dev，与以前的 `cd cms && pnpm dev <args>` 一致
const cmsArgs = argv.filter((arg) => arg !== '--no-blog' && arg !== '--blog-logs')

let blogChild = null
let blogOwned = false
let blogReady = false
let blogLogStream = null
let cmsChild = null
let closing = false

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// ---------------- 博客 dev 探测 ----------------
// Astro dev 只监听 localhost，实测只绑定 ::1：只探 127.0.0.1 会误判「没开」而重复拉起一个，
// 所以本机地址三种写法都试。HTTP 探测用于「是否已经在服务」，轮询用 TCP（不产生请求日志）。
function blogTargets() {
  let parsed
  try {
    parsed = new URL(BLOG_URL)
  } catch {
    return { port: 4321, hosts: ['localhost'], urls: ['http://localhost:4321/'] }
  }
  const local = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(parsed.hostname)
  const protocol = parsed.protocol === 'https:' ? 'https:' : 'http:'
  const port = Number(parsed.port || (protocol === 'https:' ? 443 : 80))
  if (!local) return { port, hosts: [parsed.hostname], urls: [parsed.href] }
  return {
    port,
    hosts: ['localhost', '127.0.0.1', '::1'],
    urls: [
      `${protocol}//localhost:${port}/`,
      `${protocol}//127.0.0.1:${port}/`,
      `${protocol}//[::1]:${port}/`,
    ],
  }
}

const TARGETS = blogTargets()

function httpAlive(url, timeout = 800) {
  return new Promise((resolve) => {
    let req
    try {
      req = request(url, { method: 'GET', timeout, headers: { connection: 'close' } }, (res) => {
        res.resume()
        resolve(true)
      })
    } catch {
      resolve(false)
      return
    }
    req.on('timeout', () => {
      req.destroy()
      resolve(false)
    })
    req.on('error', () => resolve(false))
    req.end()
  })
}

function portAlive(host, port, timeout = 600) {
  return new Promise((resolve) => {
    const socket = connect({ host, port })
    const done = (ok) => {
      socket.destroy()
      resolve(ok)
    }
    socket.setTimeout(timeout, () => done(false))
    socket.once('connect', () => done(true))
    socket.once('error', () => done(false))
  })
}

const blogServing = async () => (await Promise.all(TARGETS.urls.map((url) => httpAlive(url)))).some(Boolean)
const blogPortOpen = async () => (await Promise.all(TARGETS.hosts.map((host) => portAlive(host, TARGETS.port)))).some(Boolean)

// ---------------- 子进程 ----------------
// Windows 下 pnpm 是 .cmd，必须经 shell 执行；参数拼进命令字符串（与 lib.js 的 spawnTarget 同款）
const needsShell = (cmd) => process.platform === 'win32' && /\.(cmd|bat)$/i.test(cmd)
const quoteArg = (arg) => (/[\s"&|<>^]/.test(arg) ? `"${arg.replace(/"/g, '\\"')}"` : arg)

function spawnPnpm(args, options) {
  const { cmd, args: full } = pnpmCommand(args)
  if (!needsShell(cmd)) return spawn(cmd, full, options)
  return spawn([cmd, ...full.map(quoteArg)].join(' '), { ...options, shell: true })
}

// 结束整棵进程树：pnpm(.cmd) -> node -> astro 是好几层，只 kill 直系子进程会留下孤儿占着端口
function killTree(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
    return
  }
  const signal = (sig) => {
    try {
      process.kill(-child.pid, sig)
    } catch {
      try {
        child.kill(sig)
      } catch {
        /* 已经没了 */
      }
    }
  }
  signal('SIGTERM')
  setTimeout(() => signal('SIGKILL'), 3000).unref()
}

// 博客 dev 启动失败时把日志末尾贴出来（平时终端里看不到它的输出）
function printBlogLogTail(lines = 12) {
  let text = ''
  try {
    text = readFileSync(BLOG_LOG, 'utf8').trimEnd()
  } catch {
    return
  }
  const tail = text.split(/\r?\n/).filter(Boolean).slice(-lines)
  if (!tail.length) return
  log.dim(`  最近的博客 dev 日志（${BLOG_LOG_LABEL}）：`)
  for (const line of tail) log.dim(`  ${line}`)
}

function startBlog() {
  const options = {
    cwd: ROOT,
    // POSIX 下自成一个进程组，退出时才能连同 pnpm 拉起的 node 一起收掉
    detached: process.platform !== 'win32',
  }
  if (showBlogLogs) {
    blogChild = spawnPnpm(['run', 'dev'], { ...options, stdio: 'inherit' })
  } else {
    // 默认不把博客 dev 的输出打到终端（会和 CMS 的日志混在一起），全部写进日志文件；
    // 必须 pipe 出来消费掉，否则子进程的 stdout 缓冲区写满会卡住
    mkdirSync(dirname(BLOG_LOG), { recursive: true })
    blogLogStream = createWriteStream(BLOG_LOG, { flags: 'w' })
    blogChild = spawnPnpm(['run', 'dev'], { ...options, stdio: ['ignore', 'pipe', 'pipe'] })
    blogChild.stdout?.pipe(blogLogStream)
    blogChild.stderr?.pipe(blogLogStream)
  }
  blogOwned = true
  blogChild.on('error', (error) => {
    blogOwned = false
    log.warn(`启动博客 dev 失败：${error.message}`)
  })
  // 用 close 而不是 exit：等 stdout / stderr 收完再读日志，末尾几行才不会缺
  blogChild.on('close', (code, signal) => {
    blogLogStream?.end()
    blogLogStream = null
    if (closing) return
    blogOwned = false
    log.warn(`博客 dev 已退出（${signal ?? `退出码 ${code}`}），CMS 继续运行`)
    if (!showBlogLogs && !blogReady) printBlogLogTail()
  })
}

function startCms() {
  cmsChild = spawnPnpm(['dev', ...cmsArgs], { cwd: CMS_DIR, stdio: 'inherit' })
  cmsChild.on('error', (error) => {
    log.fail(`启动 CMS 失败：${error.message}`)
    void shutdown(1)
  })
  cmsChild.on('exit', (code, signal) => {
    void shutdown(code ?? (signal ? 1 : 0))
  })
}

function stopBlog() {
  if (!blogOwned) return
  blogOwned = false
  killTree(blogChild)
}

// ---------------- 生命周期 ----------------
async function shutdown(code) {
  if (closing) return
  closing = true
  if (blogOwned) log.step('正在关闭自己拉起的博客 dev…')
  stopBlog()
  if (cmsChild && cmsChild.exitCode === null && cmsChild.signalCode === null) {
    // Ctrl+C 时 CMS 通常也收到了同一个信号，先给它一点时间自己收尾，超时再强杀
    const deadline = Date.now() + 1500
    while (Date.now() < deadline && cmsChild.exitCode === null && cmsChild.signalCode === null) {
      await sleep(50)
    }
    if (cmsChild.exitCode === null && cmsChild.signalCode === null) killTree(cmsChild)
  }
  process.exit(code)
}

for (const [signal, code] of [
  ['SIGINT', 130],
  ['SIGTERM', 143],
  ['SIGHUP', 129],
]) {
  process.on(signal, () => void shutdown(code))
}
// 兜底：任何路径退出都别把博客 dev 留下
process.on('exit', () => stopBlog())

// 等博客 dev 就绪（只用于提示，不阻塞 CMS）；轮询 TCP，不刷 astro 的请求日志
async function watchBlog(owned) {
  const started = Date.now()
  while (!closing && Date.now() - started < BLOG_READY_TIMEOUT) {
    if (await blogPortOpen()) {
      blogReady = true
      // 端口通了不代表第一次请求快：Astro / Vite 首次请求要优化依赖（实测 4-10s），
      // 顺手打一个预热请求，免得用户第一次点「在博客中打开」被编辑器那 1.2s 的探测超时挡回去
      void httpAlive(TARGETS.urls[0], 20_000)
      log.ok(`博客 dev 已就绪：${BLOG_URL}（${((Date.now() - started) / 1000).toFixed(1)}s）`)
      return
    }
    if (owned && !blogOwned) return
    await sleep(POLL_INTERVAL)
  }
  if (closing) return
  log.warn(`等待博客 dev 就绪超时（${BLOG_READY_TIMEOUT / 1000}s），它可能仍在启动；CMS 继续运行`)
  if (!showBlogLogs) printBlogLogTail()
}

async function main() {
  let watch = false
  if (skipBlog) {
    log.dim('已跳过博客 dev（--no-blog）')
  } else {
    log.step(`检查博客 dev：${BLOG_URL}`)
    if (await blogServing()) {
      log.ok('已在运行，直接复用（退出 CMS 时保持运行）')
    } else if (await blogPortOpen()) {
      // 端口已占用但还没响应：多半是另一个终端里的 pnpm dev 还在启动，别重复拉起一个
      log.ok('端口已被占用（可能正在启动），直接复用（退出 CMS 时保持运行）')
    } else {
      log.step(`未运行，正在启动 \`pnpm dev\`…${showBlogLogs ? '' : `（输出写进 ${BLOG_LOG_LABEL}）`}`)
      startBlog()
      watch = true
    }
  }

  startCms()

  if (watch) await watchBlog(blogOwned)
}

main().catch((error) => {
  log.fail(error instanceof Error ? error.message : String(error))
  void shutdown(1)
})
