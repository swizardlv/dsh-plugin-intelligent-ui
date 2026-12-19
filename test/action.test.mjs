/**
 * v0.6 — Button action channel.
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
const mod = def.factory(() => ({
  createElement: () => ({}), Fragment: 0, Component: class {}, useState: () => [0, () => {}],
  useMemo: (f) => f(), useId: () => 'id', createContext: () => ({}), useContext: () => '',
  useEffect: () => {}, useRef: () => ({ current: null }),
}))

const v = (node) => validateTree(node)

test('a Button with a valid action passes validation', () => {
  assert.deepEqual(v({ type: 'Button', label: 'Go', action: { prompt: 'more please' } }), [])
  assert.deepEqual(v({ type: 'Button', label: 'Copy', action: { copy: 'hello' } }), [])
  assert.deepEqual(v({ type: 'Button', label: 'Cmd', action: { command: '/compact' } }), [])
})

test('action must have exactly one known key', () => {
  assert.equal(v({ type: 'Button', action: { prompt: 'a', copy: 'b' } }).length, 1)
  assert.equal(v({ type: 'Button', action: { nope: 'a' } }).length, 1)
  assert.equal(v({ type: 'Button', action: {} }).length, 1)
  assert.equal(v({ type: 'Button', action: 'prompt' }).length, 1)
})

test('action value must be a non-empty string', () => {
  assert.equal(v({ type: 'Button', action: { prompt: '' } }).length, 1)
  assert.equal(v({ type: 'Button', action: { prompt: 5 } }).length, 1)
  assert.equal(v({ type: 'Button', action: { prompt: 'x'.repeat(2001) } }).length, 1)
})

test('only a Button may carry an action', () => {
  assert.equal(v({ type: 'Text', text: 'x', action: { prompt: 'a' } }).length, 1)
})

test('runButtonAction prompt: setDraft + submit', () => {
  let drafted = null, submitted = 0
  const env = { inputActions: { setDraft: (t) => { drafted = t }, submit: () => { submitted++ } }, sessionId: 's1' }
  const r = mod.__test.runButtonAction({ prompt: 'hello' }, env)
  assert.equal(r, 'sent')
  assert.equal(drafted, 'hello')
  assert.equal(submitted, 1)
})

test('runButtonAction copy: navigator.clipboard.writeText', async () => {
  let copied = null
  const desc = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText: (t) => { copied = t; return Promise.resolve() } } }, configurable: true })
  try {
    const r = await mod.__test.runButtonAction({ copy: 'text' }, {})
    assert.equal(copied, 'text')
    assert.equal(r, 'copied')
  } finally {
    if (desc) Object.defineProperty(globalThis, 'navigator', desc)
  }
})

test('runButtonAction command: ctx.remote.commands.execute(sessionId, line, [])', async () => {
  const calls = []
  mod.__test.setClientRuntime({ remote: { commands: { execute: (sid, line, att) => { calls.push([sid, line, att]); return Promise.resolve({ ok: true, value: {} }) } } } })
  const r = await mod.__test.runButtonAction({ command: '/compact' }, { sessionId: 's1' })
  assert.deepEqual(calls, [['s1', '/compact', []]])
  assert.match(String(r), /ran/)
})

test('runButtonAction command refuses a failed result', async () => {
  mod.__test.setClientRuntime({ remote: { commands: { execute: () => Promise.resolve({ ok: false, error: { message: 'nope' } }) } } })
  await assert.rejects(() => Promise.resolve(mod.__test.runButtonAction({ command: '/x' }, { sessionId: 's' })))
})

test('runButtonAction without an action returns undefined', () => {
  assert.equal(mod.__test.runButtonAction(undefined, {}), undefined)
})

test('action shows as a data-action attribute in the rendered Button (string-level check)', () => {
  assert.match(src, /data-action/)
})
