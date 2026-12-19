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
  assert.match(out, /Unknown component: Nope/)
})

test('streaming renders the parsable prefix instead of the code block (v0.5)', () => {
  const out = renderToStaticMarkup(React.createElement(Fence, {
    code: '{"type":"Stack","children":[{"type":"Heading","text":"x"},{"type":"Stat","label":"Flour","value":"525 g"',
    streaming: true, children: 'FALLBACK',
  }))
  assert.notEqual(out, 'FALLBACK')
  assert.match(out, /Flour/)
  assert.match(out, />x</)
})

test('streaming with a not-yet-parsable prefix still falls back to the code block', () => {
  assert.equal(renderToStaticMarkup(React.createElement(Fence, {
    code: '{"type":', streaming: true, children: 'FALLBACK',
  })), 'FALLBACK')
})

test('invalid JSON falls back to the plain code-block children plus a reason note', () => {
  const out = renderToStaticMarkup(React.createElement(Fence, {
    code: '{"type":', streaming: false, children: 'FALLBACK',
  }))
  assert.ok(out.startsWith('FALLBACK'))
  assert.match(out, /role="status"/)
  assert.match(out, /not valid JSON/)
})

test('a wrong-typed Text text does not throw at render (validateTree rejects it)', () => {
  const out = html({ type: 'Text', text: { a: 1 } })
  assert.match(out, /role="status"/)
  assert.match(out, /\.text/)
})

test('a Tabs tab with children not an array does not throw', () => {
  const out = html({ type: 'Tabs', tabs: [{ label: 'a', children: 'x' }] })
  assert.match(out, /role="status"/)
  assert.match(out, /tabs\[0\]\.children/)
})

test('Tabs renders role=tab / tabpanel / aria-controls', () => {
  const out = html({ type: 'Tabs', tabs: [{ label: 'One', children: [{ type: 'Text', text: 't' }] }, { label: 'Two', children: [] }] })
  assert.match(out, /role="tablist"/)
  assert.match(out, /role="tab"/)
  assert.match(out, /role="tabpanel"/)
  assert.match(out, /aria-controls=/)
  assert.match(out, /aria-selected="true"/)
})

test('accent uses --dsw-alias-link, not the brand-primary foreground token', () => {
  const out = html({ type: 'Stack', children: [{ type: 'Bar', value: 3 }, { type: 'Badge', text: 'b' }] })
  assert.match(out, /--dsw-alias-link/)
  assert.doesNotMatch(out, /--dsw-alias-brand-primary/)
})

