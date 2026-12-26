import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { CONTENT_PATHS, USER_CONFIG_PATHS } from '../script/momo/lib.js';
import { ALWAYS_SKIP, DEFAULT_KEEP } from '../script/momo/commands/update.js';
import { compareTree, gitBlobHash, planChanges } from '../script/momo/release.js';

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

test('update 的保留与跳过规则常量保持预期内容', () => {
    assert.deepEqual(DEFAULT_KEEP, [
        ...CONTENT_PATHS,
        ...USER_CONFIG_PATHS,
        'AGENTS.md',
        'cms/AGENTS.md',
        '.env',
        '.env.local',
        '.env.production',
    ]);
    for (const rel of ['src/content', 'src/assets', 'public', 'src/config.ts', 'AGENTS.md', 'cms/AGENTS.md']) {
        assert.ok(DEFAULT_KEEP.includes(rel), rel);
    }
    for (const dir of ['node_modules', 'dist', '.astro', '.backup', '.git', '.github', '.momo']) {
        assert.ok(ALWAYS_SKIP.includes(dir), dir);
    }
    assert.equal(new Set(ALWAYS_SKIP).size, ALWAYS_SKIP.length);
});

test('planChanges 按 update 规则保留用户内容并跳过构建 / 仓库目录', async (t) => {
    const temp = await tempDir(t, 'momo-update-plan-');
    const sourceDir = join(temp, 'source');
    const root = join(temp, 'root');
    const preserve = [...DEFAULT_KEEP, 'src/components/Header.astro'];
    const skip = ALWAYS_SKIP;

    const sourceFiles = {
        // 模板里的用户内容：本地已改，必须保留
        'src/content/blog/post.md': 'template post',
        'src/assets/logo.svg': 'template logo',
        'public/favicon.svg': 'template favicon',
        'src/config.ts': 'template config',
        'AGENTS.md': 'template agents',
        'cms/AGENTS.md': 'template cms agents',
        '.env': 'TEMPLATE=1',
        '.env.local': 'TEMPLATE_LOCAL=1',
        '.env.production': 'TEMPLATE_PROD=1',
        'src/components/Header.astro': 'template header',
        // 普通模板文件
        'src/utils/new-helper.ts': 'export const added = true;\n',
        'src/utils/modified.ts': 'export const version = 2;\n',
        'src/utils/same.ts': 'export const same = true;\n',
        // 永远跳过的目录
        '.github/workflows/ci.yml': 'name: ci',
        '.vscode/settings.json': '{}',
        '.momo/manifest.json': '{}',
        'node_modules/pkg/index.js': 'module.exports = 1;',
        'dist/index.html': '<html></html>',
        '.astro/types.d.ts': 'types',
        '.backup/update-1/old.txt': 'old',
        '.git/config': '[core]',
        '.momo-release.json': '{"version":"99.1.1"}',
    };
    await writeFiles(sourceDir, sourceFiles);
    await writeFiles(root, {
        'src/content/blog/post.md': 'my post',
        'src/assets/logo.svg': 'my logo',
        'public/favicon.svg': 'my favicon',
        'src/config.ts': 'my config',
        'AGENTS.md': 'my agents',
        'cms/AGENTS.md': 'my cms agents',
        '.env': 'MINE=1',
        '.env.local': 'MINE_LOCAL=1',
        '.env.production': 'MINE_PROD=1',
        'src/components/Header.astro': 'my header',
        'src/utils/modified.ts': 'export const version = 1;\n',
        'src/utils/same.ts': 'export const same = true;\r\n',
        // 上一版模板有、新版已删除的普通文件 -> 删除
        'src/utils/old-helper.ts': 'old helper',
        'docs/old.md': 'old docs',
        // 用户自己新增 / 属于保留目录 / 跳过目录的文件 -> 一律不动
        'src/content/blog/user-added.md': 'user added',
        'src/utils/user-added.ts': 'user added',
        'node_modules/keep.js': 'pkg',
        '.github/workflows/old.yml': 'name: old',
        '.momo/state.json': '{}',
        'README.md': 'user readme',
    });
    const previous = [
        'src/utils/old-helper.ts',
        'docs/old.md',
        'src/content/blog/removed-post.md',
        'src/components/Header.astro',
        'AGENTS.md',
        'node_modules/old.js',
        '.github/workflows/old.yml',
        '.momo/state.json',
        'user-file.md',
    ];
    await writeFiles(root, {
        'src/content/blog/removed-post.md': 'template removed post',
        'src/components/Header.astro': 'my header',
        'AGENTS.md': 'my agents',
    });

    const plan = await planChanges(sourceDir, { root, preserve, skip, previous });
    const expectedPreserved = [
        '.env',
        '.env.local',
        '.env.production',
        'AGENTS.md',
        'cms/AGENTS.md',
        'public/favicon.svg',
        'src/assets/logo.svg',
        'src/components/Header.astro',
        'src/config.ts',
        'src/content/blog/post.md',
    ];
    assert.deepEqual(plan.preserved, expectedPreserved);
    assert.deepEqual(plan.added, ['src/utils/new-helper.ts']);
    assert.deepEqual(plan.modified, ['src/utils/modified.ts']);
    assert.deepEqual(plan.same, ['src/utils/same.ts']);
    assert.deepEqual(plan.removed, ['docs/old.md', 'src/utils/old-helper.ts']);
    assert.equal(plan.files.some((rel) => rel.startsWith('node_modules/')), false);
    assert.equal(plan.files.some((rel) => rel.startsWith('.github/')), false);
    assert.equal(plan.files.some((rel) => rel.startsWith('.momo/')), false);
    assert.equal(plan.files.includes('.momo-release.json'), false);
    assert.equal(plan.files.includes('dist/index.html'), false);
});

