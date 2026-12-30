import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  READING_PROGRESS_COMPLETE_RATIO,
  READING_PROGRESS_DISMISSED_KEY,
  READING_PROGRESS_MAX_ENTRIES,
  READING_PROGRESS_MIN_RATIO,
  READING_PROGRESS_SAVE_THROTTLE,
  READING_PROGRESS_STORAGE_KEY,
  READING_PROGRESS_VERSION,
  clearReadingProgress,
  computeReadingRatio,
  dismissReadingProgress,
  formatReadingPercent,
  getReadingProgress,
  normalizeProgressPath,
  parseReadingProgressStore,
  isReadingProgressDismissed,
  serializeReadingProgressStore,
  setReadingProgress,
} from '../src/utils/client/readingProgressMemory.ts';
import {
  capturePendingScroll,
  isHistoryNavigation,
  rememberScrollOnVisitStart,
} from '../src/utils/client/scrollRestore.ts';

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
}

test('常量与上限符合预期', () => {
  assert.equal(READING_PROGRESS_STORAGE_KEY, 'momo:reading-progress');
  assert.equal(READING_PROGRESS_VERSION, 1);
  assert.equal(READING_PROGRESS_MAX_ENTRIES, 100);
  assert.equal(READING_PROGRESS_COMPLETE_RATIO, 0.95);
  assert.equal(READING_PROGRESS_MIN_RATIO, 0.01);
  assert.equal(READING_PROGRESS_SAVE_THROTTLE, 300);
});

test('normalizeProgressPath 处理 base、尾斜杠、index.html、查询串与重复斜杠', () => {
  assert.equal(normalizeProgressPath('/blog/post'), '/blog/post/');
  assert.equal(normalizeProgressPath('/blog/post/'), '/blog/post/');
  assert.equal(normalizeProgressPath('/blog/post/index.html'), '/blog/post/');
  assert.equal(normalizeProgressPath('//blog///post/?x=1#top'), '/blog/post/');
  assert.equal(normalizeProgressPath('blog/post'), '/blog/post/');
  assert.equal(normalizeProgressPath(''), '/');
  assert.equal(normalizeProgressPath('/feed.xml'), '/feed.xml');
  assert.equal(normalizeProgressPath('/blog/post/', '/momo/'), '/blog/post/');
  assert.equal(normalizeProgressPath('/momo/blog/post', '/momo/'), '/blog/post/');
  assert.equal(normalizeProgressPath('/momo', '/momo/'), '/');
  assert.equal(normalizeProgressPath('/momo/', '/momo/'), '/');
  assert.equal(normalizeProgressPath('/momox/blog/post/', '/momo/'), '/momox/blog/post/');
  assert.equal(normalizeProgressPath('/blog/post/', '/momo'), '/blog/post/');
  assert.equal(normalizeProgressPath('https://example.com/momo/blog/post?x=1#h', '/momo/'), '/blog/post/');
});

test('computeReadingRatio 把滚动位置换算为 0–1 的比例', () => {
  assert.equal(computeReadingRatio(0, 2000, 1000), 0);
  assert.equal(computeReadingRatio(250, 2000, 1000), 0.25);
  assert.equal(computeReadingRatio(1000, 2000, 1000), 1);
  assert.equal(computeReadingRatio(1500, 2000, 1000), 1);
  assert.equal(computeReadingRatio(-50, 2000, 1000), 0);
  assert.equal(computeReadingRatio(100, 900, 1000), 0);
  assert.equal(computeReadingRatio(100, 1000, 1000), 0);
  assert.equal(computeReadingRatio(Number.NaN, 2000, 1000), 0);
});

test('formatReadingPercent 显示 1–99 的整数百分比', () => {
  assert.equal(formatReadingPercent(0.01), 1);
  assert.equal(formatReadingPercent(0.019), 1);
  assert.equal(formatReadingPercent(0.5), 50);
  assert.equal(formatReadingPercent(0.949), 94);
  assert.equal(formatReadingPercent(0.999), 99);
  assert.equal(formatReadingPercent(0), 0);
  assert.equal(formatReadingPercent(Number.NaN), 0);
});

test('parseReadingProgressStore 对损坏 / 非法结构回退为空存储', () => {
  for (const raw of [null, undefined, '', 'not json', 'null', '[]', '{}', '{"v":1}', '{"v":1,"entries":[]}']) {
    assert.deepEqual(parseReadingProgressStore(raw), { v: READING_PROGRESS_VERSION, entries: {} });
  }
  const wrongVersion = JSON.stringify({ v: 2, entries: { '/blog/a/': { ratio: 0.5, updatedAt: 1 } } });
  assert.deepEqual(parseReadingProgressStore(wrongVersion), { v: READING_PROGRESS_VERSION, entries: {} });
});

