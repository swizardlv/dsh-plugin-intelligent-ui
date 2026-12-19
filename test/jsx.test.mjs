/**
 * v0.15 — JSX-lite: the JSX-ish syntax for ```intelligent-ui blocks + implicit closing.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { compileJsx, closeJsx, looksLikeJsx, parsePartialJsx } from '../src/jsx.js'
import { checkBlock } from '../index.js'
import { compileBlock } from '../src/compile.js'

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

const JSX = '<Stack gap={10}><Heading>Recipe for 7 bagels</Heading><Slider name="n" label="Servings" min={1} max={12} value={3} /><Text>Flour: {n * 75} g</Text><Callout tone="warn" when={n > 8}>A big batch.</Callout><Each of={items} as="it"><Text>{it.name}</Text></Each></Stack>'

test('looksLikeJsx detects a JSX body (and not JSON)', () => {
  assert.equal(looksLikeJsx('<Stack/>'), true)
  assert.equal(looksLikeJsx('  <Text>x</Text>'), true)
  assert.equal(looksLikeJsx('{"type":"Stack"}'), false)
  assert.equal(looksLikeJsx(''), false)
})

test('compileJsx: a nested tree with children, attrs and text children', () => {
  const r = compileJsx(JSX)
  assert.equal(r.ok, true)
  const t = r.tree
  assert.equal(t.type, 'Stack')
  assert.equal(t.gap, 10)
  assert.equal(t.children.length, 5)
  assert.deepEqual(t.children[0], { type: 'Heading', text: 'Recipe for 7 bagels' })
  assert.deepEqual(t.children[1], { type: 'Slider', name: 'n', label: 'Servings', min: 1, max: 12, value: 3 })
  assert.equal(t.children[2].text, 'Flour: {{ n * 75 }} g')
  assert.equal(t.children[3].when, 'n > 8')
  assert.equal(t.children[3].text, 'A big batch.')
  assert.equal(t.children[4].type, 'Each')
  assert.equal(t.children[4].of, 'items')
  assert.equal(t.children[4].as, 'it')
  assert.equal(t.children[4].children[0].text, '{{ it.name }}')
})

test('compileJsx: {expr} attributes — literal numbers/arrays/objects vs expression strings', () => {
  const a = compileJsx('<Chart kind="bar" values={[3,7,5]} labels={["a","b","c"]} />')
  assert.equal(a.ok, true)
  assert.deepEqual(a.tree.values, [3, 7, 5])
  const b = compileJsx('<Stack vars={{n: 3}}><Text>hi {n}</Text></Stack>')
  assert.equal(b.ok, true)
  assert.deepEqual(b.tree.vars, { n: 3 })
  assert.equal(b.tree.children[0].text, 'hi {{ n }}')
  const c = compileJsx('<List ordered items={["a","b"]} />')
  assert.deepEqual(c.tree, { type: 'List', ordered: true, items: ['a', 'b'] })
})

test('compileJsx: text child goes to text (Button: label); mixed content → Text nodes', () => {
  assert.equal(compileJsx('<Button>Go</Button>').tree.label, 'Go')
  const mixed = compileJsx('<Stack>Hello <Heading>H</Heading> world</Stack>')
  assert.deepEqual(mixed.tree.children, [{ type: 'Text', text: 'Hello' }, { type: 'Heading', text: 'H' }, { type: 'Text', text: 'world' }])
})

test('compileJsx: errors are reasons not throws (mismatched close, junk, validation)', () => {
  assert.equal(compileJsx('<Stack><Text>hi').ok, false)
  assert.match(compileJsx('<Stack><Text>hi').reason, /closing tag/)
  assert.equal(compileJsx('<Stack></Text>').ok, false)
  assert.equal(compileJsx('<Text>x</Text> trailing').ok, false)
  assert.equal(compileJsx('<Callout tone="purple">x</Callout>').ok, false)   // validateTree catches it
})

test('closeJsx closes the open tags (implicit closing) and drops a cut tag / expression', () => {
  assert.equal(closeJsx('<Stack><Text>hi'), '<Stack><Text>hi</Text></Stack>')
  assert.equal(closeJsx('<Stack><Text>hi</Text>'), '<Stack><Text>hi</Text></Stack>')
  assert.equal(closeJsx('<Stack><Text>hi</Text><Text>the'), '<Stack><Text>hi</Text><Text>the</Text></Stack>')
  assert.equal(closeJsx('<Stack><Slider name="n" value={3} />'), '<Stack><Slider name="n" value={3} /></Stack>')
  assert.equal(closeJsx('<Stack><Text>a </'), '<Stack><Text>a </Text></Stack>')   // a cut `<` reads as text
})

test('parsePartialJsx: a cut-off JSX prefix already parses to a usable tree', () => {
  const r = parsePartialJsx('<Stack><Heading>Hi</Heading><Text>Flour: {n * 75')
  assert.equal(r.ok, true)
  assert.equal(r.tree.type, 'Stack')
  assert.equal(r.tree.children.length, 2)
  assert.equal(r.tree.children[1].text, 'Flour:')   // the cut {expr} is dropped
  const r2 = parsePartialJsx('<Stack><Heading>Hi</Heading><Text>Flour')
  assert.equal(r2.ok, true)
  assert.equal(r2.tree.children[1].text, 'Flour')
})

test('host and client JSX compilers agree', () => {
  for (const jsx of [JSX, '<Chart kind="bar" values={[3,7,5]} />', '<Stack vars={{n:3}}><Text>hi {n}</Text></Stack>', '<Stack><Text>hi']) {
    assert.deepEqual(T.compileJsx(jsx), compileJsx(jsx), jsx.slice(0, 30))
  }
  assert.equal(T.closeJsx('<Stack><Text>hi'), closeJsx('<Stack><Text>hi'))
})

test('the client parseTree / parsePartialTree accept JSX-lite bodies', () => {
  assert.equal(T.parseTree(JSX).ok, true)
  assert.equal(T.parseTree(JSX).tree.type, 'Stack')
  assert.equal(T.parsePartialTree('<Stack><Heading>Hi').ok, true)
  // JSON still works (and a non-JSON non-JSX body still says not valid JSON)
  assert.equal(T.parseTree('{"type":"Text","text":"x"}').ok, true)
  assert.equal(T.parseTree('not json').reason, 'not valid JSON')
})

test('host checkBlock and compileBlock accept JSX-lite and report its summary', () => {
  const r = checkBlock('<Stack><Heading>Hi</Heading></Stack>')
  assert.equal(r.ok, true)
  assert.equal(r.summary.nodes, 2)
  assert.ok(r.summary.types.includes('Heading'))
  assert.equal(checkBlock('<Stack><Text>hi').ok, false)
  const c = compileBlock('<Stack><Heading>Hi</Heading></Stack>')
  assert.equal(c.ok, true)
  assert.equal(c.nodes, 2)
})
