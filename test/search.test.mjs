import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    analyzeQuery,
    cjkBigrams,
    isCjkChar,
    latinTokens,
    normalizeText,
} from '../src/utils/search/normalize.ts';
import {
    indexCategories,
    prepareIndex,
    recentPages,
    recommendPages,
    search,
} from '../src/utils/search/rank.ts';
import { buildSearchPayloads, parseSearchPage } from '../script/build/search-index-core.mjs';

test('normalizeText 做 NFKC、小写、去不可见字符、标点转空格并压缩', () => {
    assert.equal(normalizeText('  Ｈｅｌｌｏ，世界！ ＡＢＣ123 '), 'hello 世界 abc123');
    assert.equal(normalizeText('\u200bHello\u00ad\nWorld'), 'hello world');
    assert.equal(normalizeText('A—B/C'), 'a b c');
    assert.equal(normalizeText(''), '');
    assert.equal(normalizeText('   \u0000\u200b  '), '');
    assert.equal(isCjkChar('中'), true);
    assert.equal(isCjkChar('あ'), true);
    assert.equal(isCjkChar('한'), true);
    assert.equal(isCjkChar('a'), false);
    assert.equal(isCjkChar('1'), false);
});

test('cjkBigrams / latinTokens / analyzeQuery 切词与去重', () => {
    assert.deepEqual(cjkBigrams('你好世界'), ['你好', '好世', '世界']);
    assert.deepEqual(cjkBigrams('中文'), ['中文']);
    assert.deepEqual(cjkBigrams('中'), ['中']);
    assert.deepEqual(cjkBigrams('hello世界abc中文'), ['世界', '中文']);
    assert.deepEqual(cjkBigrams('hello world'), []);

    assert.deepEqual(latinTokens('hello 世界 abc123 def'), ['hello', 'abc123', 'def']);
    assert.deepEqual(latinTokens('世界'), []);

    assert.deepEqual(analyzeQuery('Hello 世界'), {
        cjk: ['世界'],
        latin: ['hello'],
        terms: ['世界', 'hello'],
        phrase: 'hello世界',
    });
    assert.deepEqual(analyzeQuery('你好世界'), {
        cjk: ['你好', '好世', '世界'],
        latin: [],
        terms: ['你好', '好世', '世界'],
        phrase: '你好世界',
    });
    assert.equal(analyzeQuery(''), null);
    assert.equal(analyzeQuery('   '), null);
    assert.equal(analyzeQuery('!!!'), null);
    assert.deepEqual(analyzeQuery('Hello hello HELLO').latin, ['hello']);

    const manyCjk = Array.from({ length: 40 }, (_, i) => String.fromCharCode(0x4e00 + i)).join(' ');
    const manyLatin = Array.from({ length: 20 }, (_, i) => `word${i}`).join(' ');
    const capped = analyzeQuery(`${manyCjk} ${manyLatin}`);
    assert.equal(capped.cjk.length, 32);
    assert.equal(capped.latin.length, 12);
});

function makeIndexFile() {
    return {
        v: 2,
        lang: 'zh-cn',
        pages: [
            {
                u: '/blog/astro/',
                t: 'Astro 入门指南',
                d: '学习 Astro 框架的基础知识',
                c: '技术',
                p: '2024-05-01',
                pt: 'ru men zhi nan',
                pi: 'r m z n',
            },
            {
                u: '/blog/guide/',
                t: 'Search Guide',
                d: 'How to search the site',
                c: '生活',
                p: '2024-06-01',
            },
            {
                u: '/about/',
                t: '关于我',
                d: '个人介绍',
            },
        ],
        blocks: [
            { p: 0, a: 's-1', h: '安装', x: '使用 npm 安装 Astro 并创建项目' },
            { p: 0, a: 's-2', h: '配置', x: '在配置文件中设置站点信息' },
            { p: 1, a: 's-1', h: 'Intro', x: 'Search supports prefix matching and categories' },
            { p: 2, a: 's-1', h: '', x: '我是一名开发者' },
            { p: 2, a: 's-empty', h: '', x: '' },
        ],
    };
}

test('prepareIndex 预计算归一化字段、拼音定位与跳过空块', () => {
    const index = prepareIndex(makeIndexFile());
    assert.equal(index.lang, 'zh-cn');
    assert.equal(index.pages.length, 3);
    assert.equal(index.pages[0].titleNorm, 'astro 入门指南');
    assert.equal(index.pages[0].category, '技术');
    assert.equal(index.pages[0].published, '2024-05-01');
    assert.deepEqual(index.pages[0].pyTitle, {
        full: 'rumenzhinan',
        initials: 'rmzn',
        starts: [0, 2, 5, 8],
        chars: [6, 7, 8, 9],
    });
    assert.equal(index.pages[1].pyTitle, null);
    assert.equal(index.pages[2].category, '');
    // 3 个页面级文档 + 4 个非空正文块（空正文且空路径的块被跳过）
    assert.equal(index.docs.length, 7);
});

