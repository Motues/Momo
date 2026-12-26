import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rankRelatedPosts } from '../src/utils/content/relatedPostsCore.ts';

function post(overrides = {}) {
  return {
    id: 'post',
    lang: 'zh-cn',
    title: '标题',
    description: '',
    category: undefined,
    pubDate: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

test('相关文章排除当前文章、草稿、私密文章和其它语言', () => {
  const current = post({ id: 'current', title: 'Astro 博客指南', category: '技术' });
  const candidates = [
    post({ id: 'current', title: 'Astro 博客指南' }),
    post({ id: 'draft', title: 'Astro 博客指南', draft: true }),
    post({ id: 'private', title: 'Astro 博客指南', password: 'secret' }),
    post({ id: 'other-lang', lang: 'en', title: 'Astro 博客指南' }),
    post({ id: 'ok', title: 'Astro 博客指南', pubDate: new Date('2026-02-01T00:00:00Z') }),
  ];

  const result = rankRelatedPosts(current, candidates);
  assert.deepEqual(result.map((item) => item.id), ['ok']);
});

test('同分类与标题 / 描述词重叠优先，数量不足时按时间补齐', () => {
  const current = post({
    id: 'current',
    title: 'Astro 博客搭建指南',
    description: '使用 Astro 与 Tailwind 搭建博客',
    category: '技术',
  });
  const candidates = [
    post({ id: 'old', title: '旧文章', description: '', pubDate: new Date('2024-01-01T00:00:00Z') }),
    post({
      id: 'same-category',
      title: '完全无关的标题',
      description: '',
      category: '技术',
      pubDate: new Date('2025-01-01T00:00:00Z'),
    }),
    post({
      id: 'overlap',
      title: 'Astro 博客部署',
      description: 'Tailwind 样式实践',
      category: '生活',
      pubDate: new Date('2026-03-01T00:00:00Z'),
    }),
    post({ id: 'recent', title: '最近更新', description: '', pubDate: new Date('2026-06-01T00:00:00Z') }),
  ];

  const result = rankRelatedPosts(current, candidates, 3);
  assert.equal(result.length, 3);
  assert.equal(result[0].id, 'overlap');
  assert.ok(result.some((item) => item.id === 'same-category'));
  // 没有任何重叠 / 同分类时，按发布时间从新到旧补齐
  assert.equal(result[2].id, 'recent');
  assert.ok(!result.some((item) => item.id === 'old'));
});

test('limit 小于 0 返回空，limit 充足时只返回合格候选', () => {
  const current = post({ id: 'current' });
  const candidates = [
    post({ id: 'a', pubDate: new Date('2026-01-02T00:00:00Z') }),
    post({ id: 'b', pubDate: new Date('2026-01-03T00:00:00Z') }),
  ];
  assert.deepEqual(rankRelatedPosts(current, candidates, 0), []);
  assert.deepEqual(
    rankRelatedPosts(current, candidates, 10).map((item) => item.id),
    ['b', 'a'],
  );
});
