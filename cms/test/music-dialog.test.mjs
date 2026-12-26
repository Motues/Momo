// 音乐卡片弹窗：输入歌曲 ID 或链接，识别平台 / ID 并处理不支持链接的提醒
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'

const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost:5188/',
  pretendToBeVisual: true,
})
const { window } = dom
const setGlobal = (name, value) => {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
}
setGlobal('window', window)
setGlobal('document', window.document)
setGlobal('location', window.location)
setGlobal('navigator', window.navigator)
setGlobal('HTMLElement', window.HTMLElement)
setGlobal('HTMLInputElement', window.HTMLInputElement)
setGlobal('Node', window.Node)
setGlobal('Event', window.Event)
setGlobal('KeyboardEvent', window.KeyboardEvent)
setGlobal('localStorage', window.localStorage)
window.localStorage.setItem('cms-locale', 'zh-cn')

const { openMusicCardDialog } = await import('../src/pages/music-card-dialog.ts')

function openDialog() {
  const root = document.createElement('div')
  document.body.append(root)
  const picks = []
  openMusicCardDialog({ root, onPick: (server, id) => picks.push([server, id]) })
  return {
    root,
    picks,
    input: root.querySelector('#music-id-input'),
    platform: root.querySelector('#music-platform-select'),
    form: root.querySelector('form'),
    status: root.querySelector('#music-link-status'),
    error: root.querySelector('.video-dialog-error'),
  }
}

function setInput(input, value) {
  input.value = value
  input.dispatchEvent(new window.Event('input', { bubbles: true }))
}

function submit(form) {
  form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }))
}

test('音乐弹窗：识别链接并自动切换平台与插入 ID', () => {
  const dialog = openDialog()
  setInput(dialog.input, 'https://y.qq.com/n/ryqq/songDetail/0039MnYb0qxYhV')
  assert.equal(dialog.platform.value, 'tencent')
  assert.equal(dialog.status.hidden, false)
  assert.match(dialog.status.textContent, /QQ 音乐/)
  assert.match(dialog.status.textContent, /0039MnYb0qxYhV/)
  assert.equal(dialog.error.hidden, true)
  submit(dialog.form)
  assert.deepEqual(dialog.picks, [['tencent', '0039MnYb0qxYhV']])
  assert.equal(dialog.root.querySelector('.music-dialog'), null)
})

test('音乐弹窗：不支持的平台链接给出提醒', () => {
  const dialog = openDialog()
  setInput(dialog.input, 'https://open.spotify.com/track/abc')
  dialog.input.blur()
  assert.equal(dialog.error.hidden, false)
  assert.match(dialog.error.textContent, /暂不支持该链接/)
  assert.equal(dialog.status.hidden, true)
  submit(dialog.form)
  assert.deepEqual(dialog.picks, [])
  assert.match(dialog.error.textContent, /暂不支持该链接/)
})

test('音乐弹窗：受支持平台但无法识别歌曲 ID 时给出提醒', () => {
  const dialog = openDialog()
  setInput(dialog.input, 'https://music.163.com/playlist?id=123')
  submit(dialog.form)
  assert.deepEqual(dialog.picks, [])
  assert.equal(dialog.error.hidden, false)
  assert.match(dialog.error.textContent, /无法从该链接识别歌曲 ID/)
})

test('音乐弹窗：直接输入歌曲 ID 仍按所选平台插入', () => {
  const dialog = openDialog()
  dialog.platform.value = 'kuwo'
  setInput(dialog.input, '6168313')
  assert.equal(dialog.status.hidden, true)
  submit(dialog.form)
  assert.deepEqual(dialog.picks, [['kuwo', '6168313']])
})

test('音乐弹窗：空值与非法 ID 保持原有校验', () => {
  const empty = openDialog()
  submit(empty.form)
  assert.match(empty.error.textContent, /请输入歌曲 ID 或歌曲链接/)
  assert.deepEqual(empty.picks, [])
  const root = document.createElement('div')
  document.body.append(root)
  const picks = []
  openMusicCardDialog({ root, onPick: (server, id) => picks.push([server, id]) })
  const input = root.querySelector('#music-id-input')
  const form = root.querySelector('form')
  const error = root.querySelector('.video-dialog-error')
  setInput(input, 'bad id')
  submit(form)
  assert.match(error.textContent, /不能包含空白/)
  assert.deepEqual(picks, [])
})
