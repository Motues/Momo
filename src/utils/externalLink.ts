/**
 * 外链判定：点击链接时要不要弹「即将离开本站」的提示。
 *
 * 只认 http / https，并且**同一根域名下的子域名不算外链**——站点常把 www / api 放在别的
 * 二级域名上（本站 momo.motues.top，个人主页 www.motues.top），跳过去仍是自己的站点。
 * 这里不引公共后缀列表，按「2 段 / 3 段」近似取可注册域名（co.uk、com.cn 这类取三段）。
 */

/** 常见的二级后缀标签：com.cn / co.uk / ne.jp … 命中时把可注册域名取到三段 */
const SECOND_LEVEL_LABELS = new Set([
  'ac',
  'co',
  'com',
  'edu',
  'go',
  'gob',
  'gov',
  'gouv',
  'ltd',
  'mil',
  'ne',
  'net',
  'npo',
  'or',
  'org',
  'plc',
  'sch',
]);

/** 可注册域名（近似 eTLD+1）：momo.motues.top → motues.top */
export function registrableDomain(hostname: string): string {
  const host = hostname.trim().toLowerCase().replace(/\.$/, '');
  if (!host) return '';
  // localhost / IPv4 / IPv6 没有「子域名」概念，原样比较
  if (host === 'localhost' || /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')) return host;

  const parts = host.split('.');
  if (parts.length <= 2) return host;

  const tld = parts[parts.length - 1];
  const second = parts[parts.length - 2];
  if (tld.length === 2 && SECOND_LEVEL_LABELS.has(second)) {
    return parts.slice(-3).join('.');
  }
  return parts.slice(-2).join('.');
}

/** 两个主机名是否属于同一站点（同根域名，含其子域名） */
export function isSameSite(hostname: string, baseHostname: string): boolean {
  const domain = registrableDomain(hostname);
  return !!domain && domain === registrableDomain(baseHostname);
}

/** 这个地址是否属于应该弹提示的站外链接 */
export function isExternalUrl(url: URL, baseHostname: string): boolean {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  return !isSameSite(url.hostname, baseHostname);
}
