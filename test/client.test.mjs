import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const clientSource = readFileSync(join(here, '..', 'client.js'), 'utf8')

/** Load client.js as the browser module loader would: capture the definition, call the factory. */
function loadClient() {
  let def
  const window = { __ModuleLoader__: { load(d) { def = d } } }
  // Evaluate the module body with `window` injected into its scope.
  const fn = new Function('window', clientSource)
  fn(window)
  assert.ok(def, 'client.js called window.__ModuleLoader__.load')
  assert.equal(def.id, '@swizardlv/dsh-plugin-intelligent-ui')

  class Component { constructor(props) { this.props = props } }
  Component.getDerivedStateFromError = undefined
  const react = {
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    Fragment: Symbol('Fragment'),
    Component,
    useState: (v) => [typeof v === 'function' ? v() : v, () => {}],
    useMemo: (fn) => fn(),
    useId: () => 'test-id',
    createContext: (value) => ({ _value: value, Provider: Symbol('Provider') }),
    useContext: () => '',
    useEffect: () => {},
    useRef: () => ({ current: null }),
  }
  return def.factory((id) => {
    if (id === 'react') return react
    throw new Error('unexpected require: ' + id)
  })
}

const mod = loadClient()
const { parseTree, validateTree, LIMITS } = mod.__test

test('parseTree accepts a minimal node', () => {
  const r = parseTree('{"type":"Heading","text":"hi"}')
  assert.equal(r.ok, true)
  assert.equal(r.tree.type, 'Heading')
})

test('parseTree rejects invalid JSON', () => {
  assert.equal(parseTree('{"type":"Heading",').ok, false)
})

test('parseTree rejects a non-object root', () => {
  assert.equal(parseTree('[1,2,3]').ok, false)
  assert.equal(parseTree('"text"').ok, false)
})

test('parseTree rejects a node without type', () => {
  assert.equal(parseTree('{"text":"x"}').ok, false)
})

test('validateTree walks children and reports the path', () => {
  const problems = validateTree({ type: 'Stack', children: [{ type: 'Heading' }, { text: 'oops' }] })
  assert.equal(problems.length, 1)
  assert.match(problems[0], /children\[1\]/)
})

test('validateTree rejects a children field that is not an array', () => {
  const problems = validateTree({ type: 'Stack', children: 'nope' })
  assert.equal(problems.length, 1)
  assert.match(problems[0], /children/)
})

test('validateTree rejects an invalid tone', () => {
  const problems = validateTree({ type: 'Callout', text: 'x', tone: 'purple' })
  assert.equal(problems.length, 1)
  assert.match(problems[0], /tone/)
})

test('parseTree rejects a block over the size limit', () => {
  const big = '{"type":"Text","text":"' + 'x'.repeat(LIMITS.maxCodeBytes) + '"}'
  assert.equal(parseTree(big).ok, false)
})

test('parseTree rejects a tree deeper than the limit', () => {
  let node = { type: 'Text', text: 'leaf' }
  for (let i = 0; i < LIMITS.maxDepth + 5; i++) node = { type: 'Stack', children: [node] }
  assert.equal(parseTree(JSON.stringify(node)).ok, false)
})

test('parseTree accepts a realistic nested tree', () => {
  const tree = {
    type: 'Stack', gap: 12, children: [
      { type: 'Heading', text: '7 bagels' },
      { type: 'Stat', label: 'Flour', value: '525 g' },
      { type: 'Row', children: [
        { type: 'Slider', label: 'Servings', min: 1, max: 12, value: 7 },
        { type: 'Badge', text: 'new', tone: 'ok' },
      ] },
      { type: 'Table', columns: ['a', 'b'], rows: [[1, 2], [3, 4]] },
      { type: 'Tabs', tabs: [{ label: 'One', children: [{ type: 'Text', text: 'p' }] }] },
    ],
  }
  assert.equal(parseTree(JSON.stringify(tree)).ok, true)
})

