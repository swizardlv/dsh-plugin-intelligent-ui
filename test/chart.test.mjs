/**
 * v0.8 — Chart primitive (SVG bar / line chart) + streaming image prefetch.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { validateTree } from '../src/schema.js'

const here = dirname(fileURLToPath(import.meta.url))
const src = readFileSync(join(here, '..', 'client.js'), 'utf8')
let def
new Function('window', src)({ __ModuleLoader__: { load(d) { def = d } } })

let React, renderToStaticMarkup
try {
  React = (await import('react')).default
  ;({ renderToStaticMarkup } = await import('react-dom/server'))
} catch (e) {
  test('react-dom/server render (skipped: dev dependencies missing)', { skip: true }, () => {})
  process.exit(0)
}
const mod = def.factory((id) => { if (id === 'react') return React; throw new Error('unexpected require ' + id) })
const T = mod.__test
const v = validateTree

/* --------------------------------- validation --------------------------------- */

test('Chart accepts bar (default) and line with numeric values and labels', () => {
  assert.deepEqual(v({ type: 'Chart', values: [1, 2, 3] }), [])
  assert.deepEqual(v({ type: 'Chart', kind: 'line', values: [1, 2], labels: ['a', 'b'], max: 10, height: 200, unit: 'kg' }), [])
})

test('Chart values must be an array of finite numbers', () => {
  assert.equal(v({ type: 'Chart' }).length, 1)
  assert.equal(v({ type: 'Chart', values: 'nope' }).length, 1)
  assert.equal(v({ type: 'Chart', values: [1, '2'] }).length, 1)
  assert.equal(v({ type: 'Chart', values: [1, Number.NaN] }).length, 1)
})

test('Chart kind must be bar or line; labels must be text; max a non-negative number', () => {
  assert.equal(v({ type: 'Chart', values: [1], kind: 'pie' }).length, 1)
  assert.equal(v({ type: 'Chart', values: [1], labels: [{}] }).length, 1)
  assert.equal(v({ type: 'Chart', values: [1], labels: 'x' }).length, 1)
  assert.equal(v({ type: 'Chart', values: [1], max: -1 }).length, 1)
  assert.equal(v({ type: 'Chart', values: [1], height: 'tall' }).length, 1)
})

/* ----------------------------------- SSR ----------------------------------- */

let Fence
mod.apply({ slots: { inject: (_k, cb) => cb(), register: (_s, c) => { Fence = c } } })
const html = (board) => renderToStaticMarkup(React.createElement(Fence, { code: JSON.stringify(board), streaming: false, children: 'FALLBACK' }))

test('Chart bar: renders an svg with a rect per value and the x labels', () => {
  const out = html({ type: 'Chart', values: [3, 5], labels: ['Jan', 'Feb'] })
  assert.match(out, /<svg/)
  assert.match(out, /role="img"/)
  assert.match(out, /aria-label="chart of 2 values"/)
  assert.equal((out.match(/<rect/g) || []).length, 2)
  assert.match(out, />Jan</)
  assert.match(out, />Feb</)
})

test('Chart line: renders a polyline and one circle per value', () => {
  const out = html({ type: 'Chart', kind: 'line', values: [1, 2, 3] })
  assert.match(out, /<polyline/)
  assert.equal((out.match(/<circle/g) || []).length, 3)
})

test('Chart: an empty values array does not throw; height is clamped 120..320', () => {
  const out = html({ type: 'Chart', values: [] })
  assert.match(out, /<svg/)
  const tiny = html({ type: 'Chart', values: [1], height: 10 })
  assert.match(tiny, /height="120"/)
  const big = html({ type: 'Chart', values: [1], height: 9999 })
  assert.match(big, /height="320"/)
})

/* --------------------------- streaming prefetch --------------------------- */

test('prefetchImages warms the browser cache for http(s) Image srcs only, once each', () => {
  const seen = []
  globalThis.Image = class { set src(u) { seen.push(u) } }
  try {
    T.prefetchedImages.clear()
    const tree = { type: 'Stack', children: [
      { type: 'Image', src: 'https://example.com/a.png' },
      { type: 'Image', src: 'data:image/png;base64,AA' },
      { type: 'Stack', children: [{ type: 'Image', src: 'https://example.com/b.png' }] },
    ] }
    assert.equal(T.prefetchImages(tree), 2)
    assert.deepEqual(seen, ['https://example.com/a.png', 'https://example.com/b.png'])
    // a second call does not re-create the same Image
    assert.equal(T.prefetchImages(tree), 0)
    assert.equal(seen.length, 2)
  } finally { delete globalThis.Image }
})

test('prefetchImages is a no-op without a browser Image constructor (SSR)', () => {
  T.prefetchedImages.clear()
  assert.equal(T.prefetchImages({ type: 'Image', src: 'https://example.com/x.png' }), 0)
})
