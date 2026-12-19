/**
 * v0.17 — JSX-lite structural sugar: <Tabs><Tab label>…</Tab></Tabs> and
 * <Accordion><Section title>…</Section></Accordion>.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { compileJsx } from '../src/jsx.js'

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

test('v0.17: <Tabs><Tab label>…</Tab></Tabs> compiles to the tabs array', () => {
  const r = compileJsx('<Tabs><Tab label="One"><Text>t</Text></Tab><Tab label="Two">hi</Tab></Tabs>')
  assert.equal(r.ok, true)
  assert.deepEqual(r.tree, {
    type: 'Tabs',
    tabs: [
      { label: 'One', children: [{ type: 'Text', text: 't' }] },
      { label: 'Two', children: [{ type: 'Text', text: 'hi' }] },
    ],
  })
})

test('v0.17: <Accordion><Section title>…</Section></Accordion> compiles to the items array (Item alias too)', () => {
  const r = compileJsx('<Accordion><Section title="More"><Text>in</Text></Section><Item title="Less">x</Item></Accordion>')
  assert.equal(r.ok, true)
  assert.deepEqual(r.tree, {
    type: 'Accordion',
    items: [
      { title: 'More', children: [{ type: 'Text', text: 'in' }] },
      { title: 'Less', children: [{ type: 'Text', text: 'x' }] },
    ],
  })
})

test('v0.17: an empty Tab child works (children: [])', () => {
  const r = compileJsx('<Tabs><Tab label="A" /></Tabs>')
  assert.equal(r.ok, true)
  assert.deepEqual(r.tree.tabs, [{ label: 'A', children: [] }])
})

test('v0.17: Tabs/Accordion still take the attribute form (tabs={...})', () => {
  const r = compileJsx('<Tabs tabs={[{label:"a", children:[]}]} />')
  assert.equal(r.ok, true)
  assert.deepEqual(r.tree.tabs, [{ label: 'a', children: [] }])
})

test('v0.17: a Tab without a label is a validation problem; mixed Tab + other children too', () => {
  assert.equal(compileJsx('<Tabs><Tab><Text>t</Text></Tab></Tabs>').ok, false)
  assert.equal(compileJsx('<Tabs><Tab label="a"/><Text>oops</Text></Tabs>').ok, false)
})

test('v0.17: nested structure inside Tab children (a Card etc.) still compiles', () => {
  const r = compileJsx('<Tabs><Tab label="A"><Card title="c"><Text>{x}</Text></Card></Tab></Tabs>')
  assert.equal(r.ok, true)
  assert.equal(r.tree.tabs[0].children[0].type, 'Card')
  assert.equal(r.tree.tabs[0].children[0].children[0].text, '{{ x }}')
})

test('v0.17: host and client JSX compilers agree on the sugar', () => {
  const cases = [
    '<Tabs><Tab label="One"><Text>t</Text></Tab><Tab label="Two">hi</Tab></Tabs>',
    '<Accordion><Section title="More"><Text>in</Text></Section></Accordion>',
    '<Tabs><Tab><Text>t</Text></Tab></Tabs>',
  ]
  for (const c of cases) assert.deepEqual(T.compileJsx(c), compileJsx(c), c.slice(0, 30))
})
