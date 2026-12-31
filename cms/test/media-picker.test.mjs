// 选图弹窗的跨文章引用：其他文章的图片按相对当前文章目录的路径引用
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mediaRef } from '../src/media-shared.ts'
import zhPicker from '../src/i18n/messages/zh-cn/mediaPicker.ts'
import enPicker from '../src/i18n/messages/en/mediaPicker.ts'

const otherImage = {
  kind: 'image',
  path: 'intro/release/images/banner.png',
  name: 'banner.png',
  dir: 'intro/release',
  articleDir: 'intro/release',
  url: '/api/media/file?scope=blog&path=intro/release/images/banner.png',
  size: 1024,
  width: 800,
  height: 400,
  mtime: '2026-01-01T00:00:00.000Z',
  altName: 'banner',
}

test('选图时其他文章的图片生成相对当前文章目录的引用路径', () => {
  assert.equal(mediaRef(otherImage, 'blog', 'intro/release'), './images/banner.png')
  assert.equal(mediaRef(otherImage, 'blog', 'intro/other'), '../release/images/banner.png')
  assert.equal(mediaRef(otherImage, 'blog', '2026/a'), '../../intro/release/images/banner.png')
})

test('选图弹窗文案中英文键集合一致', () => {
  assert.deepEqual(Object.keys(enPicker).sort(), Object.keys(zhPicker).sort())
  assert.match(zhPicker['mediaPicker.tabBlogImageAll'], /文章/)
  assert.match(enPicker['mediaPicker.tabBlogImageAll'], /post/i)
})
