import { defineConfig } from 'vite'
import devServer from '@hono/vite-dev-server'
import { fileURLToPath } from 'node:url'

// 服务端目录整体外部化：由 Node 原生加载（import.meta / 顶层 await 正常工作），
// 博客插件链也顺带跳过 Vite SSR 转换，避免 transform 相关兼容问题
const serverDir = fileURLToPath(new URL('./server', import.meta.url))

export default defineConfig({
  // 不要在启动时清屏：`pnpm cms`（根目录 script/cms.mjs）会先打印几行「检查 / 启动博客 dev」的状态，
  // Vite 默认在服务就绪时 clearScreen，会把它们连同更早的输出一起擦掉。
  // ⚠️ Vite 8 里这是顶层选项，不是 `server.clearScreen`（写进 server 会被静默忽略，照样清屏）；
  // Astro 自己也是顶层 `clearScreen: false`。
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
    devServer({
      entry: 'server/index.mjs',
    }),
  ],
})