test('compareTree 在 update 规则下保留 / 跳过 / 删除行为与 planChanges 一致', async (t) => {
    const root = await tempDir(t, 'momo-update-tree-');
    await writeFiles(root, {
        'src/content/blog/post.md': 'my post',
        'AGENTS.md': 'my agents',
        'src/utils/modified.ts': 'old version\n',
        'src/utils/same.ts': 'same content\r\n',
        'src/utils/user-added.ts': 'mine',
        'node_modules/remote.js': 'stale package file',
        '.github/workflows/old.yml': 'name: old',
        'src/utils/old-helper.ts': 'old helper',
        '.momo/state.json': '{}',
    });
    const entry = (path, content) => ({ path, sha: gitBlobHash(Buffer.from(content, 'utf8')), size: Buffer.byteLength(content) });
    const entries = [
        entry('src/content/blog/post.md', 'template post'),
        entry('AGENTS.md', 'template agents'),
        entry('src/utils/modified.ts', 'new version\n'),
        entry('src/utils/same.ts', 'same content\n'),
        entry('src/utils/added.ts', 'new file\n'),
        entry('node_modules/remote.js', 'remote package file'),
        entry('.github/workflows/ci.yml', 'name: ci'),
        entry('.momo/manifest.json', '{}'),
    ];
    const previous = [
        'src/utils/old-helper.ts',
        'src/content/blog/post.md',
        'AGENTS.md',
        'node_modules/remote.js',
        '.github/workflows/old.yml',
        '.momo/state.json',
        'missing.txt',
    ];

    const result = await compareTree(entries, { root, preserve: DEFAULT_KEEP, skip: ALWAYS_SKIP, previous });
    assert.deepEqual(result.preserved, ['src/content/blog/post.md', 'AGENTS.md']);
    assert.deepEqual(result.added, ['src/utils/added.ts']);
    assert.deepEqual(result.modified, ['src/utils/modified.ts']);
    assert.deepEqual(result.same, ['src/utils/same.ts']);
    assert.deepEqual(result.removed, ['src/utils/old-helper.ts']);
    assert.deepEqual(result.files, [
        'AGENTS.md',
        'src/content/blog/post.md',
        'src/utils/added.ts',
        'src/utils/modified.ts',
        'src/utils/same.ts',
    ].sort());
    assert.equal(result.total, 5);
});
