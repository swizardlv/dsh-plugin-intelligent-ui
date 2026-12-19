/**
 * v0.19 — accessibility pass: heading semantics, meter/progress names, tablist
 * label + Home/End, code markup, table caption/scope, reduced motion, group role.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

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
let Fence
mod.apply({ slots: { inject: (_k, cb) => cb(), register: (_s, c) => { Fence = c } } })
const html = (board) => renderToStaticMarkup(React.createElement(Fence, { code: JSON.stringify(board), streaming: false, children: 'FALLBACK' }))

test('v0.19: Heading renders a real heading element (h2/h3/h4), level 1|2|3', () => {
  assert.match(html({ type: 'Heading', text: 'A' }), /<h2[^>]*>A<\/h2>/)
  assert.match(html({ type: 'Heading', text: 'B', level: 2 }), /<h3[^>]*>B<\/h3>/)
  assert.match(html({ type: 'Heading', text: 'C', level: 3 }), /<h4[^>]*>C<\/h4>/)
  assert.doesNotMatch(html({ type: 'Heading', text: 'A' }), /<div[^>]*iui-h1|<h1/)
})

test('v0.19: Bar is a meter with a value and a name', () => {
  const out = html({ type: 'Bar', label: 'Flour', value: 3, max: 10 })
  assert.match(out, /role="meter"/)
  assert.match(out, /aria-valuemin="0"/)
  assert.match(out, /aria-valuemax="10"/)
  assert.match(out, /aria-valuenow="3"/)
  assert.match(out, /aria-label="Flour: 3 of 10"/)
})

test('v0.19: Progress has an accessible name (label or fallback)', () => {
  assert.match(html({ type: 'Progress', label: 'done', value: 3, max: 10 }), /role="progressbar"[^>]*aria-label="done"/)
  assert.match(html({ type: 'Progress', value: 3 }), /role="progressbar"[^>]*aria-label="progress"/)
})

test('v0.19: Toggle without a label still has an accessible name', () => {
  const out = html({ type: 'Toggle' })
  assert.match(out, /role="switch"/)
  assert.match(out, /aria-label="toggle"/)
})

test('v0.19: tablist has a name; ArrowLeft/Right + Home/End are handled', () => {
  const out = html({ type: 'Tabs', label: 'Sections', tabs: [{ label: 'One', children: [] }, { label: 'Two', children: [] }] })
  assert.match(out, /role="tablist"[^>]*aria-label="Sections"/)
  assert.match(out, /aria-label="Sections"/)
  assert.match(html({ type: 'Tabs', tabs: [{ label: 'One', children: [] }] }), /role="tablist"[^>]*aria-label="tabs"/)
  assert.match(src, /e\.key === 'Home'/)
  assert.match(src, /e\.key === 'End'/)
})

test('v0.19: Code is <pre><code>; Table has scope=col th and a caption from title', () => {
  assert.match(html({ type: 'Code', text: 'x = 1' }), /<pre[^>]*><code[^>]*>x = 1<\/code><\/pre>/)
  const t = html({ type: 'Table', title: 'Nutrition', columns: ['a'], rows: [[1]] })
  assert.match(t, /<caption[^>]*>Nutrition<\/caption>/)
  assert.match(t, /<th[^>]*scope="col"[^>]*>a<\/th>/)
})

test('v0.19: the block root is a labelled group; focus rings + reduced motion in CSS', () => {
  const out = html({ type: 'Text', text: 'hi' })
  assert.match(out, /role="group"/)
  assert.match(out, /aria-label="intelligent-ui"/)
  assert.match(mod.__test.IUI_CSS, /prefers-reduced-motion/)
  assert.match(mod.__test.IUI_CSS, /\.iui-link:focus-visible/)
  assert.match(mod.__test.IUI_CSS, /\.iui-details summary:focus-visible/)
})
