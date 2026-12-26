import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {
  DEFAULT_READING_PREFS,
  DEFAULT_READING_WIDTH,
  LEGACY_READING_LEADING,
  LEGACY_READING_SIZE,
  LEGACY_READING_WIDTH,
  READING_ATTRS,
  READING_PREFS_KEY,
  READING_RANGES,
  READING_STYLE_VARS,
  applyReadingPrefs,
  buildReadingBootScript,
  clampReadingValue,
  clearReadingPrefs,
  clearReadingPrefsAttrs,
  getReadingNumericValue,
  isDefaultReadingPrefs,
  parseReadingPrefs,
  readReadingPrefs,
  saveReadingPrefs,
  serializeReadingPrefs,
  stepReadingValue,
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

function rootTarget() {
  const target = {
    attrs: {},
    styles: {},
    setAttribute(name, value) {
      target.attrs[name] = String(value);
    },
    removeAttribute(name) {
      delete target.attrs[name];
    },
    style: {
      setProperty(name, value) {
        target.styles[name] = String(value);
      },
      removeProperty(name) {
        delete target.styles[name];
      },
    },
  };
  return target;
}

function runBoot(script, stored) {
  const attrs = {};
  const styles = {};
  const calls = [];
  vm.runInNewContext(script, {
    localStorage: { getItem: () => stored },
    document: {
      documentElement: {
        style: {
          setProperty(name, value) {
            calls.push(['set', name, String(value)]);
            styles[name] = String(value);
          },
          removeProperty(name) {
            calls.push(['remove', name]);
            delete styles[name];
          },
        },
        setAttribute(name, value) {
          attrs[name] = String(value);
        },
      },
    },
  });
  return { attrs, styles, calls };
}

test('parseReadingPrefs 非法输入逐项回退默认值', () => {
  assert.deepEqual(parseReadingPrefs(null), DEFAULT_READING_PREFS);
  assert.deepEqual(parseReadingPrefs('not json'), DEFAULT_READING_PREFS);
  assert.deepEqual(parseReadingPrefs('null'), DEFAULT_READING_PREFS);
  assert.deepEqual(parseReadingPrefs(JSON.stringify({ size: 'huge', leading: 'loose', width: 'tiny', codeWrap: 'yes' })), {
    ...DEFAULT_READING_PREFS,
    codeWrap: false,
    justify: false,
  });
});

test('parseReadingPrefs 解析数值并按范围取整', () => {
  const prefs = { size: 18, leading: 1.8, width: 800, codeWrap: true, justify: true };
  assert.deepEqual(parseReadingPrefs(JSON.stringify(prefs)), prefs);
  assert.equal(parseReadingPrefs(JSON.stringify({ size: 99 })).size, 24);
  assert.equal(parseReadingPrefs(JSON.stringify({ size: 1 })).size, 12);
  assert.equal(parseReadingPrefs(JSON.stringify({ leading: 9 })).leading, 2.4);
  assert.equal(parseReadingPrefs(JSON.stringify({ leading: 0.5 })).leading, 1.4);
  assert.equal(parseReadingPrefs(JSON.stringify({ width: 5000 })).width, 1000);
  assert.equal(parseReadingPrefs(JSON.stringify({ width: 100 })).width, 480);
  assert.deepEqual(parseReadingPrefs(JSON.stringify({ size: 16.6, leading: 1.756, width: 799.4 })), {
    size: 17,
    leading: 1.76,
    width: 799,
    codeWrap: false,
    justify: false,
  });
  assert.deepEqual(parseReadingPrefs(JSON.stringify({ size: '18', leading: '1.85', width: '760' })), {
    size: 18,
    leading: 1.85,
    width: 760,
    codeWrap: false,
    justify: false,
  });
});

test('parseReadingPrefs 把旧版档位字符串自动映射为数值', () => {
  for (const [key, expected] of Object.entries(LEGACY_READING_SIZE)) {
    assert.equal(parseReadingPrefs(JSON.stringify({ size: key })).size, expected);
  }
  for (const [key, expected] of Object.entries(LEGACY_READING_LEADING)) {
    assert.equal(parseReadingPrefs(JSON.stringify({ leading: key })).leading, expected);
  }
  for (const [key, expected] of Object.entries(LEGACY_READING_WIDTH)) {
    assert.equal(parseReadingPrefs(JSON.stringify({ width: key })).width, expected);
  }
  assert.deepEqual(parseReadingPrefs(JSON.stringify({ size: 'sm', leading: 'compact', width: 'narrow', codeWrap: true })), {
    size: 15,
    leading: 1.6,
    width: 640,
    codeWrap: true,
    justify: false,
  });
  assert.deepEqual(parseReadingPrefs(JSON.stringify({ size: 'lg', leading: 'relaxed', width: 'wide' })), {
    size: 18,
    leading: 1.9,
    width: 900,
    codeWrap: false,
    justify: false,
  });
  assert.deepEqual(parseReadingPrefs(JSON.stringify({ size: 'md', leading: 'standard', width: 'standard' })), DEFAULT_READING_PREFS);
});

test('行宽缺省 / 留空 / auto 均为自动', () => {
  assert.equal(parseReadingPrefs(JSON.stringify({})).width, null);
  assert.equal(parseReadingPrefs(JSON.stringify({ width: null })).width, null);
  assert.equal(parseReadingPrefs(JSON.stringify({ width: '' })).width, null);
  assert.equal(parseReadingPrefs(JSON.stringify({ width: 'auto' })).width, null);
});

test('serialize / read / save / clear 与存储键一致', () => {
  const storage = memoryStorage();
  const prefs = { size: 18, leading: 1.8, width: 800, codeWrap: true, justify: true };
  saveReadingPrefs(prefs, storage);
  assert.equal(storage.getItem(READING_PREFS_KEY), serializeReadingPrefs(prefs));
  assert.deepEqual(readReadingPrefs(storage), prefs);
  assert.equal(isDefaultReadingPrefs(prefs), false);
  assert.equal(isDefaultReadingPrefs(DEFAULT_READING_PREFS), true);
  assert.equal(JSON.parse(serializeReadingPrefs({ ...prefs, size: 99 })).size, 24);
  assert.equal(JSON.parse(serializeReadingPrefs({ ...prefs, width: null })).width, null);
  clearReadingPrefs(storage);
  assert.deepEqual(readReadingPrefs(storage), DEFAULT_READING_PREFS);
});

test('applyReadingPrefs 写满变量与属性，自动行宽移除宽度变量，clear 全部还原', () => {
  const target = rootTarget();
  const prefs = { size: 18, leading: 1.8, width: 800, codeWrap: true, justify: true };
  applyReadingPrefs(prefs, target);
  assert.deepEqual(target.attrs, {
    [READING_ATTRS.codeWrap]: 'on',
    [READING_ATTRS.justify]: 'on',
  });
  assert.deepEqual(target.styles, {
    [READING_STYLE_VARS.size]: '18px',
    [READING_STYLE_VARS.leading]: '1.8',
    [READING_STYLE_VARS.width]: '800px',
  });

  applyReadingPrefs({ ...prefs, width: null, codeWrap: false, justify: false }, target);
  assert.equal(READING_STYLE_VARS.width in target.styles, false);
  assert.equal(target.attrs[READING_ATTRS.codeWrap], 'off');
  assert.equal(target.attrs[READING_ATTRS.justify], 'off');

  applyReadingPrefs(prefs, target);
  clearReadingPrefsAttrs(target);
  assert.deepEqual(target.attrs, {});
  assert.deepEqual(target.styles, {});
});

test('数值范围、步进与自动行宽起点', () => {
  assert.equal(clampReadingValue('size', 30), 24);
  assert.equal(clampReadingValue('leading', 1.756), 1.76);
  assert.equal(clampReadingValue('width', 5000), 1000);

  assert.equal(stepReadingValue('size', 16, 1), 17);
  assert.equal(stepReadingValue('size', 16, -1), 15);
  assert.equal(stepReadingValue('size', 24, 1), 24);
  assert.equal(stepReadingValue('size', 12, -1), 12);

  assert.equal(stepReadingValue('leading', 1.75, 1), 1.8);
  assert.equal(stepReadingValue('leading', 1.75, -1), 1.7);
  assert.equal(stepReadingValue('leading', 1.8, 1), 1.9);
  assert.equal(stepReadingValue('leading', 2.4, 1), 2.4);
  assert.equal(stepReadingValue('leading', 1.4, -1), 1.4);

  assert.equal(stepReadingValue('width', 800, 1), 820);
  assert.equal(stepReadingValue('width', 800, -1), 780);
  assert.equal(stepReadingValue('width', DEFAULT_READING_WIDTH, 1), 780);
  assert.equal(stepReadingValue('width', DEFAULT_READING_WIDTH, -1), 760);
  assert.equal(stepReadingValue('width', 480, -1), 480);
  assert.equal(stepReadingValue('width', 1000, 1), 1000);

  assert.equal(getReadingNumericValue(DEFAULT_READING_PREFS, 'width'), DEFAULT_READING_WIDTH);
  assert.equal(getReadingNumericValue({ ...DEFAULT_READING_PREFS, width: 900 }, 'width'), 900);
  assert.equal(getReadingNumericValue({ ...DEFAULT_READING_PREFS, size: 20 }, 'size'), 20);
  assert.equal(READING_RANGES.size.min, 12);
  assert.equal(READING_RANGES.size.max, 24);
  assert.equal(READING_RANGES.leading.max, 2.4);
  assert.equal(READING_RANGES.width.max, 1000);
});

test('首屏内联脚本与 parseReadingPrefs 的结果一致，且空 / 损坏缓存不触碰样式', () => {
  const script = buildReadingBootScript();
  assert.ok(script.includes(READING_PREFS_KEY));

  const untouched = runBoot(script, null);
  assert.deepEqual(untouched.attrs, {});
  assert.deepEqual(untouched.styles, {});
  assert.deepEqual(untouched.calls, []);

  const broken = runBoot(script, '{bad');
  assert.deepEqual(broken.attrs, {});
  assert.deepEqual(broken.styles, {});

  const cases = [
    { size: 18, leading: 1.8, width: 800, codeWrap: true, justify: true },
    { size: 'lg', leading: 'relaxed', width: 'wide', codeWrap: true },
    { size: 'sm', leading: 'compact', width: 'narrow' },
    { size: 'md', leading: 'standard', width: 'standard' },
    { size: 99, leading: 0.2, width: 5000, justify: true },
    { size: 16.6, leading: 1.756, width: 799.4 },
    { width: null },
    { width: 'auto' },
    { width: '' },
    {},
  ];
  for (const stored of cases) {
    const raw = JSON.stringify(stored);
    const parsed = parseReadingPrefs(raw);
    const output = runBoot(script, raw);
    assert.deepEqual(output.styles, {
      [READING_STYLE_VARS.size]: `${parsed.size}px`,
      [READING_STYLE_VARS.leading]: String(parsed.leading),
      ...(parsed.width === null ? {} : { [READING_STYLE_VARS.width]: `${parsed.width}px` }),
    }, raw);
    assert.deepEqual(output.attrs, {
      [READING_ATTRS.codeWrap]: parsed.codeWrap ? 'on' : 'off',
      [READING_ATTRS.justify]: parsed.justify ? 'on' : 'off',
    }, raw);
  }
});
