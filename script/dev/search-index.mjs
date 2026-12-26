/**
 * 开发环境搜索索引：在 Astro dev server 上挂一个中间件，按需爬取 dev 页面 HTML，
 * 用与构建相同的 search-index-core 生成 v2 索引并缓存在内存里。
 * 监听 src/ 下的文件变化，下次请求时重新生成；不写 dist。
 */
import { fileURLToPath } from 'node:url';
import { sep } from 'node:path';
import { buildSearchPayloads, parseSearchPage } from '../build/search-index-core.mjs';

const CONCURRENCY = 4;

function decodeXml(value) {
    return value
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'");
}

async function mapLimit(items, limit, worker) {
    const results = new Array(items.length);
    let cursor = 0;
    const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (cursor < items.length) {
            const index = cursor++;
            results[index] = await worker(items[index], index);
        }
    });
    await Promise.all(runners);
    return results;
}

async function collectPagePaths(origin, base) {
    const prefix = base === '/' ? '' : base.replace(/\/+$/, '');
    const res = await fetch(new URL(`${prefix}/sitemap.xml`, origin), {
        headers: { Accept: 'application/xml, text/xml' },
    });
    if (!res.ok) throw new Error(`sitemap request failed: ${res.status}`);
    const xml = await res.text();
    const locs = [...xml.matchAll(/<loc>([\s\S]*?)<\/loc>/g)].map((match) => decodeXml(match[1].trim()));
    const paths = [];
    const seen = new Set();
    for (const loc of locs) {
        try {
            const pathname = new URL(loc).pathname;
            if (!pathname || seen.has(pathname)) continue;
            seen.add(pathname);
            paths.push(pathname);
        } catch {
            /* 忽略无法解析的地址 */
        }
    }
    return paths;
}

async function buildDevIndex(origin, base, logger) {
    const paths = await collectPagePaths(origin, base);
    if (paths.length === 0) throw new Error('sitemap contains no pages');

    const pages = await mapLimit(paths, CONCURRENCY, async (pathname) => {
        try {
            const res = await fetch(new URL(pathname, origin), {
                headers: { Accept: 'text/html, application/xhtml+xml' },
            });
            if (!res.ok) return null;
            const type = res.headers.get('content-type') || '';
            if (type && !type.includes('text/html')) return null;
            return parseSearchPage(await res.text(), pathname);
        } catch (error) {
            logger?.warn?.(`[search-index] skip ${pathname}: ${error?.message ?? error}`);
            return null;
        }
    });

    const filtered = pages.filter(Boolean);
    const { payloads } = buildSearchPayloads(filtered);
    const manifest = {
        v: 1,
        generated: new Date().toISOString(),
        locales: [...payloads.keys()],
    };
    return { payloads, manifest };
}

export function devSearchIndex() {
    let base = '/';
    let root = process.cwd();
    return {
        name: 'momo-dev-search-index',
        hooks: {
            'astro:config:done': ({ config }) => {
                base = config.base || '/';
                root = fileURLToPath(config.root);
            },
            'astro:server:setup': ({ server, logger }) => {
                let cachePromise = null;
                let cacheGeneration = 0;

                const invalidate = () => {
                    cacheGeneration++;
                    cachePromise = null;
                };

                const isSourceChange = (file) => {
                    const normalized = String(file || '').split(sep).join('/');
                    const rootPrefix = root.split(sep).join('/').replace(/\/+$/, '');
                    return normalized.startsWith(`${rootPrefix}/src/`);
                };

                server.watcher.on('all', (_event, file) => {
                    if (isSourceChange(file)) invalidate();
                });

                const indexOrigin = (req) => {
                    const resolved = server.resolvedUrls?.local?.[0] || `http://${req.headers.host || 'localhost:4321'}`;
                    return new URL(resolved).origin;
                };

                const getIndex = (origin) => {
                    if (cachePromise) return cachePromise;
                    const generation = cacheGeneration;
                    const promise = buildDevIndex(origin, base, logger).then(
                        (value) => {
                            if (generation !== cacheGeneration) cachePromise = null;
                            return value;
                        },
                        (error) => {
                            if (generation === cacheGeneration) cachePromise = null;
                            throw error;
                        },
                    );
                    cachePromise = promise;
                    return promise;
                };

                const prefix = `${base === '/' ? '' : base.replace(/\/+$/, '')}/search-index/`;

                server.middlewares.use((req, res, next) => {
                    const url = new URL(req.url || '/', 'http://localhost');
                    const pathname = url.pathname;
                    if (!pathname.startsWith(prefix)) return next();

                    const file = pathname.slice(prefix.length);
                    const sendJson = (status, body) => {
                        res.statusCode = status;
                        res.setHeader('Content-Type', 'application/json; charset=utf-8');
                        res.setHeader('Cache-Control', 'no-store');
                        res.end(body);
                    };

                    void (async () => {
                        try {
                            const index = await getIndex(indexOrigin(req));
                            if (file === 'manifest.json') {
                                sendJson(200, JSON.stringify(index.manifest));
                                return;
                            }
                            if (!file.endsWith('.json')) {
                                next();
                                return;
                            }
                            const lang = decodeURIComponent(file.slice(0, -'.json'.length));
                            const entry = index.payloads.get(lang);
                            if (!entry) {
                                sendJson(404, JSON.stringify({ error: `missing search index: ${lang}` }));
                                return;
                            }
                            sendJson(200, entry.json);
                        } catch (error) {
                            logger?.error?.(`[search-index] ${error?.stack || error}`);
                            if (!res.headersSent) {
                                sendJson(500, JSON.stringify({ error: 'search index build failed' }));
                            } else {
                                res.end();
                            }
                        }
                    })();
                });
            },
        },
    };
}
