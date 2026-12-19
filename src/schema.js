/**
 * Pure schema validator for the ```intelligent-ui JSON component tree.
 *
 * This is the Node-ESM copy used by the Host `intelligent_ui_check` tool and
 * the tests. client.js carries an equivalent inline copy because the Client
 * bundle is a single self-contained file (the module loader cannot import
 * relative modules). `test/parity.test.mjs` keeps the two in step.
 */

/** Limits keep a malformed or hostile block from locking up the chat. */
export const LIMITS = { maxCodeBytes: 32 * 1024, maxDepth: 24, maxNodes: 300 }

export const TONES = new Set(['info', 'ok', 'warn', 'err'])

/** Every primitive type the client can render. */
export const TYPES = [
  'Stack', 'Row', 'Card', 'Heading', 'Text', 'Callout', 'Badge', 'Stat', 'KeyValue',
  'Table', 'Bar', 'Slider', 'Toggle', 'Tabs', 'Button',
  'List', 'Code', 'Progress', 'Accordion', 'Image', 'Js',
]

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
    if (node.type === 'Tabs') {
      if (!Array.isArray(node.tabs)) { bad(path + '.tabs', 'must be an array'); return }
      node.tabs.forEach((t, i) => {
        const tp = path + '.tabs[' + i + ']'
        if (!isObject(t)) { bad(tp, 'tab must be an object'); return }
        if (!isText(t.label)) bad(tp + '.label', 'must be a string or number')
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
        if (!Array.isArray(it.children)) bad(ip + '.children', 'must be an array')
        else it.children.forEach((c, j) => visit(c, ip + '.children[' + j + ']', depth + 1))
      })
    }
    if (node.type === 'List') {
      if (!Array.isArray(node.items)) { bad(path + '.items', 'must be an array'); return }
      node.items.forEach((it, i) => {
        if (isObject(it)) { if (!isText(it.text)) bad(path + '.items[' + i + '].text', 'must be a string or number') }
        else if (!isText(it)) bad(path + '.items[' + i + ']', 'must be a string or an object')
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