test('search 命中标题 / 正文、支持分类筛选、前缀回退与拼音回退', () => {
    const index = prepareIndex(makeIndexFile());

    assert.deepEqual(search(index, ''), []);
    assert.deepEqual(search(index, '!!!'), []);
    assert.deepEqual(search(index, 'xyz'), []);

    const astro = search(index, 'astro');
    assert.ok(astro.length >= 1);
    assert.equal(astro[0].url, '/blog/astro/');
    assert.equal(astro[0].pageUrl, '/blog/astro/');
    assert.equal(astro[0].anchor, '');
    assert.equal(astro[0].title, 'Astro 入门指南');
    assert.ok(astro[0].score > 0);
    assert.ok(astro.some((hit) => hit.anchor === 's-1'));
    for (let i = 1; i < astro.length; i += 1) assert.ok(astro[i - 1].score >= astro[i].score);

    const wide = search(index, 'ＡＳＴＲＯ');
    assert.equal(wide[0].url, '/blog/astro/');

    const filtered = search(index, 'search', { categories: ['生活'] });
    assert.equal(filtered.length > 0, true);
    assert.ok(filtered.every((hit) => hit.pageUrl === '/blog/guide/'));
    assert.deepEqual(search(index, 'search', { categories: ['技术'] }), []);
    assert.equal(search(index, 'search', { categories: ['技术', '生活'] }).length > 0, true);

    // 严格匹配不到时按词首回退（sear -> Search）
    const prefix = search(index, 'sear');
    assert.ok(prefix.length > 0);
    assert.equal(prefix[0].pageUrl, '/blog/guide/');
    assert.ok(prefix[0].score > 0);
    assert.ok(search(index, 'sear', { prefix: true }).length > 0);

    const cjk = search(index, '入门');
    assert.equal(cjk[0].pageUrl, '/blog/astro/');
    const descHit = search(index, '基础');
    assert.equal(descHit[0].pageUrl, '/blog/astro/');
    assert.ok(descHit[0].parts.some((part) => part.hit));

    const block = search(index, '开发者');
    assert.equal(block[0].url, '/about/#s-1');
    assert.equal(block[0].anchor, 's-1');
    assert.equal(block[0].title, '关于我');

    // 纯拉丁查询在普通匹配无结果时回退到全拼 / 首字母
    const pinyin = search(index, 'rumen');
    assert.ok(pinyin.length > 0);
    assert.equal(pinyin[0].pageUrl, '/blog/astro/');
    assert.ok(pinyin[0].titleParts?.some((part) => part.hit));
    const initials = search(index, 'rmzn');
    assert.ok(initials.length > 0);
    assert.equal(initials[0].pageUrl, '/blog/astro/');
    assert.ok(initials[0].titleParts?.some((part) => part.hit));

    assert.deepEqual(indexCategories(index).sort(), ['技术', '生活'].sort());
    assert.deepEqual(
        recentPages(index, 2).map((page) => page.url),
        ['/blog/guide/', '/blog/astro/'],
    );
});

test('recommendPages 按相关度推荐，无重叠时回退最近发布', () => {
    const index = prepareIndex(makeIndexFile());
    const config = recommendPages(index, '配置', 2);
    assert.equal(config[0].url, '/blog/astro/');
    assert.equal(config.length, 2);
    assert.deepEqual(
        recentPages(index).map((page) => page.url),
        ['/blog/guide/', '/blog/astro/', '/about/'],
    );
    const fallback = recommendPages(index, 'zzzzzz', 2);
    assert.deepEqual(fallback.map((page) => page.url), ['/blog/guide/', '/blog/astro/']);
    assert.deepEqual(recommendPages(index, '', 1).map((page) => page.url), ['/blog/guide/']);
});

test('parseSearchPage 提取标题 / 描述 / 分类 / 锚点与块，跳过代码与忽略子树', () => {
    const html = `<!doctype html>
<html lang="zh-CN"><head>
<title>页面标题 - Momo</title>
<meta name="description" content="页面描述">
<meta property="article:section" content="技术">
<meta property="article:published_time" content="2024-05-01T00:00:00.000Z">
<link rel="canonical" href="https://example.com/zh-cn/blog/post/">
</head><body>
<h1>文章标题</h1>
<div data-search-content>
  <h2 id="install" data-search-anchor data-search-heading>安装</h2>
  <p id="s-1" data-search-anchor>正文内容 <code>code</code> 在这里</p>
  <pre class="expressive-code">ignored-code-block</pre>
  <p id="s-2" data-search-anchor>第二段 <span data-search-ignore>忽略文字</span></p>
  <h3 id="config" data-search-anchor data-search-heading>配置</h3>
  <ul><li id="s-3" data-search-anchor>列表项 <button>忽略按钮</button></li></ul>
</div>
</body></html>`;
    const page = parseSearchPage(html, '/fallback/');
    assert.equal(page.lang, 'zh-cn');
    assert.equal(page.url, '/zh-cn/blog/post/');
    assert.equal(page.title, '文章标题');
    assert.equal(page.description, '页面描述');
    assert.equal(page.category, '技术');
    assert.equal(page.published, '2024-05-01');
    assert.deepEqual(page.blocks, [
        { a: 'install', h: '', x: '安装' },
        { a: 's-1', h: '安装', x: '正文内容 code 在这里' },
        { a: 's-2', h: '安装', x: '第二段' },
        { a: 'config', h: '安装', x: '配置' },
        { a: 's-3', h: '安装 › 配置', x: '列表项' },
    ]);
    assert.equal(JSON.stringify(page.blocks).includes('ignored-code-block'), false);
    assert.equal(JSON.stringify(page.blocks).includes('忽略文字'), false);
    assert.equal(JSON.stringify(page.blocks).includes('忽略按钮'), false);
});

