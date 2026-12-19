#!/usr/bin/env node
/**
 * v0.10 — perf benchmark for the intelligent-ui block pipeline.
 *
 * Run:  node bench/perf.mjs        (or: npm run bench)
 *
 * It loads client.js the same way the browser module loader does and times:
 *   - parseTree / validateTree / bindNodes on a 200-node block
 *   - parsePartialTree across a streaming chunk sequence
 *   - the invalid-block streaming case (used to be ~5ms per chunk)
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const src = readFileSync(join(here, '..', 'client.js'), 'utf8')
let def
new Function('window', src)({ __ModuleLoader__: { load(d) { def = d } } })
const React = {
  createElement: () => ({}) , Fragment: 0, Component: class {},
  useState: () => [0, () => {}], useMemo: (f) => f(), useId: () => 'id',
  createContext: () => ({}), useContext: () => '', useEffect: () => {}, useRef: () => ({ current: null }),
}
const T = def.factory(() => React).__test

const block = (n) => JSON.stringify({
  type: 'Stack', vars: { i: 3 },
  children: Array.from({ length: n }, (_, i) => ({ type: 'Text', text: 'row ' + i + ' {{ i }}' })),
})

function time(label, fn, reps = 100) {
  fn() // warm up
  const t0 = performance.now()
  for (let i = 0; i < reps; i++) fn()
  const ms = (performance.now() - t0) / reps
  console.log(label.padEnd(42), ms.toFixed(3).padStart(8) + ' ms/iter ×' + reps)
  return ms
}

const code = block(200)
console.log('block: ' + code.length + ' bytes, 200 nodes\n')

time('JSON.parse (baseline)', () => JSON.parse(code), 300)
time('parseTree', () => T.parseTree(code), 300)
time('validateTree', () => T.validateTree(JSON.parse(code)), 300)
time('bindNodes', () => T.bindNodes([JSON.parse(code)], { i: 3 }), 300)

console.log('\nstreaming — a VALID 200-node block, 30-char chunks:')
{
  T.resetPartialFail?.()
  const t0 = performance.now()
  let n = 0
  for (let i = 30; i <= code.length; i += 30) { T.parsePartialTree(code.slice(0, i)); n++ }
  console.log('  total'.padEnd(42), (performance.now() - t0).toFixed(1).padStart(8) + ' ms  over ' + n + ' chunks')
}

console.log('\nstreaming — an INVALID block (a bad `tone` early on), 200-char chunks:')
{
  const bad = JSON.stringify({
    type: 'Stack',
    children: [{ type: 'Callout', tone: 'purple', text: 'bad' }, ...Array.from({ length: 300 }, (_, i) => ({ type: 'Text', text: 'row ' + i + ' ' + 'x'.repeat(60) }))],
  })
  T.resetPartialFail?.()
  let total = 0, worst = 0, n = 0
  for (let i = 100; i <= bad.length; i += 200) {
    const t0 = performance.now(); T.parsePartialTree(bad.slice(0, i)); const d = performance.now() - t0
    total += d; worst = Math.max(worst, d); n++
  }
  console.log('  total'.padEnd(42), total.toFixed(0).padStart(8) + ' ms  over ' + n + ' chunks')
  console.log('  worst chunk'.padEnd(42), worst.toFixed(1).padStart(8) + ' ms')
  console.log('  average chunk'.padEnd(42), (total / n).toFixed(2).padStart(8) + ' ms')
}
