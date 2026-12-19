/**
 * v0.7 — the tiny expression language used by the intelligent-ui tree.
 *
 * A block can carry a `vars` object and nodes can read it from string fields:
 *   - `{{ expression }}` interpolation inside any text field
 *   - `when: "expression"` — skip the node while the expression is falsy
 *   - `Each {of: "expression", as, index, children}` — repeat over a list
 *
 * The language is data only: a tokenizer, a small Pratt parser and an
 * evaluator written here — no `eval`, no `Function`, no globals. A syntax
 * error in a block turns into a validation problem (validateTree calls
 * `parseExpr`), so a broken expression cannot reach the renderer.
 *
 * This is the Node-ESM copy used by the schema validator and tests.
 * client.js carries an identical inline copy (the Client bundle is a single
 * file); test/expr.test.mjs keeps the two in step.
 */

export const EXPR_LIMITS = { maxLength: 500, maxDepth: 20 }

const IDENT_START = /[A-Za-z_$]/
const IDENT_PART = /[A-Za-z0-9_$]/

/** A plain object, not null and not an array. */
function isPlainObject(v) { return v !== null && typeof v === 'object' && !Array.isArray(v) }

/**
 * Cut an expression into tokens.
 * @param {string} src
 * @returns {{type: string, value: any, pos: number}[]}
 */
export function tokenize(src) {
  const out = []
  let i = 0
  const n = src.length
  while (i < n) {
    const ch = src[i]
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') { i++; continue }
    if (ch >= '0' && ch <= '9') {
      let j = i + 1
      while (j < n && /[0-9]/.test(src[j])) j++
      if (src[j] === '.' && /[0-9]/.test(src[j + 1] || '')) { j++; while (j < n && /[0-9]/.test(src[j])) j++ }
      out.push({ type: 'num', value: Number(src.slice(i, j)), pos: i })
      i = j
      continue
    }
    if (ch === '"' || ch === "'") {
      let j = i + 1
      let s = ''
      for (; j < n; j++) {
        const c = src[j]
        if (c === ch) break
        if (c === '\\') {
          const e = src[j + 1]
          if (e === undefined) throw new SyntaxError('unterminated string at ' + i)
          s += e === 'n' ? '\n' : e === 't' ? '\t' : e
          j++
        } else s += c
      }
      if (j >= n) throw new SyntaxError('unterminated string at ' + i)
      out.push({ type: 'str', value: s, pos: i })
      i = j + 1
      continue
    }
    if (IDENT_START.test(ch)) {
      let j = i + 1
      while (j < n && IDENT_PART.test(src[j])) j++
      out.push({ type: 'ident', value: src.slice(i, j), pos: i })
      i = j
      continue
    }
    // operators, longest first
    const three = src.slice(i, i + 3)
    const two = src.slice(i, i + 2)
    if (three === '===' || three === '!==') { out.push({ type: 'op', value: three, pos: i }); i += 3; continue }
    if (['==', '!=', '<=', '>=', '&&', '||'].includes(two)) { out.push({ type: 'op', value: two, pos: i }); i += 2; continue }
    if ('+-*/%<>!?:.()[],'.includes(ch)) { out.push({ type: 'op', value: ch, pos: i }); i++; continue }
    throw new SyntaxError('unexpected character ' + JSON.stringify(ch) + ' at ' + i)
  }
  return out
}

const BINARY = {
  '||': 1, '&&': 2,
  '==': 3, '!=': 3, '===': 3, '!==': 3,
  '<': 4, '<=': 4, '>': 4, '>=': 4,
  '+': 5, '-': 5,
  '*': 6, '/': 6, '%': 6,
}

/**
 * Parse one expression into an AST: {k:'lit'|'var'|'get'|'bin'|'un'|'tern'|'call'|'arr'}.
 * @param {string} src
 * @returns {object} the AST (throws SyntaxError on a bad expression).
 */
