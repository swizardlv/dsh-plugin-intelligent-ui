/**
 * Pure schema validator for the ```intelligent-ui JSON component tree.
 *
 * This is the Node-ESM copy used by the Host `intelligent_ui_check` tool and
 * the tests. client.js carries an equivalent inline copy because the Client
 * bundle is a single self-contained file (the module loader cannot import
 * relative modules). `test/parity.test.mjs` keeps the two in step.
 */

import { parseExpr } from './expr.js'

/** Limits keep a malformed or hostile block from locking up the chat. */
export const LIMITS = { maxCodeBytes: 32 * 1024, maxDepth: 24, maxNodes: 300 }

export const TONES = new Set(['info', 'ok', 'warn', 'err'])

/** Every primitive type the client can render. */
export const TYPES = [
  'Stack', 'Row', 'Card', 'Heading', 'Text', 'Callout', 'Badge', 'Stat', 'KeyValue',
  'Table', 'Bar', 'Slider', 'Toggle', 'Tabs', 'Button',
  'List', 'Code', 'Progress', 'Accordion', 'Image', 'Js',
  'Each', 'Chart', 'TextInput', 'Select', 'Html',
  'Sparkline', 'Timeline', 'Link',
]

/** A name an expression can bind: letters, digits, _ and $; not a leading digit. */
export const IDENT_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/

/** v0.9 — keys a scope object must never take from a block (prototype pollution). */
export const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

/** A node type that may carry a `name` (bind its interaction value into the scope). */
export const NAMED_TYPES = ['Slider', 'Toggle', 'Tabs', 'TextInput', 'Select']

/** Report an expression that does not parse; '' when it is fine (or absent). */
export function exprProblem(v) {
  if (typeof v !== 'string' || v.trim() === '') return 'must be a non-empty expression string'
  try { parseExpr(v); return '' } catch (e) { return 'invalid expression: ' + String((e && e.message) || e) }
}

/** True when any string value in the tree has a `{{…}}` placeholder with a bad expression. */
export function templateProblem(text) {
  if (typeof text !== 'string') return ''
  const re = /\{\{([\s\S]*?)\}\}/g
  let m
  while ((m = re.exec(text)) !== null) {
    const p = exprProblem(m[1])
    if (p) return p
  }
  return ''
}

/** A plain object, not null and not an array. */
export function isObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v)
}

/** A scalar a model can put where a text is expected: string or number. */
function isText(v) {
  return typeof v === 'string' || typeof v === 'number'
}

/**
 * Check one node recursively; returns a list of human-readable problems.
 * An empty list means the tree is renderable.
 */
