/**
 * v0.5 — partial JSON repair for streaming.
 *
 * While an ```intelligent-ui block is still streaming, `code` is a cut-off
 * JSON document. `parsePartialTree(text)` tries to turn it into the tree of
 * the complete part: scan once, remember the last positions after a finished
 * value (comma / closing bracket), then close the open strings and brackets
 * at that point.
 *
 * This is a Node-ESM module for tests and the Host; client.js carries an
 * identical inline copy (the Client bundle is a single file).
 */

import { validateTree } from './schema.js'

const LOOKBACK = 4096

/**
 * Try to close the JSON document that `prefix` starts: add the missing quote
 * of an open string, drop a trailing comma, append the closers for every
 * open `{` / `[`. Returns the parsed value, or undefined.
 * @param {string} prefix - text to be closed.
 */
export function tryClosePrefix(prefix) {
  const stack = []
  let inStr = false
  let esc = false
  for (let i = 0; i < prefix.length; i++) {
    const ch = prefix[i]
    if (inStr) {
      if (esc) esc = false
      else if (ch === '\\') esc = true
      else if (ch === '"') inStr = false
    } else if (ch === '"') inStr = true
    else if (ch === '{' || ch === '[') stack.push(ch)
    else if (ch === '}' || ch === ']') stack.pop()
  }
  let s = prefix
  if (inStr) {
    if (esc) s = s.slice(0, -1) // dangling backslash
    s += '"'
  }
  s = s.replace(/[\s,]+$/, '')
  for (let i = stack.length - 1; i >= 0; i--) s += stack[i] === '{' ? '}' : ']'
  try { return JSON.parse(s) } catch (e) { return undefined }
}

/**
 * Turn a streamed, cut-off JSON text into a renderable tree.
 * @param {string} text
 * @returns {{ok:true, tree:object} | {ok:false, reason:string}}
 */
/**
 * v0.10 — streaming failure memo. When a prefix was scanned and every candidate
 * cut failed, the next chunk (the same text plus more) would try the same
 * candidates again — up to 400 JSON.parse + validateTree per chunk for an
 * invalid block. Remember how many cuts that failed prefix had; a later call
 * whose text starts with it only tries the new cuts (index >= cutsCount) —
 * the old candidate texts are identical and already failed.
 */
let lastFail = null

export function parsePartialTree(text) {
  if (typeof text !== 'string' || text.trim() === '') return { ok: false, reason: 'empty' }
  // A complete document first.
  try {
    const v = JSON.parse(text)
    if (v !== null && typeof v === 'object' && !Array.isArray(v) && typeof v.type === 'string' && validateTree(v).length === 0) {
      lastFail = null
      return { ok: true, tree: v }
    }
  } catch (e) { /* fall through to the repair */ }

  // Scan once: remember candidate cut points after a finished value, with the
  // bracket stack at that point.
  const cuts = []
  const stack = []
  let inStr = false
  let esc = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (inStr) {
      if (esc) esc = false
      else if (ch === '\\') esc = true
      else if (ch === '"') inStr = false
    } else if (ch === '"') inStr = true
    else if (ch === '{' || ch === '[') stack.push(ch)
    else if (ch === '}' || ch === ']') { stack.pop(); cuts.push({ cut: i + 1, stack: stack.slice() }) }
    else if (ch === ',') cuts.push({ cut: i, stack: stack.slice() })
  }

  // From the latest cut backwards (bounded lookback), try to close and parse.
  const from = Math.max(0, cuts.length - 400)
  /* v0.10 — if the previous chunk was this same text plus some more, its cuts
   * are a prefix of ours and all of them already failed; only the new cuts
   * (index >= the previous cut count) can give a different answer. */
  const memo = (lastFail && text.length > lastFail.text.length && text.startsWith(lastFail.text)) ? lastFail : null
  const freshFrom = memo ? Math.max(from, memo.cutsCount) : from
  for (let k = cuts.length - 1; k >= freshFrom; k--) {
    const { cut, stack: st } = cuts[k]
    if (text.length - cut > LOOKBACK) break
    let s = text.slice(0, cut).replace(/[\s,]+$/, '')
    for (let j = st.length - 1; j >= 0; j--) s += st[j] === '{' ? '}' : ']'
    let v
    try { v = JSON.parse(s) } catch (e) { continue }
    if (v === null || typeof v !== 'object' || Array.isArray(v) || typeof v.type !== 'string') continue
    if (validateTree(v).length !== 0) continue
    lastFail = null
    return { ok: true, tree: v }
  }

  // Last resort: close at the very end of the text.
  const v = tryClosePrefix(text)
  if (v !== null && typeof v === 'object' && !Array.isArray(v) && typeof v.type === 'string' && validateTree(v).length === 0) {
    lastFail = null
    return { ok: true, tree: v }
  }
  lastFail = { text, cutsCount: cuts.length }
  return { ok: false, reason: 'not yet a complete tree' }
}
