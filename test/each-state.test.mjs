/**
 * v0.16 — per-iteration state identity inside `Each` (the __key suffix) and
 * templated `name` values.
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
const mod = def.factory(() => ({
  createElement: () => ({}), Fragment: 0, Component: class {}, useState: () => [0, () => {}],
  useMemo: (f) => f(), useId: () => 'id', createContext: () => ({}), useContext: () => '',
  useEffect: () => {}, useRef: () => ({ current: null }),
}))
const T = mod.__test
const scope = { items: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] }

test('v0.16: Each iterations get distinct __key (and keep the base JSON + #i suffix)', () => {
  const tree = { type: 'Stack', children: [
    { type: 'Each', of: 'items', as: 'it', children: [{ type: 'Slider', name: 'n', label: 'x', value: 1 }] },
  ] }
  const b = T.bindNodes([tree], scope)
  const keys = b[0].children.map((c) => c.__key)
  assert.equal(keys.length, 3)
  assert.equal(new Set(keys).size, 3, 'three distinct state keys')
  assert.ok(keys[0].endsWith('#0'))
  assert.ok(keys[1].endsWith('#1'))
  assert.ok(keys[2].endsWith('#2'))
})

test('v0.16: nested Each accumulates the path suffix (#0#1 …)', () => {
  const tree = { type: 'Stack', children: [
    { type: 'Each', of: 'items', as: 'it', children: [
      { type: 'Each', of: '[1,2]', as: 'v', children: [{ type: 'Text', text: '{{ it.id }}{{ v }}' }] },
    ] },
  ] }
  const b = T.bindNodes([tree], scope)
  assert.equal(b[0].children.length, 6)
  assert.ok(b[0].children[0].__key.endsWith('#0#0'))
  assert.ok(b[0].children[1].__key.endsWith('#0#1'))
  assert.ok(b[0].children[2].__key.endsWith('#1#0'))
})

test('v0.16: a tree without Each keeps the exact old __key (backward compatible)', () => {
  const tree = { type: 'Stack', children: [{ type: 'Slider', name: 'n', value: 1 }] }
  const b = T.bindNodes([tree], scope)
  assert.equal(b[0].__key, JSON.stringify(tree))
  assert.equal(b[0].children[0].__key, JSON.stringify(tree.children[0]))
})

test('v0.16: the state hash of Each copies differs (hashText(nodeKey(...)))', () => {
  const tree = { type: 'Each', of: 'items', as: 'it', children: [{ type: 'Toggle', label: 'on' }] }
  const b = T.bindNodes([tree], scope)
  const hs = b.map((n) => T.hashText(T.nodeKey(n)))
  assert.equal(new Set(hs).size, 3)
})

test('v0.16: a templated name is validated, then interpolated to a distinct name per item', () => {
  const tree = { type: 'Stack', vars: {}, children: [
    { type: 'Each', of: 'items', as: 'it', index: 'i', children: [{ type: 'Slider', name: 'n_{{ i }}', label: '{{ it.id }}', value: 1 }] },
  ] }
  assert.deepEqual(hostValidate(tree), [])
  assert.deepEqual(T.validateTree(tree), [])
  const b = T.bindNodes([tree], scope)
  assert.deepEqual(b[0].children.map((c) => c.name), ['n_0', 'n_1', 'n_2'])
})

test('v0.16: a broken name template is a validation problem; a plain bad name is still rejected', () => {
  assert.equal(hostValidate({ type: 'Slider', name: 'n_{{ i + }}' }).length, 1)
  assert.equal(hostValidate({ type: 'Slider', name: '1bad' }).length, 1)
  assert.equal(hostValidate({ type: 'Slider', name: '' }).length, 1)
  assert.equal(hostValidate({ type: 'Slider', name: '__proto__' }).length, 1)
  assert.equal(hostValidate({ type: 'Slider', name: 'n_{{ i }}' }).length, 0)
})
