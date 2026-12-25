// script/cms.mjs — `pnpm cms` 的启动器
//
// 1. 检测博客 dev（Astro，默认 http://localhost:4321）是否已经在跑，没跑就顺手拉起；
// 2. CMS（cms/ 的 Vite dev server）照常启动，不等博客就绪（首次启动 astro 要十几秒）；
// 3. 退出 CMS（Ctrl+C / 关终端 / 子进程结束）时，只关掉「自己拉起的」那个博客 dev，
//    本来就在另一个终端里跑的 pnpm dev 不动。
//
// 终端只留有用的那几行：两个 dev server 的**正常日志都不进终端**（各写一份 .momo/*.log），
// 报错日志照常打出来（带 [CMS] / [博客] 前缀）——Vite 与 Astro 的 logger 都把正常日志交
// stdout、把 warn / error 交 stderr（console.log vs console.warn / console.error），
// 所以按流分流就够了。启动完成各打一行「已就绪」（Vite 的横幅，含地址，也一并收进日志了）。
//
// 博客地址可用 CMS_BLOG_URL 覆盖；加 --no-blog（或 CMS_NO_BLOG=1）可完全跳过第 1 步；
// 想在终端看博客 dev 的完整输出，加 --blog-logs（或 CMS_BLOG_LOGS=1）。
// 只用 Node 内置模块，与 script/momo 共用 lib.js 的 log / ROOT / pnpmCommand。
import { spawn, spawnSync } from 'node:child_process'
import { closeSync, mkdirSync, openSync, readFileSync, writeSync } from 'node:fs'
import { request } from 'node:http'
import { connect } from 'node:net'
import { dirname, join } from 'node:path'
import { ROOT, c, log, pnpmCommand } from './momo/lib.js'
import { msg } from './momo/i18n.js'

const CMS_DIR = join(ROOT, 'cms')
const BLOG_URL = process.env.CMS_BLOG_URL || 'http://localhost:4321'
// 两个 dev server 的完整输出各写一份；终端只看报错，启动失败 / 超时会把文件末尾贴出来
const BLOG_LOG = join(ROOT, '.momo', 'blog-dev.log')
const BLOG_LOG_LABEL = '.momo/blog-dev.log'
const CMS_LOG = join(ROOT, '.momo', 'cms-dev.log')
const CMS_LOG_LABEL = '.momo/cms-dev.log'
// 首次启动 astro dev 要重优化依赖 + 同步内容，实测约 15s，留足余量
const BLOG_READY_TIMEOUT = 60_000
// Vite 本身 1s 内就绪，这里的余量留给「同时还在编译」的机器
const CMS_READY_TIMEOUT = 30_000
const POLL_INTERVAL = 400

const argv = process.argv.slice(2)
const skipBlog = process.env.CMS_NO_BLOG === '1' || argv.includes('--no-blog')
const showBlogLogs = process.env.CMS_BLOG_LOGS === '1' || argv.includes('--blog-logs')
// 其余参数原样透传给 cms 的 dev，与以前的 `cd cms && pnpm dev <args>` 一致
const cmsArgs = argv.filter((arg) => arg !== '--no-blog' && arg !== '--blog-logs')
// CMS 的地址（Vite 默认 5188）：只用于打「已就绪」那一行，--port 会透传给 Vite，这里跟着改
const CMS_PORT = cmsPort()

let blogChild = null
let blogOwned = false
let blogReady = false
let cmsChild = null
let cmsReady = false
let closing = false

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function cmsPort() {
  for (let i = 0; i < cmsArgs.length; i++) {
    const arg = cmsArgs[i]
    const value = arg === '--port' ? cmsArgs[i + 1] : arg.startsWith('--port=') ? arg.slice(7) : null
    if (value === null) continue
    const port = Number(value)
    if (Number.isInteger(port) && port > 0) return port
  }
  return 5188
}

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

