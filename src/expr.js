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
      const args = ast.args.map((x) => evaluateAst(x, scope))
      return callHelper(ast.fn.name, args)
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
