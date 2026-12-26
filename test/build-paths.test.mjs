import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { ROOT, resolveDist } from '../script/build/paths.mjs';

test('resolveDist 缺省固定指向仓库下的 dist', () => {
    assert.equal(resolveDist([]), join(ROOT, 'dist'));
    assert.equal(resolveDist(['--dist']), join(ROOT, 'dist'));
    assert.equal(resolveDist(['--dist', '']), join(ROOT, 'dist'));
    assert.equal(resolveDist(['--other', 'value']), join(ROOT, 'dist'));
});

test('resolveDist 的相对路径按当前工作目录解析，绝对路径原样保留', () => {
    assert.equal(resolveDist(['--dist', 'build-dist']), resolve(process.cwd(), 'build-dist'));
    assert.equal(resolveDist(['--other', 'x', '--dist', 'nested/out']), resolve(process.cwd(), 'nested/out'));

    const absolute = join(tmpdir(), 'momo-dist-absolute');
    assert.equal(resolveDist(['--dist', absolute]), resolve(absolute));
});
