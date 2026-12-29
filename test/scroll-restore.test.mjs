import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SCROLL_RESTORE_TOLERANCE,
  SCROLL_SAVE_THROTTLE,
  isPopstateVisit,
  needsScrollCorrection,
  readPendingScrollY,
  withRememberedScrollY,
} from '../src/utils/client/scrollRestore.ts';

test('withRememberedScrollY 在 state 非对象时不写、位置未变时也不写', () => {
  for (const state of [null, undefined, '', 'state', 0, 1, true]) {
    assert.equal(withRememberedScrollY(state, 100), null);
  }
  assert.equal(withRememberedScrollY({ scrollY: 100, index: 2 }, 100.2), null);
  assert.equal(withRememberedScrollY({ scrollY: 100 }, 100), null);
});

test('withRememberedScrollY 合并滚动位置且保留 swup 的 state 字段', () => {
  const original = { url: '/post/', index: 2 };
  assert.deepEqual(withRememberedScrollY(original, 123.4), {
    url: '/post/',
    index: 2,
    scrollY: 123,
  });
  assert.deepEqual(original, { url: '/post/', index: 2 });

  assert.deepEqual(withRememberedScrollY({ scrollY: 120, index: 2 }, 123.6), {
    scrollY: 124,
    index: 2,
  });
  assert.deepEqual(withRememberedScrollY({ scrollY: '123' }, 123), { scrollY: 123 });
  assert.equal(withRememberedScrollY({}, -1.5).scrollY, -1);
});

test('readPendingScrollY 只接受数字类型的 scrollY', () => {
  for (const state of [null, undefined, '', 'state', 0, 1, true, {}, { scrollY: '321' }]) {
    assert.equal(readPendingScrollY(state), null);
  }
  assert.equal(readPendingScrollY({ scrollY: 0 }), 0);
  assert.equal(readPendingScrollY({ scrollY: 321.5 }), 321.5);
  assert.ok(Number.isNaN(readPendingScrollY({ scrollY: Number.NaN })));
  assert.equal(readPendingScrollY({ scrollY: Number.POSITIVE_INFINITY }), Number.POSITIVE_INFINITY);
  assert.equal(readPendingScrollY({ scrollY: 88, url: '/post/' }), 88);
});

test('isPopstateVisit 识别 swup 的前进 / 后退访问', () => {
  assert.equal(isPopstateVisit(undefined), false);
  assert.equal(isPopstateVisit(null), false);
  assert.equal(isPopstateVisit({}), false);
  assert.equal(isPopstateVisit({ visit: {} }), false);
  assert.equal(isPopstateVisit({ visit: { history: {} } }), false);
  assert.equal(isPopstateVisit({ visit: { history: { popstate: false } } }), false);
  assert.equal(isPopstateVisit({ visit: { history: { popstate: true } } }), true);
});

test('needsScrollCorrection 以 4px 为容差', () => {
  assert.equal(SCROLL_SAVE_THROTTLE, 150);
  assert.equal(SCROLL_RESTORE_TOLERANCE, 4);
  assert.equal(needsScrollCorrection(100, 100), false);
  assert.equal(needsScrollCorrection(100, 104), false);
  assert.equal(needsScrollCorrection(100, 96), false);
  assert.equal(needsScrollCorrection(100, 105), true);
  assert.equal(needsScrollCorrection(100, 95), true);
  assert.equal(needsScrollCorrection(0, 4.1), true);
});
