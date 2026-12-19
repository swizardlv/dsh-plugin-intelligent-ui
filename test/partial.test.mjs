/**
 * v0.5 — partial JSON repair for streaming + stable block id.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { parsePartialTree, tryClosePrefix } from '../src/partial.js'

const here = dirname(fileURLToPath(import.meta.url))
const clientSource = readFileSync(join(here, '..', 'client.js'), 'utf8')
let def
new Function('window', clientSource)({ __ModuleLoader__: { load(d) { def = d } } })
const mod = def.factory(() => ({
  createElement: () => ({}), Fragment: 0, Component: class {}, useState: () => [0, () => {}],
  useMemo: (f) => f(), useId: () => 'id', createContext: () => ({}), useContext: () => '',
  useEffect: () => {}, useRef: () => ({ current: null }),
}))
const clientPartial = mod.__test.parsePartialTree
const clientClose = mod.__test.tryClosePrefix
const blockIdOf = mod.__test.blockIdOf

const FULL = JSON.stringify({
  type: 'Stack', gap: 10,
  children: [
    { type: 'Heading', text: 'Hello' },
    { type: 'Stat', label: 'Flour', value: '525 g' },
    { type: 'Slider', label: 'n', value: 7 },
  ],
})

test('every prefix of a realistic block either parses to a tree or says not yet', () => {
  for (let i = 1; i <= FULL.length; i++) {
    const r = parsePartialTree(FULL.slice(0, i))
    if (r.ok) assert.ok(typeof r.tree.type === 'string')
  }
})

test('a prefix ending inside a string is closed and rendered', () => {
  const r = parsePartialTree('{"type":"Heading","text":"Hel')
  assert.equal(r.ok, true)
  assert.equal(r.tree.type, 'Heading')
})

test('a prefix after a closed child item includes that child', () => {
  const code = '{"type":"Stack","children":[{"type":"Heading","text":"x"},'
  const r = parsePartialTree(code)
  assert.equal(r.ok, true)
  assert.equal(r.tree.children.length, 1)
  assert.equal(r.tree.children[0].text, 'x')
})

test('a prefix that has only the root and opening bracket is ok (empty children)', () => {
  const r = parsePartialTree('{"type":"Stack","children":[')
  assert.equal(r.ok, true)
  assert.deepEqual(r.tree.children ?? [], [])
})

test('an abandoned value is dropped, not guessed', () => {
  const r = parsePartialTree('{"type":"Stack","children":[{"type":"Stat","label":"Flour","value":"52')
  assert.equal(r.ok, true)
  const stat = r.tree.children[0]
  assert.equal(stat.label, 'Flour')
  assert.equal(stat.value, undefined) // the unfinished value is not included
})

test('garbage or empty input is not a tree', () => {
  assert.equal(parsePartialTree('').ok, false)
  assert.equal(parsePartialTree('{"type":').ok, false)
  assert.equal(parsePartialTree('hello').ok, false)
  assert.equal(parsePartialTree('[1,2]').ok, false)
})

test('a complete document parses to the same tree as JSON.parse', () => {
  const r = parsePartialTree(FULL)
  assert.deepEqual(r.tree, JSON.parse(FULL))
})

test('tryClosePrefix handles a dangling backslash and a trailing comma', () => {
  assert.deepEqual(tryClosePrefix('{"a":"x\\'), { a: 'x' })
  assert.deepEqual(tryClosePrefix('{"a":[1,2,'), { a: [1, 2] })
})

test('host and client partial parsers agree', () => {
  for (let i = 1; i <= FULL.length; i += 7) {
    const a = JSON.stringify(parsePartialTree(FULL.slice(0, i)))
    const b = JSON.stringify(clientPartial(FULL.slice(0, i)))
    assert.equal(a, b, 'prefix ' + i)
  }
  assert.equal(JSON.stringify(tryClosePrefix('{"a":"x\\')), JSON.stringify(clientClose('{"a":"x\\')))
})

test('blockIdOf is stable while the block streams (same prefix → same id)', () => {
  const a = blockIdOf(FULL.slice(0, 130))
  const b = blockIdOf(FULL.slice(0, 150))
  const c = blockIdOf(FULL)
  assert.equal(a, b)
  assert.equal(b, c)
})

test('blockIdOf differs for blocks with different leading text', () => {
  assert.notEqual(blockIdOf('{"type":"Heading","text":"a"}'), blockIdOf('{"type":"Heading","text":"b"}'))
})

test('state key (block | node hash) is the same from a streamed prefix to the final block', () => {
  const node = { type: 'Slider', label: 'n', value: 7 }
  const nodeHash = mod.__test.hashText(JSON.stringify(node))
  const streamed = blockIdOf(FULL.slice(0, 150)) + '|' + nodeHash
  const final = blockIdOf(FULL) + '|' + nodeHash
  assert.equal(streamed, final)
})

/* ------------------------- v0.10 — streaming failure memo ------------------------- */

test('v0.10: a failed prefix remembers its cut count (memo), a later chunk skips the old cuts', () => {
  const T = mod.__test
  T.resetPartialFail()
  const bad = JSON.stringify({ type: 'Stack', children: [
    { type: 'Callout', tone: 'purple', text: 'bad' },
    ...Array.from({ length: 300 }, (_, i) => ({ type: 'Text', text: 'row ' + i + ' ' + 'x'.repeat(60) })),
  ] })
  const a = T.parsePartialTree(bad.slice(0, 8000))
  const memo = T.getPartialFail()
  assert.ok(memo, 'a failed parse stores the memo')
  assert.equal(memo.text, bad.slice(0, 8000))
  assert.ok(memo.cutsCount > 0)

  // next chunk = same text + more: the memo is a prefix of it
  const b = T.parsePartialTree(bad.slice(0, 12000))
  assert.equal(b.ok, false)
  const memo2 = T.getPartialFail()
  assert.equal(memo2.text, bad.slice(0, 12000))
  assert.ok(memo2.cutsCount >= memo.cutsCount)
  T.resetPartialFail()
})

test('v0.10: the memo does not change the answer — every prefix still agrees with the pure parser', () => {
  const bad = JSON.stringify({ type: 'Stack', children: [
    { type: 'Callout', tone: 'purple', text: 'bad' },
    ...Array.from({ length: 60 }, (_, i) => ({ type: 'Text', text: 'row ' + i })),
  ] })
  mod.__test.resetPartialFail()
  const results = []
  for (let i = 100; i <= bad.length; i += 100) results.push(JSON.stringify(mod.__test.parsePartialTree(bad.slice(0, i))))
  mod.__test.resetPartialFail()
  for (let i = 100, k = 0; i <= bad.length; i += 100, k++) {
    assert.equal(JSON.stringify(parsePartialTree(bad.slice(0, i))), results[k], 'prefix ' + i)
  }
})
