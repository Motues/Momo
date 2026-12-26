import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, pbkdf2Sync } from 'node:crypto';
import {
    encrypt,
    encryptBlocks,
    escapeJsonForScript,
    readStats,
    titleLeaked,
} from '../script/build/encrypt-private-posts.mjs';
import {
    GUARD_LOCK_AT,
    base64ToBytes,
    bytesToBase64,
    clearPasswordFailures,
    decryptWithKey,
    deriveKeyBits,
    importAesKey,
    parsePayload,
    passwordLockRemaining,
    registerPasswordFailure,
} from '../src/utils/private/privatePostClient.ts';

function decryptNode(payload, password) {
    const key = pbkdf2Sync(password.normalize('NFC'), Buffer.from(payload.salt, 'base64'), payload.iter, 32, 'sha256');
    const data = Buffer.from(payload.ct, 'base64');
    const tag = data.subarray(data.length - 16);
    const body = data.subarray(0, data.length - 16);
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(payload.iv, 'base64'));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
}

test('encrypt 生成 AES-256-GCM 载荷，可用 Node 与 WebCrypto 解密', async () => {
    const plain = '私密正文 <p>hello</p>\n';
    const password = 'p@sswörd-密码';
    const payload = encrypt(plain, password);
    assert.equal(payload.v, 1);
    assert.ok(Number.isInteger(payload.iter) && payload.iter >= 100_000 && payload.iter <= 2_000_000);
    assert.equal(base64ToBytes(payload.salt).length, 16);
    assert.equal(base64ToBytes(payload.iv).length, 12);
    assert.ok(base64ToBytes(payload.ct).length > 16);
    assert.equal(decryptNode(payload, password), plain);
    assert.throws(() => decryptNode(payload, 'wrong-password'));

    const parsed = parsePayload(JSON.stringify(payload));
    assert.deepEqual(parsed, payload);
    const webKey = await importAesKey(await deriveKeyBits(password, parsed));
    assert.equal(await decryptWithKey(parsed, webKey), plain);
    const wrongKey = await importAesKey(await deriveKeyBits('wrong-password', parsed));
    await assert.rejects(() => decryptWithKey(parsed, wrongKey));

    // NFC / NFD 等价的密码得到同一密钥
    const nfd = encrypt('nfc', 'e\u0301');
    assert.equal(decryptNode(nfd, '\u00e9'), 'nfc');

    const other = encrypt(plain, password);
    assert.notEqual(other.salt, payload.salt);
    assert.notEqual(other.iv, payload.iv);
    assert.notEqual(other.ct, payload.ct);
});

test('escapeJsonForScript 转义 < 且保持 JSON 可解析', () => {
    const source = JSON.stringify({ text: '</script><script>x</script>', nested: '<b>' });
    const escaped = escapeJsonForScript(source);
    assert.equal(escaped.includes('<'), false);
    assert.match(escaped, /\\u003c/);
    assert.deepEqual(JSON.parse(escaped), JSON.parse(source));
    assert.equal(escapeJsonForScript('{"a":1}'), '{"a":1}');
});

test('titleLeaked 只检查标题槽位并处理 HTML 转义 / 短标题', () => {
    const title = 'Private Secret Title';
    assert.equal(titleLeaked(`<title>${title}</title>`, title), true);
    assert.equal(titleLeaked(`<meta property="og:title" content="${title}">`, title), true);
    assert.equal(titleLeaked(`<script type="application/ld+json">{"headline": "${title}"}</script>`, title), true);
    assert.equal(titleLeaked(`<h1 class="post">${title}</h1>`, title), true);
    assert.equal(titleLeaked(`<p>${title}</p>`, title), false);
    assert.equal(titleLeaked(`<meta name="description" content="${title}">`, title), false);
    assert.equal(titleLeaked('<title>Other Title</title>', title), false);

    const escapedTitle = 'A & B < C';
    assert.equal(titleLeaked('<h1>A &amp; B &lt; C</h1>', escapedTitle), true);
    assert.equal(titleLeaked('<title>abc</title>', 'abc'), false);
    assert.equal(titleLeaked('<title>abcd</title>', 'abcd'), true);
    assert.equal(titleLeaked('<h1>真实标题</h1>', '真实标题'), true);
});

test('readStats 读取 root 上的真实字数与阅读时间', () => {
    assert.deepEqual(
        readStats('<div data-private-post data-private-words="123" data-private-minutes="4" class="x">'),
        { words: 123, minutes: 4 },
    );
    assert.deepEqual(
        readStats('<div data-private-words="0" data-private-minutes="0">'),
        { words: 0, minutes: 0 },
    );
});

test('encryptBlocks 把正文块替换成密文载荷并移除密码属性', () => {
    const password = 'block secret';
    const key = Buffer.from(password, 'utf8').toString('base64');
    const body = '<p>secret body <strong>inside</strong></p>';
    const html =
        '<p>before</p>' +
        `<momo-encrypt class="private-block" data-private-block="" data-private-block-key="${key}" data-search-ignore="">` +
        '<div class="private-block-bar"><form data-private-block-form=""><input name="password"></form></div>' +
        '<p class="private-block-error" data-private-block-error=""></p>' +
        '<momo-encrypt-body data-private-block-body="" hidden="">' + body + '</momo-encrypt-body>' +
        '<noscript><p class="private-block-noscript">need js</p></noscript>' +
        '</momo-encrypt>' +
        '<p>after</p>';

    const result = encryptBlocks(html, 'private/page.html');
    assert.ok(result);
    assert.equal(result.count, 1);
    assert.equal(result.html.includes(key), false);
    assert.equal(result.html.includes('data-private-block-key'), false);
    assert.equal(result.html.includes('secret body'), false);
    assert.equal(result.html.includes('before</p>'), true);
    assert.equal(result.html.includes('<p>after</p>'), true);
    assert.match(result.html, /data-private-block-payload/);

    const match = result.html.match(/<script type="application\/json" data-private-block-payload>([\s\S]*?)<\/script>/);
    assert.ok(match);
    assert.equal(match[1].includes('<'), false);
    const payload = JSON.parse(match[1]);
    assert.equal(decryptNode(payload, password), body);

    assert.equal(encryptBlocks('<p>no blocks here</p>', 'public/page.html'), null);
});

