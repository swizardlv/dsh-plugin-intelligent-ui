/**
 * v0.15 — JSX-lite: a small JSX-ish syntax for ```intelligent-ui blocks.
 *
 * The model may write the fence body as JSON (as before) or as JSX-lite:
 *
 *   <Stack gap={10}>
 *     <Heading>Recipe for 7 bagels</Heading>
 *     <Slider name="n" label="Servings" min={1} max={12} value={3} />
 *     <Text>Flour: {n * 75} g</Text>
 *     <Callout tone="warn" when={n > 8}>A big batch.</Callout>
 *     <Each of={items} as="it"><Text>{it.name}</Text></Each>
 *   </Stack>
 *
 * It compiles to exactly the JSON component tree the renderer already knows:
 *   - attributes: `a="s"` → string, a bare `a` → true, `a={...}` → a JS literal when
 *     it parses as one (number/string/bool/null/array/object), otherwise for the
 *     expression-aware fields `when` / `of` the raw expression string, else the
 *     text `{{ expr }}` template.
 *   - text children → the node's `text` field (or `label` for Button); text mixed
 *     with element children becomes `{type:'Text', text}` nodes.
 *   - children elements → `children: [...]`.
 *   - partial JSX (cut mid-stream) is closed with `closeJsx(text)` — implicit end tags,
 *     like the article's compiler.
 *
 * Pure, synchronous, no eval. A Node-ESM module for the tests; client.js carries an
 * inline copy (the Client bundle is one file) — test/jsx.test.mjs keeps them in step.
 */

import { validateTree } from './schema.js'
import { evalExpr } from './expr.js'

/** True when a fence body looks like JSX-lite rather than JSON. */
export function looksLikeJsx(text) {
  return typeof text === 'string' && text.trim().startsWith('<')
}

class JsxError extends Error {}

/* ------------------------------------------------------------------ *
 *  A JSON5-lite literal parser for `{...}` attribute values            *
 * ------------------------------------------------------------------ */

function parseLiteral(text) {
  let i = 0
  const n = text.length
  const ws = () => { while (i < n && /\s/.test(text[i])) i++ }
  function value() {
    ws()
    const ch = text[i]
    if (ch === '"' || ch === "'") {
      const quote = ch; i++
      let s = ''
      while (i < n && text[i] !== quote) {
        if (text[i] === '\\') { const e = text[i + 1]; s += e === 'n' ? '\n' : e === 't' ? '\t' : e; i += 2 }
        else s += text[i++]
      }
      if (i >= n) throw new JsxError('unterminated string')
      i++
      return s
    }
    if (ch === '[') {
      i++; const out = []; ws()
      if (text[i] === ']') { i++; return out }
      for (;;) { out.push(value()); ws(); if (text[i] === ',') { i++; ws(); if (text[i] === ']') { i++; return out } continue } if (text[i] === ']') { i++; return out } throw new JsxError('bad array literal') }
    }
    if (ch === '{') {
      i++; const out = {}; ws()
      if (text[i] === '}') { i++; return out }
      for (;;) {
        ws()
        let key
        if (text[i] === '"' || text[i] === "'") key = value()
        else { const m = /^[A-Za-z_$][\w$]*/.exec(text.slice(i)); if (!m) throw new JsxError('bad object key'); key = m[0]; i += key.length }
        ws(); if (text[i] !== ':') throw new JsxError('expected :'); i++
        out[key] = value(); ws()
        if (text[i] === ',') { i++; continue }
        if (text[i] === '}') { i++; return out }
        throw new JsxError('bad object literal')
      }
    }
    if (text.startsWith('true', i)) { i += 4; return true }
    if (text.startsWith('false', i)) { i += 5; return false }
    if (text.startsWith('null', i)) { i += 4; return null }
    const m = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/.exec(text.slice(i))
    if (m) { i += m[0].length; return Number(m[0]) }
    throw new JsxError('not a literal')
  }
  try {
    const v = value(); ws()
    return i === n ? { ok: true, value: v } : { ok: false }
  } catch (e) { return { ok: false } }
}

/* ------------------------------------------------------------------ *
 *  The JSX-lite parser                                                  *
 * ------------------------------------------------------------------ */

const TEXT_FIELD = { Button: 'label' }

/** v0.17 — structural wrappers (see the Tabs / Accordion sugar in compileJsx). */
const STRUCT_WRAPPERS = { Tab: 1, Section: 1, Item: 1 }

