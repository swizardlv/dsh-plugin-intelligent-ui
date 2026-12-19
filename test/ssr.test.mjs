/**
 * Server-render smoke test: render an ```intelligent-ui tree with real
 * react-dom/server and check the HTML output. This is the closest we can get
 * to seeing what the widget looks like without the Web GUI.
 *
 * Requires the optional devDependencies react + react-dom (npm install).
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

let React, renderToStaticMarkup
try {
  React = (await import('react')).default
  ;({ renderToStaticMarkup } = await import('react-dom/server'))
} catch (e) {
  // devDependencies missing → skip this file rather than fail the suite.
  test('react-dom/server render (skipped: dev dependencies missing)', { skip: true }, () => {})
  process.exit(0)
}

const here = dirname(fileURLToPath(import.meta.url))
const clientSource = readFileSync(join(here, '..', 'client.js'), 'utf8')

let def
const window = { __ModuleLoader__: { load(d) { def = d } } }
new Function('window', clientSource)(window)

const mod = def.factory((id) => {
  if (id === 'react') return React
  throw new Error('unexpected require ' + id)
})
let Fence
mod.apply({ slots: { inject: (_k, cb) => cb(), register: (_s, c) => { Fence = c } } })

function html(board) {
  return renderToStaticMarkup(React.createElement(Fence, { code: JSON.stringify(board), streaming: false, children: 'FALLBACK' }))
}

test('renders a Stack with Heading and Stat', () => {
  const out = html({ type: 'Stack', children: [
    { type: 'Heading', text: 'Recipe for 7 bagels' },
    { type: 'Stat', label: 'Flour', value: '525 g' },
  ] })
  assert.match(out, /Recipe for 7 bagels/)
  assert.match(out, /Flour/)
  assert.match(out, /525 g/)
})

test('renders a Table with columns and rows', () => {
  const out = html({ type: 'Table', columns: ['a', 'b'], rows: [[1, 2], [3, 4]] })
  assert.match(out, /<table/)
  assert.match(out, /<th[^>]*>a<\/th>/)
  assert.match(out, /<td[^>]*>4<\/td>/)
})

test('renders a Slider as an input[type=range]', () => {
  const out = html({ type: 'Slider', label: 'Servings', min: 1, max: 12, value: 7 })
  assert.match(out, /type="range"/)
  assert.match(out, /Servings/)
})

test('unknown type renders a placeholder, not a crash', () => {
  const out = html({ type: 'Nope' })
  assert.match(out, /unknown Nope/)
})

test('streaming renders the plain code-block fallback', () => {
  assert.equal(renderToStaticMarkup(React.createElement(Fence, {
    code: '{"type":"Heading","text":"x"}', streaming: true, children: 'FALLBACK',
  })), 'FALLBACK')
})

test('invalid JSON falls back to the plain code-block children', () => {
  assert.equal(renderToStaticMarkup(React.createElement(Fence, {
    code: '{"type":', streaming: false, children: 'FALLBACK',
  })), 'FALLBACK')
})

test('style values mention only --dsw-* tokens', () => {
  const out = html({ type: 'Stack', children: [
    { type: 'Heading', text: 'T' }, { type: 'Stat', label: 'L', value: 'V' },
    { type: 'Callout', text: 'c', tone: 'warn' }, { type: 'Badge', text: 'b' }, { type: 'Bar', label: 'x', value: 3 },
  ] })
  // No literal hex/rgb colors should appear in the rendered styles.
  assert.doesNotMatch(out, /#[0-9a-fA-F]{3,8}\b/)
  assert.doesNotMatch(out, /rgb\(/)
  assert.match(out, /--dsw-alias-/)
})
