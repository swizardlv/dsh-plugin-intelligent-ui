/**
 * v0.7 — the expression layer: `vars`, `{{ expr }}`, `when`, `Each`, named state.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { parseExpr, evalExpr, interpolate, tokenize } from '../src/expr.js'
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
const v = hostValidate

/* ------------------------- the expression evaluator ------------------------- */

const S = { n: 3, items: ['a', 'b'], user: { name: 'z' }, ok: true, empty: [] }

test('arithmetic, comparison, logic and the ternary', () => {
  assert.equal(evalExpr('1 + 2 * 3', S), 7)
  assert.equal(evalExpr('(1 + 2) * 3', S), 9)
  assert.equal(evalExpr('n * 75', S), 225)
  assert.equal(evalExpr('n > 2', S), true)
  assert.equal(evalExpr('n > 2 && n < 10', S), true)
  assert.equal(evalExpr('!ok', S), false)
  assert.equal(evalExpr('n > 2 ? "big" : "small"', S), 'big')
  assert.equal(evalExpr('n % 2', S), 1)
})

test('member access is safe: a missing path is undefined, never a throw', () => {
  assert.equal(evalExpr('user.name', S), 'z')
  assert.equal(evalExpr('items[1]', S), 'b')
  assert.equal(evalExpr('items.length', S), 2)
  assert.equal(evalExpr('missing.deep.path', S), undefined)
  assert.equal(evalExpr('items[99]', S), undefined)
})

test('the tiny helper set: len, join, round, upper...', () => {
  assert.equal(evalExpr('len(items)', S), 2)
  assert.equal(evalExpr('join(items, "-")', S), 'a-b')
  assert.equal(evalExpr('round(2.6)', S), 3)
  assert.equal(evalExpr('upper("ab")', S), 'AB')
  assert.equal(evalExpr('max(1, 5, 3)', S), 5)
})

test('a syntax error is reported by parseExpr and evalExpr gives undefined', () => {
  assert.throws(() => parseExpr('n +'))
  assert.throws(() => parseExpr(''))
  assert.throws(() => parseExpr('n > 5 > 6 ?'))
  assert.throws(() => parseExpr("'unterminated"))
  assert.equal(evalExpr('n +', S), undefined)
  assert.equal(typeof tokenize('n + 1').length, 'number')
})

test('interpolate replaces every {{ expr }} in a string', () => {
  assert.equal(interpolate('共 {{ n }} 份，需 {{ n * 75 }} g', S), '共 3 份，需 225 g')
  assert.equal(interpolate('no template', S), 'no template')
  assert.equal(interpolate('{{ missing }}!', S), '!')
  assert.equal(interpolate('{{ n }} {{ n }}', S), '3 3')
})

/* -------- the inline client copy must agree with the host copy (parity) -------- */

test('client and host expression copies agree on every sample expression', () => {
  const exprs = ['1+2', 'n*75', 'n > 2', 'n>2?"big":"small"', 'items[1]', 'user.name', 'missing.deep', 'len(items)', 'join(items,"-")', '!ok', '1/0', 'n +']
  for (const e of exprs) {
    let host, client
    try { host = evalExpr(e, S) } catch (err) { host = 'ERR' }
    try { client = T.evalExpr(e, S) } catch (err) { client = 'ERR' }
    assert.deepEqual(client, host, e)
  }
  assert.equal(T.interpolate('共 {{ n }} 份', S), interpolate('共 {{ n }} 份', S))
  assert.throws(() => T.parseExpr('n +'))
})

/* --------------------------------- validation --------------------------------- */

test('a valid v0.7 tree: vars, when, name, Each, {{ }}', () => {
  const tree = {
    type: 'Stack', vars: { n: 3, items: ['a'] },
    children: [
      { type: 'Text', text: '共 {{ n }} 份' },
      { type: 'Slider', name: 'n', label: '份数', value: 3 },
      { type: 'Callout', text: 'hi', when: 'n > 8' },
      { type: 'Each', of: 'items', as: 'it', index: 'i', children: [{ type: 'Text', text: '{{ it }}' }] },
    ],
  }
  assert.deepEqual(v(tree), [])
  assert.deepEqual(T.validateTree(tree), [])
})

test('when must be a non-empty, parsable expression', () => {
  assert.equal(v({ type: 'Text', text: 'x', when: '' }).length, 1)
  assert.equal(v({ type: 'Text', text: 'x', when: 'n >' }).length, 1)
  assert.equal(v({ type: 'Text', text: 'x', when: 5 }).length, 1)
  assert.equal(v({ type: 'Text', text: 'x', when: 'n > 1' }).length, 0)
})

test('name is an identifier and only on Slider / Toggle / Tabs', () => {
  assert.equal(v({ type: 'Slider', name: 'n' }).length, 0)
  assert.equal(v({ type: 'Toggle', name: 'on' }).length, 0)
  assert.equal(v({ type: 'Tabs', tabs: [], name: 't' }).length, 0)
  assert.equal(v({ type: 'Text', text: 'x', name: 'n' }).length, 1)
  assert.equal(v({ type: 'Slider', name: '1bad' }).length, 1)
  assert.equal(v({ type: 'Slider', name: '' }).length, 1)
})

test('vars must be an object', () => {
  assert.equal(v({ type: 'Stack', vars: [1, 2] }).length, 1)
  assert.equal(v({ type: 'Stack', vars: 'x' }).length, 1)
  assert.equal(v({ type: 'Stack', vars: { a: 1 } }).length, 0)
})

test('Each requires an `of` expression and identifier as/index names', () => {
  assert.equal(v({ type: 'Each', of: 'items', children: [] }).length, 0)
  assert.equal(v({ type: 'Each', children: [] }).length, 1)
  assert.equal(v({ type: 'Each', of: 'items +', children: [] }).length, 1)
  assert.equal(v({ type: 'Each', of: 'items', as: '1x', children: [] }).length, 1)
  assert.equal(v({ type: 'Each', of: 'items', index: 'i', children: [] }).length, 0)
  assert.equal(v({ type: 'Each', of: 'items', children: 'x' }).length, 1)
})

test('a malformed {{ expression }} in a text field is a validation problem', () => {
  const p = v({ type: 'Text', text: '共 {{ n + }} 份' })
  assert.equal(p.length, 1)
  assert.match(p[0], /invalid expression/)
  assert.equal(v({ type: 'Text', text: '共 {{ n }} 份' }).length, 0)
  // a Js code string is not a template: it is skipped
  assert.equal(v({ type: 'Js', code: 'const s = "{{ n + }}"' }).length, 0)
})
