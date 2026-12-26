import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    BUILTIN_MIRRORS,
    DIRECT_SOURCE,
    SourceError,
    isGzip,
    looksLikeArchive,
    looksLikeErrorPage,
    looksLikeHtml,
    mirrorMode,
    sourceLabel,
    sourcePool,
    toSource,
} from '../script/momo/mirrors.js';

test('toSource 补协议与结尾斜杠，无效值返回 null', () => {
    assert.deepEqual(toSource('https://gh-proxy.com/'), {
        name: 'gh-proxy.com',
        prefix: 'https://gh-proxy.com/',
    });
    assert.deepEqual(toSource('gh-proxy.com'), {
        name: 'gh-proxy.com',
        prefix: 'https://gh-proxy.com/',
    });
    assert.deepEqual(toSource('http://localhost:8080/gh'), {
        name: 'localhost:8080/gh',
        prefix: 'http://localhost:8080/gh/',
    });
    assert.deepEqual(toSource('  https://mirror.example.com/a/b///  '), {
        name: 'mirror.example.com/a/b',
        prefix: 'https://mirror.example.com/a/b/',
    });
    assert.equal(toSource(''), null);
    assert.equal(toSource('   '), null);
    assert.equal(toSource(null), null);
    assert.equal(toSource('http://'), null);
    assert.equal(toSource('not a url with spaces'), null);
});

test('mirrorMode 区分 auto / direct / custom', () => {
    assert.deepEqual(mirrorMode(''), { mode: 'auto', custom: [] });
    assert.deepEqual(mirrorMode(undefined), { mode: 'auto', custom: [] });
    assert.deepEqual(mirrorMode('auto'), { mode: 'auto', custom: [] });
    assert.deepEqual(mirrorMode('AUTO'), { mode: 'auto', custom: [] });
    for (const value of ['direct', 'off', 'none', 'false', '0', ' DIRECT ']) {
        assert.deepEqual(mirrorMode(value), { mode: 'direct', custom: [] }, value);
    }

    const custom = mirrorMode('gh-proxy.com, https://ghproxy.net/');
    assert.equal(custom.mode, 'custom');
    assert.deepEqual(custom.custom, [
        { name: 'gh-proxy.com', prefix: 'https://gh-proxy.com/' },
        { name: 'ghproxy.net', prefix: 'https://ghproxy.net/' },
    ]);

    assert.deepEqual(mirrorMode('only-valid.example/x ghproxy.net'), {
        mode: 'custom',
        custom: [
            { name: 'only-valid.example/x', prefix: 'https://only-valid.example/x/' },
            { name: 'ghproxy.net', prefix: 'https://ghproxy.net/' },
        ],
    });
    assert.deepEqual(mirrorMode('http://'), { mode: 'auto', custom: [] });
});

test('sourcePool 保持优先级、去重并总是以直连兜底', () => {
    const direct = sourcePool({ mode: 'direct', custom: [] });
    assert.deepEqual(direct, [DIRECT_SOURCE]);

    const auto = sourcePool({ mode: 'auto', custom: [] });
    assert.equal(auto.length, BUILTIN_MIRRORS.length + 1);
    assert.deepEqual(auto.slice(0, BUILTIN_MIRRORS.length), BUILTIN_MIRRORS);
    assert.equal(auto.at(-1), DIRECT_SOURCE);
    assert.equal(new Set(auto.map((source) => source.prefix)).size, auto.length);

    const custom = sourcePool(mirrorMode('ghproxy.net, custom.example/mirror'));
    assert.equal(custom[0].name, 'ghproxy.net');
    assert.equal(custom[1].prefix, 'https://custom.example/mirror/');
    assert.equal(custom.at(-1), DIRECT_SOURCE);
    assert.equal(new Set(custom.map((source) => source.prefix)).size, custom.length);
    const deduped = custom.filter((source) => source.prefix === 'https://ghproxy.net/');
    assert.equal(deduped.length, 1);

    const overlapping = sourcePool(mirrorMode(BUILTIN_MIRRORS[0].prefix.replace(/\/$/, '')));
    assert.equal(overlapping.filter((source) => source.prefix === BUILTIN_MIRRORS[0].prefix).length, 1);
    assert.equal(overlapping.filter((source) => source.prefix === DIRECT_SOURCE.prefix).length, 1);
});

test('内容类型判断：gzip / HTML 错误页 / JSON 错误 / tar 头', () => {
    assert.equal(isGzip(Buffer.from([0x1f, 0x8b, 0x08])), true);
    assert.equal(isGzip(Buffer.from([0x1f, 0x8b])), false);
    assert.equal(isGzip(Buffer.from('plain text')), false);

    assert.equal(looksLikeHtml(Buffer.from('<!DOCTYPE html><html>')), true);
    assert.equal(looksLikeHtml(Buffer.from('\uFEFF  <html lang="zh">')), true);
    assert.equal(looksLikeHtml(Buffer.from('<?xml version="1.0"?><error/>')), true);
    assert.equal(looksLikeHtml(Buffer.from('<div>not html root</div>')), false);
    assert.equal(looksLikeHtml(Buffer.from('{"message":"Not Found"}')), false);
    assert.equal(looksLikeHtml(Buffer.alloc(0)), false);

    assert.equal(looksLikeErrorPage(Buffer.from('<!doctype html>')), true);
    assert.equal(looksLikeErrorPage(Buffer.from('\uFEFF  [{"error":"rate limited"}]')), true);
    assert.equal(looksLikeErrorPage(Buffer.from('  {"message":"bad"}')), true);
    assert.equal(looksLikeErrorPage(Buffer.from('plain text')), false);

    assert.equal(looksLikeArchive(Buffer.from([0x1f, 0x8b, 0x08, 0x00])), true);
    assert.equal(looksLikeArchive(Buffer.from('\uFEFF{"message":"bad"}')), false);
    assert.equal(looksLikeArchive(Buffer.from('<!DOCTYPE html>')), false);
    assert.equal(looksLikeArchive(Buffer.from('repo-main/package.json\0\0')), true);
    assert.equal(looksLikeArchive(Buffer.from([0x00, 0x01, 0xff, 0x41])), false);
});

test('SourceError 与 sourceLabel 保留错误种类和展示名', () => {
    const network = new SourceError('boom');
    assert.equal(network.name, 'SourceError');
    assert.equal(network.kind, 'network');
    assert.equal(network.status, 0);
    const http = new SourceError('HTTP 404', { kind: 'http', status: 404 });
    assert.equal(http.kind, 'http');
    assert.equal(http.status, 404);
    assert.equal(sourceLabel(DIRECT_SOURCE), sourceLabel(DIRECT_SOURCE.name));
    assert.equal(sourceLabel({ name: 'mirror.example' }), 'mirror.example');
    assert.equal(sourceLabel(''), '');
});