export function validateTree(root) {
  const problems = []
  let count = 0
  const bad = (path, why) => { if (problems.length < 20) problems.push(path + ': ' + why) }
  /** v0.7: report a bad `{{ expression }}` in a plain string / nested string value. */
  const scanTemplate = (v, p) => {
    if (typeof v === 'string') { if (v.includes('{{')) { const pr = templateProblem(v); if (pr) bad(p, pr) } return }
    if (Array.isArray(v)) { v.forEach((x, i) => scanTemplate(x, p + '[' + i + ']')); return }
    if (isObject(v) && typeof v.type !== 'string') { for (const k of Object.keys(v)) scanTemplate(v[k], p + '.' + k) }
  }
  const visit = (node, path, depth) => {
    if (depth > LIMITS.maxDepth) { bad(path, 'depth exceeds ' + LIMITS.maxDepth); return }
    count += 1
    if (count > LIMITS.maxNodes) { bad(path, 'node count exceeds ' + LIMITS.maxNodes); return }
    if (!isObject(node)) { bad(path, 'node must be an object'); return }
    if (typeof node.type !== 'string' || node.type === '') { bad(path, 'node.type must be a non-empty string'); return }
    if (node.children !== undefined) {
      if (!Array.isArray(node.children)) bad(path + '.children', 'must be an array')
      else node.children.forEach((c, i) => visit(c, path + '.children[' + i + ']', depth + 1))
    }
    if (node.tone !== undefined && !TONES.has(node.tone)) bad(path + '.tone', 'must be one of info, ok, warn, err')
    if (node.text !== undefined && !isText(node.text)) bad(path + '.text', 'must be a string or number')
    if (node.title !== undefined && !isText(node.title)) bad(path + '.title', 'must be a string or number')
    if (node.label !== undefined && !isText(node.label)) bad(path + '.label', 'must be a string or number')
    if (node.type !== 'Js') {
      // v0.7: `{{ expression }}` in any string field (except the expression fields themselves)
      for (const k of Object.keys(node)) {
        if (k === 'type' || k === 'when' || k === 'of' || k === 'as' || k === 'index') continue
        if (k === 'children' || k === 'tabs' || k === 'items' || k === 'vars' || k === 'name') continue
        scanTemplate(node[k], path + '.' + k)
      }
    }
    if (node.type === 'Tabs') {
      if (!Array.isArray(node.tabs)) { bad(path + '.tabs', 'must be an array'); return }
      node.tabs.forEach((t, i) => {
        const tp = path + '.tabs[' + i + ']'
        if (!isObject(t)) { bad(tp, 'tab must be an object'); return }
        if (!isText(t.label)) bad(tp + '.label', 'must be a string or number')
        else if (node.type !== 'Js') scanTemplate(t.label, tp + '.label')
        if (!Array.isArray(t.children)) bad(tp + '.children', 'must be an array')
        else t.children.forEach((c, j) => visit(c, tp + '.children[' + j + ']', depth + 1))
      })
    }
    if (node.type === 'Accordion') {
      if (!Array.isArray(node.items)) { bad(path + '.items', 'must be an array'); return }
      node.items.forEach((it, i) => {
        const ip = path + '.items[' + i + ']'
        if (!isObject(it)) { bad(ip, 'item must be an object'); return }
        if (!isText(it.title)) bad(ip + '.title', 'must be a string or number')
        else scanTemplate(it.title, ip + '.title')
        if (!Array.isArray(it.children)) bad(ip + '.children', 'must be an array')
        else it.children.forEach((c, j) => visit(c, ip + '.children[' + j + ']', depth + 1))
      })
    }
    if (node.type === 'List') {
      if (!Array.isArray(node.items)) { bad(path + '.items', 'must be an array'); return }
      node.items.forEach((it, i) => {
        if (isObject(it)) { if (!isText(it.text)) bad(path + '.items[' + i + '].text', 'must be a string or number'); else scanTemplate(it.text, path + '.items[' + i + '].text') }
        else if (!isText(it)) bad(path + '.items[' + i + ']', 'must be a string or an object')
        else scanTemplate(it, path + '.items[' + i + ']')
      })
    }
    if (node.type === 'Image') {
      if (typeof node.src !== 'string' || !/^(https?:\/\/|data:image\/)/i.test(node.src)) {
        bad(path + '.src', 'must be an http(s):// or data:image/ URL')
      }
    }
    if (node.type === 'Js') {
      if (typeof node.code !== 'string' || node.code.trim() === '') bad(path + '.code', 'must be a non-empty string of JavaScript')
      else if (node.code.length > 64 * 1024) bad(path + '.code', 'must be under 64 KiB')
      if (node.height !== undefined && (typeof node.height !== 'number' || !Number.isFinite(node.height))) bad(path + '.height', 'must be a finite number')
    }
    if (node.action !== undefined) {
      if (node.type !== 'Button') bad(path + '.action', 'only a Button node may carry an action')
      if (!isObject(node.action)) { bad(path + '.action', 'must be an object with one of: prompt, copy, command'); return }
      const keys = Object.keys(node.action)
      const allowed = ['prompt', 'copy', 'command']
      const known = keys.filter(k => allowed.includes(k))
      if (keys.length !== 1 || known.length !== 1) { bad(path + '.action', 'must have exactly one of: prompt, copy, command'); return }
      const v = node.action[known[0]]
      if (typeof v !== 'string' || v.trim() === '') bad(path + '.action.' + known[0], 'must be a non-empty string')
      else if (v.length > 2000) bad(path + '.action.' + known[0], 'must be under 2000 characters')
    }
    /* ---------------------------- v0.13 declarative set ---------------------------- */
    if (node.set !== undefined) {
      if (node.type !== 'Button') bad(path + '.set', 'only a Button node may carry a set')
      if (!isObject(node.set)) bad(path + '.set', 'must be an object')
      else {
        const sk = Object.keys(node.set)
        if (sk.length === 0) bad(path + '.set', 'must have at least one entry')
        for (const k of sk) {
          if (!IDENT_RE.test(k) || DANGEROUS_KEYS.has(k)) bad(path + '.set.' + k, 'must be an identifier (letters, digits, _ or $)')
          const sv = node.set[k]
          if (typeof sv === 'string') { const sp = exprProblem(sv); if (sp) bad(path + '.set.' + k, sp) }
          else if (typeof sv !== 'number' && typeof sv !== 'boolean' && sv !== null) bad(path + '.set.' + k, 'must be an expression string or a JSON literal')
        }
      }
    }
    /* ---------------------------- v0.12 Html ---------------------------- */
    if (node.type === 'Html') {
      if (typeof node.html !== 'string' || node.html.trim() === '') bad(path + '.html', 'must be a non-empty HTML string')
      else if (node.html.length > 32 * 1024) bad(path + '.html', 'must be under 32 KiB')
      if (node.height !== undefined && (typeof node.height !== 'number' || !Number.isFinite(node.height))) bad(path + '.height', 'must be a finite number')
    }
    /* ---------------------------- v0.9 inputs ---------------------------- */
    if (node.type === 'TextInput') {
      if (node.placeholder !== undefined && !isText(node.placeholder)) bad(path + '.placeholder', 'must be a string or number')
      if (node.value !== undefined && !isText(node.value)) bad(path + '.value', 'must be a string or number')
    }
    if (node.type === 'Select') {
      if (!Array.isArray(node.options) || node.options.length === 0) bad(path + '.options', 'must be a non-empty array of strings or {label, value} objects')
      else node.options.forEach((o, i) => {
        if (isObject(o)) { if (!isText(o.value)) bad(path + '.options[' + i + '].value', 'must be a string or number'); if (o.label !== undefined && !isText(o.label)) bad(path + '.options[' + i + '].label', 'must be a string or number') }
        else if (!isText(o)) bad(path + '.options[' + i + ']', 'must be a string or {label, value}')
      })
      if (node.value !== undefined && !isText(node.value)) bad(path + '.value', 'must be a string or number')
    }
    /* ---------------------------- v0.8 Chart ---------------------------- */
    if (node.type === 'Chart') {
      if (!Array.isArray(node.values)) bad(path + '.values', 'must be an array of numbers')
      else node.values.forEach((v, i) => { if (typeof v !== 'number' || !Number.isFinite(v)) bad(path + '.values[' + i + ']', 'must be a finite number') })
      if (node.kind !== undefined && node.kind !== 'bar' && node.kind !== 'line') bad(path + '.kind', 'must be "bar" or "line"')
      if (node.labels !== undefined) {
        if (!Array.isArray(node.labels)) bad(path + '.labels', 'must be an array')
        else node.labels.forEach((v, i) => { if (!isText(v)) bad(path + '.labels[' + i + ']', 'must be a string or number') })
      }
      if (node.max !== undefined && (typeof node.max !== 'number' || !Number.isFinite(node.max) || node.max < 0)) bad(path + '.max', 'must be a non-negative finite number')
      if (node.height !== undefined && (typeof node.height !== 'number' || !Number.isFinite(node.height))) bad(path + '.height', 'must be a finite number')
      if (node.unit !== undefined && !isText(node.unit)) bad(path + '.unit', 'must be a string or number')
    }
    /* ---------------------------- v0.18 Sparkline / Timeline / Link ---------------------------- */
    if (node.type === 'Sparkline') {
      if (!Array.isArray(node.values)) bad(path + '.values', 'must be an array of numbers')
      else node.values.forEach((v, i) => { if (typeof v !== 'number' || !Number.isFinite(v)) bad(path + '.values[' + i + ']', 'must be a finite number') })
      if (node.height !== undefined && (typeof node.height !== 'number' || !Number.isFinite(node.height))) bad(path + '.height', 'must be a finite number')
      if (node.label !== undefined && !isText(node.label)) bad(path + '.label', 'must be a string or number')
    }
    if (node.type === 'Timeline') {
      if (!Array.isArray(node.items)) bad(path + '.items', 'must be an array')
      else node.items.forEach((it, i) => {
        const ip = path + '.items[' + i + ']'
        if (!isObject(it)) { bad(ip, 'item must be an object'); return }
        if (it.time !== undefined && !isText(it.time)) bad(ip + '.time', 'must be a string or number')
        if (it.title !== undefined && !isText(it.title)) bad(ip + '.title', 'must be a string or number')
        if (it.text !== undefined && !isText(it.text)) bad(ip + '.text', 'must be a string or number')
      })
    }
    if (node.type === 'Link') {
      if (typeof node.href !== 'string' || !/^(https?:\/\/|mailto:)/i.test(node.href)) bad(path + '.href', 'must be an http(s):// or mailto: URL')
      if (node.text !== undefined && !isText(node.text)) bad(path + '.text', 'must be a string or number')
      if (node.external !== undefined && typeof node.external !== 'boolean') bad(path + '.external', 'must be a boolean')
    }
    /* ---------------------------- v0.7 expression layer ---------------------------- */
    if (node.when !== undefined) {
      const p = exprProblem(node.when)
      if (p) bad(path + '.when', p)
    }
    if (node.name !== undefined) {
      if (!NAMED_TYPES.includes(node.type)) bad(path + '.name', 'only a Slider, Toggle, Tabs, TextInput or Select node may carry a name')
      else if (typeof node.name !== 'string' || !node.name) bad(path + '.name', 'must be an identifier (letters, digits, _ or $)')
      else if (node.name.includes('{{')) { const tp = templateProblem(node.name); if (tp) bad(path + '.name', tp) }
      else if (!IDENT_RE.test(node.name)) bad(path + '.name', 'must be an identifier (letters, digits, _ or $)')
      else if (DANGEROUS_KEYS.has(node.name)) bad(path + '.name', 'must not be __proto__, constructor or prototype')
    }
    if (node.vars !== undefined && !isObject(node.vars)) bad(path + '.vars', 'must be an object')
    if (node.type === 'Each') {
      if (node.of === undefined) bad(path + '.of', 'must be a non-empty expression string')
      else { const p = exprProblem(node.of); if (p) bad(path + '.of', p) }
      if (node.as !== undefined && (typeof node.as !== 'string' || !IDENT_RE.test(node.as) || DANGEROUS_KEYS.has(node.as))) bad(path + '.as', 'must be an identifier (letters, digits, _ or $)')
      if (node.index !== undefined && (typeof node.index !== 'string' || !IDENT_RE.test(node.index) || DANGEROUS_KEYS.has(node.index))) bad(path + '.index', 'must be an identifier (letters, digits, _ or $)')
    }
  }
  visit(root, '$', 0)
  return problems
}

