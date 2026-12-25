#!/usr/bin/env node
// script/build.mjs — `pnpm build` 的收尾入口
//
// package.json 里只留 `astro build && node script/build.mjs`，构建后的每一步都收在这里：
// 1. 加密私密文章（必须在搜索索引之前：索引扫描的就是加密后的页面）
// 2. 生成站内搜索索引
// 3. 清理没有任何产物引用的图片
// 4. 清理产物里的注释（HTML / CSS / 内联 JS；保留运行时标记与许可注释）
// 5. 校验产物里没有明文私密内容（最后一道闸：任何一处泄漏都让构建失败）
//
// 顺序不能改；任一步失败都以非 0 退出，避免把半成品 / 明文产物留在 dist。
//
// 各步骤脚本都在 script/build/ 下；终端输出：步骤行由这里统一打印（[序号/总数] + 脚本名），
// 子脚本只打自己的明细，通过 MOMO_BUILD_STEP=1 传下去；单独运行子脚本时它仍会自己打标题。
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { c, formatDuration, log } from './momo/lib.js'
import { msg } from './momo/i18n.js'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

const STEPS = [
    [msg('加密私密文章', 'Encrypt private posts'), 'script/build/encrypt-private-posts.mjs'],
    [msg('生成搜索索引', 'Build search index'), 'script/build/build-search-index.mjs'],
    [msg('清理未引用图片', 'Prune unused images'), 'script/build/prune-unused-images.mjs'],
    [msg('清理产物注释', 'Strip output comments'), 'script/build/strip-comments.mjs'],
    [msg('校验私密产物', 'Verify private output'), 'script/build/verify-private-dist.mjs'],
]

// 参数透传给每个脚本（如 --dist <dir>），与单独运行它们时一致
const extraArgs = process.argv.slice(2)

function run(script) {
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [script, ...extraArgs], {
            cwd: ROOT,
            stdio: 'inherit',
            // 子脚本据此省掉自己的标题，避免和这里的步骤行重复
            env: { ...process.env, MOMO_BUILD_STEP: '1' },
        })
        child.on('error', reject)
        child.on('exit', (code, signal) => {
            if (signal) reject(new Error(msg('被信号 {signal} 终止', 'terminated by signal {signal}', { signal })))
            else if (code === 0) resolve()
            else reject(new Error(msg('退出码 {code}', 'exit code {code}', { code })))
        })
    })
}

const startedAt = Date.now()
log.raw()
log.title(msg('构建收尾', 'Finalizing build'))

for (const [index, [label, script]] of STEPS.entries()) {
    log.step(label, { index: index + 1, total: STEPS.length })
    log.hint(script, { indent: 4 })

    const stepStartedAt = Date.now()
    try {
        await run(script)
    } catch (error) {
        log.fail(msg('构建中止：{label}（{error}）', 'Build aborted: {label} ({error})', { label, error: error.message }))
        log.hint(msg('dist/ 里是半成品，修好后重新执行 pnpm build', 'dist/ is incomplete; fix the issue and run pnpm build again'))
        process.exit(1)
    }
    log.ok(`${c.gray(`[${index + 1}/${STEPS.length}]`)} ${label}`, { ms: Date.now() - stepStartedAt })
}

log.raw()
log.rule()
log.ok(msg('构建完成，{steps} 个步骤，用时 {duration}', 'Build complete: {steps} steps in {duration}', { steps: STEPS.length, duration: formatDuration(Date.now() - startedAt) }))
log.hint(msg('产物在 dist/；用 pnpm preview 可以本地预览（搜索索引只在构建后可用）', 'Output is in dist/; use pnpm preview for a local preview (search index works only after build)'))
