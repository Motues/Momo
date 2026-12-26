import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
    blobMatches,
    compareTree,
    compareVersions,
    gitBlobHash,
    isPreserved,
    iterateTar,
    parseVersion,
    planChanges,
    safeRelPath,
    sameContent,
    verifyTree,
} from '../script/momo/release.js';

const BLOCK = 512;

function tarHeader({ name, size = 0, type = '0', prefix = '' }) {
    const header = Buffer.alloc(BLOCK, 0);
    header.write(name, 0, 100, 'utf8');
    header.write('0000644\0', 100, 8, 'ascii');
    header.write('0000000\0', 108, 8, 'ascii');
    header.write('0000000\0', 116, 8, 'ascii');
    header.write(`${size.toString(8).padStart(11, '0')}\0`, 124, 12, 'ascii');
    header.write('00000000000\0', 136, 12, 'ascii');
    header.fill(0x20, 148, 156);
    header[156] = type.charCodeAt(0);
    header.write('ustar\0', 257, 6, 'ascii');
    header.write('00', 263, 2, 'ascii');
    if (prefix) header.write(prefix, 345, 155, 'utf8');
    let checksum = 0;
    for (const byte of header) checksum += byte;
    header.write(`${checksum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii');
    return header;
}

function tarEntry(name, content, { type = '0', prefix = '' } = {}) {
    const data = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
    const padding = (BLOCK - (data.length % BLOCK)) % BLOCK;
    return Buffer.concat([tarHeader({ name, size: data.length, type, prefix }), data, Buffer.alloc(padding)]);
}

async function writeFiles(root, files) {
    for (const [rel, content] of Object.entries(files)) {
        const file = join(root, ...rel.split('/'));
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, content);
    }
}

async function tempDir(t, prefix) {
    const dir = await mkdtemp(join(tmpdir(), prefix));
    t.after(() => rm(dir, { recursive: true, force: true }));
    return dir;
}

test('parseVersion / compareVersions 按数字比较，支持 v 前缀与后缀', () => {
    assert.deepEqual(parseVersion('26.9.26'), [26, 9, 26]);
    assert.deepEqual(parseVersion('v26.10.0-beta.1'), [26, 10, 0]);
    assert.deepEqual(parseVersion('26'), [26, 0, 0]);
    assert.deepEqual(parseVersion('26.7'), [26, 7, 0]);
    assert.equal(parseVersion('not-a-version'), null);
    assert.equal(parseVersion(''), null);
    assert.equal(parseVersion(undefined), null);

    assert.ok(compareVersions('26.9.26', '26.9.10') > 0);
    assert.ok(compareVersions('v26.10.0', '26.9.99') > 0);
    assert.ok(compareVersions('26.9.9', '26.10.0') < 0);
    assert.equal(compareVersions('v26.9.26', '26.9.26'), 0);
    assert.equal(compareVersions('nope', '0.0.0'), 0);
    assert.ok(compareVersions('nope', '1.0.0') < 0);
});

test('iterateTar 支持 ustar 前缀、GNU L、PAX x / g 与零块结束', () => {
    const entries = [
        tarEntry('inner.txt', 'prefix-content', { prefix: 'repo/prefixdir' }),
        tarEntry('', `repo/long/path/file.txt\0`, { type: 'L' }),
        tarEntry('ignored-1', 'gnu-content', { type: '0' }),
        tarEntry('', '42 path=repo/pax/file.txt\n', { type: 'x' }),
        tarEntry('ignored-2', 'pax-content'),
        tarEntry('', '42 path=repo/global/file.txt\n', { type: 'g' }),
        tarEntry('repo/after.txt', 'after-global'),
    ];
    const archive = Buffer.concat([...entries, Buffer.alloc(BLOCK * 2), tarEntry('repo/late.txt', 'late')]);
    const parsed = [...iterateTar(archive)].map((entry) => ({
        path: entry.path,
        size: entry.size,
        type: entry.type,
        data: entry.data.toString('utf8'),
    }));

    assert.deepEqual(parsed, [
        { path: 'repo/prefixdir/inner.txt', size: 14, type: '0', data: 'prefix-content' },
        { path: 'repo/long/path/file.txt', size: 11, type: '0', data: 'gnu-content' },
        { path: 'repo/pax/file.txt', size: 11, type: '0', data: 'pax-content' },
        { path: 'repo/after.txt', size: 12, type: '0', data: 'after-global' },
    ]);
    assert.deepEqual([...iterateTar(Buffer.alloc(0))], []);
    assert.deepEqual([...iterateTar(Buffer.alloc(BLOCK))], []);
});

test('safeRelPath 只保留归档内相对路径，拒绝绝对路径 / 穿越 / Windows 盘符', () => {
    assert.equal(safeRelPath('repo-main/src/page.astro'), 'src/page.astro');
    assert.equal(safeRelPath('repo-main/package.json'), 'package.json');
    assert.equal(safeRelPath('repo/./a.txt'), 'a.txt');
    assert.equal(safeRelPath('/etc/passwd'), null);
    assert.equal(safeRelPath('\\windows\\system32'), null);
    assert.equal(safeRelPath('C:/Windows/win.ini'), null);
    assert.equal(safeRelPath('C:\\Windows'), null);
    assert.equal(safeRelPath('repo/../escape.txt'), null);
    assert.equal(safeRelPath('repo/a/../b.txt'), null);
    assert.equal(safeRelPath('repo'), null);
    assert.equal(safeRelPath(''), null);
    assert.equal(safeRelPath('/'), null);
});

test('isPreserved 按精确路径或目录前缀匹配', () => {
    const preserve = ['src/content', 'AGENTS.md'];
    assert.equal(isPreserved('src/content/blog/a.md', preserve), true);
    assert.equal(isPreserved('src/content', preserve), true);
    assert.equal(isPreserved('AGENTS.md', preserve), true);
    assert.equal(isPreserved('src/content2/a.md', preserve), false);
    assert.equal(isPreserved('AGENTS.md/extra', preserve), true);
    assert.equal(isPreserved('src/config.ts', preserve), false);
    assert.equal(isPreserved('anything', []), false);
});

test('gitBlobHash / blobMatches / sameContent 容忍 CRLF 行尾差异', () => {
    const lf = Buffer.from('hello\n', 'utf8');
    const crlf = Buffer.from('hello\r\n', 'utf8');
    assert.equal(gitBlobHash(lf), 'ce013625030ba8dba906f756967f9e9ca394464a');
    assert.equal(
        gitBlobHash(lf),
        createHash('sha1').update('blob 6\u0000').update(lf).digest('hex'),
    );
    assert.notEqual(gitBlobHash(crlf), gitBlobHash(lf));
    assert.equal(gitBlobHash(crlf, { normalize: true }), gitBlobHash(lf));
    assert.equal(blobMatches(lf, gitBlobHash(lf)), true);
    assert.equal(blobMatches(crlf, gitBlobHash(lf)), true);
    assert.equal(blobMatches(crlf, gitBlobHash(crlf)), true);
    assert.equal(blobMatches(Buffer.from('other\n'), gitBlobHash(lf)), false);
    assert.equal(sameContent(lf, Buffer.from('hello\n')), true);
    assert.equal(sameContent(lf, crlf), true);
    assert.equal(sameContent(crlf, lf), true);
    assert.equal(sameContent(lf, Buffer.from('hellO\n')), false);
    assert.equal(sameContent(Buffer.from('a\rb'), Buffer.from('a\nb')), false);
});

test('planChanges 区分新增 / 修改 / 相同 / 保留 / 删除，并容忍 CRLF 与跳过目录', async (t) => {
    const temp = await tempDir(t, 'momo-plan-');
    const sourceDir = join(temp, 'source');
    const root = join(temp, 'root');
    const preserve = ['keep', 'single.txt', 'my/custom.txt'];
    const skip = ['node_modules', 'dist', '.astro', '.backup', '.git', '.github', '.momo'];

    const sourceFiles = {
        'new.txt': 'new file',
        'mod.txt': 'template mod',
        'same.txt': 'same\n',
        'keep/a.txt': 'template keep',
        'single.txt': 'template single',
        'my/custom.txt': 'template custom',
        'node_modules/pkg/index.js': 'template nm',
        'dist/index.html': '<html>',
        '.astro/types.d.ts': 'types',
        '.backup/old/file.txt': 'old backup',
        '.git/config': '[core]',
        '.github/workflows/ci.yml': 'name: ci',
        '.momo/manifest.json': '{}',
        '.momo-release.json': '{"version":"1"}',
    };
    await writeFiles(sourceDir, sourceFiles);
    await writeFiles(root, {
        'new.txt': 'local different? no, must not exist',
    });
    await rm(join(root, 'new.txt'));
    await writeFiles(root, {
        'mod.txt': 'local old',
        'same.txt': 'same\r\n',
        'keep/a.txt': 'user keep',
        'single.txt': 'user single',
        'my/custom.txt': 'user custom',
        'gone.txt': 'template old',
        'src/deleted.txt': 'old file',
        'keep/old.txt': 'template old keep',
        'node_modules/old.js': 'local node module',
        '.momo/state.json': '{}',
        '.github/workflows/old.yml': 'name: old',
        '.momo-release.json': '{"version":"old"}',
        'templatedir/child.txt': 'child',
        'user-added.txt': 'mine',
    });

    const previous = [
        'gone.txt',
        'src/deleted.txt',
        'keep/old.txt',
        'my/custom.txt',
        'node_modules/old.js',
        '.momo/state.json',
        '.github/workflows/old.yml',
        '.momo-release.json',
        'previous-missing.txt',
        'templatedir',
        '/absolute.txt',
        '../escape.txt',
    ];
    const expectedFiles = Object.keys(sourceFiles)
        .filter((rel) => !(
            rel === '.momo-release.json' ||
            skip.some((dir) => rel === dir || rel.startsWith(`${dir}/`))
        ))
        .sort();

    const plan = await planChanges(sourceDir, { root, preserve, skip, previous });
    assert.deepEqual(plan.files, expectedFiles);
    assert.equal(plan.total, expectedFiles.length);
    assert.deepEqual(plan.added, ['new.txt']);
    assert.deepEqual(plan.modified, ['mod.txt']);
    assert.deepEqual(plan.same, ['same.txt']);
    assert.deepEqual(plan.preserved, ['keep/a.txt', 'my/custom.txt', 'single.txt']);
    assert.deepEqual(plan.removed, ['gone.txt', 'src/deleted.txt']);
});

test('compareTree 按 blob 哈希比对并只删除上一版清单里的普通文件', async (t) => {
    const root = await tempDir(t, 'momo-tree-');
    await writeFiles(root, {
        'same.txt': 'remote same\r\n',
        'modified.txt': 'local old\n',
        'keep/local.txt': 'user local\n',
        'gone.txt': 'template gone\n',
        'keep/old.txt': 'template keep old\n',
        'skipdir/old.txt': 'skipped old\n',
        'templatedir/child.txt': 'child\n',
        'user-added.txt': 'user content\n',
        'node_modules/pkg.js': 'local pkg\n',
    });

    const entry = (path, content) => ({ path, sha: gitBlobHash(Buffer.from(content, 'utf8')), size: Buffer.byteLength(content) });
    const entries = [
        entry('same.txt', 'remote same\n'),
        entry('modified.txt', 'remote new\n'),
        entry('added.txt', 'remote added\n'),
        entry('keep/local.txt', 'remote template\n'),
        entry('skipdir/file.txt', 'skipped remote\n'),
        entry('node_modules/remote.js', 'remote module\n'),
        entry('.momo-release.json', '{}'),
    ];
    const previous = [
        'gone.txt',
        'keep/old.txt',
        'skipdir/old.txt',
        'previous-missing.txt',
        'templatedir',
        '/absolute.txt',
        '../escape.txt',
    ];

    const result = await compareTree(entries, {
        root,
        preserve: ['keep'],
        skip: ['skipdir', 'node_modules', '.momo-release.json'],
        previous,
    });
    assert.deepEqual(result.files, ['added.txt', 'keep/local.txt', 'modified.txt', 'same.txt']);
    assert.equal(result.total, 4);
    assert.deepEqual(result.added, ['added.txt']);
    assert.deepEqual(result.modified, ['modified.txt']);
    assert.deepEqual(result.same, ['same.txt']);
    assert.deepEqual(result.preserved, ['keep/local.txt']);
    assert.deepEqual(result.removed, ['gone.txt']);
});

test('verifyTree 校验解压目录里的文件是否与远端哈希一致', async (t) => {
    const dir = await tempDir(t, 'momo-verify-');
    const content = 'verified content\n';
    const sha = gitBlobHash(Buffer.from(content));
    await writeFiles(dir, { 'repo/file.txt': content });
    const entries = [{ path: 'repo/file.txt', sha, size: content.length }];
    assert.equal(await verifyTree(dir, entries), null);

    const badEntries = [{ path: 'repo/file.txt', sha: gitBlobHash(Buffer.from('different')), size: 9 }];
    assert.match(String(await verifyTree(dir, badEntries)), /repo\/file\.txt/);
    assert.match(String(await verifyTree(dir, [{ path: 'repo/missing.txt', sha, size: 1 }])), /repo\/missing\.txt/);
});
