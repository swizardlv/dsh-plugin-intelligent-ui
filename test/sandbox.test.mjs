import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import {
  buildSandboxDocument, escapeScript, validateSavedState, MAX_JS_BYTES, MAX_STATE_BYTES, JS_HEIGHT,
} from '../src/sandbox.js'

const here = dirname(fileURLToPath(import.meta.url))
const clientSource = readFileSync(join(here, '..', 'client.js'), 'utf8')
let def
new Function('window', clientSource)({ __ModuleLoader__: { load(d) { def = d } } })
const mod = def.factory(() => ({
  createElement: () => ({}), Fragment: 0, Component: class {}, useState: () => [0, () => {}],
  useMemo: (f) => f(), useId: () => 'id', createContext: () => ({}), useContext: () => '',
  useEffect: () => {}, useRef: () => ({ current: null }),
}))

test('the sandbox document has a CSP that blocks everything but inline script/style', () => {
  const doc = buildSandboxDocument('ui.root.textContent = "hi"', null)
  assert.match(doc, /http-equiv="Content-Security-Policy"/)
  assert.match(doc, /default-src 'none'/)
  assert.match(doc, /script-src 'unsafe-inline'/)
  assert.doesNotMatch(doc, /connect-src|https?:/)
})

test('the document defines the restricted ui API only', () => {
  const doc = buildSandboxDocument('1', null)
  assert.match(doc, /var ui = \{/)
  for (const m of ['root: root', 'state: state', 'save: function', 'setHeight: function']) assert.match(doc, new RegExp(m.replace(':', ':\\s*')), m)
  assert.match(doc, /window\.ui = ui/)
  assert.match(doc, /postMessage/)
  assert.match(doc, /__intelligent_ui/)
})

test('model code is escaped so a closing script tag cannot break out', () => {
  const doc = buildSandboxDocument('const s = "</script><script>alert(1)</script>"', null)
  assert.equal((doc.match(/<\/script>/g) || []).length, 1, 'only the bootstrap closing tag remains')
  assert.match(doc, /<\\\/script>/)
})

test('state JSON cannot close the script tag', () => {
  const doc = buildSandboxDocument('1', { x: '</script><img src=x onerror=alert(1)>' })
  assert.equal((doc.match(/<\/script>/g) || []).length, 1)
  assert.match(doc, /\\u003c/)
})

test('initial state is embedded as JSON', () => {
  const doc = buildSandboxDocument('1', { n: 7 })
  assert.match(doc, /var state = \{"n":7\};/)
})

test('undefined or null state becomes null', () => {
  assert.match(buildSandboxDocument('1', undefined), /var state = null;/)
  assert.match(buildSandboxDocument('1', null), /var state = null;/)
})

test('theme CSS is injected', () => {
  const doc = buildSandboxDocument('1', null, ':root{--dsw-alias-link:blue}')
  assert.match(doc, /--dsw-alias-link:blue/)
})

test('validateSavedState accepts JSON values up to MAX_STATE_BYTES', () => {
  assert.deepEqual(validateSavedState({ a: 1 }), { ok: true, value: { a: 1 } })
  assert.equal(validateSavedState([1, 2]).ok, true)
  assert.equal(validateSavedState('x').ok, true)
  const big = 'x'.repeat(MAX_STATE_BYTES + 1)
  assert.equal(validateSavedState(big).ok, false)
  assert.equal(validateSavedState(undefined).ok, false)
})

test('host and client sandbox builders produce identical documents', () => {
  const code = 'ui.root.textContent = String(ui.state.n)'
  const a = buildSandboxDocument(code, { n: 3 }, ':root{--x:1}')
  const b = mod.__test.buildSandboxDocument(code, { n: 3 }, ':root{--x:1}')
  assert.equal(a, b)
})

test('host and client escapeScript / validateSavedState agree', () => {
  assert.equal(escapeScript('a</script>b'), mod.__test.escapeScript('a</script>b'))
  assert.deepEqual(validateSavedState({ a: 1 }), mod.__test.validateSavedState({ a: 1 }))
})

test('constants are exported', () => {
  assert.equal(typeof MAX_JS_BYTES, 'number')
  assert.ok(MAX_JS_BYTES === 64 * 1024)
  assert.equal(JS_HEIGHT.min, 60)
  assert.equal(JS_HEIGHT.max, 600)
})
