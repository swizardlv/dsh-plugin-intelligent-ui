#!/usr/bin/env node
/**
 * v0.16 — format eval + token-effort measurement.
 *
 * Run:  node bench/format-eval.mjs      (or: npm run eval)
 *
 * For a corpus of small answers written both as JSON and as JSX-lite (the same
 * tree), it prints:
 *   - a correctness check: every case accepted by the validator, trees equal
 *   - a compact "token effort" comparison: characters (and a rough token count)
 *     for JSON vs JSX-lite
 *   - a small accept/reject suite of invalid blocks (validation catches them)
 */
import { compileJsx } from '../src/jsx.js'
import { checkBlock } from '../index.js'

/** One corpus entry: the same answer as JSX-lite. The JSON form is derived from it. */
const CASES = [
  {
    name: 'recipe',
    jsx: `<Stack gap={10}>
  <Heading>Recipe for 7 bagels</Heading>
  <Stat label="Flour" value="525 g" />
  <Slider name="n" label="Servings" min={1} max={12} value={3} />
  <Text>Flour: {n * 75} g</Text>
  <Callout tone="warn" when={n > 8}>A big batch.</Callout>
</Stack>`,
  },
  {
    name: 'chart',
    jsx: `<Card title="Weekly sales">
  <Chart kind="line" values={[3, 7, 5, 12]} labels={["W1", "W2", "W3", "W4"]} unit="k" />
</Card>`,
  },
  {
    name: 'table',
    jsx: `<Table columns={["Item", "Value"]} rows={[["flour", "525 g"], ["water", "315 g"]]} />`,
  },
  {
    name: 'tabs',
    jsx: `<Tabs tabs={[{ label: "One", children: [{ type: "Text", text: "t" }] }, { label: "Two", children: [] }]} />`,
  },
  {
    name: 'each',
    jsx: `<Stack vars={{ items: ["a", "b", "c"] }}>
  <Each of={items} as="it" index="i"><Text>{i}. {it}</Text></Each>
</Stack>`,
  },
  {
    name: 'form',
    jsx: `<Stack gap={8}>
  <TextInput name="q" label="Search" placeholder="type…" />
  <Select name="unit" label="Unit" options={["g", "kg"]} />
  <Button label="+1" set={{ count: "count + 1" }} />
</Stack>`,
  },
]

/** Rough token estimate: ~4 characters per token (English-ish text). */
const tokens = (s) => Math.ceil(s.length / 4)

function main() {
  let jChars = 0
  let xChars = 0
  let accepted = 0
  console.log('format eval — JSON vs JSX-lite\n')
  console.log('case        json(ch)  jsx(ch)  saving   json tok  jsx tok   ok')
  for (const c of CASES) {
    const r = compileJsx(c.jsx)
    const json = JSON.stringify(r.tree)
    const ok = r.ok && checkBlock(json).ok
    if (ok) accepted++
    jChars += json.length; xChars += c.jsx.length
    const saving = ((1 - c.jsx.length / json.length) * 100).toFixed(1)
    console.log(c.name.padEnd(12), String(json.length).padStart(8), String(c.jsx.length).padStart(8),
      (saving + '%').padStart(8), String(tokens(json)).padStart(9), String(tokens(c.jsx)).padStart(8), '  ', ok ? 'yes' : 'NO')
  }
  console.log('—'.repeat(64))
  console.log('total'.padEnd(12), String(jChars).padStart(8), String(xChars).padStart(8),
    (((1 - xChars / jChars) * 100).toFixed(1) + '%').padStart(8), String(Math.ceil(jChars / 4)).padStart(9), String(Math.ceil(xChars / 4)).padStart(8))
  console.log(`correctness: ${accepted}/${CASES.length} corpus cases accepted (JSON derived from the JSX tree)`)
  console.log(`token effort: JSX-lite is ${(100 * (1 - xChars / jChars)).toFixed(1)}% shorter than compact JSON`)

  // ---- accept/reject suite: invalid inputs must be rejected -----------------
  const invalid = [
    ['bad tone', '{"type":"Callout","text":"x","tone":"purple"}'],
    ['missing root', '{"text":"x"}'],
    ['bad JSON', '{"type":'],
    ['bad JSX close', '<Stack><Text>hi'],
    ['unknown type', '{"type":"Nope"}'],
  ]
  let caught = 0
  for (const [name, body] of invalid) {
    const bad = !checkBlock(body).ok
    if (bad) caught++
    console.log('  invalid:', name.padEnd(14), bad ? 'rejected ✓' : 'ACCEPTED ✗')
  }
  console.log(`validation: ${caught}/${invalid.length} invalid inputs rejected`)
}

main()
