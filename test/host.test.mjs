import { test } from 'node:test'
import assert from 'node:assert/strict'

import { apply, inject, FORMAT_GUIDE, checkBlock, checkToolDefinition, CHECK_TOOL } from '../index.js'

test('host module injects systemPrompt, tools and sessionProjections', () => {
  assert.deepEqual(inject, ['systemPrompt', 'tools', 'sessionProjections'])
})

test('apply registers one system-prompt section and one tool', () => {
  const sections = []
  const tools = []
  const ctx = {
    effect(fn) { return fn() },
    systemPrompt: { section(s) { sections.push(s); return () => {} } },
    tools: { register(t) { tools.push(t); return () => {} } },
  }
  apply(ctx)
  assert.equal(sections.length, 1)
  assert.equal(sections[0].name, 'intelligent-ui:format')
  assert.equal(sections[0].order, 4000)
  assert.equal(sections[0].interpolate, false)
  assert.equal(sections[0].text, FORMAT_GUIDE)
  assert.equal(tools.length, 1)
  assert.equal(tools[0].name, CHECK_TOOL)
})

test('the guide names the fence language and every primitive type (incl. v0.2)', () => {
  assert.match(FORMAT_GUIDE, /intelligent-ui/)
  for (const t of ['Stack', 'Row', 'Card', 'Heading', 'Text', 'Callout', 'Badge', 'Stat',
    'KeyValue', 'Table', 'Bar', 'Slider', 'Toggle', 'Tabs', 'Button',
    'List', 'Code', 'Progress', 'Accordion', 'Image', 'Js']) {
    assert.match(FORMAT_GUIDE, new RegExp('\\b' + t + '\\b'), 'guide mentions ' + t)
  }
  assert.match(FORMAT_GUIDE, /intelligent_ui_check/)
})

test('the guide model example is valid JSON inside the fence', () => {
  const m = FORMAT_GUIDE.match(/```intelligent-ui\n([\s\S]*?)\n```/)
  assert.ok(m, 'guide contains a fenced intelligent-ui example')
  const tree = JSON.parse(m[1])
  assert.equal(tree.type, 'Stack')
  assert.equal(checkBlock(m[1]).ok, true)
})

test('checkBlock accepts a valid tree and reports a summary', () => {
  const r = checkBlock('{"type":"Stack","children":[{"type":"Heading","text":"hi"},{"type":"Stat","label":"x","value":1}]}')
  assert.equal(r.ok, true)
  assert.deepEqual(r.problems, [])
  assert.equal(r.summary.nodes, 3)
  assert.deepEqual(r.summary.types, ['Stack', 'Heading', 'Stat'])
})

test('checkBlock reports invalid JSON', () => {
  const r = checkBlock('{"type":')
  assert.equal(r.ok, false)
  assert.match(r.problems[0], /not valid JSON/)
})

test('checkBlock reports a missing root type', () => {
  const r = checkBlock('{"text":"hi"}')
  assert.equal(r.ok, false)
  assert.match(r.problems[0], /root/)
})

test('checkBlock reports the path of a bad field', () => {
  const r = checkBlock('{"type":"Stack","children":[{"type":"Text","text":{"a":1}}]}')
  assert.equal(r.ok, false)
  assert.match(r.problems[0], /children\[0\]\.text/)
})

test('checkBlock reports an unknown component type', () => {
  const r = checkBlock('{"type":"Nope"}')
  assert.equal(r.ok, false)
  assert.match(r.problems.join(' '), /unknown component type: Nope/)
})

test('checkBlock accepts the v0.2 primitives', () => {
  for (const [i, block] of [
    '{"type":"List","items":["a",{"text":"b","tone":"ok"}]}',
    '{"type":"Code","text":"x = 1"}',
    '{"type":"Progress","value":3,"max":10}',
    '{"type":"Accordion","items":[{"title":"t","children":[{"type":"Text","text":"x"}]}]}',
    '{"type":"Image","src":"https://example.com/a.png","alt":"a"}',
  ].entries()) {
    const r = checkBlock(block)
    assert.equal(r.ok, true, 'case ' + i + ': ' + JSON.stringify(r.problems))
  }
})

test('checkBlock accepts a Js node and rejects one without code', () => {
  assert.equal(checkBlock('{"type":"Js","code":"ui.root.textContent = 1"}').ok, true)
  const r = checkBlock('{"type":"Js"}')
  assert.equal(r.ok, false)
  assert.match(r.problems[0], /\.code/)
})

test('checkBlock rejects an Image src that is not http(s) or data:image', () => {
  assert.equal(checkBlock('{"type":"Image","src":"file:///etc/passwd"}').ok, false)
  assert.equal(checkBlock('{"type":"Image","src":"javascript:alert(1)"}').ok, false)
})

test('checkToolDefinition is a plain ToolDefinition object with the JSON Schema shape', () => {
  const def = checkToolDefinition()
  assert.equal(def.name, 'intelligent_ui_check')
  assert.equal(typeof def.description, 'string')
  assert.equal(def.parameters.type, 'object')
  assert.equal(def.parameters.additionalProperties, false)
  assert.deepEqual(def.parameters.required, ['block'])
  assert.equal(def.parameters.properties.block.type, 'string')
  assert.equal(def.output.schema.type, 'object')
  assert.equal(typeof def.output.render, 'function')
  assert.equal(typeof def.execute, 'function')
})

test('checkToolDefinition.execute round-trips checkBlock and render gives text', async () => {
  const def = checkToolDefinition()
  const ok = await def.execute({ block: '{"type":"Heading","text":"x"}' })
  assert.equal(ok.ok, true)
  const text = def.output.render({}, ok)
  assert.equal(text[0].type, 'text')
  assert.match(text[0].text, /valid/i)

  const bad = await def.execute({ block: '{"type":' })
  assert.equal(bad.ok, false)
  const t2 = def.output.render({}, bad)
  assert.match(t2[0].text, /INVALID/)
  assert.match(t2[0].text, /not valid JSON/)
})

/* ------------------------- v0.11 — host compile projection ------------------------- */

import { PROJECTION_KEY } from '../src/compile.js'

test('v0.11: apply registers the intelligentUi projection on sessionProjections', async () => {
  const registered = []
  const ctx = {
    effect(fn) { return fn() },
    systemPrompt: { section(s) { return () => {} } },
    tools: { register(t) { return () => {} } },
    sessionProjections: { register(def) { registered.push(def); return Promise.resolve({ dispose: async () => {} }) } },
  }
  await apply(ctx)
  assert.equal(registered.length, 1)
  assert.equal(registered[0].key, PROJECTION_KEY)
  assert.equal(registered[0].key, 'intelligentUi')
  assert.equal(typeof registered[0].apply, 'function')
})

test('v0.11: a projection registration failure does not break the section/tool registration', async () => {
  const sections = [], tools = []
  const ctx = {
    effect(fn) { return fn() },
    systemPrompt: { section(s) { sections.push(s); return () => {} } },
    tools: { register(t) { tools.push(t); return () => {} } },
    sessionProjections: { register() { return Promise.reject(new Error('no projection')) } },
    logger: { warn() {} },
  }
  await apply(ctx)
  assert.equal(sections.length, 1)
  assert.equal(tools.length, 1)
})