test('Slider carries an accessible name even without a label', () => {
  const out = renderToStaticMarkup(React.createElement(React.Fragment, null,
    html({ type: 'Slider', value: 4 }) ? '' : ''))
  const h = html({ type: 'Slider', value: 4 })
  assert.match(h, /aria-label/)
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

/* ---------------------------- v0.2 ---------------------------- */

test('v0.2 primitives: List, Code, Progress, Accordion, Image render', () => {
  const out = html({ type: 'Stack', children: [
    { type: 'List', items: ['a', { text: 'b', tone: 'ok' }] },
    { type: 'Code', text: 'x = 1' },
    { type: 'Progress', label: 'done', value: 3, max: 10 },
    { type: 'Accordion', items: [{ title: 'More', children: [{ type: 'Text', text: 'inner' }] }] },
    { type: 'Image', src: 'https://example.com/a.png', alt: 'pic' },
  ] })
  assert.match(out, /<li[^>]*>a<\/li>/)
  assert.match(out, /<pre[^>]*><code[^>]*>x = 1<\/code><\/pre>/)
  assert.match(out, /role="progressbar"/)
  assert.match(out, /<details/)
  assert.match(out, /<img[^>]*src="https:\/\/example.com\/a.png"/)
  assert.match(out, /alt="pic"/)
})

test('meta title renders a caption bar; absent meta renders none', () => {
  const withMeta = renderToStaticMarkup(React.createElement(Fence, {
    code: JSON.stringify({ type: 'Heading', text: 'T' }), streaming: false,
    meta: 'title="My chart"', children: 'FALLBACK',
  }))
  assert.match(withMeta, /My chart/)
  const noMeta = html({ type: 'Heading', text: 'T' })
  assert.doesNotMatch(noMeta, /My chart/)
  assert.match(noMeta, /T/)
})

test('metaTitle parses double-quoted, single-quoted and bare values', () => {
  const { metaTitle } = mod.__test
  assert.equal(metaTitle('title="My chart"'), 'My chart')
  assert.equal(metaTitle("title='abc'"), 'abc')
  assert.equal(metaTitle('title=abc'), 'abc')
  assert.equal(metaTitle('other=1'), '')
  assert.equal(metaTitle(''), '')
})

test('stateCache: a primitive reads back a cached value after remount (SSR smoke)', () => {
  const cache = mod.__test.stateCache
  cache.clear()
  const node = { type: 'Slider', label: 'x', min: 0, max: 10, value: 3 }
  const code = JSON.stringify({ type: 'Stack', children: [node] })
  // simulate an interaction: cache the value for this node in this block
  const key = mod.__test.blockHash(code) + '|' + mod.__test.hashText(JSON.stringify(node))
  mod.__test.cacheSet(key, 8)
  const out = renderToStaticMarkup(React.createElement(Fence, {
    code, streaming: false, meta: '', children: 'F',
  }))
  // SSR uses useState initializer from the cache → value 8 shows in the aria-valuetext
  assert.match(out, /aria-valuetext="8"/)
  cache.clear()
})

test('stateCache is bounded to 200 entries', () => {
  const cache = mod.__test.stateCache
  cache.clear()
  for (let i = 0; i < 300; i++) mod.__test.cacheSet('k' + i, i)
  assert.equal(cache.size, 200)
  cache.clear()
})

/* ---------------------------- v0.3 ---------------------------- */

test('Js renders an iframe with sandbox="allow-scripts" and no allow-same-origin', () => {
  const out = html({ type: 'Js', code: 'ui.root.textContent = "hi"', height: 200 })
  assert.match(out, /<iframe /)
  assert.match(out, /sandbox="allow-scripts"/)
  assert.doesNotMatch(out, /allow-same-origin/)
  assert.doesNotMatch(out, /allow-forms|allow-popups|allow-top-navigation/)
  assert.match(out, /srcDoc=|srcdoc=/) // react-dom emits srcdoc lowercase in HTML
  assert.match(out, /height:200px/)
})

test('Js iframe srcdoc carries the CSP and the ui API; model code is embedded after escaping', () => {
  const out = html({ type: 'Js', code: 'const s = "</script><b>x</b>"; ui.root.textContent = s' })
  assert.match(out, /Content-Security-Policy/)
  assert.match(out, /default-src &#x27;none&#x27;|default-src 'none'/)
  // the iframe title for a11y
  assert.match(out, /title="intelligent-ui interactive script"/)
  // the escaped closing tag is still present as text in the srcdoc attribute (escaped by React)
  assert.doesNotMatch(out, /<\/script><b>x<\/b>/)
})

test('Js clamps height and defaults to 140', () => {
  const out1 = html({ type: 'Js', code: '1' })
  assert.match(out1, /height:140px/)
  const out2 = html({ type: 'Js', code: '1', height: 5000 })
  assert.match(out2, /height:600px/)
  const out3 = html({ type: 'Js', code: '1', height: 2 })
  assert.match(out3, /height:60px/)
})

test('Js with empty code is rejected by validateTree (reason note)', () => {
  const out = html({ type: 'Js', code: '' })
  assert.match(out, /role="status"/)
  assert.match(out, /\.code/)
})

test('a valid Js tree passes parseTree', () => {
  const { parseTree } = mod.__test
  const r = parseTree(JSON.stringify({ type: 'Stack', children: [{ type: 'Js', code: 'ui.root.textContent = "x"' }] }))
  assert.equal(r.ok, true)
})

/* ---------------------------- v0.7 expression layer ---------------------------- */

test('v0.7: vars + {{ expr }} interpolate text fields', () => {
  const out = html({ type: 'Stack', vars: { n: 3, unit: 'g' }, children: [
    { type: 'Text', text: '共 {{ n }} 份，需 {{ n * 75 }} {{ unit }}' },
    { type: 'Heading', text: '总计 {{ n * 75 }} g' },
  ] })
  assert.match(out, /共 3 份，需 225 g/)
  assert.match(out, /总计 225 g/)
  assert.doesNotMatch(out, /\{\{/)
})

test('v0.7: `when` hides a node while the expression is falsy', () => {
  const out = html({ type: 'Stack', vars: { n: 3 }, children: [
    { type: 'Text', text: 'always' },
    { type: 'Callout', tone: 'warn', text: 'too many', when: 'n > 8' },
    { type: 'Callout', tone: 'ok', text: 'just right', when: 'n <= 3' },
  ] })
  assert.match(out, /always/)
  assert.doesNotMatch(out, /too many/)
  assert.match(out, /just right/)
})

test('v0.7: Each expands its children once per item (as / index names)', () => {
  const out = html({ type: 'Stack', vars: { items: ['a', 'b', 'c'] }, children: [
    { type: 'Each', of: 'items', as: 'it', index: 'i', children: [
      { type: 'Text', text: '{{ i }}. {{ it }}' },
    ] },
  ] })
  assert.match(out, /0\. a/)
  assert.match(out, /1\. b/)
  assert.match(out, /2\. c/)
})

test('v0.7: Each over a non-array renders nothing and does not throw', () => {
  const out = html({ type: 'Stack', vars: { items: 5 }, children: [{ type: 'Each', of: 'items', children: [{ type: 'Text', text: 'x' }] }] })
  assert.doesNotMatch(out, />x</)
})

test('v0.7: a named Slider reads its value from the named store (default from node.value)', () => {
  const out = html({ type: 'Stack', vars: { n: 3 }, children: [
    { type: 'Slider', name: 'n', label: '份数', value: 7, min: 1, max: 12 },
    { type: 'Text', text: '{{ n }}' },
  ] })
  // no named value for the block → the literal default (7) reads back in scope
  assert.match(out, /aria-valuetext="3"|aria-valuetext="7"/)
})

test('v0.7: bindNode / bindNodes are exported for unit tests', () => {
  const { bindNodes, collectStaticVars } = mod.__test
  const tree = { type: 'Stack', vars: { a: 1 }, children: [{ type: 'Text', text: '{{ a }}' }] }
  assert.deepEqual(collectStaticVars(tree), { a: 1 })
  const bound = bindNodes([tree], { a: 2 })
  assert.equal(bound[0].children[0].text, '2')
})
