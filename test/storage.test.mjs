/**
 * v0.4 — localStorage persistence.
 * Runs the real React (react-dom/server) with a global localStorage stub.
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
  test('storage tests (skipped: dev dependencies missing)', { skip: true }, () => {})
  process.exit(0)
}

const here = dirname(fileURLToPath(import.meta.url))
const clientSource = readFileSync(join(here, '..', 'client.js'), 'utf8')
let def
new Function('window', clientSource)({ __ModuleLoader__: { load(d) { def = d } } })
const mod = def.factory((id) => { if (id === 'react') return React; throw new Error(id) })

let Fence
mod.apply({ slots: { inject: (_k, cb) => cb(), register: (_s, c) => { Fence = c } } })

/** In-memory localStorage implementation. */
function makeStorage() {
  const m = new Map()
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)) },
    removeItem: (k) => { m.delete(k) },
    clear: () => m.clear(),
    get length() { return m.size },
    _map: m,
  }
}

globalThis.localStorage = makeStorage()

function render(code, sessionId) {
  return renderToStaticMarkup(React.createElement(Fence, {
    code: JSON.stringify(code), streaming: false, children: 'FALLBACK', sessionId,
  }))
}

const SLIDER_BLOCK = { type: 'Stack', children: [{ type: 'Slider', label: 'x', min: 0, max: 10, value: 3 }] }
const SLIDER_NODE = SLIDER_BLOCK.children[0]
const KEY = mod.__test.blockHash(JSON.stringify(SLIDER_BLOCK)) + '|' + mod.__test.hashText(JSON.stringify(SLIDER_NODE))

test('readPersisted/writePersisted round-trip per session', () => {
  globalThis.localStorage.clear()
  assert.equal(mod.__test.readPersisted('s1', 'k'), undefined)
  mod.__test.writePersisted('s1', 'k', { a: 1 })
  assert.deepEqual(mod.__test.readPersisted('s1', 'k'), { a: 1 })
  assert.equal(mod.__test.readPersisted('s2', 'k'), undefined, 'sessions are isolated')
  assert.deepEqual(mod.__test.readSessionState('s1'), { k: { a: 1 } })
})

test('the stored JSON lives under dsh-intelligent-ui:v1:<sessionId>', () => {
  globalThis.localStorage.clear()
  mod.__test.writePersisted('s1', 'k', 5)
  const raw = globalThis.localStorage.getItem('dsh-intelligent-ui:v1:s1')
  assert.ok(raw)
  assert.deepEqual(JSON.parse(raw), { k: 5 })
})

test('a persisted slider value is used as the initial SSR value for that session', () => {
  globalThis.localStorage.clear()
  mod.__test.stateCache.clear()
  mod.__test.writePersisted('s1', KEY, 9)
  const out = render(SLIDER_BLOCK, 's1')
  assert.match(out, /aria-valuetext="9"/)
  // another session still sees the default
  const other = render(SLIDER_BLOCK, 's2')
  assert.match(other, /aria-valuetext="3"/)
})

test('without any stored value the node default is used', () => {
  globalThis.localStorage.clear()
  mod.__test.stateCache.clear()
  const out = render(SLIDER_BLOCK, 's3')
  assert.match(out, /aria-valuetext="3"/)
})

test('the in-memory cache still takes precedence over localStorage', () => {
  globalThis.localStorage.clear()
  mod.__test.stateCache.clear()
  mod.__test.writePersisted('s1', KEY, 9)
  mod.__test.cacheSet(KEY, 4)
  const out = render(SLIDER_BLOCK, 's1')
  assert.match(out, /aria-valuetext="4"/)
  mod.__test.stateCache.clear()
})

test('the per-session stored object is capped at LS_MAX_KEYS', () => {
  globalThis.localStorage.clear()
  for (let i = 0; i < 260; i++) mod.__test.writePersisted('s1', 'k' + i, i)
  const all = mod.__test.readSessionState('s1')
  assert.equal(Object.keys(all).length, 200)
  assert.equal(all.k0, undefined, 'oldest keys are dropped')
  assert.equal(all.k259, 259)
})

test('a corrupted stored blob falls back to {} instead of throwing', () => {
  globalThis.localStorage.clear()
  globalThis.localStorage.setItem('dsh-intelligent-ui:v1:s1', 'not json')
  assert.deepEqual(mod.__test.readSessionState('s1'), {})
  assert.doesNotThrow(() => render(SLIDER_BLOCK, 's1'))
})

test('storage exceptions are swallowed (localStorage throws)', () => {
  const prev = globalThis.localStorage
  globalThis.localStorage = { getItem() { throw new Error('denied') }, setItem() { throw new Error('denied') } }
  try {
    assert.deepEqual(mod.__test.readSessionState('s1'), {})
    assert.equal(mod.__test.writePersisted('s1', 'k', 1), false)
    assert.doesNotThrow(() => render(SLIDER_BLOCK, 's1'))
  } finally { globalThis.localStorage = prev }
})

test('the fence passes sessionId down: without it, no persisted value is read', () => {
  globalThis.localStorage.clear()
  mod.__test.stateCache.clear()
  mod.__test.writePersisted('s1', KEY, 9)
  const noSession = renderToStaticMarkup(React.createElement(Fence, {
    code: JSON.stringify(SLIDER_BLOCK), streaming: false, children: 'F',
  }))
  assert.match(noSession, /aria-valuetext="3"/)
  globalThis.localStorage.clear()
})
