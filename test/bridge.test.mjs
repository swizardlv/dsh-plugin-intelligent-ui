/**
 * v0.13 — the Js ↔ named-scope bridge and the Button declarative `set`.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { buildSandboxDocument as hostBuild } from '../src/sandbox.js'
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

/* --------------------------- the Js vars bridge --------------------------- */

test('buildSandboxDocument embeds the named-scope snapshot and the var API', () => {
  const doc = hostBuild('ui.setVar("n", 1)', null, '', { n: 3, q: 'hi' })
  assert.match(doc, /var vars = \{"n":3,"q":"hi"\};/)
  for (const m of ['getVar:', 'setVar:', 'onVars:', 'ui.vars = vars', '__intelligent_ui_host']) assert.ok(doc.includes(m), m)
})

test('no vars argument → an empty vars object (backwards compatible)', () => {
  assert.match(hostBuild('1', null), /var vars = \{\};/)
})

test('vars JSON is escaped for the script tag just like the state', () => {
  const doc = hostBuild('1', null, '', { x: '</script><img src=x onerror=alert(1)>' })
  assert.equal((doc.match(/<\/script>/g) || []).length, 1)
  assert.match(doc, /\\u003c/)
})

test('host and client sandbox builders agree with a vars argument', () => {
  assert.equal(hostBuild('ui.getVar("n")', { a: 1 }, ':root{--x:1}', { n: 3 }), T.buildSandboxDocument('ui.getVar("n")', { a: 1 }, ':root{--x:1}', { n: 3 }))
})

/* ----------------------------- declarative set ----------------------------- */

test('Button.set: a valid set passes; other nodes may not carry one', () => {
  assert.deepEqual(hostValidate({ type: 'Button', label: '+1', set: { n: 'n + 1' } }), [])
  assert.deepEqual(hostValidate({ type: 'Button', label: 'go', set: { n: 0, ok: true, s: null } }), [])
  assert.equal(hostValidate({ type: 'Text', text: 'x', set: { n: 1 } }).length, 1)
})

test('Button.set must be a non-empty object of identifier keys with parsable expressions', () => {
  assert.equal(hostValidate({ type: 'Button', set: {} }).length, 1)
  assert.equal(hostValidate({ type: 'Button', set: 'n + 1' }).length, 1)
  assert.equal(hostValidate({ type: 'Button', set: { '1x': '1' } }).length, 1)
  assert.equal(hostValidate({ type: 'Button', set: { n: 'n +' } }).length, 1)
  assert.equal(hostValidate({ type: 'Button', set: { __proto__: '1' } }).length, 1)
  assert.equal(hostValidate({ type: 'Button', set: { n: { a: 1 } } }).length, 1)
})

test('applyButtonSet evaluates each expression against the scope and calls named.set', () => {
  const calls = []
  const named = { scope: { n: 3 }, set: (k, v) => calls.push([k, v]) }
  assert.equal(T.applyButtonSet({ n: 'n + 1', ok: true, s: null }, named), true)
  assert.deepEqual(calls, [['n', 4], ['ok', true], ['s', null]])
})

test('applyButtonSet sees one shared (pre-click) snapshot for every expression', () => {
  const calls = []
  const named = { scope: { a: 1, b: 10 }, set: (k, v) => calls.push([k, v]) }
  T.applyButtonSet({ a: 'b', b: 'a' }, named)   // swap using the old values
  assert.deepEqual(calls, [['a', 10], ['b', 1]])
})

test('applyButtonSet ignores dangerous keys and a missing named context', () => {
  const calls = []
  T.applyButtonSet({ ['__proto__']: '1' }, { scope: {}, set: (k, v) => calls.push(k) })
  assert.deepEqual(calls, [])
  assert.equal(T.applyButtonSet({ n: '1' }, null), false)
  assert.equal(T.applyButtonSet(undefined, {}), false)
})

test('a Button with set renders data-set and no local counter suffix', () => {
  const out = html({ type: 'Button', label: '+1', set: { n: 'n + 1' } })
  assert.match(out, /data-set="1"/)
  const plain = html({ type: 'Button', label: 'x' })
  assert.doesNotMatch(plain, /data-set/)
})