export function parseExpr(src) {
  if (typeof src !== 'string') throw new SyntaxError('expression must be a string')
  if (src.length > EXPR_LIMITS.maxLength) throw new SyntaxError('expression is too long')
  const toks = tokenize(src)
  if (toks.length === 0) throw new SyntaxError('empty expression')
  let i = 0
  let depth = 0
  const peek = () => toks[i]
  const take = () => toks[i++]
  const expect = (v) => {
    const t = take()
    if (!t || t.type === 'str' || t.value !== v) throw new SyntaxError('expected ' + JSON.stringify(v) + (t ? ' at ' + t.pos : ' at end'))
    return t
  }
  const bump = () => { if (++depth > EXPR_LIMITS.maxDepth) throw new SyntaxError('expression nested too deeply') }

  function primary() {
    const t = take()
    if (!t) throw new SyntaxError('unexpected end of expression')
    if (t.type === 'num' || t.type === 'str') return { k: 'lit', v: t.value }
    if (t.type === 'ident') {
      if (t.value === 'true') return { k: 'lit', v: true }
      if (t.value === 'false') return { k: 'lit', v: false }
      if (t.value === 'null') return { k: 'lit', v: null }
      return { k: 'var', name: t.value }
    }
    if (t.type === 'op' && t.value === '(') {
      bump()
      const e = ternary()
      depth--
      expect(')')
      return e
    }
    if (t.type === 'op' && t.value === '[') {
      bump()
      const items = []
      if (peek() && peek().type === 'op' && peek().value === ']') { take(); depth--; return { k: 'arr', items } }
      for (;;) {
        items.push(ternary())
        const nx = peek()
        if (nx && nx.type === 'op' && nx.value === ',') { take(); continue }
        break
      }
      depth--
      expect(']')
      return { k: 'arr', items }
    }
    if (t.type === 'op' && (t.value === '-' || t.value === '!' || t.value === '+')) return { k: 'un', op: t.value, a: unary() }
    throw new SyntaxError('unexpected token ' + JSON.stringify(t.value) + ' at ' + t.pos)
  }

  function suffix() {
    let e = primary()
    for (;;) {
      const t = peek()
      if (!t) break
      if (t.type === 'op' && t.value === '.') { take(); const p = take(); if (!p || p.type !== 'ident') throw new SyntaxError('expected a property name after .'); e = { k: 'get', obj: e, prop: { k: 'lit', v: p.value } }; continue }
      if (t.type === 'op' && t.value === '[') { take(); const idx = ternary(); expect(']'); e = { k: 'get', obj: e, prop: idx }; continue }
      if (t.type === 'op' && t.value === '(') {
        take(); const args = []
        if (peek() && peek().type === 'op' && peek().value === ')') take()
        else { for (;;) { args.push(ternary()); const nx = peek(); if (nx && nx.type === 'op' && nx.value === ',') { take(); continue } break } expect(')') }
        e = { k: 'call', fn: e, args }
        continue
      }
      break
    }
    return e
  }

  function unary() {
    const t = peek()
    if (t && t.type === 'op' && (t.value === '-' || t.value === '!' || t.value === '+')) { take(); return { k: 'un', op: t.value, a: unary() } }
    return suffix()
  }

  function binary(minPrec) {
    let left = unary()
    for (;;) {
      const t = peek()
      if (!t || t.type !== 'op') break
      const prec = BINARY[t.value]
      if (prec === undefined || prec < minPrec) break
      take()
      const right = binary(prec + 1)
      left = { k: 'bin', op: t.value, a: left, b: right }
    }
    return left
  }

  function ternary() {
    const cond = binary(1)
    const t = peek()
    if (t && t.type === 'op' && t.value === '?') {
      take(); bump()
      const a = ternary()
      expect(':')
      const b = ternary()
      depth--
      return { k: 'tern', c: cond, a, b }
    }
    return cond
  }

  const ast = ternary()
  if (i < toks.length) throw new SyntaxError('unexpected token ' + JSON.stringify(toks[i].value) + ' at ' + toks[i].pos)
  return ast
}

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k)

/** Read one member off a value without throwing on undefined/null. */
function member(obj, prop) {
  if (obj === null || obj === undefined) return undefined
  if (typeof prop === 'number') {
    if (Array.isArray(obj) || typeof obj === 'string') return obj[prop]
    return undefined
  }
  if (typeof obj === 'object' || typeof obj === 'string') {
    if (typeof prop === 'string' && has(obj, prop)) return obj[prop]
    if (Array.isArray(obj) && prop === 'length') return obj.length
    if (typeof obj === 'string' && prop === 'length') return obj.length
  }
  return undefined
}

const truthy = (v) => (Array.isArray(v) ? v.length > 0 : Boolean(v))

