/**
 * v0.11 — Host compile projection (src/compile.js) + the client's useProjection read.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import {
  PROJECTION_KEY, hashText, blockIdOf, compileBlock, intelligentUiFences, compileText,
  messageText, intelligentUiProjection, initIntelligentUiState, applyIntelligentUiEvent,
} from '../src/compile.js'

const here = dirname(fileURLToPath(import.meta.url))
const clientSrc = readFileSync(join(here, '..', 'client.js'), 'utf8')
let def
new Function('window', clientSrc)({ __ModuleLoader__: { load(d) { def = d } } })

let React, renderToStaticMarkup
try {
  React = (await import('react')).default
  ;({ renderToStaticMarkup } = await import('react-dom/server'))
} catch (e) {
  test('react-dom/server render (skipped: dev dependencies missing)', { skip: true }, () => {})
  process.exit(0)
}
const mod = def.factory((id) => { if (id === 'react') return React; throw new Error('unexpected require ' + id) })
let Fence
mod.apply({ slots: { inject: (_k, cb) => cb(), register: (_s, c) => { Fence = c } } })

const GOOD = '{"type":"Stack","children":[{"type":"Heading","text":"hi"},{"type":"Stat","label":"x","value":1}]}'

/* --------------------------- fence scanning --------------------------- */

test('intelligentUiFences finds backtick and tilde fences, with a title meta', () => {
  const text = 'intro\n```intelligent-ui title="my chart"\n' + GOOD + '\n```\noutro'
  assert.deepEqual(intelligentUiFences(text), [GOOD])
  const tilde = '~~~intelligent-ui\n' + GOOD + '\n~~~'
  assert.deepEqual(intelligentUiFences(tilde), [GOOD])
})

test('intelligentUiFences ignores other languages and unclosed fences run to the end', () => {
  const other = '```js\nconst x = "```intelligent-ui no"\n```'
  assert.deepEqual(intelligentUiFences(other), [])
  const unclosed = '```intelligent-ui\n' + GOOD
  assert.deepEqual(intelligentUiFences(unclosed), [GOOD])
})

test('a blank line inside a fence does not close it', () => {
  const text = '```intelligent-ui\n\n' + GOOD + '\n\n```'
  assert.deepEqual(intelligentUiFences(text), ['\n' + GOOD + '\n'])
})

test('compileText compiles each fence and keys records by blockIdOf(code)', () => {
  const text = '```intelligent-ui\n' + GOOD + '\n```\n\n```intelligent-ui\n{"type":"Text","text":"x"}\n```'
  const out = compileText(text)
  const ids = Object.keys(out)
  assert.equal(ids.length, 2)
  assert.deepEqual(out[ids[0]], { ok: true, nodes: 3, types: ['Stack', 'Heading', 'Stat'], problems: [] })
  assert.deepEqual(out[ids[1]], { ok: true, nodes: 1, types: ['Text'], problems: [] })
  assert.equal(ids[0], blockIdOf(GOOD))
})

test('the host blockIdOf equals the client blockIdOf (same hash, leading 120 chars)', () => {
  assert.equal(blockIdOf(GOOD), mod.__test.blockIdOf(GOOD))
  assert.equal(hashText('abc'), mod.__test.hashText('abc'))
})

/* --------------------------- compileBlock --------------------------- */

test('compileBlock: a valid block returns ok + node/type summary', () => {
  assert.deepEqual(compileBlock(GOOD), { ok: true, nodes: 3, types: ['Stack', 'Heading', 'Stat'], problems: [] })
})

test('compileBlock: invalid JSON, a bad field and unknown types are problems', () => {
  assert.match(compileBlock('{"type":').problems[0], /not valid JSON/)
  const bad = compileBlock('{"type":"Callout","text":"x","tone":"purple"}')
  assert.equal(bad.ok, false)
  assert.match(bad.problems[0], /tone/)
  const unk = compileBlock('{"type":"Nope"}')
  assert.equal(unk.ok, false)
  assert.match(unk.problems[0], /unknown component type: Nope/)
})

test('messageText joins the text blocks of an assistant message (no reasoning)', () => {
  const m = { content: [{ type: 'reasoning', text: 'think' }, { type: 'text', text: 'a' }, { type: 'text', text: 'b' }] }
  assert.equal(messageText(m), 'a\nb')
})

