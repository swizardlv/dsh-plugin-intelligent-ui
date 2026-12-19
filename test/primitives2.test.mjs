/**
 * v0.18 — more primitives: Sparkline, Timeline, Link.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { validateTree as hostValidate } from '../src/schema.js'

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
let Fence
mod.apply({ slots: { inject: (_k, cb) => cb(), register: (_s, c) => { Fence = c } } })
const html = (board) => renderToStaticMarkup(React.createElement(Fence, { code: JSON.stringify(board), streaming: false, children: 'FALLBACK' }))

/* -------------------------------- Sparkline -------------------------------- */

test('Sparkline: valid values, invalid values; height is a finite number', () => {
  assert.deepEqual(hostValidate({ type: 'Sparkline', values: [1, 2, 3] }), [])
  assert.deepEqual(hostValidate({ type: 'Sparkline', values: [1, 2], height: 30, label: 'trend' }), [])
  assert.equal(hostValidate({ type: 'Sparkline' }).length, 1)
  assert.equal(hostValidate({ type: 'Sparkline', values: [1, 'x'] }).length, 1)
  assert.equal(hostValidate({ type: 'Sparkline', values: [1], height: 'tall' }).length, 1)
})

test('Sparkline renders an svg with a polyline and a dot; role=img aria-label', () => {
  const out = html({ type: 'Sparkline', values: [3, 7, 5, 12], label: 'trend' })
  assert.match(out, /<svg/)
  assert.match(out, /role="img"/)
  assert.match(out, /aria-label="trend: sparkline of 4 values"/)
  assert.match(out, /<polyline/)
  assert.match(out, /<circle/)
})

test('Sparkline: empty values still renders an svg (no polyline), no throw', () => {
  const out = html({ type: 'Sparkline', values: [] })
  assert.match(out, /<svg/)
  assert.doesNotMatch(out, /<polyline/)
})

/* --------------------------------- Timeline --------------------------------- */

test('Timeline: items must be objects of text fields', () => {
  assert.deepEqual(hostValidate({ type: 'Timeline', items: [{ time: '9:00', title: 'start', text: 'go' }] }), [])
  assert.equal(hostValidate({ type: 'Timeline' }).length, 1)
  assert.equal(hostValidate({ type: 'Timeline', items: ['x'] }).length, 1)
  assert.equal(hostValidate({ type: 'Timeline', items: [{ title: {} }] }).length, 1)
})

test('Timeline renders an ordered list with a dot per item', () => {
  const out = html({ type: 'Timeline', items: [{ time: '09:00', title: 'Step', text: 'go' }, { title: 'End' }] })
  assert.match(out, /<ol[^>]*iui-timeline/)
  assert.equal((out.match(/class="iui-tl-item"/g) || []).length, 2)
  assert.equal((out.match(/class="iui-tl-dot"/g) || []).length, 2)
  assert.match(out, /09:00/)
  assert.match(out, /Step/)
})

/* ----------------------------------- Link ----------------------------------- */

test('Link: href must be http(s):// or mailto:, text optional', () => {
  assert.deepEqual(hostValidate({ type: 'Link', href: 'https://example.com' }), [])
  assert.deepEqual(hostValidate({ type: 'Link', href: 'mailto:a@b.c', text: 'mail' }), [])
  assert.equal(hostValidate({ type: 'Link', href: 'javascript:alert(1)' }).length, 1)
  assert.equal(hostValidate({ type: 'Link', href: 'file:///etc/passwd' }).length, 1)
  assert.equal(hostValidate({ type: 'Link' }).length, 1)
})

test('Link renders an anchor (target _blank + rel), text defaults to href', () => {
  const out = html({ type: 'Link', href: 'https://example.com', text: 'Example' })
  assert.match(out, /<a[^>]*href="https:\/\/example.com"/)
  assert.match(out, /target="_blank"/)
  assert.match(out, /noopener/)
  assert.match(out, />Example</)
  const bare = html({ type: 'Link', href: 'https://example.com' })
  assert.match(bare, />https:\/\/example.com</)
})

test('v0.18: host and client validators agree on the new primitives', () => {
  const samples = [
    { type: 'Sparkline', values: [1] }, { type: 'Sparkline' }, { type: 'Sparkline', values: [1], height: 'x' },
    { type: 'Timeline', items: [{ title: 'a' }] }, { type: 'Timeline', items: 'x' },
    { type: 'Link', href: 'https://x' }, { type: 'Link', href: 'javascript:1' },
  ]
  for (const s of samples) assert.deepEqual(T.validateTree(s), hostValidate(s), JSON.stringify(s))
})