// ---------------- 子进程输出：正常日志进文件，报错进终端 ----------------
// 两个 dev server 都遵守「info -> stdout、warn / error -> stderr」：Vite 的 logger 就是
// console.log / console.warn / console.error，Astro 的 logger 也是 info 走 console.info、
// 其余走 console.error。所以 stdout 整段收进日志文件，stderr 额外按行打到终端。
// onStdoutLine 只给 CMS 用：从 Vite 的「ready in xxx ms」横幅判断它自己起来了
//（用端口判断不行——端口被另一个实例占着时，会误报「已就绪」）。
function pipeChildLogs(child, { tag, file: logPath, onStdoutLine }) {
  // 日志文件打不开（被另一个实例占着 / 磁盘满）就照常跑，只是不留日志
  let fd = -1
  try {
    mkdirSync(dirname(logPath), { recursive: true })
    fd = openSync(logPath, 'w')
  } catch {
    fd = -1
  }
  child.on('close', () => {
    if (fd < 0) return
    try {
      closeSync(fd)
    } catch {
      /* 已经关了 */
    }
  })

  const write = (chunk) => {
    if (fd < 0) return
    try {
      // 同步写：进程被 kill / 立刻 exit 时日志也不会丢，失败时贴出来的末尾几行才是完整的
      writeSync(fd, chunk)
    } catch {
      /* 磁盘满之类，日志不值得让启动器崩掉 */
    }
  }
  let errorLines = 0
  const forward = (line) => {
    if (!line.trim()) return
    // pnpm 把「$ vite」这类脚本横幅写在 stderr 上（不是报错），顺手滤掉
    if (/^\$ \S/.test(line)) return
    errorLines++
    process.stderr.write(`${c.gray(`[${tag}]`)} ${line}\n`)
  }

  for (const [source, isError] of [
    [child.stdout, false],
    [child.stderr, true],
  ]) {
    if (!source) continue
    source.setEncoding('utf8')
    let pending = ''
    const emit = (line) => (isError ? forward(line) : onStdoutLine?.(line))
    source.on('data', (chunk) => {
      write(chunk)
      if (!isError && !onStdoutLine) return
      pending += chunk
      const lines = pending.split(/\r?\n/)
      pending = lines.pop() ?? ''
      for (const line of lines) emit(line)
    })
    source.on('close', () => {
      if (pending) emit(pending)
      pending = ''
    })
  }

  // 已经打到终端的报错行数：退出时据此决定还要不要贴日志末尾（免得同一段堆栈出现两遍）
  return { errorLines: () => errorLines }
}

// dev server 起不来 / 没就绪时把日志末尾贴出来（平时终端里看不到）
function printLogTail(logPath, label, lines = 12) {
  let text = ''
  try {
    text = readFileSync(logPath, 'utf8').trimEnd()
  } catch {
    return
  }
  const tail = text.split(/\r?\n/).filter(Boolean).slice(-lines)
  if (!tail.length) return
  log.dim(msg('  最近的 {label} 末尾：', '  Tail of {label}:', { label }))
  for (const line of tail) log.dim(`  ${line}`)
}

function startBlog() {
  const options = {
    cwd: ROOT,
    // POSIX 下自成一个进程组，退出时才能连同 pnpm 拉起的 node 一起收掉
    detached: process.platform !== 'win32',
  }
  let logs = null
  if (showBlogLogs) {
    blogChild = spawnPnpm(['run', 'dev'], { ...options, stdio: 'inherit' })
  } else {
    // 默认不进终端：正常日志写进日志文件，报错由 pipeChildLogs 打到终端；
    // 必须 pipe 出来消费掉，否则子进程的 stdout 缓冲区写满会卡住
    blogChild = spawnPnpm(['run', 'dev'], { ...options, stdio: ['ignore', 'pipe', 'pipe'] })
    logs = pipeChildLogs(blogChild, { tag: msg('博客', 'blog'), file: BLOG_LOG })
  }
  blogOwned = true
  blogChild.on('error', (error) => {
    blogOwned = false
    log.warn(msg('启动博客 dev 失败：{error}', 'Failed to start blog dev: {error}', { error: error.message }))
  })
  // 用 close 而不是 exit：等 stdout / stderr 收完再读日志，末尾几行才不会缺
  blogChild.on('close', (code, signal) => {
    if (closing) return
    blogOwned = false
    const reason = signal ?? msg('退出码 {code}', 'exit code {code}', { code })
    log.warn(msg('博客 dev 已退出（{reason}），CMS 继续运行', 'Blog dev exited ({reason}); CMS keeps running', { reason }))
    // 报错已经打到终端就不再重复；静默退出（没报错）时贴末尾帮忙定位
    if (!showBlogLogs && !blogReady && !logs?.errorLines()) printLogTail(BLOG_LOG, BLOG_LOG_LABEL)
  })
}

