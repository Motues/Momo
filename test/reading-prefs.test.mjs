import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {
  DEFAULT_READING_PREFS,
  READING_ATTRS,
  READING_PREFS_KEY,
  applyReadingPrefs,
  buildReadingBootScript,
  clearReadingPrefs,
  clearReadingPrefsAttrs,
  isDefaultReadingPrefs,
  parseReadingPrefs,
  readReadingPrefs,
  saveReadingPrefs,
  serializeReadingPrefs,
} from '../src/utils/client/readingPrefs.ts';

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
    dump: () => Object.fromEntries(map),
  };
}

function attrTarget() {
  return {
    attrs: {},
    setAttribute(name, value) {
      this.attrs[name] = String(value);
    },
    removeAttribute(name) {
      delete this.attrs[name];
    },
  };
}

test('parseReadingPrefs 逐项容错并回退默认值', () => {
  assert.deepEqual(parseReadingPrefs(null), DEFAULT_READING_PREFS);
  assert.deepEqual(parseReadingPrefs('not json'), DEFAULT_READING_PREFS);
  assert.deepEqual(parseReadingPrefs('null'), DEFAULT_READING_PREFS);
  assert.deepEqual(parseReadingPrefs(JSON.stringify({ size: 'lg', leading: 'relaxed', width: 'wide', codeWrap: true })), {
    size: 'lg',
    leading: 'relaxed',
    width: 'wide',
    codeWrap: true,
  });
  assert.deepEqual(parseReadingPrefs(JSON.stringify({ size: 'huge', leading: 1, width: 'tiny', codeWrap: 'yes' })), {
    ...DEFAULT_READING_PREFS,
    codeWrap: false,
  });
});

test('serialize / read / save / clear 与存储键一致', () => {
  const storage = memoryStorage();
  const prefs = { size: 'xl', leading: 'compact', width: 'narrow', codeWrap: true };
  saveReadingPrefs(prefs, storage);
  assert.equal(storage.getItem(READING_PREFS_KEY), serializeReadingPrefs(prefs));
  assert.deepEqual(readReadingPrefs(storage), prefs);
  assert.equal(isDefaultReadingPrefs(prefs), false);
  assert.equal(isDefaultReadingPrefs(DEFAULT_READING_PREFS), true);
  clearReadingPrefs(storage);
  assert.deepEqual(readReadingPrefs(storage), DEFAULT_READING_PREFS);
});

test('applyReadingPrefs 写满四个属性，clearReadingPrefsAttrs 能全部摘掉', () => {
  const target = attrTarget();
  const prefs = { size: 'lg', leading: 'relaxed', width: 'wide', codeWrap: true };
  applyReadingPrefs(prefs, target);
  assert.deepEqual(target.attrs, {
    [READING_ATTRS.size]: 'lg',
    [READING_ATTRS.leading]: 'relaxed',
    [READING_ATTRS.width]: 'wide',
    [READING_ATTRS.codeWrap]: 'on',
  });
  clearReadingPrefsAttrs(target);
  assert.deepEqual(target.attrs, {});
});

test('首屏内联脚本按存储恢复属性，存储为空或损坏时不设置属性', () => {
  const script = buildReadingBootScript();
  assert.ok(script.includes(READING_PREFS_KEY));

  const stored = JSON.stringify({ size: 'xl', leading: 'compact', width: 'wide', codeWrap: true });
  const attrs = {};
  const context = {
    localStorage: { getItem: () => stored },
    document: {
      documentElement: {
        setAttribute(name, value) {
          attrs[name] = String(value);
        },
      },
    },
  };
  vm.runInNewContext(script, context);
  assert.deepEqual(attrs, {
    [READING_ATTRS.size]: 'xl',
    [READING_ATTRS.leading]: 'compact',
    [READING_ATTRS.width]: 'wide',
    [READING_ATTRS.codeWrap]: 'on',
  });

  const untouched = {};
  vm.runInNewContext(script, {
    localStorage: { getItem: () => null },
    document: {
      documentElement: {
        setAttribute(name, value) {
          untouched[name] = String(value);
        },
      },
    },
  });
  assert.deepEqual(untouched, {});

  const broken = {};
  vm.runInNewContext(script, {
    localStorage: { getItem: () => '{bad' },
    document: {
      documentElement: {
        setAttribute(name, value) {
          broken[name] = String(value);
        },
      },
    },
  });
  assert.deepEqual(broken, {});
});
