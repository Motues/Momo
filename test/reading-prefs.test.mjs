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
  READING_FONTS,
  READING_PREFS_KEY,
  READING_PREFS_VERSION,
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
  assert.deepEqual(parseReadingPrefs(JSON.stringify({
    size: 'huge',
    leading: 'loose',
    width: 'tiny',
    font: 'comic',
    letterSpacing: 'wide',
    paragraphSpacing: 'tight',
    codeWrap: 'yes',
    justify: 'yes',
    indent: 'yes',
  })), DEFAULT_READING_PREFS);
});

test('parseReadingPrefs 解析数值与新字段并按范围取整', () => {
  const prefs = {
    v: READING_PREFS_VERSION,
    size: 18,
    leading: 1.8,
    width: 800,
    font: 'kai',
    letterSpacing: 0.06,
    paragraphSpacing: 1.2,
    codeWrap: true,
    justify: false,
    indent: true,
  };
  const { v: _v, ...expected } = prefs;
  assert.deepEqual(parseReadingPrefs(JSON.stringify(prefs)), expected);
  assert.equal(parseReadingPrefs(JSON.stringify({ size: 99 })).size, 24);
  assert.equal(parseReadingPrefs(JSON.stringify({ size: 1 })).size, 12);
  assert.equal(parseReadingPrefs(JSON.stringify({ leading: 9 })).leading, 2.4);
  assert.equal(parseReadingPrefs(JSON.stringify({ leading: 0.5 })).leading, 1.4);
  assert.equal(parseReadingPrefs(JSON.stringify({ width: 5000 })).width, 1000);
  assert.equal(parseReadingPrefs(JSON.stringify({ width: 100 })).width, 480);
  assert.equal(parseReadingPrefs(JSON.stringify({ letterSpacing: 1 })).letterSpacing, 0.2);
  assert.equal(parseReadingPrefs(JSON.stringify({ letterSpacing: -1 })).letterSpacing, 0);
  assert.equal(parseReadingPrefs(JSON.stringify({ paragraphSpacing: 9 })).paragraphSpacing, 2);
  assert.equal(parseReadingPrefs(JSON.stringify({ paragraphSpacing: 0 })).paragraphSpacing, 0.4);
  assert.deepEqual(parseReadingPrefs(JSON.stringify({
    size: 16.6,
    leading: 1.756,
    width: 799.4,
    letterSpacing: 0.067,
    paragraphSpacing: 0.849,
  })), {
    size: 17,
    leading: 1.76,
    width: 799,
    font: 'serif',
    letterSpacing: 0.07,
    paragraphSpacing: 0.85,
    codeWrap: false,
    justify: true,
    indent: false,
  });
  assert.deepEqual(parseReadingPrefs(JSON.stringify({
    size: '18',
    leading: '1.85',
    width: '760',
    font: 'sans',
    letterSpacing: '0.04',
    paragraphSpacing: '1.1',
  })), {
    size: 18,
    leading: 1.85,
    width: 760,
    font: 'sans',
    letterSpacing: 0.04,
    paragraphSpacing: 1.1,
    codeWrap: false,
    justify: true,
    indent: false,
  });
  assert.equal(parseReadingPrefs(JSON.stringify({ font: 'mono' })).font, 'serif');
  for (const font of READING_FONTS) {
    assert.equal(parseReadingPrefs(JSON.stringify({ font })).font, font);
  }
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
  assert.deepEqual(parseReadingPrefs(JSON.stringify({
    size: 'sm',
    leading: 'compact',
    width: 'narrow',
    codeWrap: true,
  })), {
    size: 15,
    leading: 1.6,
    width: 640,
    font: 'serif',
    letterSpacing: 0,
    paragraphSpacing: 0.8,
    codeWrap: true,
    justify: true,
    indent: false,
  });
  assert.deepEqual(parseReadingPrefs(JSON.stringify({
    size: 'lg',
    leading: 'relaxed',
    width: 'wide',
  })), {
    size: 18,
    leading: 1.9,
    width: 900,
    font: 'serif',
    letterSpacing: 0,
    paragraphSpacing: 0.8,
    codeWrap: false,
    justify: true,
    indent: false,
  });
  assert.deepEqual(parseReadingPrefs(JSON.stringify({
    size: 'md',
    leading: 'standard',
    width: 'standard',
  })), DEFAULT_READING_PREFS);
});

test('行宽缺省 / 留空 / auto 都迁移为对应数值 776', () => {
  for (const stored of [{}, { width: null }, { width: '' }, { width: 'auto' }]) {
    assert.equal(parseReadingPrefs(JSON.stringify(stored)).width, DEFAULT_READING_WIDTH);
  }
});

test('旧版两端对齐开关迁移为开启，新版本才按保存值还原', () => {
  assert.equal(parseReadingPrefs(JSON.stringify({ justify: false })).justify, true);
  assert.equal(parseReadingPrefs(JSON.stringify({ justify: true })).justify, true);
  const off = JSON.stringify({ v: READING_PREFS_VERSION, justify: false });
  assert.equal(parseReadingPrefs(off).justify, false);
  const on = JSON.stringify({ v: READING_PREFS_VERSION, justify: true });
  assert.equal(parseReadingPrefs(on).justify, true);
});

