import { test } from 'node:test'
import assert from 'node:assert/strict'

import { apply, inject, FORMAT_GUIDE } from '../index.js'

test('host module declares the systemPrompt inject', () => {
  assert.deepEqual(inject, ['systemPrompt'])
})

test('apply registers one system-prompt section and returns no throw', () => {
  const sections = []
  let effectLabel
  const ctx = {
    effect(fn, label) { effectLabel = label; return fn() },
    systemPrompt: { section(s) { sections.push(s); return () => {} } },
  }
  apply(ctx)
  assert.equal(sections.length, 1)
  assert.equal(sections[0].name, 'intelligent-ui:format')
  assert.equal(sections[0].order, 4000)
  assert.equal(sections[0].text, FORMAT_GUIDE)
  assert.ok(typeof effectLabel === 'string')
})

test('the guide names the fence language and the primitive types', () => {
  assert.match(FORMAT_GUIDE, /intelligent-ui/)
  for (const t of ['Stack', 'Row', 'Card', 'Heading', 'Text', 'Callout', 'Badge', 'Stat',
    'KeyValue', 'Table', 'Bar', 'Slider', 'Toggle', 'Tabs', 'Button']) {
    assert.match(FORMAT_GUIDE, new RegExp('\\b' + t + '\\b'), 'guide mentions ' + t)
  }
})

test('the guide model example is valid JSON inside the fence', () => {
  const m = FORMAT_GUIDE.match(/```intelligent-ui\n([\s\S]*?)\n```/)
  assert.ok(m, 'guide contains a fenced intelligent-ui example')
  const tree = JSON.parse(m[1])
  assert.equal(tree.type, 'Stack')
})
