/**
 * v0.14 — the bigger expression helper set: array/string helpers + string lambdas.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { evalExpr, interpolate } from '../src/expr.js'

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

const S = {
  nums: [3, 7, 5, 12],
  rows: [{ name: 'A', price: 3 }, { name: 'B', price: 7 }, { name: 'C', price: 2 }],
  obj: { a: 1, b: 2 },
  s: ' hello world ',
}

test('v0.14 array helpers: sum / avg / first / last / slice / reverse / sort / distinct', () => {
  assert.equal(evalExpr('sum(nums)', S), 27)
  assert.equal(evalExpr('avg(nums)', S), 6.75)
  assert.equal(evalExpr('first(nums)', S), 3)
  assert.equal(evalExpr('last(nums)', S), 12)
  assert.deepEqual(evalExpr('slice(nums, 1, 3)', S), [7, 5])
  assert.deepEqual(evalExpr('reverse(nums)', S), [12, 5, 7, 3])
  assert.deepEqual(evalExpr('sort(nums)', S), [3, 5, 7, 12])
  assert.deepEqual(evalExpr('distinct([1,2,2,3])', S), [1, 2, 3])
  assert.deepEqual(evalExpr('sort(nums)', S), [3, 5, 7, 12], 'input is not mutated')
})

test('v0.14 misc helpers: includes / indexOf / concat / range / keys / values', () => {
  assert.equal(evalExpr('includes(nums, 7)', S), true)
  assert.equal(evalExpr('indexOf(nums, 5)', S), 2)
  assert.deepEqual(evalExpr('concat(nums, [1])', S), [3, 7, 5, 12, 1])
  assert.deepEqual(evalExpr('range(4)', S), [0, 1, 2, 3])
  assert.deepEqual(evalExpr('range(2, 5)', S), [2, 3, 4])
  assert.deepEqual(evalExpr('keys(obj)', S), ['a', 'b'])
  assert.deepEqual(evalExpr('values(obj)', S), [1, 2])
})

test('v0.14 string helpers: split / replace / startsWith / endsWith / trim', () => {
  assert.deepEqual(evalExpr('split(trim(s), " ")', S), ['hello', 'world'])
  assert.equal(evalExpr('trim(s)', S), 'hello world')
  assert.equal(evalExpr('replace(s, "world", "there")', S).includes('there'), true)
  assert.equal(evalExpr('startsWith(trim(s), "hello")', S), true)
  assert.equal(evalExpr('endsWith(trim(s), "world")', S), true)
})

test('v0.14 lambdas: filter / map / find / some / every with `x => expr`', () => {
  assert.deepEqual(evalExpr('map(rows, "x => x.name")', S), ['A', 'B', 'C'])
  assert.deepEqual(evalExpr('map(filter(rows, "x => x.price > 2"), "x => x.name")', S), ['A', 'B'])
  assert.deepEqual(evalExpr('find(rows, "x => x.price > 4")', S), { name: 'B', price: 7 })
  assert.equal(evalExpr('some(rows, "x => x.price > 10")', S), false)
  assert.equal(evalExpr('every(rows, "x => x.price > 0")', S), true)
})

test('v0.14 lambda params default to `it` when no arrow is written', () => {
  assert.deepEqual(evalExpr('map(rows, "it.name")', S), ['A', 'B', 'C'])
  assert.equal(evalExpr('len(filter(nums, "it > 4"))', S), 3)
})

test('v0.14 sortBy: ascending by default, "desc" reverses; stable', () => {
  assert.deepEqual(evalExpr('map(sortBy(rows, "x => x.price"), "x => x.name")', S), ['C', 'A', 'B'])
  assert.deepEqual(evalExpr('map(sortBy(rows, "x => x.price", "desc"), "x => x.name")', S), ['B', 'A', 'C'])
  assert.equal(evalExpr('sum(map(rows, "x => x.price"))', S), 12)
})

test('v0.14 a bad lambda string or a non-array is undefined, not a throw', () => {
  assert.equal(evalExpr('filter(nums, "x => => x")', S), undefined)
  assert.equal(evalExpr('filter(42, "x => x")', S), undefined)
  assert.equal(evalExpr('filter(nums)', S), undefined)
})

test('v0.14 host and client evaluator copies agree on the new helpers', () => {
  const exprs = [
    'sum(nums)', 'avg(nums)', 'first(nums)', 'last(nums)', 'slice(nums,1,2)', 'reverse(nums)',
    'sort(nums)', 'distinct([1,2,2])', 'includes(nums,7)', 'indexOf(nums,5)', 'range(3)',
    'keys(obj)', 'values(obj)', 'split(s, " ")', 'trim(s)',
    'map(rows, "x => x.name")', 'filter(rows, "x => x.price > 2")', 'sortBy(rows, "x => x.price", "desc")',
    'find(rows, "x => x.price > 4")', 'some(rows, "x => x.price > 10")', 'every(rows, "x => x.price > 0")',
  ]
  for (const e of exprs) assert.deepEqual(T.evalExpr(e, S), evalExpr(e, S), e)
  assert.equal(T.interpolate('总价 {{ sum(map(rows, "x => x.price")) }}', S), interpolate('总价 {{ sum(map(rows, "x => x.price")) }}', S))
})
