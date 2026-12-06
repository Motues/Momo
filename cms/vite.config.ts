import { defineConfig } from 'vite'
import devServer from '@hono/vite-dev-server'
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

// 服务端目录整体外部化：由 Node 原生加载（import.meta / 顶层 await 正常工作），
// 博客插件链也顺带跳过 Vite SSR 转换，避免 transform 相关兼容问题
const serverDir = fileURLToPath(new URL('./server', import.meta.url))

// 预览 iframe 要用的 mermaid ESM 产物（srcdoc origin 为 null，必须带 CORS 头）
const mermaidDist = fileURLToPath(new URL('../node_modules/mermaid/dist/', import.meta.url))
const mermaidMime: Record<string, string> = {
  '.mjs': 'text/javascript',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.map': 'application/json',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
}

export default defineConfig({
  // 不要在启动时清屏：`pnpm cms`（根目录 script/cms.mjs）会先打印几行「检查 / 启动博客 dev」的状态，
  clearScreen: false,
  server: {
    port: 5188,
    strictPort: true,
    // 每次 `pnpm cms` 启动后用系统默认浏览器打开 http://localhost:5188（只开一次，HMR / 重启不会重复弹）
    open: true,
    watch: {
      // 忽略编辑器原子写入产生的临时文件，避免 Windows 下 EBUSY 崩溃
      ignored: ['**/*.tmp', '**/*.tmpdir/**'],
    },
  },
  ssr: {
    external: [serverDir],
  },
  plugins: [
    // 预览 iframe 的 mermaid ESM：必须挂在 Vite middleware 上——@hono/vite-dev-server
    // 默认把 .mjs / .js 请求让给 Vite，Hono 路由收不到这些模块。
    {
      name: 'cms-mermaid-dist',
      configureServer(server) {
        server.middlewares.use('/mermaid-dist', async (req, res, next) => {
          if (req.method !== 'GET' && req.method !== 'HEAD') return next()

          let pathname = ''
          try {
            // 挂载在 /mermaid-dist 下时 req.url 已去掉前缀，这里两种都兼容
            pathname = decodeURIComponent((req.url || '').split('?')[0]).replace(/^\/mermaid-dist(?=\/|$)/, '')
          } catch {
            return next()
          }
          if (!pathname || pathname.includes('..') || pathname.includes('\0')) return next()

          const file = join(mermaidDist, pathname)
          const info = await stat(file).catch(() => null)
          if (!info?.isFile()) return next()

          const buf = await readFile(file).catch(() => null)
          if (!buf) return next()

          const dot = pathname.lastIndexOf('.')
          const ext = dot >= 0 ? pathname.slice(dot).toLowerCase() : ''
          res.setHeader('Content-Type', mermaidMime[ext] || 'application/octet-stream')
          res.setHeader('Cache-Control', 'public, max-age=86400')
          res.setHeader('Access-Control-Allow-Origin', '*')
          res.setHeader('Content-Length', String(buf.length))
          if (req.method === 'HEAD') return res.end()
          res.end(buf)
        })
      },
    },
    devServer({
      entry: 'server/index.mjs',
    }),
  ],
})
