#!/usr/bin/env node
// build.mjs — `pnpm build` 的收尾入口
//
// package.json 里只留 `astro build && node build.mjs`，构建后的每一步都收在这里：
// 1. 加密私密文章（必须在搜索索引之前：索引扫描的就是加密后的页面）
// 2. 生成站内搜索索引
// 3. 清理没有任何产物引用的图片
//
// 顺序不能改；任一步失败都以非 0 退出，避免把半成品 / 明文产物留在 dist。
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('.', import.meta.url))

const STEPS = [
    ['加密私密文章', 'script/encrypt-private-posts.mjs'],
    ['生成搜索索引', 'script/build-search-index.mjs'],
    ['清理未引用图片', 'script/prune-unused-images.mjs'],
]

// 参数透传给每个脚本（如 --dist <dir>），与单独运行它们时一致
const extraArgs = process.argv.slice(2)

function run(script) {
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [script, ...extraArgs], {
            cwd: ROOT,
            stdio: 'inherit',
        })
        child.on('error', reject)
        child.on('exit', (code, signal) => {
            if (signal) reject(new Error(`${script} 被信号 ${signal} 终止`))
            else if (code === 0) resolve()
            else reject(new Error(`${script} 退出码 ${code}`))
        })
    })
}

for (const [label, script] of STEPS) {
    console.log(`[build] ${label}：${script}`)
    try {
        await run(script)
    } catch (error) {
        console.error(`[build] 失败：${error.message}`)
        process.exit(1)
    }
}

console.log('[build] 完成')