/** Read a balanced `{ ... }` group starting at text[i] === '{'; returns its inner text. */
function readBraces(text, i) {
  let depth = 0
  let inStr = null
  let esc = false
  for (let j = i; j < text.length; j++) {
    const ch = text[j]
    if (inStr) {
      if (esc) esc = false
      else if (ch === '\\') esc = true
      else if (ch === inStr) inStr = null
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') { inStr = ch; continue }
    if (ch === '{') depth++
    else if (ch === '}') { depth--; if (depth === 0) return { inner: text.slice(i + 1, j), end: j + 1 } }
  }
  return null
}

/** Read an attribute value written as `"..."` or `'...'`; returns [value, nextIndex]. */
function readQuoted(text, i) {
  const q = text[i]
  let j = i + 1
  let s = ''
  while (j < text.length && text[j] !== q) {
    if (text[j] === '\\') { const e = text[j + 1]; s += e === 'n' ? '\n' : e === 't' ? '\t' : e; j += 2 }
    else s += text[j++]
  }
  if (j >= text.length) return null
  return [s, j + 1]
}

/**
 * Compile JSX-lite text to a validated component tree.
 * @param {string} text
 * @returns {{ok:true, tree:object} | {ok:false, reason:string}}
 */
export function compileJsx(text) {
  if (typeof text !== 'string' || text.trim() === '') return { ok: false, reason: 'empty JSX' }
  let i = 0
  const n = text.length
  const fail = (why) => { throw new JsxError(why) }
  const ws = () => { while (i < n && /\s/.test(text[i])) i++ }
  const readName = () => {
    const m = /^[A-Za-z][A-Za-z0-9_]*/.exec(text.slice(i))
    if (!m) fail('expected an element name')
    i += m[0].length
    return m[0]
  }

  /** Compile one `{expr}` attribute value text by attribute name. */
  function attrValueFromExpr(name, expr) {
    const lit = parseLiteral(expr)
    if (lit.ok) return lit.value
    if (name === 'when' || name === 'of') return expr.trim()
    return '{{ ' + expr.trim() + ' }}'
  }

  function element() {
    if (text[i] !== '<') fail('expected <')
    i++
    const type = readName()
    const node = { type }
    let selfClose = false
    for (;;) {
      ws()
      if (i >= n) fail('unterminated tag <' + type + '>')
      if (text[i] === '/' && text[i + 1] === '>') { i += 2; selfClose = true; break }
      if (text[i] === '>') { i++; break }
      const m = /^[A-Za-z_][A-Za-z0-9_-]*/.exec(text.slice(i))
      if (!m) fail('unexpected character in <' + type + '> at ' + i)
      const name = m[0]; i += name.length
      ws()
      if (text[i] === '=') {
        i++; ws()
        if (text[i] === '"' || text[i] === "'") {
          const q = readQuoted(text, i); if (!q) fail('unterminated attribute string')
          node[name] = q[0]; i = q[1]
        } else if (text[i] === '{') {
          const b = readBraces(text, i); if (!b) fail('unterminated { in attribute ' + name)
          node[name] = attrValueFromExpr(name, b.inner); i = b.end
        } else fail('bad attribute value for ' + name)
      } else node[name] = true      // bare attribute → true
    }

    const kids = []
    let textBuf = ''
    const flushText = () => { if (textBuf.trim() !== '') kids.push({ kind: 'text', text: textBuf.replace(/\s+/g, ' ').trim() }); textBuf = '' }
    if (!selfClose) {
      let closed = false
      while (i < n) {
        if (text[i] === '<' && text[i + 1] === '/') {
          i += 2
          const name = readName()
          if (name !== type) fail('</' + name + '> does not close <' + type + '>')
          ws(); if (text[i] !== '>') fail('expected > in closing tag')
          i++; closed = true; break
        }
        if (text[i] === '<' && /[A-Za-z]/.test(text[i + 1] || '')) {
          flushText()
          kids.push(element())
          continue
        }
        if (text[i] === '<') fail('unexpected < in children of <' + type + '>')
        if (text[i] === '{') {
          const b = readBraces(text, i); if (!b) fail('unterminated { in text')
          const inner = b.inner.trim()
          if (inner === '' || inner.startsWith('/*')) { i = b.end; continue }
          textBuf += '{{ ' + inner + ' }}'
          i = b.end
          continue
        }
        textBuf += text[i++]
      }
      if (!closed) fail('missing closing tag </' + type + '>')
    }
    flushText()

    const textKids = kids.filter((k) => k.kind === 'text')
    const elKids = kids.filter((k) => k.kind !== 'text')
    let outKids = kids
    if (textKids.length) {
      const joined = textKids.map((k) => k.text).join(' ')
      /* v0.17 — a structural wrapper (Tab / Section) keeps its text as a Text child. */
      if (elKids.length === 0 && node.text === undefined && node.label === undefined && !STRUCT_WRAPPERS[type]) {
        node[TEXT_FIELD[type] || 'text'] = joined
        outKids = []              // consumed as the text field, not as children
      } else {
        // mixed content: collapse the text runs into Text nodes, in place
        outKids = []
        let buf = ''
        for (const k of kids) {
          if (k.kind === 'text') buf += (buf ? ' ' : '') + k.text
          else { if (buf) { outKids.push({ type: 'Text', text: buf }); buf = '' } outKids.push(k) }
        }
        if (buf) outKids.push({ type: 'Text', text: buf })
      }
    }
    if (outKids.length) node.children = outKids

    /* v0.17 — structural sugar: <Tabs><Tab label=…>…</Tab></Tabs> → tabs: [...],
     * <Accordion><Section title=…>…</Section></Accordion> → items: [...] (Section or Item). */
    if (type === 'Tabs' && Array.isArray(node.children) && node.children.length
        && node.children.every((k) => k && k.type === 'Tab')) {
      node.tabs = node.children.map((t) => Object.assign({ label: t.label }, t.label === undefined ? {} : {}, { children: Array.isArray(t.children) ? t.children : [] }))
      delete node.children
    } else if (type === 'Accordion' && Array.isArray(node.children) && node.children.length
        && node.children.every((k) => k && (k.type === 'Section' || k.type === 'Item'))) {
      node.items = node.children.map((it) => Object.assign({ title: it.title }, it.title === undefined ? {} : {}, { children: Array.isArray(it.children) ? it.children : [] }))
      delete node.children
    }
    return node
  }

  try {
    ws()
    const tree = element()
    ws()
    if (i < n) fail('unexpected trailing content')
    const problems = validateTree(tree)
    if (problems.length) return { ok: false, reason: problems[0] }
    return { ok: true, tree }
  } catch (e) {
    return { ok: false, reason: e && e.message ? e.message : String(e) }
  }
}

/* ------------------------------------------------------------------ *
 *  Streaming: implicit closing (closeJsx)                               *
 * ------------------------------------------------------------------ */

/**
 * The common, cheap form: if text was cut inside a tag or expression, drop that
 * partial piece; close every still-open element.
 * @param {string} text
 * @returns {string} auto-closed JSX text
 */
export function closeJsx(text) {
  let i = 0
  const n = text.length
  const stack = []
  let cut = n
  while (i < n) {
    if (text[i] !== '<') {
      // skip a {…} expression in text; if it is cut off, stop here
      if (text[i] === '{') {
        const b = readBraces(text, i)
        if (!b) { cut = i; break }
        i = b.end; continue
      }
      i++
      continue
    }
    if (text[i + 1] === '/') {
      const close = text.indexOf('>', i)
      if (close < 0) { cut = i; break }
      if (stack.length) stack.pop()
      i = close + 1
      continue
    }
    // opening tag: scan to its '>' respecting quotes and braces
    let j = i + 1
    let inStr = null
    let depth = 0
    let done = false
    for (; j < n; j++) {
      const ch = text[j]
      if (inStr) { if (ch === inStr) inStr = null; continue }
      if (ch === '"' || ch === "'") { inStr = ch; continue }
      if (ch === '{') depth++
      else if (ch === '}') depth--
      else if (ch === '>' && depth === 0) { done = true; break }
    }
    if (!done) { cut = i; break }
    const tag = text.slice(i + 1, j)
    if (!/\/\s*$/.test(tag)) {
      const m = /^[A-Za-z][A-Za-z0-9_]*/.exec(tag)
      if (m) stack.push(m[0])
    }
    i = j + 1
  }
  let out = text.slice(0, cut)
  for (let k = stack.length - 1; k >= 0; k--) out += '</' + stack[k] + '>'
  return out
}

/**
 * Streaming entry: try to compile a cut-off JSX text by implicitly closing its
 * open tags. Returns the compiled tree, or {ok:false}.
 */
export function parsePartialJsx(text) {
  if (!looksLikeJsx(text)) return { ok: false, reason: 'not JSX' }
  const closed = closeJsx(text)
  const r = compileJsx(closed)
  return r.ok ? r : { ok: false, reason: r.reason }
}