/**
 * Parse a fence body into a renderable tree.
 * @returns {{ok: true, tree: object} | {ok: false, reason: string}}
 */
export function parseTree(code) {
  if (typeof code !== 'string' || code.trim() === '') return { ok: false, reason: 'empty block' }
  if (code.length > LIMITS.maxCodeBytes) return { ok: false, reason: 'block is too large (over 32 KiB)' }
  let value
  try { value = JSON.parse(code) } catch (e) { return { ok: false, reason: 'not valid JSON' } }
  if (!isObject(value) || typeof value.type !== 'string') return { ok: false, reason: 'missing a root "type"' }
  const problems = validateTree(value)
  if (problems.length) return { ok: false, reason: problems[0] }
  return { ok: true, tree: value }
}

/** Count nodes (children, tab children and accordion children included). */
export function countTree(node) {
  if (node === null || typeof node !== 'object' || Array.isArray(node)) return 0
  let n = 1
  if (Array.isArray(node.children)) for (const c of node.children) n += countTree(c)
  if (Array.isArray(node.tabs)) for (const t of node.tabs) n += countTree(t && t.children ? t : null)
  if (Array.isArray(node.items)) for (const it of node.items) {
    if (it && typeof it === 'object' && !Array.isArray(it) && Array.isArray(it.children)) n += countTree(it)
  }
  return n
}

/** Distinct node types used, in first-seen order. */
export function usedTypes(root) {
  const seen = new Set()
  const walk = (n) => {
    if (n === null || typeof n !== 'object' || Array.isArray(n)) return
    if (typeof n.type === 'string') seen.add(n.type)
    if (Array.isArray(n.children)) n.children.forEach(walk)
    if (Array.isArray(n.tabs)) n.tabs.forEach(walk)
    if (Array.isArray(n.items)) n.items.forEach((it) => { if (it && Array.isArray(it.children)) walk(it) })
  }
  walk(root)
  return [...seen]
}