test('parseSearchPage 跳过 noindex / 缺正文页面，URL 规范化并回退标题', () => {
    const base = (head, body) => `<!doctype html><html lang="en"><head>${head}</head><body>${body}</body></html>`;
    const content = '<div data-search-content><h2 id="h" data-search-anchor>Hi</h2><p id="p" data-search-anchor>Body text</p></div>';

    assert.equal(parseSearchPage(base('<meta name="robots" content="noindex, nofollow">', `<h1>T</h1>${content}`)), null);
    assert.equal(parseSearchPage(base('', '<h1>No content root</h1>')), null);
    assert.equal(parseSearchPage(base('', '<h1>No blocks</h1><div data-search-content></div>')), null);
    assert.equal(parseSearchPage(base('', `${content}`)), null);

    const fallbackTitle = parseSearchPage(base('<title>Fallback Title - Momo</title>', content), '/custom/path');
    assert.equal(fallbackTitle.title, 'Fallback Title');
    assert.equal(fallbackTitle.url, '/custom/path/');

    const canonical = parseSearchPage(
        base('<title>T</title><link rel="canonical" href="/blog/post/index.html">', content),
        '/ignored/',
    );
    assert.equal(canonical.url, '/blog/post/');

    const ignoredSearchRoot = parseSearchPage(
        base('<title>T</title>', `<div data-search-ignore>${content}</div>`),
        '/ignored/',
    );
    assert.equal(ignoredSearchRoot, null);
});

test('buildSearchPayloads 按语言分组、页面排序、生成拼音字段与块索引', () => {
    const zhA = {
        lang: 'zh-cn',
        url: '/zh/blog/',
        title: '入门指南',
        description: '中文描述',
        category: '技术',
        published: '2024-05-01',
        blocks: [{ a: 's-1', h: '安装', x: '安装步骤' }],
    };
    const zhB = {
        lang: 'zh-cn',
        url: '/zh/about/',
        title: '关于我',
        description: '',
        category: '',
        published: '',
        blocks: [{ a: 's-1', h: '', x: '个人介绍' }],
    };
    const en = {
        lang: 'en',
        url: '/en/about/',
        title: 'About Me',
        description: 'English description',
        category: '',
        published: '',
        blocks: [{ a: 's-1', h: '', x: 'Hello world' }],
    };
    const { payloads, contentPages } = buildSearchPayloads([zhA, en, zhB]);
    assert.equal(contentPages, 3);
    assert.deepEqual([...payloads.keys()], ['en', 'zh-cn']);

    const enPayload = payloads.get('en');
    assert.equal(enPayload.payload.v, 2);
    assert.equal(enPayload.pageCount, 1);
    assert.equal(enPayload.blockCount, 1);
    assert.equal(enPayload.bytes, Buffer.byteLength(enPayload.json, 'utf8'));
    assert.equal('pt' in enPayload.payload.pages[0], false);
    assert.equal('px' in enPayload.payload.blocks[0], false);

    const zhPayload = payloads.get('zh-cn');
    assert.equal(zhPayload.pageCount, 2);
    assert.equal(zhPayload.blockCount, 2);
    assert.deepEqual(zhPayload.payload.pages.map((page) => page.u), ['/zh/about/', '/zh/blog/']);
    const guide = zhPayload.payload.pages[1];
    assert.equal(guide.c, '技术');
    assert.equal(guide.p, '2024-05-01');
    assert.equal(guide.pt, 'ru men zhi nan');
    assert.equal(guide.pi, 'r m z n');
    assert.equal(guide.pd, 'zhong wen miao shu');
    assert.equal(guide.di, 'z w m s');
    assert.equal(zhPayload.payload.blocks[0].p, 0);
    assert.equal(zhPayload.payload.blocks[0].x, '个人介绍');
    assert.equal(zhPayload.payload.blocks[1].p, 1);
    assert.equal(zhPayload.payload.blocks[1].h, '安装');
    assert.equal(zhPayload.payload.blocks[1].px, 'an zhuang bu zhou');
    assert.equal(zhPayload.payload.blocks[1].xi, 'a z b z');

    const empty = buildSearchPayloads([]);
    assert.equal(empty.contentPages, 0);
    assert.equal(empty.payloads.size, 0);
});
