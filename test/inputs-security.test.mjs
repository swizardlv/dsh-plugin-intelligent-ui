/**
 * v0.9 — input primitives (TextInput, Select) + security red-team battery.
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
let Fence
mod.apply({ slots: { inject: (_k, cb) => cb(), register: (_s, c) => { Fence = c } } })
const html = (board) => renderToStaticMarkup(React.createElement(Fence, { code: JSON.stringify(board), streaming: false, children: 'FALLBACK' }))

/* --------------------------------- TextInput --------------------------------- */

test('TextInput accepts label / placeholder / value / name', () => {
  assert.deepEqual(v({ type: 'TextInput', name: 'q', label: 'Search', placeholder: 'type…', value: '' }), [])
  assert.deepEqual(v({ type: 'TextInput' }), [])
})

test('TextInput: placeholder / value must be text; name is an identifier', () => {
  assert.equal(v({ type: 'TextInput', placeholder: {} }).length, 1)
  assert.equal(v({ type: 'TextInput', value: [] }).length, 1)
  assert.equal(v({ type: 'TextInput', name: '1bad' }).length, 1)
})

test('TextInput renders a text input with label + placeholder', () => {
  const out = html({ type: 'TextInput', name: 'q', label: 'Search', placeholder: 'type…' })
  assert.match(out, /type="text"/)
  assert.match(out, /placeholder="type…"/)
  assert.match(out, /Search/)
  assert.match(out, /aria-label="Search"/)
})

/* ---------------------------------- Select ---------------------------------- */

test('Select accepts a list of strings or {label, value} objects', () => {
  assert.deepEqual(v({ type: 'Select', name: 's', options: ['a', 'b'] }), [])
  assert.deepEqual(v({ type: 'Select', options: [{ label: 'One', value: 1 }], value: 1 }), [])
})

test('Select needs a non-empty options array of strings or objects', () => {
  assert.equal(v({ type: 'Select' }).length, 1)
  assert.equal(v({ type: 'Select', options: [] }).length, 1)
  assert.equal(v({ type: 'Select', options: [{ label: 'One' }] }).length, 1)   // no value
  assert.equal(v({ type: 'Select', options: ['a', {}] }).length, 1)
})

test('Select renders a select with one option per entry', () => {
  const out = html({ type: 'Select', name: 's', label: 'Pick', options: ['a', { label: 'Bee', value: 'b' }] })
  assert.match(out, /<select/)
  assert.equal((out.match(/<option/g) || []).length, 2)
  assert.match(out, />Bee</)
  assert.match(out, /aria-label="Pick"/)
})

/* -------------------------- security red-team battery -------------------------- */

test('security: a `vars` with __proto__ cannot change the scope prototype', () => {
  const out = html({ type: 'Stack', vars: JSON.parse('{"__proto__":{"polluted":"yes"},"n":1}'), children: [
    { type: 'Text', text: '{{ polluted }}|{{ n }}' },
  ] })
  assert.doesNotMatch(out, /yes/)
  assert.match(out, />\|1</)
})

test('security: __proto__ / constructor / prototype are rejected as a name or Each alias', () => {
  assert.equal(v({ type: 'Slider', name: '__proto__' }).length, 1)
  assert.equal(v({ type: 'TextInput', name: 'constructor' }).length, 1)
  assert.equal(v({ type: 'Each', of: '[1]', as: '__proto__', children: [] }).length, 1)
  assert.equal(v({ type: 'Each', of: '[1]', index: 'prototype', children: [] }).length, 1)
})

test('security: a deep array of parens in an expression is a validation problem, not a crash', () => {
  const deep = '('.repeat(60) + '1' + ')'.repeat(60)
  assert.equal(v({ type: 'Text', text: '{{ ' + deep + ' }}' }).length, 1)
  assert.equal(v({ type: 'Text', text: '{{ ' + '!'.repeat(60) + 'true' + ' }}' }).length, 0)
})

test('security: a nested __proto__ inside a Table row cannot pollute Object.prototype', () => {
  const before = ({}).polluted
  html({ type: 'Table', columns: ['a'], rows: [JSON.parse('{"__proto__":{"polluted":"yes"}}')] })
  assert.equal(({}).polluted, before)
  assert.equal(Object.prototype.polluted, undefined)
})

test('security: interpolate leaves HTML as text — no markup from a var', () => {
  const out = html({ type: 'Stack', vars: { x: '<img src=x onerror=alert(1)>' }, children: [
    { type: 'Text', text: '{{ x }}' },
  ] })
  assert.doesNotMatch(out, /<img src=x/)
})

test('security: an Image src with javascript: is rejected by validation', () => {
  assert.equal(v({ type: 'Image', src: 'javascript:alert(1)' }).length, 1)
  assert.equal(v({ type: 'Image', src: 'data:text/html,<script>' }).length, 1)
})
