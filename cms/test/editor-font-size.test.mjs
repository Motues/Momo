import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  EDITOR_FONT_SIZE,
  clampEditorFontSize,
  formatEditorFontSize,
  parseEditorFontSize,
  stepEditorFontSize,
} from '../src/pages/editor/font-size.ts'

const DEFAULT = EDITOR_FONT_SIZE.defaultValue

test('编辑区字号默认 13.5px，夹在 11–24px 并对齐 0.5px 步进', () => {
  assert.equal(DEFAULT, 13.5)
  assert.equal(clampEditorFontSize(13.5), 13.5)
  assert.equal(clampEditorFontSize(1), 11)
  assert.equal(clampEditorFontSize(100), 24)
  assert.equal(clampEditorFontSize(13.4), 13.5)
  assert.equal(clampEditorFontSize(13.2), 13)
  assert.equal(clampEditorFontSize(Number.NaN), DEFAULT)
  assert.equal(clampEditorFontSize(Number.POSITIVE_INFINITY), DEFAULT)
})

test('localStorage 原始值解析：空 / 非法回退默认，越界夹取，非步进值对齐', () => {
  assert.equal(parseEditorFontSize(null), DEFAULT)
  assert.equal(parseEditorFontSize(undefined), DEFAULT)
  assert.equal(parseEditorFontSize(''), DEFAULT)
  assert.equal(parseEditorFontSize('  '), DEFAULT)
  assert.equal(parseEditorFontSize('abc'), DEFAULT)
  assert.equal(parseEditorFontSize('16'), 16)
  assert.equal(parseEditorFontSize('13.8'), 14)
  assert.equal(parseEditorFontSize('999'), 24)
  assert.equal(parseEditorFontSize('-5'), 11)
})

test('步进在上下边界停住', () => {
  assert.equal(stepEditorFontSize(13.5, 1), 14)
  assert.equal(stepEditorFontSize(13.5, -1), 13)
  assert.equal(stepEditorFontSize(24, 1), 24)
  assert.equal(stepEditorFontSize(11, -1), 11)
})

test('格式化去掉末尾多余的 0', () => {
  assert.equal(formatEditorFontSize(13.5), '13.5')
  assert.equal(formatEditorFontSize(14), '14')
})
