import test from 'node:test';
import assert from 'node:assert/strict';

import {
    HttpError,
    MemosPager,
    createPagerState,
    normalizeMemo,
} from '../src/utils/memos/pager.ts';

function publicMemo(id, created, extra = {}) {
    return {
        name: `memos/${id}`,
        content: `memo ${id}`,
        createTime: new Date(created).toISOString(),
        visibility: 'PUBLIC',
        ...extra,
    };
}

test('initial load requests only the first page', async () => {
    const calls = [];
    const request = async (token, withFilter) => {
        calls.push({ token, withFilter });
        if (token === '') {
            return {
                memos: [publicMemo('b', 2000), publicMemo('a', 1000)],
                next: 'page-2',
            };
        }
        throw new Error('second page must not be fetched automatically');
    };

    const pager = new MemosPager({
        request,
        maxPages: 5,
        filter: 'visibility == "PUBLIC"',
    });
    const first = await pager.loadNext();

    assert.deepEqual(calls, [{ token: '', withFilter: true }]);
    assert.deepEqual(first.added.map((memo) => memo.id), ['b', 'a']);
    assert.equal(first.pages, 1);
    assert.equal(first.done, false);
    assert.equal(pager.canLoadMore, true);
    assert.equal(pager.cachedPages().length, 1);
    assert.deepEqual(pager.items.map((memo) => memo.id), ['b', 'a']);
});

test('loadNext follows nextPageToken and requests one page at a time', async () => {
    const calls = [];
    const request = async (token) => {
        calls.push(token);
        if (!token) return { memos: [publicMemo('c', 3000)], next: 'p2' };
        if (token === 'p2') return { memos: [publicMemo('b', 2000)], next: 'p3' };
        if (token === 'p3') return { memos: [publicMemo('a', 1000)], next: '' };
        throw new Error(`unexpected token: ${token}`);
    };

    const pager = new MemosPager({ request, maxPages: 5, filter: 'x' });
    await pager.loadNext();
    assert.deepEqual(calls, ['']);
    await pager.loadNext();
    assert.deepEqual(calls, ['', 'p2']);
    const last = await pager.loadNext();

    assert.deepEqual(calls, ['', 'p2', 'p3']);
    assert.deepEqual(last.added.map((memo) => memo.id), ['a']);
    assert.deepEqual(last.items.map((memo) => memo.id), ['c', 'b', 'a']);
    assert.equal(last.done, true);
    assert.equal(pager.canLoadMore, false);
    assert.equal(pager.cachedPages().length, 3);
});

test('maxPages stops pagination and further loadNext calls make no request', async () => {
    let requests = 0;
    const request = async () => {
        requests++;
        return {
            memos: [publicMemo(`m${requests}`, 10_000 - requests)],
            next: `p${requests + 1}`,
        };
    };
    const pager = new MemosPager({ request, maxPages: 2, filter: 'x' });

    await pager.loadNext();
    await pager.loadNext();
    assert.equal(requests, 2);
    assert.equal(pager.done, true);
    assert.equal(pager.canLoadMore, false);

    const third = await pager.loadNext();
    assert.equal(requests, 2);
    assert.deepEqual(third.added, []);
    assert.equal(third.done, true);
    assert.equal(pager.cachedPages().length, 2);
});

test('a repeated nextPageToken stops pagination', async () => {
    const calls = [];
    const request = async (token) => {
        calls.push(token);
        if (!token) return { memos: [publicMemo('b', 2000)], next: 'repeat' };
        return { memos: [publicMemo('a', 1000)], next: 'repeat' };
    };
    const pager = new MemosPager({ request, maxPages: 10, filter: 'x' });

    await pager.loadNext();
    await pager.loadNext();
    assert.deepEqual(calls, ['', 'repeat']);
    assert.equal(pager.done, true);
    assert.equal(pager.canLoadMore, false);

    const third = await pager.loadNext();
    assert.equal(third.pages, 2);
    assert.deepEqual(calls, ['', 'repeat']);
});

test('shared cache renders loaded pages without requests and only fetches the next page', async () => {
    const state = createPagerState({ filter: 'x' });
    const firstCalls = [];
    const first = new MemosPager({
        request: async (token) => {
            firstCalls.push(token);
            if (!token) return { memos: [publicMemo('c', 3000)], next: 'p2' };
            throw new Error('only the first page should be requested');
        },
        maxPages: 5,
        filter: 'x',
        state,
    });
    await first.loadNext();
    assert.deepEqual(firstCalls, ['']);

    const cached = new MemosPager({
        request: async () => {
            throw new Error('cached pages must not be refetched');
        },
        maxPages: 5,
        filter: 'x',
        state,
    });
    assert.equal(cached.started, true);
    assert.equal(cached.cachedPages().length, 1);
    assert.deepEqual(cached.items.map((memo) => memo.id), ['c']);
    assert.equal(cached.canLoadMore, true);

    const secondCalls = [];
    const second = new MemosPager({
        request: async (token) => {
            secondCalls.push(token);
            return { memos: [publicMemo('b', 2000)], next: '' };
        },
        maxPages: 5,
        filter: 'x',
        state,
    });
    const result = await second.loadNext();

    assert.deepEqual(secondCalls, ['p2']);
    assert.deepEqual(result.added.map((memo) => memo.id), ['b']);
    assert.deepEqual(result.items.map((memo) => memo.id), ['c', 'b']);
    assert.equal(result.done, true);
    assert.equal(first.cachedPages().length, 2);
    assert.deepEqual(first.items.map((memo) => memo.id), ['c', 'b']);
});

