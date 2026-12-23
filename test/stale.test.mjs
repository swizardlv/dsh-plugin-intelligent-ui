/**
 * v0.20 — stale named values: when the model changes a control's option set /
 * range / tabs while the user's value is no longer valid, keep the value and
 * show an aria-live "please choose again" note (aria-invalid + aria-describedby).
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
const T = mod.__test
let Fence
mod.apply({ slots: { inject: (_k, cb) => cb(), register: (_s, c) => { Fence = c } } })

function makeStorage() {
  const m = new Map()
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)) }, removeItem: (k) => { m.delete(k) }, clear: () => m.clear() }
}
globalThis.localStorage = makeStorage()

const S = 's-stale'
/** SSR-render a block whose named scope is pre-seeded (as if the user had chosen the value before). */
function renderWithNamed(board, named) {
  globalThis.localStorage.clear()
  T.stateCache.clear()
  const code = JSON.stringify(board)
  const block = T.blockIdOf(code)
  T.writePersisted(S, block + '|$named', named)
  return renderToStaticMarkup(React.createElement(Fence, { code, streaming: false, children: 'FALLBACK', sessionId: S }))
}
const html = (board, named) => renderWithNamed(board, named || {})
/** Drop the inlined <style> block so negative assertions test the markup, not the stylesheet. */
const body = (out) => out.replace(/<style[\s\S]*?<\/style>/g, '')

/* ------------------------------ pure functions ------------------------------ */

test('v0.20: staleNamedValue — Slider range', () => {
  const slider = { type: 'Slider', name: 'n', min: 1, max: 6, value: 3 }
  assert.equal(T.staleNamedValue(slider, 3), false)
  assert.equal(T.staleNamedValue(slider, 6), false)
  assert.equal(T.staleNamedValue(slider, 12), true, 'above max')
  assert.equal(T.staleNamedValue(slider, 0), true, 'below min')
  assert.equal(T.staleNamedValue(slider, undefined), false, 'unset → not stale')
})

test('v0.20: staleNamedValue — Select options (string or {label,value})', () => {
  const sel = { type: 'Select', name: 'pick', options: ['A', { label: 'C', value: 'c' }] }
  assert.equal(T.staleNamedValue(sel, 'A'), false)
  assert.equal(T.staleNamedValue(sel, 'c'), false)
  assert.equal(T.staleNamedValue(sel, 'B'), true)
})

test('v0.20: staleNamedValue — Tabs index; Toggle/TextInput are never stale', () => {
  const tabs = { type: 'Tabs', name: 't', tabs: [{ label: 'a', children: [] }] }
  assert.equal(T.staleNamedValue(tabs, 0), false)
  assert.equal(T.staleNamedValue(tabs, 1), true)
  assert.equal(T.staleNamedValue({ type: 'Toggle', name: 'on' }, true), false)
  assert.equal(T.staleNamedValue({ type: 'TextInput', name: 'q' }, 'whatever'), false)
})

test('v0.20: staleNamedMessage gives the user a concrete reason', () => {
  assert.match(T.staleNamedMessage({ type: 'Slider', min: 1, max: 6 }, 12), /12 is outside 1–6.*Please choose again/)
  assert.match(T.staleNamedMessage({ type: 'Select' }, 'B'), /"B" is no longer available.*Please choose again/)
  assert.match(T.staleNamedMessage({ type: 'Tabs' }, 2), /Tabs changed.*[Pp]lease choose again/)
  assert.equal(T.staleNamedMessage({ type: 'Toggle' }, true), '')
})

/* --------------------------------- Select --------------------------------- */

test('v0.20: Select — stale value is kept in the scope but the select shows a placeholder + aria-live note', () => {
  const board = { type: 'Stack', children: [
    { type: 'Select', name: 'pick', label: 'Pick', options: ['A', 'C'] },
    { type: 'Text', text: 'pick={{ pick }}' },
  ] }
  const out = renderWithNamed(board, { pick: 'B' })
  assert.match(out, /pick=B/, 'the stored value is still in the scope (never silently replaced)')
  assert.match(out, /aria-invalid="true"/)
  assert.match(out, /aria-describedby="[^"]+"/)
  assert.match(out, /role="status"[^>]*>Options changed — &quot;B&quot; is no longer available\. Please choose again\.</)
  assert.match(out, /<option[^>]*value=""[^>]*disabled[^>]*>Please choose…<\/option>/)
  assert.match(out, /iui-stale/)
})

test('v0.20: Select — a value still present in the new options is kept silently (no note)', () => {
  const board = { type: 'Select', name: 'pick', label: 'Pick', options: ['A', 'C'] }
  const out = renderWithNamed(board, { pick: 'C' })
  assert.doesNotMatch(body(out), /iui-stale|aria-invalid|role="status"/)
  assert.match(out, /<option[^>]*value="C"[^>]*>C<\/option>/)
  assert.match(out, /value="C"/, 'the select keeps showing the chosen option')
})

/* --------------------------------- Slider --------------------------------- */

test('v0.20: Slider — value outside the new range is kept and flagged', () => {
  const board = { type: 'Stack', children: [
    { type: 'Slider', name: 'n', label: 'n', min: 1, max: 6, value: 3 },
    { type: 'Text', text: 'n={{ n }}' },
  ] }
  const out = renderWithNamed(board, { n: 12 })
  assert.match(out, /n=12/, 'the user value stays in the scope')
  assert.match(out, /aria-invalid="true"/)
  assert.match(out, /aria-valuetext="12"/)
  assert.match(out, /role="status"[^>]*>Range changed — 12 is outside 1–6\. Please choose again\.</)
})

test('v0.20: Slider — value inside the new range is not flagged', () => {
  const board = { type: 'Slider', name: 'n', label: 'n', min: 1, max: 6, value: 3 }
  const out = renderWithNamed(board, { n: 5 })
  assert.doesNotMatch(body(out), /iui-stale|aria-invalid|role="status"/)
  assert.match(out, /aria-valuetext="5"/)
})

/* ---------------------------------- Tabs ---------------------------------- */

test('v0.20: Tabs — index beyond the new tab list is flagged (display stays clamped)', () => {
  const board = { type: 'Tabs', name: 't', tabs: [{ label: 'a', children: [{ type: 'Text', text: 'A' }] }] }
  const out = renderWithNamed(board, { t: 2 })
  assert.match(out, /aria-invalid="true"/)
  assert.match(out, /role="status"[^>]*>Tabs changed — please choose again\.</)
  assert.match(out, /aria-selected="true"[^>]*>a</, 'the first tab stays displayable')
})

test('v0.20: Tabs — a valid index is not flagged', () => {
  const board = { type: 'Tabs', name: 't', tabs: [{ label: 'a', children: [] }, { label: 'b', children: [] }] }
  const out = renderWithNamed(board, { t: 1 })
  assert.doesNotMatch(body(out), /iui-stale|aria-invalid|role="status"/)
})

/* ------------------------------- unnamed / none ------------------------------- */

test('v0.20: an unnamed control never becomes stale (named scope only)', () => {
  const board = { type: 'Slider', label: 'n', min: 1, max: 6, value: 3 }
  const out = renderWithNamed(board, { n: 12 })
  assert.doesNotMatch(body(out), /iui-stale|aria-invalid/)
})

test('v0.20: without a stale value nothing new is rendered (backwards compatible)', () => {
  const board = { type: 'Stack', children: [{ type: 'Select', name: 'pick', options: ['A', 'B'] }] }
  const out = html(board, {})
  assert.doesNotMatch(body(out), /iui-stale|aria-invalid|role="status"/)
})
