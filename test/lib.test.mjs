import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CliError, formatOptions, parseArgs } from '../script/momo/lib.js';

test('parseArgs 解析布尔默认值、--no- 取反与别名', () => {
    const spec = {
        flag: { type: 'boolean' },
        yes: { alias: 'y', type: 'boolean' },
        delete: { type: 'boolean', default: true },
        name: { type: 'string' },
        count: { alias: 'n', type: 'string' },
    };
    assert.deepEqual(parseArgs([], spec), { positional: [], flags: { flag: false, yes: false, delete: true } });
    assert.deepEqual(parseArgs(['--flag', '--no-delete', '-y'], spec), {
        positional: [],
        flags: { flag: true, yes: true, delete: false },
    });
    assert.equal(parseArgs(['--no-flag'], spec).flags.flag, false);
    assert.equal(parseArgs(['--delete'], spec).flags.delete, true);
    assert.equal(parseArgs(['--yes'], spec).flags.yes, true);
    assert.equal(parseArgs(['--no-yes'], spec).flags.yes, false);
});

test('parseArgs 解析字符串值：空格 / 等号 / 别名 / 值中带等号', () => {
    const spec = {
        name: { type: 'string' },
        count: { alias: 'n', type: 'string' },
        empty: { type: 'string' },
    };
    assert.equal(parseArgs(['--name', 'alice'], spec).flags.name, 'alice');
    assert.equal(parseArgs(['--name=alice'], spec).flags.name, 'alice');
    assert.equal(parseArgs(['--name=a=b=c'], spec).flags.name, 'a=b=c');
    assert.equal(parseArgs(['-n', '3'], spec).flags.count, '3');
    assert.equal(parseArgs(['-n=3'], spec).flags.count, '3');
    assert.equal(parseArgs(['--name', ''], spec).flags.name, '');
    assert.equal('empty' in parseArgs([], spec).flags, false);
});

test('parseArgs 位置参数、-- 终止符与 --help / -h', () => {
    assert.deepEqual(parseArgs(['first', '--flag', 'second'], { flag: { type: 'boolean' } }), {
        positional: ['first', 'second'],
        flags: { flag: true },
    });
    assert.deepEqual(parseArgs(['--flag', '--', '--name', 'x', '-z'], { flag: { type: 'boolean' }, name: { type: 'string' } }), {
        positional: ['--name', 'x', '-z'],
        flags: { flag: true },
    });
    assert.equal(parseArgs(['--help'], {}).flags.help, true);
    assert.equal(parseArgs(['-h'], {}).flags.help, true);
    assert.equal(parseArgs(['-h', 'file'], {}).flags.help, true);
    assert.deepEqual(parseArgs(['-h', 'file'], {}).positional, ['file']);
});

test('parseArgs 拒绝未知选项、缺值与 --no- 字符串选项', () => {
    const spec = { name: { type: 'string' }, flag: { type: 'boolean' } };
    assert.throws(() => parseArgs(['--bogus'], spec), CliError);
    assert.throws(() => parseArgs(['-z'], spec), CliError);
    assert.throws(() => parseArgs(['--name'], spec), CliError);
    assert.throws(() => parseArgs(['--no-name'], spec), CliError);
    assert.throws(() => parseArgs(['--no-name=x'], spec), CliError);
    assert.throws(() => parseArgs(['--no-bogus'], spec), CliError);
    assert.throws(() => parseArgs(['--bogus'], spec), /--bogus/);
});

test('formatOptions 输出别名、值占位与描述', () => {
    assert.equal(formatOptions({}), '');
    const usage = formatOptions({
        yes: { alias: 'y', type: 'boolean', desc: 'Skip confirmation' },
        name: { type: 'string', desc: 'Target name' },
    });
    assert.match(usage, /-y/);
    assert.match(usage, /--yes/);
    assert.match(usage, /--name/);
    assert.match(usage, /<value>/);
    assert.match(usage, /Skip confirmation/);
    assert.match(usage, /Target name/);
});
