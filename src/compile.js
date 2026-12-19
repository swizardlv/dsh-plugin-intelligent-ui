/**
 * v0.11 — the Host-side compiler for ```intelligent-ui blocks.
 *
 * The Host sees each settled assistant message (an `assistant/message` session
 * event), finds its intelligent-ui fences, parses + validates them and keeps
 * the result in a session projection (`intelligentUi`). The Client's fence
 * layer reads that projection through the slot standard prop `useProjection`.
 *
 * Everything here is pure and synchronous — a projection's fold must be.
 */
import { LIMITS, TYPES, validateTree, usedTypes, countTree } from './schema.js'
import { looksLikeJsx, compileJsx } from './jsx.js'

/** Session projection key holding the compiled records. */
export const PROJECTION_KEY = 'intelligentUi'

/** FNV-1a 32-bit → base36 — the exact hash the Client's blockIdOf() uses. */
export function hashText(s) {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0 }
  return h.toString(36)
}

/**
 * The block id the Client's fence computes: hash of the leading 120 characters
 * (stable while the block streams). The projection is keyed by it so the
 * fence can look its own compiled record up.
 */
export function blockIdOf(code) { return hashText(String(code).slice(0, 120)) }

/**
 * Compile one fence body: JSON.parse → validateTree → node/type summary.
 * Same verdict as `checkBlock` in index.js, shaped for the projection.
 * @param {string} code - the fence body.
 * @returns {{ok:boolean, nodes?:number, types?:string[], problems?:string[]}}
 */
export function compileBlock(code) {
  if (typeof code !== 'string' || code.trim() === '') return { ok: false, problems: ['block is empty'] }
  if (code.length > LIMITS.maxCodeBytes) return { ok: false, problems: ['block is too large (over ' + LIMITS.maxCodeBytes + ' bytes)'] }
  /* v0.15 — a JSX-lite body compiles to the same tree as JSON. */
  if (looksLikeJsx(code)) {
    const j = compileJsx(code)
    if (!j.ok) return { ok: false, problems: [j.reason] }
    return { ok: true, nodes: countTree(j.tree), types: usedTypes(j.tree), problems: [] }
  }
  let value
  try { value = JSON.parse(code) } catch (e) { return { ok: false, problems: ['not valid JSON'] } }
  if (value === null || typeof value !== 'object' || Array.isArray(value) || typeof value.type !== 'string') {
    return { ok: false, problems: ['missing a root object with a "type" string'] }
  }
  const problems = validateTree(value)
  if (problems.length) return { ok: false, problems: problems.slice(0, 8) }
  const unknown = usedTypes(value).filter((t) => !TYPES.includes(t))
  if (unknown.length) return { ok: false, problems: unknown.map((t) => 'unknown component type: ' + t) }
  return { ok: true, nodes: countTree(value), types: usedTypes(value), problems: [] }
}

/** Language word of a fence info string (lowercased; cut at the first non-word char). */
function fenceLanguage(info) {
  return String(info).trim().replace(/[^\w-][\s\S]*$/, '').toLowerCase()
}

/**
 * The bodies of every ```intelligent-ui fenced block in a text.
 *
 * A line-based scanner: a fence opens on up to three spaces then three+
 * backticks or tildes (`` ` `` fences may not carry a backtick in the info
 * string); it closes on a line of the same character at least as long. An
 * unclosed fence runs to the end of the text. Other languages' fences are
 * skipped so their content is never read.
 * @param {string} text
 * @returns {string[]}
 */
export function intelligentUiFences(text) {
  const found = []
  let fence = null
  for (const line of String(text).split(/\r?\n/)) {
    if (fence === null) {
      const m = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
      if (!m) continue
      const mark = m[1]
      const info = m[2]
      if (mark[0] === '`' && info.includes('`')) continue
      fence = { ch: mark[0], len: mark.length, ours: fenceLanguage(info) === 'intelligent-ui', buf: [] }
      continue
    }
    // a closing line: same character, at least as many, only whitespace after
    const closing = new RegExp('^ {0,3}' + (fence.ch === '`' ? '`' : '~') + '{' + fence.len + ',}[ \\t]*$').test(line)
    if (closing) {
      if (fence.ours) found.push(fence.buf.join('\n'))
      fence = null
      continue
    }
    if (fence.ours) fence.buf.push(line)
  }
  if (fence !== null && fence.ours) found.push(fence.buf.join('\n'))
  return found
}

/**
 * Compile every intelligent-ui fence of one message text.
 * @param {string} text - one text block of an assistant message.
 * @returns {Record<string, object>} blockId → compiled record (insertion order = text order).
 */
export function compileText(text) {
  const out = {}
  for (const code of intelligentUiFences(text)) {
    const rec = compileBlock(code)
    out[blockIdOf(code)] = rec
  }
  return out
}

/**
 * Extract the plain text of an assistant message: its `text` content blocks.
 * @param {{content?: unknown}} message
 * @returns {string}
 */
export function messageText(message) {
  const content = message && Array.isArray(message.content) ? message.content : []
  const parts = []
  for (const block of content) {
    if (block && block.type === 'text' && typeof block.text === 'string') parts.push(block.text)
  }
  return parts.join('\n')
}

/* ------------------------------------------------------------------ *
 *  The session projection unit (host fold + client wire view)         *
 * ------------------------------------------------------------------ */

/**
 * A tiny Zod-compatible schema: only `parse` is called on the projection
 * schemas (session-data decode / view publish). The value is JSON already.
 */
const jsonSchema = {
  parse(v) { return v },
  safeParse(v) { return { success: true, data: v } },
}

/** The host state a session's projection holds: one compiled record per block. */
export function initIntelligentUiState() { return { blocks: {} } }

/**
 * Fold one session event. Only `assistant/message` matters: every text block
 * is scanned for intelligent-ui fences and its compiled verdict is recorded
 * under the same block id the Client fence computes.
 * @param {{blocks: Record<string, object>}} state
 * @param {{type:string, data?:any}} event
 */
export function applyIntelligentUiEvent(state, event) {
  if (!event || event.type !== 'assistant/message') return state
  const data = event.data
  if (!data || !data.message) return state
  if (data.interrupted === true) return state
  const text = messageText(data.message)
  if (text.indexOf('intelligent-ui') < 0) return state
  const compiled = compileText(text)
  const ids = Object.keys(compiled)
  if (ids.length === 0) return state
  const blocks = Object.assign({}, state.blocks, compiled)
  return { blocks }
}

/**
 * `sessionProjections.register()` definition — a full-session unit.
 * `wire.view` is what the Client's `useProjection('intelligentUi')` returns:
 * `{ blocks: { [blockId]: {ok, nodes?, types?, problems?} } }`.
 */
export const intelligentUiProjection = {
  key: PROJECTION_KEY,
  stateVersion: 1,
  stateSchema: jsonSchema,
  init: initIntelligentUiState,
  apply: applyIntelligentUiEvent,
  wire: { viewSchema: jsonSchema, view: (state) => state, summary: false },
}
