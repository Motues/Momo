/**
 * 浏览器全局运行时挂载点（跨 swup 换页保存的实例 / 状态）。
 * 站点内联脚本直接读写这些属性，统一在这里扩展 Window。
 */
interface Window {
    __momoTheme?: any
    __momoOs?: any
    __momoOsInner?: any
    __momoFabMenu?: any
    __momoMobileNav?: any
    __momoMobileCategory?: any
    __momoNavIndicator?: any
    __momoLanguageMenu?: any
    __momoHeaderScroll?: any
    __momoPhotoCover?: any
    __momoReveal?: boolean
    __momoMusicScan?: () => void
    __momoUmamiUrl?: string
    __dsTocObserver?: IntersectionObserver
    umami?: { track?: () => void }
}