function startCms() {
  log.step(msg('启动 CMS（正常日志写进 {log}，报错会直接显示）', 'Starting CMS (logs go to {log}; errors appear here)', { log: CMS_LOG_LABEL }))
  // stdin 继承：Vite dev 的快捷键（r 重启 / q 退出 / h 帮助）还能用
  cmsChild = spawnPnpm(['dev', ...cmsArgs], { cwd: CMS_DIR, stdio: ['inherit', 'pipe', 'pipe'] })
  const logs = pipeChildLogs(cmsChild, {
    tag: 'CMS',
    file: CMS_LOG,
    // 就绪只认 Vite 自己打出的横幅（`ready in xxx ms`）：直接探端口不行——端口被另一个实例
    // 占着时这里已经「通」了，会误报成已就绪
    onStdoutLine: (line) => {
      if (cmsReady || !/\bready in\b/.test(line)) return
      cmsReady = true
      // 横幅（含地址）已经收进日志了，终端这一行得自己打
      log.ok(msg('CMS 已就绪：http://localhost:{port}/', 'CMS ready: http://localhost:{port}/', { port: CMS_PORT }))
    },
  })
  // 迟迟没见到就绪横幅就提示一下（不阻塞：也可能只是启动得慢）
  setTimeout(() => {
    if (closing || cmsReady) return
    log.warn(msg('CMS 在 {timeout}s 内没有打出就绪日志，可能仍在启动', 'CMS not ready after {timeout}s; it may still be starting', { timeout: CMS_READY_TIMEOUT / 1000 }))
    printLogTail(CMS_LOG, CMS_LOG_LABEL)
  }, CMS_READY_TIMEOUT).unref()
  cmsChild.on('error', (error) => {
    log.fail(msg('启动 CMS 失败：{error}', 'Failed to start CMS: {error}', { error: error.message }))
    void shutdown(1)
  })
  // 用 close：等两路输出都收完再贴日志末尾
  cmsChild.on('close', (code, signal) => {
    if (!closing) {
      const clean = (code ?? 0) === 0 && !signal
      if (!clean) {
        const reason = signal ?? msg('退出码 {code}', 'exit code {code}', { code })
        log.warn(msg('CMS dev 已退出（{reason}）', 'CMS dev exited ({reason})', { reason }))
      }
      // 报错已经打到终端就不再重复；静默退出 / 没就绪时贴末尾帮忙定位
      if ((!clean || !cmsReady) && !logs.errorLines()) printLogTail(CMS_LOG, CMS_LOG_LABEL)
    }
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
  if (blogOwned) log.step(msg('正在关闭自己拉起的博客 dev…', 'Stopping the blog dev we started…'))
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
      log.ok(msg('博客 dev 已就绪：{url}（{seconds}s）', 'Blog dev ready: {url} ({seconds}s)', { url: BLOG_URL, seconds: ((Date.now() - started) / 1000).toFixed(1) }))
      return
    }
    if (owned && !blogOwned) return
    await sleep(POLL_INTERVAL)
  }
  if (closing) return
  log.warn(msg('等待博客 dev 就绪超时（{timeout}s），它可能仍在启动；CMS 继续运行', 'Timed out waiting for blog dev ({timeout}s); it may still be starting; CMS keeps running', { timeout: BLOG_READY_TIMEOUT / 1000 }))
  if (!showBlogLogs) printLogTail(BLOG_LOG, BLOG_LOG_LABEL)
}

async function main() {
  let watch = false
  if (skipBlog) {
    log.dim(msg('已跳过博客 dev（--no-blog）', 'Skipped blog dev (--no-blog)'))
  } else {
    log.step(msg('检查博客 dev：{url}', 'Checking blog dev: {url}', { url: BLOG_URL }))
    if (await blogServing()) {
      log.ok(msg('已在运行，直接复用（退出 CMS 时保持运行）', 'Already running; reusing it (kept running when CMS exits)'))
    } else if (await blogPortOpen()) {
      // 端口已占用但还没响应：多半是另一个终端里的 pnpm dev 还在启动，别重复拉起一个
      log.ok(msg('端口已被占用（可能正在启动），直接复用（退出 CMS 时保持运行）', 'Port in use (maybe still starting); reusing it (kept running when CMS exits)'))
    } else {
      const outputNote = showBlogLogs ? '' : msg('（输出写进 {log}）', ' (output goes to {log})', { log: BLOG_LOG_LABEL })
      log.step(msg('未运行，正在启动 `pnpm dev`…{note}', 'Not running; starting `pnpm dev`…{note}', { note: outputNote }))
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