/* ----------------------- the projection fold ----------------------- */

const event = (text) => ({ type: 'assistant/message', seq: 1, data: { message: { content: [{ type: 'text', text }] } } })

test('init → {} then an assistant/message compiles its intelligent-ui fences', () => {
  const s0 = initIntelligentUiState()
  assert.deepEqual(s0, { blocks: {} })
  const s1 = applyIntelligentUiEvent(s0, event('here:\n```intelligent-ui\n' + GOOD + '\n```\nbye'))
  const id = blockIdOf(GOOD)
  assert.deepEqual(s1.blocks[id], { ok: true, nodes: 3, types: ['Stack', 'Heading', 'Stat'], problems: [] })
  assert.equal(s0.blocks[id], undefined, 'the fold is pure: the old state is untouched')
})

test('a second assistant/message merges (does not replace) earlier blocks', () => {
  const s1 = applyIntelligentUiEvent(initIntelligentUiState(), event('```intelligent-ui\n' + GOOD + '\n```'))
  const s2 = applyIntelligentUiEvent(s1, event('```intelligent-ui\n{"type":"Text","text":"x"}\n```'))
  assert.equal(Object.keys(s2.blocks).length, 2)
})

test('non-assistant events, interrupted messages and fence-less text leave the state as-is', () => {
  const s0 = initIntelligentUiState()
  assert.equal(applyIntelligentUiEvent(s0, { type: 'user/message', data: {} }), s0)
  assert.equal(applyIntelligentUiEvent(s0, event('no fences here')), s0)
  const interrupted = { type: 'assistant/message', data: { interrupted: true, message: { content: [{ type: 'text', text: '```intelligent-ui\n' + GOOD + '\n```' }] } } }
  assert.equal(applyIntelligentUiEvent(s0, interrupted), s0)
})

test('the projection definition has the sessionProjections shape', () => {
  assert.equal(intelligentUiProjection.key, PROJECTION_KEY)
  assert.equal(typeof intelligentUiProjection.stateVersion, 'number')
  assert.equal(typeof intelligentUiProjection.init, 'function')
  assert.equal(typeof intelligentUiProjection.apply, 'function')
  assert.equal(typeof intelligentUiProjection.wire.view, 'function')
  assert.equal(typeof intelligentUiProjection.wire.viewSchema.parse, 'function')
  assert.equal(typeof intelligentUiProjection.stateSchema.parse, 'function')
  const st = intelligentUiProjection.init()
  assert.equal(intelligentUiProjection.wire.view(st), st)
  assert.equal(intelligentUiProjection.wire.summary, false)
})

/* ------------------ the client reads useProjection ------------------ */

const html = (board, extra = {}) => renderToStaticMarkup(React.createElement(Fence, {
  code: JSON.stringify(board), streaming: false, children: 'FALLBACK', ...extra,
}))

test('v0.11: a host-compiled record marks the rendered block (data-host-compiled=1)', () => {
  const board = { type: 'Heading', text: 'hi' }
  const code = JSON.stringify(board)
  const proj = { blocks: { [mod.__test.blockIdOf(code)]: { ok: true, nodes: 1, types: ['Heading'], problems: [] } } }
  const out = html(board, { useProjection: (key) => { assert.equal(key, 'intelligentUi'); return proj } })
  assert.match(out, /data-host-compiled="1"/)
  const noProj = html(board)
  assert.doesNotMatch(noProj, /data-host-compiled/)
})

test('v0.11: the error note uses the host problem list when the projection has it', () => {
  const bad = '{"type":"Callout","text":"x","tone":"purple"}'
  const proj = { blocks: { [mod.__test.blockIdOf(bad)]: { ok: false, problems: ['$.tone: must be one of info, ok, warn, err', 'second problem'] } } }
  const out = renderToStaticMarkup(React.createElement(Fence, {
    code: bad, streaming: false, children: 'FALLBACK', useProjection: () => proj,
  }))
  assert.match(out, /must be one of info, ok, warn, err/)
  assert.match(out, /second problem/)
})

test('v0.11: a stale projection record for another block does not affect this one', () => {
  const board = { type: 'Heading', text: 'hi' }
  const proj = { blocks: { zzz: { ok: true, nodes: 1, types: [], problems: [] } } }
  const out = html(board, { useProjection: () => proj })
  assert.doesNotMatch(out, /data-host-compiled/)
})