test('parseReadingProgressStore 丢弃非法条目、规范化并去重 key、限制条数', () => {
  const raw = JSON.stringify({
    v: READING_PROGRESS_VERSION,
    entries: {
      '/blog/a': { ratio: 0.2, updatedAt: 10 },
      '/blog/a/': { ratio: 0.4, updatedAt: 20 },
      '/blog/b/': { ratio: 0, updatedAt: 1 },
      '/blog/c/': { ratio: -0.1, updatedAt: 1 },
      '/blog/d/': { ratio: 0.009, updatedAt: 1 },
      '/blog/e/': { ratio: 0.95, updatedAt: 1 },
      '/blog/f/': { ratio: 1, updatedAt: 1 },
      '/blog/g/': { ratio: '0.5', updatedAt: 1 },
      '/blog/h/': null,
      '/blog/i/': { ratio: 0.5, updatedAt: 'bad' },
      '/blog/j/index.html': { ratio: 0.6, updatedAt: 30 },
    },
  });
  const store = parseReadingProgressStore(raw);
  assert.deepEqual(Object.keys(store.entries).sort(), ['/blog/a/', '/blog/i/', '/blog/j/']);
  assert.deepEqual(store.entries['/blog/a/'], { ratio: 0.4, updatedAt: 20 });
  assert.deepEqual(store.entries['/blog/i/'], { ratio: 0.5, updatedAt: 0 });
  assert.deepEqual(store.entries['/blog/j/'], { ratio: 0.6, updatedAt: 30 });

  const many = {
    v: READING_PROGRESS_VERSION,
    entries: Object.fromEntries(
      Array.from({ length: 120 }, (_, i) => [`/blog/p/${i}/`, { ratio: 0.5, updatedAt: i }]),
    ),
  };
  const capped = parseReadingProgressStore(JSON.stringify(many));
  assert.equal(Object.keys(capped.entries).length, READING_PROGRESS_MAX_ENTRIES);
  assert.ok(capped.entries['/blog/p/119/']);
  assert.ok(capped.entries['/blog/p/20/']);
  assert.equal(capped.entries['/blog/p/19/'], undefined);
});

test('serializeReadingProgressStore 输出当前版本并裁剪超限条目', () => {
  const store = {
    v: 99,
    entries: Object.fromEntries(
      Array.from({ length: 102 }, (_, i) => [`/blog/p/${i}/`, { ratio: 0.5, updatedAt: i }]),
    ),
  };
  const parsed = JSON.parse(serializeReadingProgressStore(store));
  assert.equal(parsed.v, READING_PROGRESS_VERSION);
  assert.equal(Object.keys(parsed.entries).length, READING_PROGRESS_MAX_ENTRIES);
  assert.ok(parsed.entries['/blog/p/101/']);
  assert.equal(parsed.entries['/blog/p/1/'], undefined);
});