test('filter 400 falls back to an unfiltered request and keeps only PUBLIC memos', async () => {
    const calls = [];
    const request = async (token, withFilter) => {
        calls.push({ token, withFilter });
        if (withFilter) throw new HttpError(400);
        if (!token) {
            return {
                memos: [
                    publicMemo('public', 2000),
                    { ...publicMemo('private', 1000), visibility: 'PRIVATE' },
                ],
                next: 'p2',
            };
        }
        return {
            memos: [
                publicMemo('public-2', 900),
                { ...publicMemo('private-2', 800), visibility: 'PRIVATE' },
            ],
            next: '',
        };
    };
    const pager = new MemosPager({
        request,
        maxPages: 5,
        filter: 'visibility == "PUBLIC"',
    });

    const first = await pager.loadNext();
    assert.deepEqual(calls, [
        { token: '', withFilter: true },
        { token: '', withFilter: false },
    ]);
    assert.deepEqual(first.added.map((memo) => memo.id), ['public']);
    assert.equal(pager.clientFilterPublic, true);
    assert.equal(pager.cachedPages().length, 1);

    const second = await pager.loadNext();
    assert.deepEqual(calls.at(-1), { token: 'p2', withFilter: false });
    assert.deepEqual(second.added.map((memo) => memo.id), ['public-2']);
    assert.equal(second.done, true);
});

test('normalization drops archived / empty / timeless memos and dedupes by id', async () => {
    const request = async (token) => {
        if (!token) {
            return {
                memos: [
                    publicMemo('old', Date.parse('2024-01-01T00:00:00Z')),
                    publicMemo('new', Date.parse('2024-03-01T00:00:00Z')),
                    publicMemo('new', Date.parse('2024-03-01T00:00:00Z')),
                    {
                        ...publicMemo('archived', Date.parse('2024-04-01T00:00:00Z')),
                        state: 'ARCHIVED',
                    },
                    { ...publicMemo('blank', Date.parse('2024-04-01T00:00:00Z')), content: '   ' },
                    { name: 'memos/no-time', content: 'no time' },
                    publicMemo('mid', Date.parse('2024-02-01T00:00:00Z')),
                ],
                next: 'p2',
            };
        }
        return {
            memos: [
                publicMemo('old', Date.parse('2024-01-01T00:00:00Z')),
                publicMemo('older', Date.parse('2023-01-01T00:00:00Z')),
                { name: 'memos/seconds', content: 'seconds', createdTs: 1_600_000_000 },
            ],
            next: '',
        };
    };
    const pager = new MemosPager({ request, maxPages: 5, filter: 'x' });

    const first = await pager.loadNext();
    assert.deepEqual(first.added.map((memo) => memo.id), ['new', 'mid', 'old']);

    const second = await pager.loadNext();
    assert.deepEqual(second.added.map((memo) => memo.id), ['older', 'seconds']);
    assert.deepEqual(second.items.map((memo) => memo.id), [
        'new',
        'mid',
        'old',
        'older',
        'seconds',
    ]);
    assert.equal(second.done, true);
});

test('normalizeMemo handles archive, blank content, missing time and timestamp units', () => {
    assert.equal(
        normalizeMemo({
            name: 'memos/a',
            content: 'x',
            state: 'ARCHIVED',
            createTime: '2024-01-01T00:00:00Z',
        }),
        null,
    );
    assert.equal(
        normalizeMemo({
            name: 'memos/a',
            content: '   ',
            createTime: '2024-01-01T00:00:00Z',
        }),
        null,
    );
    assert.equal(normalizeMemo({ name: 'memos/a', content: 'x' }), null);
    assert.deepEqual(
        normalizeMemo({
            name: 'memos/a',
            content: ' hi ',
            createTime: '2024-01-01T00:00:00Z',
        }),
        { id: 'a', content: 'hi', created: Date.parse('2024-01-01T00:00:00Z') },
    );
    assert.deepEqual(
        normalizeMemo({ name: 'memos/b', content: 'x', createdTs: 1_600_000_000 }),
        { id: 'b', content: 'x', created: 1_600_000_000_000 },
    );
    assert.deepEqual(
        normalizeMemo({ id: 'memos/c', content: 'x', create_time: '2024-02-01T00:00:00Z' }),
        { id: 'c', content: 'x', created: Date.parse('2024-02-01T00:00:00Z') },
    );
});

test('a later page may contain a newer memo; accumulated items stay newest first', async () => {
    const request = async (token) => {
        if (!token) return { memos: [publicMemo('older', 1000)], next: 'p2' };
        return { memos: [publicMemo('newer', 3000)], next: '' };
    };
    const pager = new MemosPager({ request, maxPages: 5, filter: 'x' });
    await pager.loadNext();
    const second = await pager.loadNext();
    assert.deepEqual(second.added.map((memo) => memo.id), ['newer']);
    assert.deepEqual(second.items.map((memo) => memo.id), ['newer', 'older']);
});

test('a failed page keeps earlier pages and can be retried', async () => {
    let fail = true;
    const calls = [];
    const request = async (token) => {
        calls.push(token);
        if (!token) return { memos: [publicMemo('a', 2000)], next: 'p2' };
        if (fail) {
            fail = false;
            throw new HttpError(500);
        }
        return { memos: [publicMemo('b', 1000)], next: '' };
    };
    const pager = new MemosPager({ request, maxPages: 5, filter: 'x' });
    await pager.loadNext();

    await assert.rejects(
        pager.loadNext(),
        (error) => error instanceof HttpError && error.status === 500,
    );
    assert.equal(pager.cachedPages().length, 1);
    assert.equal(pager.items.length, 1);
    assert.equal(pager.canLoadMore, true);

    const result = await pager.loadNext();
    assert.deepEqual(result.added.map((memo) => memo.id), ['b']);
    assert.equal(pager.cachedPages().length, 2);
    assert.deepEqual(calls, ['', 'p2', 'p2']);
    assert.equal(result.done, true);
});
