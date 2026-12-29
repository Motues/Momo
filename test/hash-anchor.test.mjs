import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FALLBACK_SCROLL_MARGIN_DESKTOP,
  FALLBACK_SCROLL_MARGIN_MOBILE,
  HASH_TARGET_CLASS,
  HASH_TARGET_FLASH_MS,
  LARGE_TARGET_RATIO,
  MOBILE_BREAKPOINT,
  REVEAL_TARGET_SELECTOR,
  SETTLE_HARD_SNAP,
  SETTLE_MAX_CORRECTIONS,
  SETTLE_TOLERANCE,
  computeTargetScrollY,
  correctionBehavior,
  hasMovedFrom,
  isFollowInterruptKey,
  isPlainAnchorClick,
  needsScrollCorrection,
  parseHashId,
  resolveSamePageHash,
  resolveScrollMargin,
} from '../src/utils/client/hashAnchor.ts';

const location = { origin: 'https://example.com', pathname: '/blog/post/' };

test('parseHashId 解析普通 / 百分号编码 / 非法编码的 hash', () => {
  assert.equal(parseHashId(''), null);
  assert.equal(parseHashId('#'), null);
  assert.equal(parseHashId('#section-1'), 'section-1');
  assert.equal(parseHashId('#%E4%B8%AD%E6%96%87'), '中文');
  assert.equal(parseHashId('#a%20b'), 'a b');
  assert.equal(parseHashId('#100%'), '100%');
  assert.equal(parseHashId('#%E4'), '%E4');
});

test('resolveScrollMargin 非法值按视口宽度回退，合法值原样返回', () => {
  for (const invalid of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0, -5]) {
    assert.equal(resolveScrollMargin(invalid, 1200), FALLBACK_SCROLL_MARGIN_DESKTOP);
    assert.equal(resolveScrollMargin(invalid, MOBILE_BREAKPOINT), FALLBACK_SCROLL_MARGIN_MOBILE);
  }
  assert.equal(resolveScrollMargin(0, MOBILE_BREAKPOINT), 88);
  assert.equal(resolveScrollMargin(0, MOBILE_BREAKPOINT - 1), 88);
  assert.equal(resolveScrollMargin(0, MOBILE_BREAKPOINT + 1), 96);
  assert.equal(resolveScrollMargin(40, 1200), 40);
  assert.equal(resolveScrollMargin(0.5, 640), 0.5);
});

test('computeTargetScrollY 普通目标居中，大目标退化为顶栏下方', () => {
  const base = {
    documentTop: 1000,
    targetHeight: 100,
    viewportHeight: 800,
    maxScroll: 5000,
    scrollMarginTop: 0,
    viewportWidth: 1200,
  };
  // 普通目标：1000 + 100 / 2 - 800 / 2
  assert.equal(computeTargetScrollY(base), 650);
  // 恰好 75% 仍按普通目标处理（严格大于才算大目标）
  assert.equal(LARGE_TARGET_RATIO, 0.75);
  assert.equal(computeTargetScrollY({ ...base, targetHeight: 600 }), 900);
  // 大目标：documentTop - scroll-margin-top
  assert.equal(computeTargetScrollY({ ...base, targetHeight: 700 }), 904);
  assert.equal(computeTargetScrollY({ ...base, targetHeight: 700, scrollMarginTop: 40 }), 960);
  assert.equal(
    computeTargetScrollY({ ...base, targetHeight: 700, scrollMarginTop: 0, viewportWidth: 776 }),
    912,
  );
  assert.equal(
    computeTargetScrollY({ ...base, targetHeight: 700, scrollMarginTop: 0, viewportWidth: 777 }),
    904,
  );
});

test('computeTargetScrollY 结果夹在 [0, maxScroll] 之间', () => {
  const base = {
    documentTop: 100,
    targetHeight: 100,
    viewportHeight: 800,
    maxScroll: 5000,
    scrollMarginTop: 0,
    viewportWidth: 1200,
  };
  assert.equal(computeTargetScrollY(base), 0);
  assert.equal(computeTargetScrollY({ ...base, documentTop: 6000, targetHeight: 100, maxScroll: 5000 }), 5000);
  assert.equal(computeTargetScrollY({ ...base, documentTop: 6000, maxScroll: 0 }), 0);
  assert.equal(computeTargetScrollY({ ...base, documentTop: 50, targetHeight: 700, scrollMarginTop: 96 }), 0);
});

