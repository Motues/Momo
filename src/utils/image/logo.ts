/**
 * Logo 图片缺失的提示：顶栏与移动端抽屉会各渲染一次 Logo，
 * 每条路径只在进程内报一次，路径写错时不至于把构建日志刷满。
 */
const reported = new Set<string>();

export function reportMissingLogo(path: string, where: string) {
    if (reported.has(path)) return;
    reported.add(path);
    console.error(`[Logo] 图片不存在：${path}（相对 ${where} 目录）`);
}