test('serialize / read / save / clear 与存储键一致', () => {
  const storage = memoryStorage();
  const prefs = {
    size: 18,
    leading: 1.8,
    width: 800,
    font: 'sans',
    letterSpacing: 0.04,
    paragraphSpacing: 1.1,
    codeWrap: true,
    justify: false,
    indent: true,
  };
  saveReadingPrefs(prefs, storage);
  assert.equal(storage.getItem(READING_PREFS_KEY), serializeReadingPrefs(prefs));
  assert.deepEqual(readReadingPrefs(storage), prefs);
  assert.equal(JSON.parse(storage.getItem(READING_PREFS_KEY)).v, READING_PREFS_VERSION);
  assert.equal(isDefaultReadingPrefs(prefs), false);
  assert.equal(isDefaultReadingPrefs(DEFAULT_READING_PREFS), true);
  assert.equal(JSON.parse(serializeReadingPrefs({ ...prefs, size: 99 })).size, 24);
  assert.equal(JSON.parse(serializeReadingPrefs({ ...prefs, font: 'mono' })).font, 'serif');
  clearReadingPrefs(storage);
  assert.deepEqual(readReadingPrefs(storage), DEFAULT_READING_PREFS);
});

test('applyReadingPrefs 写满变量与属性，clear 全部还原', () => {
  const target = rootTarget();
  const prefs = {
    size: 18,
    leading: 1.8,
    width: 800,
    font: 'sans',
    letterSpacing: 0.04,
    paragraphSpacing: 1.1,
    codeWrap: true,
    justify: true,
    indent: true,
  };
  applyReadingPrefs(prefs, target);
  assert.deepEqual(target.attrs, {
    [READING_ATTRS.font]: 'sans',
    [READING_ATTRS.codeWrap]: 'on',
    [READING_ATTRS.justify]: 'on',
    [READING_ATTRS.indent]: 'on',
  });
  assert.deepEqual(target.styles, {
    [READING_STYLE_VARS.size]: '18px',
    [READING_STYLE_VARS.leading]: '1.8em',
    [READING_STYLE_VARS.width]: '800px',
    [READING_STYLE_VARS.letterSpacing]: '0.04em',
    [READING_STYLE_VARS.paragraphSpacing]: '1.1em',
  });

  applyReadingPrefs({ ...prefs, font: 'serif', codeWrap: false, justify: false, indent: false }, target);
  assert.equal(target.attrs[READING_ATTRS.font], 'serif');
  assert.equal(target.attrs[READING_ATTRS.codeWrap], 'off');
  assert.equal(target.attrs[READING_ATTRS.justify], 'off');
  assert.equal(target.attrs[READING_ATTRS.indent], 'off');
  assert.equal(target.styles[READING_STYLE_VARS.width], '800px');

  applyReadingPrefs(prefs, target);
  clearReadingPrefsAttrs(target);
  assert.deepEqual(target.attrs, {});
  assert.deepEqual(target.styles, {});
});

test('数值范围、步进与默认行宽', () => {
  assert.equal(clampReadingValue('size', 30), 24);
  assert.equal(clampReadingValue('leading', 1.756), 1.76);
  assert.equal(clampReadingValue('width', 5000), 1000);
  assert.equal(clampReadingValue('letterSpacing', 0.5), 0.2);
  assert.equal(clampReadingValue('paragraphSpacing', 9), 2);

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

  assert.equal(stepReadingValue('letterSpacing', 0, 1), 0.01);
  assert.equal(stepReadingValue('letterSpacing', 0.06, 1), 0.07);
  assert.equal(stepReadingValue('letterSpacing', 0, -1), 0);
  assert.equal(stepReadingValue('paragraphSpacing', 0.8, 1), 0.9);
  assert.equal(stepReadingValue('paragraphSpacing', 0.8, -1), 0.7);
  assert.equal(stepReadingValue('paragraphSpacing', 2, 1), 2);

  assert.equal(getReadingNumericValue(DEFAULT_READING_PREFS, 'width'), DEFAULT_READING_WIDTH);
  assert.equal(getReadingNumericValue({ ...DEFAULT_READING_PREFS, width: 900 }, 'width'), 900);
  assert.equal(getReadingNumericValue({ ...DEFAULT_READING_PREFS, size: 20 }, 'size'), 20);
  assert.equal(READING_RANGES.size.min, 12);
  assert.equal(READING_RANGES.size.max, 24);
  assert.equal(READING_RANGES.leading.max, 2.4);
  assert.equal(READING_RANGES.width.max, 1000);
  assert.equal(READING_RANGES.letterSpacing.max, 0.2);
  assert.equal(READING_RANGES.paragraphSpacing.min, 0.4);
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
    { v: 2, size: 18, leading: 1.8, width: 800, font: 'kai', letterSpacing: 0.04, paragraphSpacing: 1.1, codeWrap: true, justify: false, indent: true },
    { size: 18, leading: 1.8, width: 800, codeWrap: true, justify: false },
    { size: 'lg', leading: 'relaxed', width: 'wide', codeWrap: true },
    { size: 'sm', leading: 'compact', width: 'narrow' },
    { size: 'md', leading: 'standard', width: 'standard' },
    { size: 99, leading: 0.2, width: 5000, font: 'mono', justify: true },
    { size: 16.6, leading: 1.756, width: 799.4, letterSpacing: 0.067, paragraphSpacing: 0.849 },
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
      [READING_STYLE_VARS.leading]: `${parsed.leading}em`,
      [READING_STYLE_VARS.width]: `${parsed.width}px`,
      [READING_STYLE_VARS.letterSpacing]: `${parsed.letterSpacing}em`,
      [READING_STYLE_VARS.paragraphSpacing]: `${parsed.paragraphSpacing}em`,
    }, raw);
    assert.deepEqual(output.attrs, {
      [READING_ATTRS.font]: parsed.font,
      [READING_ATTRS.codeWrap]: parsed.codeWrap ? 'on' : 'off',
      [READING_ATTRS.justify]: parsed.justify ? 'on' : 'off',
      [READING_ATTRS.indent]: parsed.indent ? 'on' : 'off',
    }, raw);
  }
});