test('isPlainAnchorClick 只接受未按修饰键的左键点击', () => {
  const plain = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };
  assert.equal(isPlainAnchorClick(plain), true);
  assert.equal(isPlainAnchorClick({ ...plain, button: 1 }), false);
  assert.equal(isPlainAnchorClick({ ...plain, button: 2 }), false);
  assert.equal(isPlainAnchorClick({ ...plain, metaKey: true }), false);
  assert.equal(isPlainAnchorClick({ ...plain, ctrlKey: true }), false);
  assert.equal(isPlainAnchorClick({ ...plain, shiftKey: true }), false);
  assert.equal(isPlainAnchorClick({ ...plain, altKey: true }), false);
});

test('resolveSamePageHash 只接受同源同路径且带 hash 的链接', () => {
  const base = 'https://example.com/blog/post/';
  assert.equal(resolveSamePageHash('https://example.com/blog/post/#note', base, location), '#note');
  assert.equal(resolveSamePageHash('/blog/post/#note', base, location), '#note');
  assert.equal(resolveSamePageHash('https://example.com/blog/post/?x=1#note', base, location), '#note');
  assert.equal(resolveSamePageHash('https://other.com/blog/post/#note', base, location), null);
  assert.equal(resolveSamePageHash('https://example.com/blog/other/#note', base, location), null);
  assert.equal(resolveSamePageHash('https://example.com/blog/post/', base, location), null);
  assert.equal(resolveSamePageHash('https://example.com/blog/post/#', base, location), null);
  assert.equal(resolveSamePageHash('http://[', base, location), null);
});

test('isFollowInterruptKey 识别会打断锚点跟随的按键', () => {
  for (const key of ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']) {
    assert.equal(isFollowInterruptKey(key), true);
  }
  for (const key of ['Enter', 'Tab', 'a', 'Escape', 'Spacebar']) {
    assert.equal(isFollowInterruptKey(key), false);
  }
});

test('needsScrollCorrection 以 8px 为容差，correctionBehavior 以 96px 决定是否瞬移', () => {
  assert.equal(SETTLE_TOLERANCE, 8);
  assert.equal(SETTLE_HARD_SNAP, 96);
  assert.equal(SETTLE_MAX_CORRECTIONS, 3);
  assert.equal(needsScrollCorrection(0), false);
  assert.equal(needsScrollCorrection(8), false);
  assert.equal(needsScrollCorrection(-8), false);
  assert.equal(needsScrollCorrection(8.01), true);
  assert.equal(needsScrollCorrection(-9), true);

  assert.equal(correctionBehavior(8, 'smooth'), 'smooth');
  assert.equal(correctionBehavior(96, 'smooth'), 'smooth');
  assert.equal(correctionBehavior(96.01, 'smooth'), 'instant');
  assert.equal(correctionBehavior(-96.01, 'smooth'), 'instant');
  assert.equal(correctionBehavior(9, 'instant'), 'instant');
});

test('hasMovedFrom 以 2px 判断用户滚动 / 原生锚点滚动是否真的发生', () => {
  assert.equal(hasMovedFrom(100, 100), false);
  assert.equal(hasMovedFrom(100, 102), false);
  assert.equal(hasMovedFrom(100, 98), false);
  assert.equal(hasMovedFrom(100, 103), true);
  assert.equal(hasMovedFrom(100, 97), true);
});

test('导出常量与页面约定保持一致', () => {
  assert.equal(HASH_TARGET_FLASH_MS, 2400);
  assert.equal(HASH_TARGET_CLASS, 'is-search-target');
  assert.equal(
    REVEAL_TARGET_SELECTOR,
    '.markdown-content > *, .markdown-content > ul > li, .markdown-content > ol > li',
  );
});