test('every primitive the prompt guide lists exists in TYPES', () => {
  // The FORMAT_GUIDE in index.js names types; make sure they are all rendered.
  const guide = readFileSync(join(here, '..', 'index.js'), 'utf8')
  for (const name of ['Stack', 'Row', 'Card', 'Heading', 'Text', 'Callout', 'Badge', 'Stat',
    'KeyValue', 'Table', 'Bar', 'Slider', 'Toggle', 'Tabs', 'Button',
    'List', 'Code', 'Progress', 'Accordion', 'Image']) {
    assert.match(guide, new RegExp('\\b' + name + '\\b'), 'guide mentions ' + name)
    assert.ok(mod.__test.TYPES[name], 'TYPES has ' + name)
  }
})

test('the fence layer module exports inject and apply', () => {
  assert.deepEqual(mod.inject, ['slots'])
  assert.equal(typeof mod.apply, 'function')
})

test('apply registers the intelligent-ui fence layer on the right slot', () => {
  const calls = []
  const ctx = {
    slots: {
      inject(ownerKey, cb) { assert.equal(ownerKey, 'conversation.chat.markdown.fence'); return cb() },
      register(spec) { calls.push(spec); return () => {} },
    },
  }
  mod.apply(ctx)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].name, 'conversation.chat.markdown.fence')
  assert.equal(calls[0].key, 'intelligent-ui')
})

test('the fence layer renders an unknown type as a placeholder without throwing', () => {
  const layer = (() => {
    let captured
    const ctx = { slots: { inject: (_k, cb) => cb(), register: (s, c) => { captured = c } } }
    mod.apply(ctx)
    return captured
  })()
  // Minimal render via the returned component: streaming=false, valid JSON with an unknown type.
  const el = layer({ code: '{"type":"Nope"}', streaming: false, children: 'FALLBACK' })
  assert.notEqual(el, 'FALLBACK')
  assert.ok(el && typeof el === 'object')
})

test('IntelligentUiFence renders the parsable part while streaming (v0.5)', () => {
  let captured
  const ctx = { slots: { inject: (_k, cb) => cb(), register: (_s, c) => { captured = c } } }
  mod.apply(ctx)
  const out = captured({ code: '{"type":"Heading"', streaming: true, children: 'CHILD' })
  assert.notEqual(out, 'CHILD')
})

test('IntelligentUiFence falls back to children when the streamed JSON is not yet parsable', () => {
  let captured
  const ctx = { slots: { inject: (_k, cb) => cb(), register: (_s, c) => { captured = c } } }
  mod.apply(ctx)
  const out = captured({ code: '{"type":', streaming: true, children: 'CHILD' })
  assert.equal(out, 'CHILD')
})

test('IntelligentUiFence falls back to children plus a reason note when the JSON is invalid', () => {
  let captured
  const ctx = { slots: { inject: (_k, cb) => cb(), register: (_s, c) => { captured = c } } }
  mod.apply(ctx)
  const out = captured({ code: 'not json', streaming: false, children: 'CHILD' })
  assert.equal(out.children[0], 'CHILD')
  // the reason note tells the user why the block was not rendered
  assert.equal(out.children[1].props.role, 'status')
})

test('IntelligentUiFence wraps a valid tree in an error boundary', () => {
  let captured
  const ctx = { slots: { inject: (_k, cb) => cb(), register: (_s, c) => { captured = c } } }
  mod.apply(ctx)
  const out = captured({ code: '{"type":"Heading","text":"hi"}', streaming: false, children: 'CHILD' })
  assert.notEqual(out, 'CHILD')
  // The outer element is the class error boundary; inside it two context
  // providers (SessionContext, BlockContext) wrap the padded div.
  assert.equal(typeof out.type, 'function')
  // walk through the context providers (SessionContext, ActionsContext,
  // BlockContext) until the padded div.
  let inner = out.children[0]
  let guard = 0
  while (inner && typeof inner.type !== 'string' && guard++ < 10) inner = inner.children[0]
  assert.equal(inner.type, 'div')
  // children: [StyleLayer, titleBar|null, rendered node] — v0.12 adds the style layer
  assert.equal(typeof inner.children[0].type, 'function')
  assert.equal(inner.children[inner.children.length - 1].type, mod.__test.TYPES.Heading)
})
