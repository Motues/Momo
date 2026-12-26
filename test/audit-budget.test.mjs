import test from 'node:test'
import assert from 'node:assert/strict'
import { evaluateBudget, flatten, isSizeMetric, parseMaxIncrease } from '../script/momo/commands/audit.js'

function page(path, overrides = {}) {
  return {
    path,
    htmlBytes: 1000,
    blockingBytes: 100,
    deferredBytes: 50,
    blockingFontFaces: 1,
    scriptBytes: 20,
    inlineScripts: 2,
    transitionAll: 0,
    backdrop: 0,
    ...overrides,
  }
}

function data({ pages = [page('index.html')], ...overrides } = {}) {
  return {
    fontFiles: 1,
    fontBytes: 500,
    astroCssBytes: 60,
    astroJsBytes: 70,
    pages,
    ...overrides,
  }
}

test('within budget passes (including exactly at the limit)', () => {
  const baseline = data({ pages: [page('index.html', { htmlBytes: 1000 })] })
  const current = data({ pages: [page('index.html', { htmlBytes: 1100 })] })
  assert.deepEqual(evaluateBudget(current, baseline, 10), [])
})

test('over budget reports metric, current, baseline and increase', () => {
  const baseline = data({ pages: [page('index.html', { htmlBytes: 1000 })] })
  const current = data({ pages: [page('index.html', { htmlBytes: 1200, transitionAll: 999 })] })
  const violations = evaluateBudget(current, baseline, 10)
  const html = violations.filter((item) => item.metric.includes('HTML'))
  assert.equal(html.length, 1, JSON.stringify(violations, null, 2))
  assert.equal(html[0].current, 1200)
  assert.equal(html[0].baseline, 1000)
  assert.equal(html[0].increase, 200)
  assert.equal(html[0].percent, 20)
  // transition-all 不是体积指标，不在预算范围内
  assert.equal(violations.some((item) => item.metric.includes('transition-all')), false)
})

test('baseline 0 with any current value counts as exceeded', () => {
  const baseline = data({ pages: [page('index.html', { htmlBytes: 0 })] })
  const current = data({ pages: [page('index.html', { htmlBytes: 1 })] })
  const violations = evaluateBudget(current, baseline, 1000)
  const html = violations.filter((item) => item.metric.includes('HTML'))
  assert.equal(html.length, 1)
  assert.equal(html[0].baseline, 0)
  assert.equal(html[0].current, 1)
  assert.equal(html[0].increase, 1)
  assert.equal(html[0].percent, null)

  const zero = data({ pages: [page('index.html', { htmlBytes: 0 })] })
  assert.deepEqual(
    evaluateBudget(zero, data({ pages: [page('index.html', { htmlBytes: 0 })] }), 10).filter((item) => item.metric.includes('HTML')),
    [],
  )
})

test('missing baseline key is not a violation', () => {
  const baseline = data({ pages: [page('index.html', { htmlBytes: 1000 })] })
  const current = data({
    pages: [
      page('index.html', { htmlBytes: 1000 }),
      page('blog/new/index.html', { htmlBytes: 5000 }),
    ],
  })
  assert.deepEqual(evaluateBudget(current, baseline, 0), [])
})

test('parseMaxIncrease validates missing, non-numeric, NaN and negative values', () => {
  assert.deepEqual(parseMaxIncrease('10'), { ok: true, value: 10 })
  assert.deepEqual(parseMaxIncrease(' 12.5 '), { ok: true, value: 12.5 })
  assert.deepEqual(parseMaxIncrease('0'), { ok: true, value: 0 })

  for (const value of ['-1', '-0.1']) {
    const parsed = parseMaxIncrease(value)
    assert.equal(parsed.ok, false)
    assert.equal(parsed.reason, 'negative')
  }
  for (const value of ['abc', 'NaN', 'Infinity', '10%']) {
    const parsed = parseMaxIncrease(value)
    assert.equal(parsed.ok, false)
    assert.equal(parsed.reason, 'invalid')
  }
  for (const value of ['', '   ', undefined, null]) {
    const parsed = parseMaxIncrease(value)
    assert.equal(parsed.ok, false)
    assert.equal(parsed.reason, 'missing')
  }
})

test('isSizeMetric only matches size-like labels', () => {
  assert.equal(isSizeMetric('page · HTML 体积'), true)
  assert.equal(isSizeMetric('page · Blocking CSS'), true)
  assert.equal(isSizeMetric('page · Inline script'), false)
  assert.equal(isSizeMetric('site · Font files'), false)
  assert.equal(isSizeMetric('site · Font size'), true)
  assert.equal(isSizeMetric('site · _astro JS'), true)
})

test('flatten exposes localized metric names with · separator', () => {
  const flat = flatten(data())
  assert.ok(Object.keys(flat).some((key) => key.includes(' · ') && key.includes('HTML')))
  assert.ok(Object.keys(flat).some((key) => key.includes('_astro CSS')))
})