/** Evaluate one AST against a scope object. Never throws on missing members. */
export function evaluateAst(ast, scope) {
  switch (ast.k) {
    case 'lit': return ast.v
    case 'var': return scope && has(scope, ast.name) ? scope[ast.name] : undefined
    case 'get': return member(evaluateAst(ast.obj, scope), evaluateAst(ast.prop, scope))
    case 'arr': return ast.items.map((it) => evaluateAst(it, scope))
    case 'un': {
      const a = evaluateAst(ast.a, scope)
      if (ast.op === '!') return !truthy(a)
      if (ast.op === '-') return -Number(a)
      return Number(a)
    }
    case 'tern': return truthy(evaluateAst(ast.c, scope)) ? evaluateAst(ast.a, scope) : evaluateAst(ast.b, scope)
    case 'bin': {
      const a = evaluateAst(ast.a, scope)
      if (ast.op === '&&') return truthy(a) ? evaluateAst(ast.b, scope) : a
      if (ast.op === '||') return truthy(a) ? a : evaluateAst(ast.b, scope)
      const b = evaluateAst(ast.b, scope)
      switch (ast.op) {
        case '+': return (typeof a === 'string' || typeof b === 'string') ? String(a ?? '') + String(b ?? '') : Number(a) + Number(b)
        case '-': return Number(a) - Number(b)
        case '*': return Number(a) * Number(b)
        case '/': return Number(b) === 0 ? NaN : Number(a) / Number(b)
        case '%': return Number(a) % Number(b)
        case '==': case '===': return a === b
        case '!=': case '!==': return a !== b
        case '<': return a < b
        case '<=': return a <= b
        case '>': return a > b
        case '>=': return a >= b
      }
      return undefined
    }
    case 'call': {
      // Only a tiny allow-list of pure helpers; no arbitrary function values.
      if (ast.fn.k !== 'var') return undefined
      if (has(LAMBDA_HELPERS, ast.fn.name)) return lambdaHelper(ast.fn.name, ast.args, scope)
      const args = ast.args.map((x) => evaluateAst(x, scope))
      return callHelper(ast.fn.name, args)
    }
  }
  return undefined
}

/** v0.14 — helpers that take a predicate/projection as a STRING (a tiny lambda). */
const LAMBDA_HELPERS = { filter: 1, map: 1, find: 1, some: 1, every: 1, sortBy: 1 }

/**
 * Parse a string-form lambda: `"x => x.price > 10"` → { param, ast }.
 * A bare expression has the param `it` (`"it.price > 10"`).
 */
function parseLambda(src) {
  if (typeof src !== 'string') return undefined
  const i = src.indexOf('=>')
  let param = 'it'
  let body = src
  if (i >= 0) {
    param = src.slice(0, i).trim()
    body = src.slice(i + 2)
    if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(param)) return undefined
  }
  try { return { param, ast: parseExpr(body) } } catch (e) { return undefined }
}

/** Evaluate a lambda for one item: the lambda param shadows the scope. */
function lambdaValue(lam, item, scope) {
  const inner = Object.assign({}, scope)
  inner[lam.param] = item
  inner['it'] = item
  return evaluateAst(lam.ast, inner)
}

function lambdaHelper(name, argAsts, scope) {
  const arr = argAsts.length ? evaluateAst(argAsts[0], scope) : undefined
  if (!Array.isArray(arr)) return undefined
  const lam = parseLambda(argAsts.length > 1 ? evaluateAst(argAsts[1], scope) : undefined)
  if (!lam) return undefined
  switch (name) {
    case 'filter': return arr.filter((x) => truthy(lambdaValue(lam, x, scope)))
    case 'map': return arr.map((x) => lambdaValue(lam, x, scope))
    case 'find': return arr.find((x) => truthy(lambdaValue(lam, x, scope)))
    case 'some': return arr.some((x) => truthy(lambdaValue(lam, x, scope)))
    case 'every': return arr.every((x) => truthy(lambdaValue(lam, x, scope)))
    case 'sortBy': {
      const dir = argAsts.length > 2 ? evaluateAst(argAsts[2], scope) : 'asc'
      const keyed = arr.map((x, i) => ({ x, i, k: lambdaValue(lam, x, scope) }))
      keyed.sort((a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : a.i - b.i))
      const out = keyed.map((e) => e.x)
      if (dir === 'desc') out.reverse()
      return out
    }
  }
  return undefined
}

