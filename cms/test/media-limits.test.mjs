// 媒体库视频上传上限与提示文案：100MB 边界、服务端错误中英文映射、双语文案一致性
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MAX_VIDEO_UPLOAD, exceedsVideoUploadLimit } from '../server/media.mjs'
import { translateServerMessage } from '../server/error-i18n.mjs'
import zhMedia from '../src/i18n/messages/zh-cn/media.ts'
import enMedia from '../src/i18n/messages/en/media.ts'

test('视频上传上限为 100MB，等于上限允许、超出拒绝', () => {
  assert.equal(MAX_VIDEO_UPLOAD, 100 * 1024 * 1024)
  assert.equal(exceedsVideoUploadLimit(0), false)
  assert.equal(exceedsVideoUploadLimit(MAX_VIDEO_UPLOAD), false)
  assert.equal(exceedsVideoUploadLimit(MAX_VIDEO_UPLOAD + 1), true)
})

test('视频大小服务端错误文案中英文映射', () => {
  assert.equal(translateServerMessage('视频大小不能超过 100MB'), 'Video size cannot exceed 100 MB')
})

test('媒体库视频提示包含 100MB 上限与转码 / 压缩建议', () => {
  const videoKeys = [
    'media.hint',
    'media.compressHint',
    'media.videoNotCompressed',
    'media.videosNotCompressed',
    'media.estimateSummaryVideos',
    'media.estimateSummarySavedVideos',
    'media.dropzoneSub',
    'media.queueVideoPending',
  ]
  for (const key of videoKeys) {
    assert.match(zhMedia[key], /100MB/, `${key} 应包含 100MB 上限`)
    assert.match(enMedia[key], /100MB/, `${key} should include the 100MB limit`)
  }
  for (const key of ['media.hint', 'media.compressHint', 'media.videoNotCompressed', 'media.videosNotCompressed', 'media.dropzoneSub']) {
    assert.match(zhMedia[key], /转码|压缩/, `${key} 应提示转码 / 压缩`)
    assert.match(enMedia[key], /transcode|compress/i, `${key} should suggest transcoding or compressing`)
  }
  // 两个语言文件键集合一致
  assert.deepEqual(Object.keys(enMedia).sort(), Object.keys(zhMedia).sort())
})