test('parsePayload 接受合法载荷并拒绝畸形版本 / 迭代次数 / salt / iv / ct', () => {
    const salt = Buffer.alloc(16, 1).toString('base64');
    const iv = Buffer.alloc(12, 2).toString('base64');
    const ct = Buffer.alloc(17, 3).toString('base64');
    const base = { v: 1, iter: 600_000, salt, iv, ct };
    assert.deepEqual(parsePayload(JSON.stringify(base)), base);
    assert.deepEqual(parsePayload(JSON.stringify({ ...base, iter: 100_000 })), { ...base, iter: 100_000 });
    assert.deepEqual(parsePayload(JSON.stringify({ ...base, iter: 2_000_000, extra: true })), { ...base, iter: 2_000_000 });
    assert.deepEqual(parsePayload(JSON.stringify({ ...base, extra: true })), base);

    const malformed = [
        null,
        undefined,
        '',
        '{bad json',
        'null',
        '[]',
        JSON.stringify({ ...base, v: 2 }),
        JSON.stringify({ ...base, v: '1' }),
        JSON.stringify({ ...base, iter: 99_999 }),
        JSON.stringify({ ...base, iter: 2_000_001 }),
        JSON.stringify({ ...base, iter: 100_000.5 }),
        JSON.stringify({ ...base, iter: '600000' }),
        JSON.stringify({ ...base, salt: 123 }),
        JSON.stringify({ ...base, iv: null }),
        JSON.stringify({ ...base, ct: {} }),
        JSON.stringify({ ...base, salt: '!!!!' }),
        JSON.stringify({ ...base, salt: Buffer.alloc(15, 1).toString('base64') }),
        JSON.stringify({ ...base, iv: Buffer.alloc(11, 2).toString('base64') }),
        JSON.stringify({ ...base, ct: Buffer.alloc(16, 3).toString('base64') }),
        JSON.stringify({ ...base, ct: '' }),
    ];
    for (const raw of malformed) assert.equal(parsePayload(raw), null, String(raw));
    assert.deepEqual(parsePayload(JSON.stringify({ ...base, ct: Buffer.alloc(17, 3).toString('base64') })), base);
});

test('base64 辅助函数往返大字节数组', () => {
    const bytes = new Uint8Array(70_000);
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = i % 256;
    const encoded = bytesToBase64(bytes);
    assert.deepEqual(base64ToBytes(encoded), bytes);
    assert.equal(bytesToBase64(new Uint8Array()), '');
});

test('passwordLockRemaining / registerPasswordFailure / clearPasswordFailures 按次数升级与重置', () => {
    assert.equal(GUARD_LOCK_AT, 3);
    const id = `lock-${Date.now()}-${Math.random()}`;
    const base = 1_700_000_000_000;

    assert.equal(passwordLockRemaining(id, base), 0);
    assert.deepEqual(registerPasswordFailure(id, base), { failures: 1, lockedForMs: 0 });
    assert.deepEqual(registerPasswordFailure(id, base + 1), { failures: 2, lockedForMs: 0 });
    assert.equal(passwordLockRemaining(id, base + 2), 0);

    assert.deepEqual(registerPasswordFailure(id, base + 2), { failures: 3, lockedForMs: 30_000 });
    assert.equal(passwordLockRemaining(id, base + 1002), 29_000);
    assert.equal(passwordLockRemaining(id, base + 2 + 30_000), 0);

    assert.deepEqual(registerPasswordFailure(id, base + 1003), { failures: 4, lockedForMs: 60_000 });
    assert.equal(passwordLockRemaining(id, base + 2003), 59_000);
    assert.deepEqual(registerPasswordFailure(id, base + 2004), { failures: 5, lockedForMs: 120_000 });

    clearPasswordFailures(id, base + 3000);
    assert.equal(passwordLockRemaining(id, base + 3000), 0);
    assert.deepEqual(registerPasswordFailure(id, base + 3001), { failures: 1, lockedForMs: 0 });

    // 单次锁定上限 1 小时
    const capId = `cap-${Date.now()}-${Math.random()}`;
    let last;
    for (let i = 1; i <= 15; i += 1) last = registerPasswordFailure(capId, base + i);
    assert.equal(last.lockedForMs, 3_600_000);

    // 24 小时没有新的错误就重新计数
    const staleId = `stale-${Date.now()}-${Math.random()}`;
    registerPasswordFailure(staleId, base);
    registerPasswordFailure(staleId, base + 1);
    registerPasswordFailure(staleId, base + 2);
    const staleNow = base + 2 + 24 * 60 * 60 * 1000 + 1;
    assert.equal(passwordLockRemaining(staleId, staleNow), 0);
    assert.deepEqual(registerPasswordFailure(staleId, staleNow), { failures: 1, lockedForMs: 0 });
});