function callHelper(name, args) {
  switch (name) {
    case 'len': return args[0] == null ? 0 : (Array.isArray(args[0]) || typeof args[0] === 'string') ? args[0].length : Object.keys(args[0]).length
    case 'String': return String(args[0] ?? '')
    case 'Number': return Number(args[0])
    case 'round': return Math.round(Number(args[0]))
    case 'floor': return Math.floor(Number(args[0]))
    case 'ceil': return Math.ceil(Number(args[0]))
    case 'max': return Math.max(...args.map(Number))
    case 'min': return Math.min(...args.map(Number))
    case 'join': return Array.isArray(args[0]) ? args[0].join(args[1] ?? ', ') : ''
    case 'upper': return String(args[0] ?? '').toUpperCase()
    case 'lower': return String(args[0] ?? '').toLowerCase()
    /* -------- v0.14 — array / object / string helpers -------- */
    case 'sum': return Array.isArray(args[0]) ? args[0].reduce((a, b) => a + (Number(b) || 0), 0) : 0
    case 'avg': return Array.isArray(args[0]) && args[0].length ? args[0].reduce((a, b) => a + (Number(b) || 0), 0) / args[0].length : 0
    case 'first': return Array.isArray(args[0]) ? args[0][0] : undefined
    case 'last': return Array.isArray(args[0]) ? args[0][args[0].length - 1] : undefined
    case 'slice': return Array.isArray(args[0]) ? args[0].slice(Number(args[1]) || 0, args[2] === undefined ? undefined : Number(args[2])) : undefined
    case 'reverse': return Array.isArray(args[0]) ? args[0].slice().reverse() : undefined
    case 'sort': return Array.isArray(args[0]) ? args[0].slice().sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)) : undefined
    case 'distinct': return Array.isArray(args[0]) ? args[0].filter((v, i, a) => a.indexOf(v) === i) : undefined
    case 'includes': return (Array.isArray(args[0]) || typeof args[0] === 'string') ? args[0].includes(args[1]) : false
    case 'indexOf': return (Array.isArray(args[0]) || typeof args[0] === 'string') ? args[0].indexOf(args[1]) : -1
    case 'concat': return (Array.isArray(args[0]) ? args[0] : []).concat(Array.isArray(args[1]) ? args[1] : (args[1] === undefined ? [] : [args[1]]))
    case 'range': {
      const a = Number(args[0] || 0), b = args[1] === undefined ? a : Number(args[1])
      const start = args[1] === undefined ? 0 : a
      const out = []; for (let i = start; i < (args[1] === undefined ? a : b); i++) out.push(i)
      return out
    }
    case 'keys': return args[0] && typeof args[0] === 'object' ? Object.keys(args[0]) : []
    case 'values': return args[0] && typeof args[0] === 'object' ? Object.values(args[0]) : []
    case 'split': return typeof args[0] === 'string' ? args[0].split(args[1] === undefined ? '' : String(args[1])) : []
    case 'replace': return typeof args[0] === 'string' ? args[0].split(String(args[1] ?? '')).join(String(args[2] ?? '')) : ''
    case 'startsWith': return typeof args[0] === 'string' ? args[0].startsWith(String(args[1] ?? '')) : false
    case 'endsWith': return typeof args[0] === 'string' ? args[0].endsWith(String(args[1] ?? '')) : false
    case 'trim': return String(args[0] ?? '').trim()
  }
  return undefined
}

/**
 * Parse + evaluate an expression string. A syntax error gives undefined;
 * callers who must report it call parseExpr separately (validateTree does).
 */
export function evalExpr(src, scope) {
  try { return evaluateAst(parseExpr(src), scope) } catch (e) { return undefined }
}

/**
 * Replace every `{{ expression }}` in `text` with its value (stringified).
 * A malformed expression becomes '' (validation reports it earlier).
 */
export function interpolate(text, scope) {
  if (typeof text !== 'string' || text.indexOf('{{') < 0) return text
  return text.replace(/\{\{([\s\S]*?)\}\}/g, (_m, inner) => {
    const v = evalExpr(inner, scope)
    if (v === undefined || v === null) return ''
    if (typeof v === 'object') { try { return JSON.stringify(v) } catch (e) { return '' } }
    return String(v)
  })
}

/** True when the string carries at least one `{{…}}` placeholder. */
export function hasTemplate(text) {
  return typeof text === 'string' && /\{\{[\s\S]*?\}\}/.test(text)
}

/** Every expression inside `{{…}}` placeholders of a text (for validation). */
export function templateExpressions(text) {
  const out = []
  if (typeof text !== 'string') return out
  const re = /\{\{([\s\S]*?)\}\}/g
  let m
  while ((m = re.exec(text)) !== null) out.push(m[1])
  return out
}

export { isPlainObject }