test('set / get / clear 按规范路径存取，完成阈值清除记录', () => {
  const storage = memoryStorage();
  assert.equal(getReadingProgress('/blog/post/', { storage }), null);
  assert.equal(setReadingProgress('/blog/post/', 0.4, { storage, now: 1000 }), 'saved');
  assert.equal(getReadingProgress('/blog/post', { storage }), 0.4);
  assert.equal(getReadingProgress('https://example.com/blog/post/index.html?x=1', { storage }), 0.4);
  assert.deepEqual(JSON.parse(storage.getItem(READING_PROGRESS_STORAGE_KEY)), {
    v: READING_PROGRESS_VERSION,
    entries: { '/blog/post/': { ratio: 0.4, updatedAt: 1000 } },
  });

  assert.equal(setReadingProgress('/blog/post/', 0.6, { storage, now: 2000 }), 'saved');
  assert.equal(getReadingProgress('/blog/post/', { storage }), 0.6);
  assert.equal(Object.keys(parseReadingProgressStore(storage.getItem(READING_PROGRESS_STORAGE_KEY)).entries).length, 1);

  for (const ratio of [0, -1, 0.009, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(setReadingProgress('/blog/post/', ratio, { storage }), 'ignored');
  }
  assert.equal(getReadingProgress('/blog/post/', { storage }), 0.6);

  assert.equal(setReadingProgress('/blog/post/', 0.95, { storage }), 'cleared');
  assert.equal(getReadingProgress('/blog/post/', { storage }), null);
  assert.equal(setReadingProgress('/blog/other/', 0.3, { storage }), 'saved');
  assert.equal(clearReadingProgress('/blog/other/', { storage }), true);
  assert.equal(getReadingProgress('/blog/other/', { storage }), null);
  assert.equal(clearReadingProgress('/blog/other/', { storage }), false);
});

test('base 路径不同的同一篇文章共用一条记录', () => {
  const storage = memoryStorage();
  assert.equal(setReadingProgress('/momo/blog/post/', 0.25, { base: '/momo/', storage }), 'saved');
  assert.equal(getReadingProgress('/blog/post', { storage }), 0.25);
  assert.equal(getReadingProgress('/momo/blog/post/', { base: '/momo/', storage }), 0.25);
});

test('条目超过上限时按更新时间淘汰最旧记录', () => {
  const storage = memoryStorage();
  for (let i = 0; i < READING_PROGRESS_MAX_ENTRIES + 5; i++) {
    assert.equal(setReadingProgress(`/blog/p/${i}/`, 0.5, { storage, now: i }), 'saved');
  }
  let store = parseReadingProgressStore(storage.getItem(READING_PROGRESS_STORAGE_KEY));
  assert.equal(Object.keys(store.entries).length, READING_PROGRESS_MAX_ENTRIES);
  assert.ok(store.entries['/blog/p/104/']);
  assert.equal(store.entries['/blog/p/4/'], undefined);

  assert.equal(setReadingProgress('/blog/p/10/', 0.7, { storage, now: 999 }), 'saved');
  store = parseReadingProgressStore(storage.getItem(READING_PROGRESS_STORAGE_KEY));
  assert.equal(Object.keys(store.entries).length, READING_PROGRESS_MAX_ENTRIES);
  assert.deepEqual(store.entries['/blog/p/10/'], { ratio: 0.7, updatedAt: 999 });
});

test('损坏 JSON / 隐私模式 / 非浏览器环境都不抛错', () => {
  const broken = memoryStorage({ [READING_PROGRESS_STORAGE_KEY]: '{bad' });
  assert.equal(getReadingProgress('/blog/post/', { storage: broken }), null);
  assert.equal(setReadingProgress('/blog/post/', 0.3, { storage: broken }), 'saved');
  assert.equal(getReadingProgress('/blog/post/', { storage: broken }), 0.3);

  const failing = {
    getItem() { throw new Error('disabled'); },
    setItem() { throw new Error('disabled'); },
    removeItem() { throw new Error('disabled'); },
  };
  assert.equal(getReadingProgress('/blog/post/', { storage: failing }), null);
  assert.equal(setReadingProgress('/blog/post/', 0.5, { storage: failing }), 'ignored');
  assert.equal(clearReadingProgress('/blog/post/', { storage: failing }), false);

  assert.equal(getReadingProgress('/blog/post/', { storage: null }), null);
  assert.equal(setReadingProgress('/blog/post/', 0.5, { storage: null }), 'ignored');
  assert.equal(clearReadingProgress('/blog/post/', { storage: null }), false);

  // Node 单测环境没有 window：默认存储应回退为空，不抛错
  assert.equal(getReadingProgress('/blog/post/'), null);
  assert.equal(setReadingProgress('/blog/post/', 0.5), 'ignored');
});

test('不再显示会清除进度并持久化，之后不再记录同一篇文章', () => {
  const storage = memoryStorage();
  assert.equal(setReadingProgress('/blog/post/', 0.4, { storage }), 'saved');
  assert.equal(isReadingProgressDismissed('/blog/post', { storage }), false);
  assert.equal(dismissReadingProgress('/blog/post/', { storage }), true);
  assert.equal(isReadingProgressDismissed('/blog/post', { storage }), true);
  assert.equal(isReadingProgressDismissed('https://example.com/blog/post/index.html?x=1', { storage }), true);
  assert.equal(getReadingProgress('/blog/post/', { storage }), null);
  assert.equal(setReadingProgress('/blog/post/', 0.5, { storage }), 'ignored');

  // 只影响当前文章
  assert.equal(setReadingProgress('/blog/other/', 0.3, { storage }), 'saved');
  assert.equal(isReadingProgressDismissed('/blog/other/', { storage }), false);

  // 条目数量按最近点选保留，且损坏的列表回退为空
  for (let i = 0; i < 105; i++) dismissReadingProgress(`/blog/d/${i}/`, { storage });
  const list = JSON.parse(storage.getItem(READING_PROGRESS_DISMISSED_KEY));
  assert.equal(list.length, 100);
  assert.ok(list.includes('/blog/d/104/'));
  assert.ok(!list.includes('/blog/d/4/'));
  storage.setItem(READING_PROGRESS_DISMISSED_KEY, '{bad');
  assert.equal(isReadingProgressDismissed('/blog/post/', { storage }), false);
});

test('isHistoryNavigation 标记前进 / 后退访问，普通访问会复位', () => {
  const previousWindow = globalThis.window;
  globalThis.window = {
    scrollY: 0,
    history: { state: { scrollY: 0 }, replaceState() {} },
  };
  try {
    rememberScrollOnVisitStart({ visit: { history: { popstate: false } } });
    assert.equal(isHistoryNavigation(), false);
    capturePendingScroll({ scrollY: 120 });
    assert.equal(isHistoryNavigation(), true);
    capturePendingScroll(null);
    assert.equal(isHistoryNavigation(), true);
    rememberScrollOnVisitStart({ visit: { history: { popstate: true } } });
    assert.equal(isHistoryNavigation(), true);
    rememberScrollOnVisitStart({ visit: { history: { popstate: false } } });
    assert.equal(isHistoryNavigation(), false);
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});
