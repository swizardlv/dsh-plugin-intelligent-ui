/**
 * Parity: the Host copy (src/schema.js) and the Client copy (client.js inline
 * validateTree) must agree about every sample — otherwise the check tool
 * would promise something the renderer does not do.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { validateTree as hostValidate, TYPES as HOST_TYPES } from '../src/schema.js'

const here = dirname(fileURLToPath(import.meta.url))
const clientSource = readFileSync(join(here, '..', 'client.js'), 'utf8')
let def
new Function('window', clientSource)({ __ModuleLoader__: { load(d) { def = d } } })
const mod = def.factory(() => ({
  createElement: () => ({}), Fragment: 0, Component: class {}, useState: () => [0, () => {}],
  useMemo: (f) => f(), useId: () => 'id', createContext: () => ({}), useContext: () => '',
}))
const clientValidate = mod.__test.validateTree

/** Our fixtures: the same object fed to both validators. */
const SAMPLES = [
  { type: 'Heading', text: 'hi' },
  { type: 'Text', text: { a: 1 } },
  { type: 'Stack', children: [{ type: 'Heading' }, { text: 'oops' }] },
  { type: 'Stack', children: 'nope' },
  { type: 'Callout', text: 'x', tone: 'purple' },
  { type: 'Tabs', tabs: [{ label: 'a', children: 'x' }] },
  { type: 'Tabs', tabs: [{ label: 'a', children: [] }] },
  { type: 'Accordion', items: [{ title: 't', children: 'x' }] },
  { type: 'Accordion', items: [{ title: 't', children: [] }] },
  { type: 'List', items: ['a', { text: 'b' }] },
  { type: 'List', items: [{}] },
  { type: 'Image', src: 'https://x/y.png' },
  { type: 'Image', src: 'file:///etc/passwd' },
  { type: 'Image', src: 'data:image/png;base64,xxx' },
  { type: 'Unknown', text: 'x' },
  { type: 'Stack', children: [null] },
  { type: 'Stack', children: [1] },
  { type: 'Progress', value: 3 },
  { type: 'Code', text: 'x' },
  { type: 'Badge', text: 'b', tone: 'ok' },
  { type: 'Callout', text: 'x', tone: 'warn' },
  { type: 'Js', code: 'ui.root.textContent = "x"' },
  { type: 'Js', code: '' },
  { type: 'Js' },
  { type: 'Js', code: '1', height: 200 },
  { type: 'Js', code: '1', height: 'tall' },
  { type: 'Button', label: 'Go', action: { prompt: 'more' } },
  { type: 'Button', action: { copy: 'x' } },
  { type: 'Button', action: { command: '/compact' } },
  { type: 'Button', action: { prompt: 'a', copy: 'b' } },
  { type: 'Button', action: { nope: 'x' } },
  { type: 'Text', text: 'x', action: { prompt: 'a' } },
  { type: 'Stack', vars: { n: 3 }, children: [{ type: 'Text', text: '{{ n }}' }] },
  { type: 'Stack', vars: 'nope' },
  { type: 'Text', text: '{{ n + }}' },
  { type: 'Text', text: 'x', when: 'n > 3' },
  { type: 'Text', text: 'x', when: 'n >' },
  { type: 'Slider', name: 'n', value: 3 },
  { type: 'Text', text: 'x', name: 'n' },
  { type: 'Slider', name: '1bad' },
  { type: 'Each', of: 'items', as: 'it', children: [{ type: 'Text', text: '{{ it }}' }] },
  { type: 'Each', children: [] },
  { type: 'Each', of: 'items +', children: [] },
  { type: 'Each', of: 'items', as: '1x', children: [] },
  { type: 'Js', code: 'const s = "{{ n + }}"' },
  { type: 'Chart', values: [1, 2, 3] },
  { type: 'Chart', kind: 'line', values: [1], labels: ['a'] },
  { type: 'Chart', values: 'x' },
  { type: 'Chart', values: [1, 'a'] },
  { type: 'Chart', values: [1], kind: 'pie' },
  { type: 'Chart', values: [1], labels: [{}] },
  { type: 'Chart', values: [1], max: -1 },
  { type: 'Chart', values: [1], height: 'tall' },
  { type: 'TextInput', name: 'q', label: 'Search', placeholder: 'x', value: '' },
  { type: 'TextInput', placeholder: {} },
  { type: 'Select', name: 's', options: ['a', { label: 'B', value: 'b' }] },
  { type: 'Select', options: [] },
  { type: 'Select', options: [{ label: 'One' }] },
  { type: 'Slider', name: '__proto__' },
  { type: 'Each', of: '[1]', as: '__proto__', children: [] },
  { type: 'Html', html: '<p>hi</p>' },
  { type: 'Html', html: '<p>hi</p>', height: 120 },
  { type: 'Html' },
  { type: 'Html', html: '  ' },
  { type: 'Html', html: '<b>x</b>', height: 'tall' },
  { type: 'Button', label: '+1', set: { n: 'n + 1' } },
  { type: 'Button', set: {} },
  { type: 'Button', set: { n: 'n +' } },
  { type: 'Text', text: 'x', set: { n: 1 } },
  { type: 'Slider', name: 'n_{{ i }}' },
  { type: 'Slider', name: 'n_{{ i + }}' },
  { type: 'Slider', name: '' },
  { type: 'Sparkline', values: [1, 2, 3] },
  { type: 'Sparkline' },
  { type: 'Timeline', items: [{ title: 'a', time: '9:00' }] },
  { type: 'Timeline', items: 'x' },
  { type: 'Link', href: 'https://x' },
  { type: 'Link', href: 'javascript:1' },
]

test('host and client validators agree on every sample', () => {
  for (const [i, sample] of SAMPLES.entries()) {
    const a = hostValidate(sample)
    const b = clientValidate(sample)
    assert.deepEqual(a, b, 'sample ' + i + ' ' + JSON.stringify(sample))
  }
})

test('host TYPES list equals client TYPES keys', () => {
  assert.deepEqual([...HOST_TYPES].sort(), Object.keys(mod.__test.TYPES).sort())
})

test('host and client agree the valid samples are valid', () => {
  for (const s of SAMPLES) {
    const ok = hostValidate(s).length === 0
    if (ok) assert.equal(clientValidate(s).length, 0)
  }
})
