import type { LicenseConfig } from '@/types/config'

/**
 * 根据许可协议名称 / 地址识别卡片图标；识别不了时退回通用许可图标。
 * CC 系列统一使用 Creative Commons 图标，其他协议使用各自对应的图标。
 */
export function licenseIcon(license: Pick<LicenseConfig, 'name' | 'url'>): string {
    const text = `${license?.name || ''} ${license?.url || ''}`
    const rules: { pattern: RegExp; icon: string }[] = [
        { pattern: /creative\s*commons|creativecommons|\bcc\b|\bcc0\b/i, icon: 'fa6-brands:creative-commons' },
        { pattern: /\b(?:lgpl|agpl)\b|\bgnu (?:lesser|affero)\b/i, icon: 'simple-icons:gnu' },
        { pattern: /\bgpl\b|\bgnu general public license/i, icon: 'simple-icons:gplv3' },
        { pattern: /\bapache\b/i, icon: 'simple-icons:apache' },
        { pattern: /\bbsd\b/i, icon: 'simple-icons:bsd' },
        { pattern: /\bmpl\b|mozilla public license/i, icon: 'simple-icons:mozilla' },
        { pattern: /unlicense/i, icon: 'simple-icons:unlicense' },
        { pattern: /\bmit\b|\bwtfpl\b/i, icon: 'fa6-solid:scale-balanced' },
        { pattern: /all rights reserved|保留所有权利/i, icon: 'fa6-solid:copyright' },
    ]
    return rules.find((rule) => rule.pattern.test(text))?.icon ?? 'fa6-solid:scale-balanced'
}
