/**
 * v0.12 — the design layer (class-based stylesheet) + the Html escape hatch.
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

/* ------------------------------ design layer ------------------------------ */

test('the class stylesheet is emitted once per block with the iui-root class', () => {
  const out = html({ type: 'Stack', children: [{ type: 'Text', text: 'hi' }] })
  assert.match(out, /data-intelligent-ui="style"/)
  assert.match(out, /class="iui-root"/)
  assert.match(out, /class="iui-stack"/)
  assert.match(out, /class="iui-text"/)
})

test('the stylesheet uses only theme tokens (no literal colours)', () => {
  assert.match(T.IUI_CSS, /--dsw-alias-link/)
  assert.doesNotMatch(T.IUI_CSS, /#[0-9a-fA-F]{3,8}\b/)
  assert.doesNotMatch(T.IUI_CSS, /rgb\(/)
  assert.match(T.IUI_CSS, /--dsh-content-font-size/)
})

test('controls have hover / focus styles and the switch look', () => {
  for (const s of ['.iui-btn:hover', '.iui-btn:focus-visible', '.iui-switch input:checked', '.iui-tab[aria-selected=true]', '.iui-input:focus-visible']) {
    assert.ok(T.IUI_CSS.includes(s), 'css contains ' + s)
  }
})

test('primitives render the class layer (Button / Slider / Toggle / Tabs / Table / Stat / Callout / Badge)', () => {
  const out = html({ type: 'Stack', children: [
    { type: 'Button', label: 'Go' },
    { type: 'Slider', label: 'n', value: 3 },
    { type: 'Toggle', label: 'on' },
    { type: 'Tabs', tabs: [{ label: 'A', children: [{ type: 'Text', text: 'x' }] }] },
    { type: 'Table', columns: ['a'], rows: [[1]] },
    { type: 'Stat', label: 'L', value: 'V' },
    { type: 'Callout', text: 'c', tone: 'warn' },
    { type: 'Badge', text: 'b' },
  ] })
  for (const c of ['iui-btn', 'iui-slider', 'iui-switch', 'iui-tab', 'iui-table', 'iui-stat-value', 'iui-callout', 'iui-badge']) {
    assert.ok(out.includes(c), 'rendered ' + c)
  }
  assert.match(out, /--iui-tone:/)
})

/* -------------------------------- Html node -------------------------------- */

test('Html: a valid node with html + optional height passes the schema', () => {
  assert.deepEqual(hostValidate({ type: 'Html', html: '<p>hi</p>' }), [])
  assert.deepEqual(hostValidate({ type: 'Html', html: '<b>x</b>', height: 120 }), [])
  assert.equal(hostValidate({ type: 'Html' }).length, 1)
  assert.equal(hostValidate({ type: 'Html', html: '   ' }).length, 1)
  assert.equal(hostValidate({ type: 'Html', html: '<p>x</p>', height: 'tall' }).length, 1)
})

test('Html renders a sandboxed iframe with the html, theme tokens and shared base styles', () => {
  const out = html({ type: 'Html', html: '<p id="x">hello</p>', height: 180 })
  assert.match(out, /<iframe/)
  assert.match(out, /sandbox="allow-scripts"/)
  assert.doesNotMatch(out, /allow-same-origin/)
  assert.match(out, /height:180px/)
  assert.match(out, /id=&quot;x&quot;/)
  assert.match(out, /--dsw-alias-label-primary/)
  assert.match(out, /line-height:1\.6/)
})

test('Html height is clamped 60..600, default 160', () => {
  assert.match(html({ type: 'Html', html: '<p>x</p>' }), /height:160px/)
  assert.match(html({ type: 'Html', html: '<p>x</p>', height: 9999 }), /height:600px/)
  assert.match(html({ type: 'Html', html: '<p>x</p>', height: 1 }), /height:60px/)
})

test('buildHtmlDocument carries a CSP of default-src none and allows inline script/style', () => {
  const doc = T.buildHtmlDocument('<p>x</p>', ':root{--dsw-alias-label-primary:#111}')
  assert.match(doc, /Content-Security-Policy/)
  assert.match(doc, /default-src 'none'/)
  assert.match(doc, /script-src 'unsafe-inline'/)
  assert.match(doc, /<p>x<\/p>/)
})
