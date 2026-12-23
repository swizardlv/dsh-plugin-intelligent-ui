/**
 * Client side of dsh-plugin-intelligent-ui.
 *
 * Registers one layer on the language-keyed Markdown fence slot
 * (`conversation.chat.markdown.fence`, kind: hoc). When the model writes an
 * ```intelligent-ui fenced block, this component receives
 * `{ lang, code, streaming, meta, children }` and renders a React component
 * tree parsed from the block's JSON body.
 *
 * While `streaming` is true the JSON is usually incomplete: show the plain
 * code block (`children`) instead. Any parse error also falls back to it,
 * with a small note naming the reason.
 *
 * The block body is data only — this module never evaluates JavaScript.
 */
window.__ModuleLoader__.load({
  id: '@swizard/dsh-plugin-intelligent-ui',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useMemo, useId, useContext, useEffect, useRef } = React

    /* ------------------------------------------------------------------ *
     *  Schema: validate a JSON component tree and collect problems.       *
     * ------------------------------------------------------------------ */

    /** Limits keep a malformed or hostile block from locking up the chat. */
    const LIMITS = { maxCodeBytes: 32 * 1024, maxDepth: 24, maxNodes: 300 }

    const TONES = new Set(['info', 'ok', 'warn', 'err'])

    /* ------------------------------------------------------------------ *
     *  v0.7 — the expression language (inline copy of src/expr.js)        *
     * ------------------------------------------------------------------ */

    const EXPR_LIMITS = { maxLength: 500, maxDepth: 20 }

    /** v0.9 — keys a scope object must never take from a block (prototype pollution). */
    const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

    /** Cut an expression into tokens. Throws a SyntaxError on a bad character. */
    function tokenizeExpr(src) {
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
        if (/[A-Za-z_$]/.test(ch)) {
          let j = i + 1
          while (j < n && /[A-Za-z0-9_$]/.test(src[j])) j++
          out.push({ type: 'ident', value: src.slice(i, j), pos: i })
          i = j
          continue
        }
        const three = src.slice(i, i + 3)
        const two = src.slice(i, i + 2)
        if (three === '===' || three === '!==') { out.push({ type: 'op', value: three, pos: i }); i += 3; continue }
        if (['==', '!=', '<=', '>=', '&&', '||'].includes(two)) { out.push({ type: 'op', value: two, pos: i }); i += 2; continue }
        if ('+-*/%<>!?:.()[],'.includes(ch)) { out.push({ type: 'op', value: ch, pos: i }); i++; continue }
        throw new SyntaxError('unexpected character ' + JSON.stringify(ch) + ' at ' + i)
      }
      return out
    }

    const EXPR_BINARY = { '||': 1, '&&': 2, '==': 3, '!=': 3, '===': 3, '!==': 3, '<': 4, '<=': 4, '>': 4, '>=': 4, '+': 5, '-': 5, '*': 6, '/': 6, '%': 6 }

    /** Parse one expression string into an AST. Throws a SyntaxError when malformed. */
    function parseExpr(src) {
      if (typeof src !== 'string') throw new SyntaxError('expression must be a string')
      if (src.length > EXPR_LIMITS.maxLength) throw new SyntaxError('expression is too long')
      const toks = tokenizeExpr(src)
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
        if (t.type === 'op' && t.value === '(') { bump(); const e = ternary(); depth--; expect(')'); return e }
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
          const prec = EXPR_BINARY[t.value]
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

    const exprHas = (o, k) => Object.prototype.hasOwnProperty.call(o, k)

    function exprMember(obj, prop) {
      if (obj === null || obj === undefined) return undefined
      if (typeof prop === 'number') {
        if (Array.isArray(obj) || typeof obj === 'string') return obj[prop]
        return undefined
      }
      if (typeof obj === 'object' || typeof obj === 'string') {
        if (typeof prop === 'string' && exprHas(obj, prop)) return obj[prop]
        if (Array.isArray(obj) && prop === 'length') return obj.length
        if (typeof obj === 'string' && prop === 'length') return obj.length
      }
      return undefined
    }

    function exprTruthy(v) { return Array.isArray(v) ? v.length > 0 : Boolean(v) }

    function exprHelper(name, args) {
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

    /** v0.14 — helpers that take a predicate/projection as a STRING (a tiny lambda). */
    const LAMBDA_HELPERS = { filter: 1, map: 1, find: 1, some: 1, every: 1, sortBy: 1 }

    /** Parse a string-form lambda: "x => x.price > 10" → { param, ast }; bare expr → param `it`. */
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
        case 'filter': return arr.filter((x) => exprTruthy(lambdaValue(lam, x, scope)))
        case 'map': return arr.map((x) => lambdaValue(lam, x, scope))
        case 'find': return arr.find((x) => exprTruthy(lambdaValue(lam, x, scope)))
        case 'some': return arr.some((x) => exprTruthy(lambdaValue(lam, x, scope)))
        case 'every': return arr.every((x) => exprTruthy(lambdaValue(lam, x, scope)))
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

    /** Evaluate an AST against a scope object. Never throws on missing members. */
    function evaluateAst(ast, scope) {
      switch (ast.k) {
        case 'lit': return ast.v
        case 'var': return scope && exprHas(scope, ast.name) ? scope[ast.name] : undefined
        case 'get': return exprMember(evaluateAst(ast.obj, scope), evaluateAst(ast.prop, scope))
        case 'arr': return ast.items.map((it) => evaluateAst(it, scope))
        case 'un': {
          const a = evaluateAst(ast.a, scope)
          if (ast.op === '!') return !exprTruthy(a)
          if (ast.op === '-') return -Number(a)
          return Number(a)
        }
        case 'tern': return exprTruthy(evaluateAst(ast.c, scope)) ? evaluateAst(ast.a, scope) : evaluateAst(ast.b, scope)
        case 'bin': {
          const a = evaluateAst(ast.a, scope)
          if (ast.op === '&&') return exprTruthy(a) ? evaluateAst(ast.b, scope) : a
          if (ast.op === '||') return exprTruthy(a) ? a : evaluateAst(ast.b, scope)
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
          if (ast.fn.k !== 'var') return undefined
          if (exprHas(LAMBDA_HELPERS, ast.fn.name)) return lambdaHelper(ast.fn.name, ast.args, scope)
          return exprHelper(ast.fn.name, ast.args.map((x) => evaluateAst(x, scope)))
        }
      }
      return undefined
    }

    /** Parse + evaluate an expression string; undefined on a syntax error. */
    function evalExpr(src, scope) {
      try { return evaluateAst(parseExpr(src), scope) } catch (e) { return undefined }
    }

    /** Replace every `{{ expression }}` in `text` with its value. */
    function interpolate(text, scope) {
      if (typeof text !== 'string' || text.indexOf('{{') < 0) return text
      return text.replace(/\{\{([\s\S]*?)\}\}/g, (_m, inner) => {
        const v = evalExpr(inner, scope)
        if (v === undefined || v === null) return ''
        if (typeof v === 'object') { try { return JSON.stringify(v) } catch (e) { return '' } }
        return String(v)
      })
    }

    /** True when a string carries a `{{…}}` placeholder. */
    function hasTemplateExpr(text) { return typeof text === 'string' && /\{\{[\s\S]*?\}\}/.test(text) }

    /** Report one bad `{{…}}` expression inside a text; '' when fine. */
    function templateProblem(text) {
      if (typeof text !== 'string') return ''
      const re = /\{\{([\s\S]*?)\}\}/g
      let m
      while ((m = re.exec(text)) !== null) {
        try { parseExpr(m[1]) } catch (e) { return 'invalid expression: ' + String((e && e.message) || e) }
      }
      return ''
    }

    /** Report one bad expression field; '' when fine. */
    function exprProblem(v) {
      if (typeof v !== 'string' || v.trim() === '') return 'must be a non-empty expression string'
      try { parseExpr(v); return '' } catch (e) { return 'invalid expression: ' + String((e && e.message) || e) }
    }

    const IDENT_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/
    const NAMED_TYPES = ['Slider', 'Toggle', 'Tabs', 'TextInput', 'Select']

    /** A plain object, not null and not an array. */
    function isObject(v) {
      return v !== null && typeof v === 'object' && !Array.isArray(v)
    }

    /** A scalar a model can put where a text is expected: string or number. */
    function isText(v) {
      return typeof v === 'string' || typeof v === 'number'
    }

    /** Coerce a text-ish value; objects and arrays become ''. */
    function toText(v) {
      return isText(v) ? String(v) : ''
    }

    /**
     * Check one node recursively; returns a list of human-readable problems.
     * An empty list means the tree is renderable. The shape checks keep a
     * schema-valid tree from throwing later during React's render (which the
     * fence layer could not catch).
     */
    function validateTree(root) {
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
        /* -------------------------- v0.13 declarative set -------------------------- */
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
        /* -------------------------- v0.12 Html -------------------------- */
        if (node.type === 'Html') {
          if (typeof node.html !== 'string' || node.html.trim() === '') bad(path + '.html', 'must be a non-empty HTML string')
          else if (node.html.length > 32 * 1024) bad(path + '.html', 'must be under 32 KiB')
          if (node.height !== undefined && (typeof node.height !== 'number' || !Number.isFinite(node.height))) bad(path + '.height', 'must be a finite number')
        }
        /* -------------------------- v0.9 inputs -------------------------- */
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
        /* -------------------------- v0.8 Chart -------------------------- */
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
        /* -------------------------- v0.18 Sparkline / Timeline / Link -------------------------- */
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
        /* -------------------------- v0.7 expression layer -------------------------- */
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
    function parseTree(code) {
      if (typeof code !== 'string' || code.trim() === '') return { ok: false, reason: 'empty block' }
      if (code.length > LIMITS.maxCodeBytes) return { ok: false, reason: 'block is too large (over 32 KiB)' }
      /* v0.15 — a JSX-lite body (starts with <) is compiled to the same JSON tree. */
      if (looksLikeJsx(code)) return compileJsx(code)
      let value
      try { value = JSON.parse(code) } catch (e) { return { ok: false, reason: 'not valid JSON' } }
      if (!isObject(value) || typeof value.type !== 'string') return { ok: false, reason: 'missing a root "type"' }
      const problems = validateTree(value)
      if (problems.length) return { ok: false, reason: problems[0] }
      return { ok: true, tree: value }
    }

    /* ------------------------------------------------------------------ *
     *  v0.5 — partial JSON repair while the block is still streaming       *
     * ------------------------------------------------------------------ */

    const PARTIAL_LOOKBACK = 4096

    /** Close a cut-off JSON prefix: missing quote, trailing comma, open brackets. */
    function tryClosePrefix(prefix) {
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
        if (esc) s = s.slice(0, -1)
        s += '"'
      }
      s = s.replace(/[\s,]+$/, '')
      for (let i = stack.length - 1; i >= 0; i--) s += stack[i] === '{' ? '}' : ']'
      try { return JSON.parse(s) } catch (e) { return undefined }
    }

    /**
     * v0.10 — streaming failure memo (same as src/partial.js): remember how many
     * cuts a failed prefix had. The next chunk (that text + more) only tries the
     * new cuts — the old candidate texts are identical and already failed.
     */
    let lastPartialFail = null

    /** Turn a streamed, cut-off JSON text into a renderable tree (inline copy of src/partial.js). */
    function parsePartialTree(text) {
      if (typeof text !== 'string' || text.trim() === '') return { ok: false, reason: 'empty' }
      /* v0.15 — cut-off JSX-lite: close the open tags implicitly and compile. */
      if (looksLikeJsx(text)) return parsePartialJsx(text)
      try {
        const v = JSON.parse(text)
        if (isObject(v) && typeof v.type === 'string' && validateTree(v).length === 0) { lastPartialFail = null; return { ok: true, tree: v } }
      } catch (e) { /* fall through to the repair */ }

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

      const from = Math.max(0, cuts.length - 400)
      /* v0.10 — if the previous chunk was this same text plus some more, its cuts
       * are a prefix of ours and all of them already failed; only the new cuts
       * (index >= the previous cut count) can give a different answer. */
      const memo = (lastPartialFail && text.length > lastPartialFail.text.length && text.startsWith(lastPartialFail.text))
        ? lastPartialFail : null
      const freshFrom = memo ? Math.max(from, memo.cutsCount) : from
      for (let k = cuts.length - 1; k >= freshFrom; k--) {
        const { cut, stack: st } = cuts[k]
        if (text.length - cut > PARTIAL_LOOKBACK) break
        let s = text.slice(0, cut).replace(/[\s,]+$/, '')
        for (let j = st.length - 1; j >= 0; j--) s += st[j] === '{' ? '}' : ']'
        let v
        try { v = JSON.parse(s) } catch (e) { continue }
        if (!isObject(v) || typeof v.type !== 'string') continue
        if (validateTree(v).length !== 0) continue
        lastPartialFail = null
        return { ok: true, tree: v }
      }

      const v = tryClosePrefix(text)
      if (isObject(v) && typeof v.type === 'string' && validateTree(v).length === 0) { lastPartialFail = null; return { ok: true, tree: v } }
      lastPartialFail = { text, cutsCount: cuts.length }
      return { ok: false, reason: 'not yet a complete tree' }
    }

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


    /** True when a fence body looks like JSX-lite rather than JSON. */
    function looksLikeJsx(text) {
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
    function compileJsx(text) {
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
    function closeJsx(text) {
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
    function parsePartialJsx(text) {
      if (!looksLikeJsx(text)) return { ok: false, reason: 'not JSX' }
      const closed = closeJsx(text)
      const r = compileJsx(closed)
      return r.ok ? r : { ok: false, reason: r.reason }
    }

    /* ------------------------------------------------------------------ *
     *  Theme-token helpers                                                 *
     * ------------------------------------------------------------------ */

    const C = {
      text: 'var(--dsw-alias-label-primary)',
      sub: 'var(--dsw-alias-label-secondary)',
      dim: 'var(--dsw-alias-label-tertiary)',
      bg: 'var(--dsw-alias-bg-layer-1)',
      bg2: 'var(--dsw-alias-bg-layer-2)',
      line: 'var(--dsw-alias-border-l1)',
      line2: 'var(--dsw-alias-border-l2)',
      accent: 'var(--dsw-alias-link)',
      ok: 'var(--dsw-alias-state-success-primary)',
      warn: 'var(--dsw-alias-state-warn-primary)',
      err: 'var(--dsw-alias-state-error-primary)',
    }
    const FONT = 'var(--dsw-font-family)'

    /** Tone → a colour the theme defines; the plain `info` tone uses the link accent. */
    function toneColor(tone) {
      return tone === 'ok' ? C.ok : tone === 'warn' ? C.warn : tone === 'err' ? C.err : C.accent
    }

    /** A finite number, or the fallback. */
    function num(v, fallback) {
      const n = Number(v)
      return Number.isFinite(n) ? n : fallback
    }

    /* ------------------------------------------------------------------ *
     *  v0.12 — the design layer: one class-based stylesheet (hover / focus   *
     *  states need real CSS; inline style objects cannot express them).     *
     * ------------------------------------------------------------------ */

    const IUI_CSS = `
.iui-root { font-family: var(--dsw-font-family); color: var(--dsw-alias-label-primary); font-size: var(--dsh-content-font-size, 14px); line-height: 1.6; box-sizing: border-box; }
.iui-root *, .iui-root *::before, .iui-root *::after { box-sizing: border-box; }
.iui-stack { display: flex; flex-direction: column; }
.iui-row { display: flex; flex-direction: row; align-items: center; flex-wrap: wrap; }
.iui-card { border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--dsw-radius-lg); background: var(--dsw-alias-bg-layer-1); padding: 12px 14px; display: flex; flex-direction: column; gap: 8px; box-shadow: var(--dsw-elevation-panel); }
.iui-card-title { font-size: 15px; font-weight: 600; line-height: 1.35; letter-spacing: -0.01em; }
.iui-h1 { font-size: 20px; font-weight: 600; line-height: 1.3; letter-spacing: -0.01em; }
.iui-h2 { font-size: 17px; font-weight: 600; line-height: 1.35; letter-spacing: -0.01em; }
.iui-h3 { font-size: 15px; font-weight: 600; line-height: 1.4; }
.iui-text { color: var(--dsw-alias-label-primary); line-height: 1.6; }
.iui-callout { border-left: 3px solid var(--iui-tone, var(--dsw-alias-link)); background: color-mix(in srgb, var(--iui-tone, var(--dsw-alias-link)) 8%, var(--dsw-alias-bg-layer-1)); border-radius: 0 var(--dsw-radius-md) var(--dsw-radius-md) 0; padding: 8px 12px; font-size: var(--dsh-content-font-size, 14px); line-height: 1.55; color: var(--dsw-alias-label-primary); }
.iui-badge { display: inline-flex; align-items: center; font-size: 12px; font-weight: 500; line-height: 1.5; padding: 1px 8px; border-radius: 999px; color: var(--iui-tone, var(--dsw-alias-link)); background: color-mix(in srgb, var(--iui-tone, var(--dsw-alias-link)) 12%, transparent); }
.iui-stat-value { font-size: 24px; font-weight: 600; line-height: 1.25; letter-spacing: -0.01em; font-variant-numeric: tabular-nums; }
.iui-stat-label { font-size: 12px; color: var(--dsw-alias-label-secondary); line-height: 1.4; }
.iui-kv { margin: 0; display: grid; grid-template-columns: auto 1fr; column-gap: 16px; row-gap: 4px; }
.iui-kv dt { color: var(--dsw-alias-label-secondary); }
.iui-kv dd { margin: 0; }
.iui-table-wrap { overflow-x: auto; border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--dsw-radius-lg); }
.iui-table { border-collapse: collapse; font-size: 13px; width: 100%; min-width: 100%; }
.iui-table th { text-align: left; padding: 8px 12px; color: var(--dsw-alias-label-secondary); font-weight: 500; font-size: 12px; border-bottom: 1px solid var(--dsw-alias-border-l2); white-space: nowrap; }
.iui-table td { padding: 8px 12px; border-bottom: 1px solid var(--dsw-alias-border-l1); vertical-align: top; }
.iui-table tbody tr:last-child td { border-bottom: none; }
.iui-table tbody tr:hover { background: var(--dsw-alias-interactive-bg-hover); }
.iui-bar { display: flex; align-items: center; gap: 10px; font-size: 13px; }
.iui-bar-label { min-width: 5em; color: var(--dsw-alias-label-secondary); }
.iui-bar-track { flex: 1; height: 8px; border-radius: 999px; background: var(--dsw-alias-bg-layer-2); overflow: hidden; }
.iui-bar-fill { height: 100%; border-radius: 999px; background: var(--dsw-alias-link); }
.iui-num { font-variant-numeric: tabular-nums; }
.iui-stale { font-size: 12px; line-height: 1.5; color: var(--dsw-alias-state-warn-primary); margin: 2px 0 6px; }
.iui-label { color: var(--dsw-alias-label-secondary); }
.iui-field { display: flex; gap: 8px; align-items: center; font-size: 13px; }
.iui-input { font-family: var(--dsw-font-family); font-size: 13px; padding: 5px 9px; border-radius: var(--dsw-radius-md); border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); min-width: 8em; }
.iui-input:focus-visible, .iui-select:focus-visible, .iui-btn:focus-visible, .iui-tab:focus-visible, .iui-link:focus-visible, .iui-details summary:focus-visible, .iui-slider input:focus-visible, .iui-switch input:focus-visible { outline: 2px solid var(--dsw-focus-ring-color); outline-offset: 1px; }
@media (prefers-reduced-motion: reduce) { .iui-root *, .iui-root *::before, .iui-root *::after { transition: none !important; } }
.iui-table-caption { text-align: left; font-size: 12px; color: var(--dsw-alias-label-secondary); padding-bottom: 4px; caption-side: top; }
.iui-select { font-family: var(--dsw-font-family); font-size: 13px; padding: 5px 9px; border-radius: var(--dsw-radius-md); border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); }
.iui-slider { display: flex; gap: 10px; align-items: center; font-size: 13px; cursor: pointer; }
.iui-slider input[type=range] { accent-color: var(--dsw-alias-link); flex: 1; min-width: 80px; }
.iui-switch { display: inline-flex; gap: 8px; align-items: center; font-size: 13px; cursor: pointer; }
.iui-switch input { appearance: none; -webkit-appearance: none; margin: 0; width: 30px; height: 18px; border-radius: 999px; background: var(--dsw-alias-border-l2); position: relative; cursor: pointer; transition: background 120ms ease; flex: none; }
.iui-switch input::after { content: ''; position: absolute; top: 2px; left: 2px; width: 14px; height: 14px; border-radius: 50%; background: var(--dsw-alias-bg-layer-1); box-shadow: 0 1px 2px color-mix(in srgb, var(--dsw-alias-label-primary) 25%, transparent); transition: transform 120ms ease; }
.iui-switch input:checked { background: var(--dsw-alias-link); }
.iui-switch input:checked::after { transform: translateX(12px); }
.iui-tabs-list { display: flex; gap: 2px; border-bottom: 1px solid var(--dsw-alias-border-l1); margin-bottom: 8px; }
.iui-tab { padding: 5px 10px; font-size: 13px; border: none; background: transparent; cursor: pointer; color: var(--dsw-alias-label-secondary); font-weight: 400; border-bottom: 2px solid transparent; }
.iui-tab[aria-selected=true] { color: var(--dsw-alias-label-primary); font-weight: 600; border-bottom-color: var(--dsw-alias-link); }
.iui-tab:hover { color: var(--dsw-alias-label-primary); }
.iui-btn { font-family: var(--dsw-font-family); font-size: 13px; font-weight: 500; padding: 5px 12px; border-radius: var(--dsw-radius-md); cursor: pointer; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); transition: background 120ms ease; }
.iui-btn:hover { background: var(--dsw-alias-interactive-bg-hover); }
.iui-btn:active { background: var(--dsw-alias-interactive-bg-hover-solid); }
.iui-btn-status { margin-left: 6px; font-size: 12px; color: var(--dsw-alias-label-tertiary); }
.iui-code { margin: 0; padding: 10px 12px; border-radius: var(--dsw-radius-md); background: var(--dsw-alias-markdown-code-block); color: var(--dsw-alias-label-primary); font-size: 12px; line-height: 1.6; overflow-x: auto; font-family: var(--ds-font-family-code); white-space: pre; }
.iui-list { margin: 0; padding-left: 20px; line-height: 1.7; }
.iui-progress { display: flex; align-items: center; gap: 10px; font-size: 13px; }
.iui-progress-track { flex: 1; height: 8px; border-radius: 999px; background: var(--dsw-alias-bg-layer-2); overflow: hidden; }
.iui-progress-fill { height: 100%; border-radius: 999px; background: var(--dsw-alias-link); }
.iui-details { border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--dsw-radius-md); padding: 6px 10px; }
.iui-details summary { font-size: 13px; cursor: pointer; font-weight: 500; }
.iui-img { max-width: 100%; height: auto; border-radius: var(--dsw-radius-md); display: block; }
.iui-iframe { width: 100%; border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--dsw-radius-md); background: transparent; display: block; }
.iui-chart text { font-family: var(--dsw-font-family); }
.iui-unknown { display: inline-block; font-size: 12px; color: var(--dsw-alias-label-tertiary); }
.iui-sparkline { display: inline-block; vertical-align: middle; }
.iui-timeline { list-style: none; margin: 0; padding: 0; }
.iui-tl-item { position: relative; margin: 0 0 0 4px; padding: 0 0 12px 18px; border-left: 2px solid var(--dsw-alias-border-l1); }
.iui-tl-item:last-child { border-left-color: transparent; padding-bottom: 0; }
.iui-tl-dot { position: absolute; left: -5px; top: 4px; width: 8px; height: 8px; border-radius: 50%; background: var(--dsw-alias-link); }
.iui-tl-head { display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; }
.iui-tl-time { font-size: 12px; color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; }
.iui-tl-title { font-size: 13px; font-weight: 600; }
.iui-tl-text { font-size: 13px; color: var(--dsw-alias-label-secondary); line-height: 1.55; }
.iui-link { color: var(--dsw-alias-link); text-decoration: underline; text-underline-offset: 2px; }
.iui-link:hover { text-decoration-thickness: 2px; }
`

    /** One `<style>` element per block (cheap, idempotent, works in SSR too). */
    function StyleLayer() { return h('style', { 'data-intelligent-ui': 'style' }, IUI_CSS) }

    /* ------------------------------------------------------------------ *
     *  Primitives                                                          *
     * ------------------------------------------------------------------ */

    const box = { fontFamily: FONT, color: C.text, boxSizing: 'border-box' }

    /** Render a `children` array: each child through renderNode. */
    function kids(node, render) {
      const list = Array.isArray(node.children) ? node.children : []
      return list.map((c, i) => h(React.Fragment, { key: (typeof c.__key === 'string' ? c.__key : '') + '|' + i }, render(c)))
    }

    function Stack({ node, render }) {
      return h('div', { className: 'iui-stack', style: { gap: num(node.gap, 8) + 'px' } }, kids(node, render))
    }
    function Row({ node, render }) {
      return h('div', { className: 'iui-row', style: { gap: num(node.gap, 8) + 'px' } }, kids(node, render))
    }
    function Card({ node, render }) {
      return h('div', { className: 'iui-card' },
        node.title ? h('div', { className: 'iui-card-title' }, toText(node.title)) : null,
        kids(node, render))
    }
    function Heading({ node }) {
      /* v0.19 a11y — a real heading element (h2/h3/h4); the block's level 1|2|3 is
       * one step below the page's h1. */
      const lvl = node.level === 3 ? 3 : node.level === 2 ? 2 : 1
      const Tag = lvl === 3 ? 'h4' : lvl === 2 ? 'h3' : 'h2'
      return h(Tag, { className: 'iui-h' + lvl }, toText(node.text))
    }
    function Text({ node }) {
      return h('div', { className: 'iui-text' }, toText(node.text))
    }
    function Callout({ node }) {
      return h('div', { className: 'iui-callout', style: { '--iui-tone': toneColor(node.tone) } }, toText(node.text))
    }
    function Badge({ node }) {
      return h('span', { className: 'iui-badge', style: { '--iui-tone': toneColor(node.tone) } }, toText(node.text))
    }
    function Stat({ node }) {
      return h('div', null,
        h('div', { className: 'iui-stat-value' }, toText(node.value)),
        h('div', { className: 'iui-stat-label' }, toText(node.label)))
    }
    function KeyValue({ node }) {
      const items = Array.isArray(node.items) ? node.items : []
      return h('dl', { className: 'iui-kv' },
        items.map((it, i) => h(React.Fragment, { key: i },
          h('dt', null, toText(it && it.k)),
          h('dd', null, toText(it && it.v)))))
    }
    function Table({ node }) {
      const cols = Array.isArray(node.columns) ? node.columns : []
      const rows = Array.isArray(node.rows) ? node.rows : []
      return h('div', { className: 'iui-table-wrap' },
        h('table', { className: 'iui-table' },
          node.title !== undefined ? h('caption', { className: 'iui-table-caption' }, toText(node.title)) : null,
          cols.length ? h('thead', null, h('tr', null, cols.map((c, i) =>
            h('th', { key: i, scope: 'col' }, toText(c))))) : null,
          h('tbody', null, rows.map((r, i) => h('tr', { key: i },
            (Array.isArray(r) ? r : [r]).map((cell, j) =>
              h('td', { key: j }, toText(cell))))))))
    }
    function Bar({ node }) {
      const value = num(node.value, 0)
      const max = num(node.max, 0) > 0 ? num(node.max, 0) : Math.max(1, value)
      const pct = Math.max(0, Math.min(1, value / max)) * 100
      return h('div', { className: 'iui-bar', role: 'meter', 'aria-valuemin': 0, 'aria-valuemax': max,
        'aria-valuenow': value, 'aria-label': (node.label ? toText(node.label) + ': ' : '') + String(value) + ' of ' + String(max) },
        node.label ? h('span', { className: 'iui-bar-label' }, toText(node.label)) : null,
        h('div', { className: 'iui-bar-track' },
          h('div', { className: 'iui-bar-fill', style: { width: pct + '%' } })),
        h('span', { className: 'iui-num' }, toText(node.value)))
    }
    /**
     * v0.7 — state of an interactive primitive. A node with a `name` binds its
     * value into the block scope (so `{{ name }}`, `when` and `Each` can read
     * it); an unnamed node keeps the per-node cached state as before.
     */
    /* ------------------------------------------------------------------ *
     *  v0.20 — stale named values: when the model rewrites a control's    *
     *  option set (Select options, Tabs list) or a Slider's range while   *
     *  the user's value is already set and the value is no longer valid,  *
     *  keep the stored value (never silently coerce it) and flag it: the  *
     *  control renders an aria-live note asking the user to choose again  *
     *  (aria-invalid + aria-describedby). Choosing a valid value clears   *
     *  the flag.                                                          *
     * ------------------------------------------------------------------ */

    /** A Select's option list, normalised to {label, value} strings. */
    function selectOptionsOf(node) {
      const raw = Array.isArray(node.options) ? node.options : []
      return raw.map((o) => isObject(o)
        ? { label: toText(o.label !== undefined ? o.label : o.value), value: toText(o.value !== undefined ? o.value : o.label) }
        : { label: toText(o), value: toText(o) })
    }

    /** Is a stored named value no longer valid for this node's current definition? */
    function staleNamedValue(node, value) {
      if (value === undefined) return false
      if (node.type === 'Slider') {
        const min = num(node.min, 0), max = num(node.max, 100)
        return !(typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max)
      }
      if (node.type === 'Select') {
        return !selectOptionsOf(node).some((o) => o.value === String(value))
      }
      if (node.type === 'Tabs') {
        const n = Array.isArray(node.tabs) ? node.tabs.length : 0
        return !(typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < n)
      }
      return false
    }

    /** The aria-live note for a stale value. */
    function staleNamedMessage(node, value) {
      if (node.type === 'Slider') {
        const min = num(node.min, 0), max = num(node.max, 100)
        return 'Range changed — ' + String(value) + ' is outside ' + min + '–' + max + '. Please choose again.'
      }
      if (node.type === 'Select') return 'Options changed — "' + String(value) + '" is no longer available. Please choose again.'
      if (node.type === 'Tabs') return 'Tabs changed — please choose again.'
      return ''
    }

    function useNamedOrCachedState(node, fallback) {
      const block = useContext(BlockContext)
      const named = useContext(NamedContext)
      const [cached, setCached] = useCachedState(block, node, fallback)
      /* v0.16 — a name may be a template ({{ it.id }} → "row_a"); after binding it must
       * still be a safe identifier, else fall back to the per-node cached state. */
      const name = typeof node.name === 'string' ? node.name : ''
      if (name && named && IDENT_RE.test(name) && !DANGEROUS_KEYS.has(name)) {
        const v = named.get(name)
        if (v === undefined) return [fallback, (x) => named.set(name, x), false]
        return [v, (x) => named.set(name, x), staleNamedValue(node, v)]
      }
      return [cached, setCached, false]
    }

    function Slider({ node }) {
      const [value, setValue, stale] = useNamedOrCachedState(node, num(node.value, 0))
      const label = toText(node.label)
      const step = num(node.step, 1) > 0 ? num(node.step, 1) : 1
      const noteId = useId()
      return h(React.Fragment, null,
        h('label', { className: 'iui-slider' },
          label ? h('span', { className: 'iui-label' }, label) : null,
          h('input', { type: 'range', min: num(node.min, 0), max: num(node.max, 100), step, value,
            'aria-label': label || 'value', 'aria-valuetext': String(value),
            'aria-invalid': stale ? true : undefined,
            'aria-describedby': stale ? noteId : undefined,
            onChange: (e) => setValue(Number(e.target.value)) }),
          h('span', { className: 'iui-num', style: { minWidth: '2.5em' }, 'aria-hidden': true }, String(value))),
        stale ? h('div', { id: noteId, role: 'status', className: 'iui-stale' }, staleNamedMessage(node, value)) : null)
    }
    function Toggle({ node }) {
      const [on, setOn] = useNamedOrCachedState(node, Boolean(node.value))
      return h('label', { className: 'iui-switch' },
        h('input', { type: 'checkbox', role: 'switch', checked: on, 'aria-checked': on,
          'aria-label': toText(node.label) || 'toggle', onChange: (e) => setOn(e.target.checked) }),
        toText(node.label))
    }
    /** v0.9 — a text field: its value is bound to `name` like a Slider's. */
    function TextInput({ node }) {
      const [value, setValue] = useNamedOrCachedState(node, toText(node.value))
      const label = toText(node.label)
      const inputId = useId()
      return h('label', { htmlFor: inputId, className: 'iui-field' },
        label ? h('span', { className: 'iui-label' }, label) : null,
        h('input', {
          id: inputId, type: 'text', className: 'iui-input',
          value: value === undefined || value === null ? '' : String(value),
          placeholder: toText(node.placeholder), 'aria-label': label || 'text input',
          onChange: (e) => setValue(e.target.value),
        }))
    }

    /** v0.9 — a dropdown: options are strings or {label, value}; the chosen value binds to `name`. */
    function Select({ node }) {
      const options = selectOptionsOf(node)
      const fallback = node.value !== undefined ? toText(node.value) : (options[0] ? options[0].value : '')
      const [value, setValue, stale] = useNamedOrCachedState(node, fallback)
      const label = toText(node.label)
      const selectId = useId()
      const noteId = useId()
      /* v0.20 — a stale choice is kept in the scope, but the select shows a
       * placeholder instead of pretending the first option was chosen. */
      const shown = stale ? '' : (value === undefined || value === null ? '' : String(value))
      return h(React.Fragment, null,
        h('label', { htmlFor: selectId, className: 'iui-field' },
          label ? h('span', { className: 'iui-label' }, label) : null,
          h('select', {
            id: selectId, className: 'iui-select',
            value: shown,
            'aria-label': label || 'select',
            'aria-invalid': stale ? true : undefined,
            'aria-describedby': stale ? noteId : undefined,
            onChange: (e) => setValue(e.target.value),
          }, stale ? h('option', { value: '', disabled: true }, 'Please choose…') : null,
            options.map((o, i) => h('option', { key: i, value: o.value }, o.label)))),
        stale ? h('div', { id: noteId, role: 'status', className: 'iui-stale' }, staleNamedMessage(node, value)) : null)
    }

    function Tabs({ node, render }) {
      const tabs = (Array.isArray(node.tabs) ? node.tabs : []).filter(isObject)
      const [i, setI, stale] = useNamedOrCachedState(node, 0)
      const selected = Math.min(i, Math.max(0, tabs.length - 1))
      const cur = tabs[selected]
      const baseId = useId()
      const noteId = useId()
      if (tabs.length === 0) return null
      const tabId = (j) => baseId + '-tab-' + j
      const panelId = baseId + '-panel'
      return h('div', null,
        h('div', { role: 'tablist', 'aria-label': toText(node.label) || 'tabs', className: 'iui-tabs-list',
            'aria-describedby': stale ? noteId : undefined },
          tabs.map((t, j) => h('button', { key: j, id: tabId(j), type: 'button', role: 'tab', className: 'iui-tab',
            'aria-selected': j === selected, 'aria-controls': panelId, tabIndex: j === selected ? 0 : -1,
            'aria-invalid': stale ? true : undefined,
            onClick: () => setI(j),
            onKeyDown: (e) => {
              if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return
              e.preventDefault()
              const next = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : (selected + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length
              setI(next)
              const el = e.currentTarget && e.currentTarget.parentElement && e.currentTarget.parentElement.children[next]
              if (el && el.focus) el.focus()
            } }, toText(t.label)))),
        cur ? h('div', { role: 'tabpanel', id: panelId, 'aria-labelledby': tabId(selected) },
          (Array.isArray(cur.children) ? cur.children : []).map((c, k) => h(React.Fragment, { key: (typeof c.__key === 'string' ? c.__key : '') + '|' + k }, render(c)))) : null,
        stale ? h('div', { id: noteId, role: 'status', className: 'iui-stale' }, staleNamedMessage(node, i)) : null)
    }
    /**
     * v0.6 — run one validated Button action.
     * @param action {{prompt?:string, copy?:string, command?:string}} the validated action.
     * @param env {{inputActions?:object, sessionId?:string}} the standard props bound by the fence.
     * @returns {Promise<string>|string|undefined} a short success/description string, or a rejected promise.
     */
    function runButtonAction(action, env) {
      if (action === undefined || action === null) return undefined
      if (typeof action.prompt === 'string') {
        if (!env || !env.inputActions) throw new Error('the composer input is unavailable')
        env.inputActions.setDraft(action.prompt)
        env.inputActions.submit()
        return 'sent'
      }
      if (typeof action.copy === 'string') {
        if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
          return navigator.clipboard.writeText(action.copy).then(() => 'copied')
        }
        return Promise.reject(new Error('clipboard is unavailable'))
      }
      if (typeof action.command === 'string') {
        const remote = clientRuntime && clientRuntime.remote
        const run = remote && remote.commands && remote.commands.execute
        if (!run) return Promise.reject(new Error('commands are unavailable'))
        return run(env.sessionId, action.command, []).then((result) => {
          if (!result || result.ok !== true) throw new Error('command failed')
          return 'ran ' + action.command
        })
      }
      return undefined
    }

    /**
     * v0.13 — a Button's declarative write: `set: {n: "n + 1", on: true}`.
     * Each value is an expression (string) evaluated against the block scope, or a
     * JSON literal; the result is written to that named variable via named.set.
     * Every expression sees the same (pre-click) scope snapshot.
     * @returns {boolean} whether anything was applied.
     */
    function applyButtonSet(set, named) {
      if (!isObject(set) || !named || typeof named.set !== 'function') return false
      const scope = named.scope || {}
      let any = false
      for (const k of Object.keys(set)) {
        if (!IDENT_RE.test(k) || DANGEROUS_KEYS.has(k)) continue
        const spec = set[k]
        const val = typeof spec === 'string' ? evalExpr(spec, scope) : spec
        named.set(k, val)
        any = true
      }
      return any
    }

    function Button({ node }) {
      const env = useContext(ActionsContext) || {}
      const named = useContext(NamedContext)
      const [n, setN] = useState(0)
      const [status, setStatus] = useState('')
      const action = node.action
      const hasSet = isObject(node.set) && Object.keys(node.set).length > 0
      const onClick = () => {
        if (hasSet) applyButtonSet(node.set, named)
        if (action === undefined) { if (!hasSet) setN(n + 1); return }
        if (status === 'working') return
        setStatus('working')
        try {
          const r = runButtonAction(action, env)
          if (r && typeof r.then === 'function') {
            r.then((msg) => setStatus(String(msg || 'done')), (err) => setStatus('error: ' + (err && err.message ? err.message : err)))
          } else setStatus(String(r || 'done'))
        } catch (err) { setStatus('error: ' + (err && err.message ? err.message : err)) }
      }
      const text = toText(node.label) || 'Button'
      return h('button', { type: 'button', onClick, className: 'iui-btn',
        'data-action': action ? Object.keys(action)[0] : undefined,
        'data-set': hasSet ? '1' : undefined },
      text, action === undefined && !hasSet ? (n > 0 ? ' ×' + n : '') : null,
      status && status !== 'working' ? h('span', { role: 'status', className: 'iui-btn-status' }, status) : null)
    }

    /* ------------------------------------------------------------------ *
     *  Interaction state that survives a remount (v0.2).                   *
     * ------------------------------------------------------------------ */

    /**
     * Module-level cache of primitive interaction state, keyed by
     * `blockIdOf(code) + '|' + nodeHash` (v0.5: the block id is stable while
     * the block streams). A React state initializer reads it; an onChange
     * writes it back. LIMIT keeps the cache from growing forever.
     */
    const STATE_CACHE_LIMIT = 200
    const stateCache = new Map()
    function cacheGet(key) { return stateCache.has(key) ? stateCache.get(key) : undefined }
    function cacheSet(key, value) {
      if (stateCache.has(key)) stateCache.delete(key)
      stateCache.set(key, value)
      while (stateCache.size > STATE_CACHE_LIMIT) stateCache.delete(stateCache.keys().next().value)
      return value
    }

    /** FNV-1a 32-bit string hash → base36. */
    function hashText(s) {
      let h = 0x811c9dc5
      for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0 }
      return h.toString(36)
    }

    /** A stable per-fence prefix for the state cache (same block → same prefix). */
    function blockHash(code) { return hashText(String(code)) }

    /**
     * v0.5 — a block id that is stable while the block streams (the tail
     * grows every chunk): hash of the leading characters. Use this as the
     * state key's block part so a slider dragged mid-stream keeps its value
     * through every later chunk and the final render.
     */
    function blockIdOf(code) { return hashText(String(code).slice(0, 120)) }

    /* ------------------------------------------------------------------ *
     *  v0.4 — persistence: localStorage, keyed per session + block key     *
     * ------------------------------------------------------------------ */

    const LS_PREFIX = 'dsh-intelligent-ui:v1:'
    const LS_MAX_KEYS = 200

    /** Read the whole persisted object for one session (or an empty object). */
    function readSessionState(sessionId) {
      try {
        const raw = localStorage.getItem(LS_PREFIX + sessionId)
        if (!raw) return {}
        const v = JSON.parse(raw)
        return v && typeof v === 'object' && !Array.isArray(v) ? v : {}
      } catch (e) { return {} }
    }

    /** Read one persisted value for this session+key; undefined when absent. */
    function readPersisted(sessionId, key) {
      const v = readSessionState(sessionId)[key]
      return v === undefined ? undefined : v
    }

    /** Persist one value; the session object is capped at LS_MAX_KEYS (oldest keys drop). */
    function writePersisted(sessionId, key, value) {
      try {
        const all = readSessionState(sessionId)
        all[key] = value
        const keys = Object.keys(all)
        while (keys.length > LS_MAX_KEYS) delete all[keys.shift()]
        localStorage.setItem(LS_PREFIX + sessionId, JSON.stringify(all))
        return true
      } catch (e) { return false }
    }

    /**
     * v0.7 — the state key source of a node: the binding pass stores the
     * original (pre-interpolation) JSON in `__key`, so a bound node hashes to
     * exactly the same key an unbound one did before this version.
     */
    function nodeKey(node) { return typeof node.__key === 'string' ? node.__key : JSON.stringify(node) }

    /** Read/write one primitive's state in the in-memory cache by a stable node hash. */
    function useCachedState(block, node, initial) {
      const sessionId = useContext(SessionContext)
      const key = block + '|' + hashText(nodeKey(node))
      const [value, setValue] = useState(() => {
        const c = cacheGet(key)
        if (c !== undefined) return c
        const p = readPersisted(sessionId, key)
        return p === undefined ? initial : p
      })
      return [value, (v) => { cacheSet(key, v); writePersisted(sessionId, key, v); setValue(v) }]
    }

    /* ------------------------------------------------------------------ *
     *  A tiny "block" context so components know their state-cache root.  *
     * ------------------------------------------------------------------ */

    const BlockContext = React.createContext('')
    const SessionContext = React.createContext('')
    /** v0.6 — standard props a Button action needs: { inputActions, sessionId }. */
    const ActionsContext = React.createContext(null)
    /** v0.6 — set in apply(ctx): the Client context for ctx.remote.commands (Host round-trip). */
    let clientRuntime = null

    /* ------------------------------------------------------------------ *
     *  v0.2 primitives                                                    *
     * ------------------------------------------------------------------ */

    function List({ node }) {
      const items = Array.isArray(node.items) ? node.items : []
      const Tag = node.ordered ? 'ol' : 'ul'
      return h(Tag, { className: 'iui-list' },
        items.map((it, i) => {
          const text = isObject(it) ? toText(it.text) : toText(it)
          const tone = isObject(it) && it.tone ? toneColor(it.tone) : undefined
          return h('li', { key: i, style: tone ? { color: tone } : undefined }, text)
        }))
    }
    function Code({ node }) {
      return h('pre', { className: 'iui-code' }, h('code', null, toText(node.text)))
    }
    function Progress({ node }) {
      const value = num(node.value, 0)
      const max = num(node.max, 100) > 0 ? num(node.max, 100) : 100
      const pct = Math.max(0, Math.min(1, value / max)) * 100
      const label = toText(node.label)
      return h('div', { className: 'iui-progress' },
        label ? h('span', { className: 'iui-label', style: { minWidth: '5em' } }, label) : null,
        h('div', { role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': max, 'aria-valuenow': value,
          'aria-label': label || 'progress', className: 'iui-progress-track' },
          h('div', { className: 'iui-progress-fill', style: { width: pct + '%' } })),
        h('span', { className: 'iui-num' }, String(value) + '/' + String(max)))
    }
    function Accordion({ node, render }) {
      const items = (Array.isArray(node.items) ? node.items : []).filter(isObject)
      return h('div', { className: 'iui-stack', style: { gap: '4px' } },
        items.map((it, i) => h('details', { key: i, className: 'iui-details' },
          h('summary', null, toText(it.title)),
          (Array.isArray(it.children) ? it.children : []).map((c, k) => h(React.Fragment, { key: (typeof c.__key === 'string' ? c.__key : '') + '|' + k }, render(c))))))
    }
    function Image({ node }) {
      return h('img', { src: node.src, alt: toText(node.alt), loading: 'lazy', className: 'iui-img',
        width: num(node.width, undefined) })
    }

    /* ------------------------------------------------------------------ *
     *  v0.8 — Chart: a small SVG bar / line chart from values              *
     * ------------------------------------------------------------------ */

    /**
     * Chart {kind?: 'bar'|'line', values: number[], labels?: string[], max?: number,
     *        height?: number (120-320), unit?: string}
     * A dependency-free SVG chart: bars (default) or a line through the values.
     */
    function Chart({ node }) {
      const kind = node.kind === 'line' ? 'line' : 'bar'
      const values = Array.isArray(node.values) ? node.values.map((v) => num(v, 0)) : []
      const labels = Array.isArray(node.labels) ? node.labels : []
      const H = Math.min(320, Math.max(120, num(node.height, 160)))
      const W = 400
      const padL = 30, padR = 8, padT = 10
      const padB = labels.length ? 20 : 8
      const plotW = W - padL - padR
      const plotH = H - padT - padB
      const top = num(node.max, 0) > 0 ? num(node.max, 0) : Math.max(1, ...values.map((v) => Math.abs(v)))
      const unit = toText(node.unit)
      const slots = values.length || 1
      const slot = plotW / slots
      const xOf = (i) => padL + slot * i + slot / 2
      const yOf = (v) => padT + plotH * (1 - Math.max(0, Math.min(1, v / top)))
      const children = []
      // gridlines at 0 / 50 / 100 % + the top tick on the left
      for (const [k, gy] of [['g0', padT + plotH], ['g5', padT + plotH / 2], ['g1', padT]]) {
        children.push(h('line', { key: k, x1: padL, y1: gy, x2: W - padR, y2: gy, stroke: k === 'g0' ? C.line2 : C.line, strokeWidth: 1, strokeDasharray: k === 'g0' ? undefined : '3 3' }))
      }
      children.push(h('text', { key: 'max', x: 2, y: padT + 9, fontSize: 10, fill: C.dim }, String(top) + (unit ? ' ' + unit : '')))
      if (kind === 'bar') {
        const bw = Math.max(2, slot * 0.6)
        values.forEach((v, i) => {
          const y = yOf(v)
          children.push(h('rect', { key: 'b' + i, x: xOf(i) - bw / 2, y, width: bw, height: Math.max(0, padT + plotH - y), rx: 2, fill: C.accent },
            h('title', null, (labels[i] !== undefined ? toText(labels[i]) + ': ' : '') + String(v) + (unit ? ' ' + unit : ''))))
        })
      } else if (values.length) {
        const pts = values.map((v, i) => xOf(i).toFixed(1) + ',' + yOf(v).toFixed(1)).join(' ')
        const area = pts + ' ' + xOf(values.length - 1).toFixed(1) + ',' + (padT + plotH) + ' ' + xOf(0).toFixed(1) + ',' + (padT + plotH)
        children.push(h('polygon', { key: 'area', points: area, fill: C.accent, fillOpacity: 0.1 }))
        children.push(h('polyline', { key: 'line', points: pts, fill: 'none', stroke: C.accent, strokeWidth: 2, strokeLinejoin: 'round', strokeLinecap: 'round' }))
        values.forEach((v, i) => children.push(h('circle', { key: 'c' + i, cx: xOf(i), cy: yOf(v), r: 3.5, fill: C.bg, stroke: C.accent, strokeWidth: 2 },
          h('title', null, (labels[i] !== undefined ? toText(labels[i]) + ': ' : '') + String(v) + (unit ? ' ' + unit : '')))))
      }
      labels.forEach((lb, i) => {
        if (i >= slots) return
        children.push(h('text', { key: 'l' + i, x: xOf(i), y: H - 2, fontSize: 10, fill: C.dim, textAnchor: 'middle' }, toText(lb)))
      })
      return h('div', null,
        h('svg', { className: 'iui-chart', viewBox: '0 0 ' + W + ' ' + H, width: '100%', height: H, role: 'img',
          'aria-label': (node.label ? toText(node.label) + ': ' : '') + 'chart of ' + values.length + ' values',
          style: { display: 'block', maxWidth: '100%' } }, children))
    }

    /* ------------------------------------------------------------------ *
     *  v0.18 — Sparkline / Timeline / Link                                 *
     * ------------------------------------------------------------------ */

    /**
     * Sparkline {values: number[], height?, label?} — a tiny inline trend line
     * with no axes: a stroke, a soft area and a dot on the last point.
     */
    function Sparkline({ node }) {
      const values = Array.isArray(node.values) ? node.values.map((v) => num(v, 0)) : []
      const H = Math.min(120, Math.max(24, num(node.height, 40)))
      const W = 120
      const pad = 3
      const top = Math.max(1, ...values.map((v) => Math.abs(v)))
      const n = values.length
      const x = (i) => n <= 1 ? W / 2 : pad + (W - pad * 2) * (i / (n - 1))
      const y = (v) => pad + (H - pad * 2) * (1 - Math.max(0, Math.min(1, v / top)))
      const pts = values.map((v, i) => x(i).toFixed(1) + ',' + y(v).toFixed(1)).join(' ')
      return h('svg', { className: 'iui-chart iui-sparkline', viewBox: '0 0 ' + W + ' ' + H, width: W, height: H,
        role: 'img', 'aria-label': (node.label ? toText(node.label) + ': ' : '') + 'sparkline of ' + n + ' values' },
      n ? h('polygon', { points: pts + ' ' + x(n - 1).toFixed(1) + ',' + (H - pad) + ' ' + x(0).toFixed(1) + ',' + (H - pad), fill: C.accent, fillOpacity: 0.12 }) : null,
      n ? h('polyline', { points: pts, fill: 'none', stroke: C.accent, strokeWidth: 1.5, strokeLinejoin: 'round', strokeLinecap: 'round' }) : null,
      n ? h('circle', { cx: x(n - 1), cy: y(values[n - 1]), r: 2.5, fill: C.accent }) : null)
    }

    /**
     * Timeline {items: [{time?, title?, text?}]} — a vertical list with a dot and a
     * line per entry.
     */
    function Timeline({ node }) {
      const items = (Array.isArray(node.items) ? node.items : []).filter(isObject)
      return h('ol', { className: 'iui-timeline' },
        items.map((it, i) => h('li', { key: i, className: 'iui-tl-item' },
          h('span', { className: 'iui-tl-dot', 'aria-hidden': true }),
          h('div', { className: 'iui-tl-head' },
            it.time !== undefined ? h('span', { className: 'iui-tl-time' }, toText(it.time)) : null,
            it.title !== undefined ? h('span', { className: 'iui-tl-title' }, toText(it.title)) : null),
          it.text !== undefined ? h('div', { className: 'iui-tl-text' }, toText(it.text)) : null)))
    }

    /** Link {href, text?, external?} — an http(s):// or mailto: link. */
    function Link({ node }) {
      const href = toText(node.href)
      return h('a', {
        className: 'iui-link', href,
        target: node.external === false ? undefined : '_blank',
        rel: node.external === false ? undefined : 'noopener noreferrer',
      }, toText(node.text) || href)
    }

    /* ------------------------------------------------------------------ *
     *  v0.3 — Js node: model-authored JS in a sandboxed iframe            *
     * ------------------------------------------------------------------ */

    const MAX_JS_BYTES = 64 * 1024
    const MAX_STATE_BYTES = 16 * 1024
    const JS_HEIGHT = { min: 60, max: 600, default: 140 }

    /** Escape text so it can sit inside a <script> block without closing it. */
    function escapeScript(code) {
      return String(code).replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--')
    }

    /**
     * Build the srcdoc HTML for a Js node (identical logic to src/sandbox.js).
     * v0.13 — `vars` is the host named-scope snapshot: inside the iframe the code
     * can read it (`ui.vars` / `ui.getVar(name)`), write it (`ui.setVar(name, value)`,
     * posted back to the host → the block's named scope → other primitives), and
     * subscribe to changes (`ui.onVars(cb)` via a host `{__intelligent_ui_host:true,
     * type:'vars'}` message).
     */
    function buildSandboxDocument(code, initialState, themeCss, vars) {
      const stateJson = JSON.stringify(initialState === undefined ? null : initialState)
      const safeState = stateJson.replace(/</g, '\\u003c')
      const varsJson = JSON.stringify(vars && typeof vars === 'object' ? vars : {})
      const safeVars = varsJson.replace(/</g, '\\u003c')
      return [
        '<!doctype html><html><head><meta charset="utf-8">',
        '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; img-src data:">',
        '<meta name="viewport" content="width=device-width,initial-scale=1">',
        '<style>', themeCss || '',
        'html,body{margin:0;padding:0;background:transparent}',
        'body{font-family:var(--dsw-font-family, system-ui, -apple-system, "Segoe UI", sans-serif);font-size:13px;line-height:1.6;color:var(--dsw-alias-label-primary, #111);}',
        '#app{padding:2px 0}', '*{box-sizing:border-box}', '</style></head><body><div id="app"></div>',
        '<script>', '(function(){',
        'var state = ', safeState, ';',
        'var vars = ', safeVars, ';',
        'var root = document.getElementById("app");',
        'function post(m){ try { parent.postMessage(Object.assign({__intelligent_ui: true}, m), "*") } catch (e) {} }',
        'var varListeners = [];',
        'var ui = {', '  root: root,', '  state: state,', '  vars: vars,',
        '  getVar: function(name){ return vars[name] },',
        '  setVar: function(name, value){ post({ type: "setVar", name: name, value: value }) },',
        '  onVars: function(cb){ if (typeof cb === "function") varListeners.push(cb); },',
        '  save: function(value){ post({ type: "save", value: value }) },',
        '  setHeight: function(px){ post({ type: "setHeight", px: px }) },', '};',
        'window.addEventListener("message", function(ev){ var d = ev.data; if (!d || d.__intelligent_ui_host !== true || d.type !== "vars") return; vars = d.vars || {}; ui.vars = vars; for (var i = 0; i < varListeners.length; i++) { try { varListeners[i](vars) } catch (e) {} } });',
        'window.ui = ui;', 'try {', '  (function(ui){', escapeScript(code), '\n})(ui);',
        '  post({ type: "ready" });', '} catch (err) {',
        '  post({ type: "error", message: String(err && err.message || err) });', '}',
        '})();', '</script></body></html>',
      ].join('')
    }

    /** Validate a state value from the iframe: JSON, serialized size ≤ MAX_STATE_BYTES. */
    function validateSavedState(value) {
      let text
      try { text = JSON.stringify(value) } catch (e) { return { ok: false, reason: 'state is not JSON-serializable' } }
      if (text === undefined) return { ok: false, reason: 'state is not JSON' }
      if (text.length > MAX_STATE_BYTES) return { ok: false, reason: 'state is too large (over ' + MAX_STATE_BYTES + ' bytes)' }
      return { ok: true, value: JSON.parse(text) }
    }

    /** Snapshot the host's theme custom properties so the iframe's CSS variables resolve. */
    function themeTokenSnapshot() {
      const names = ['--dsw-font-family', '--ds-font-family-code', '--dsw-alias-label-primary', '--dsw-alias-label-secondary',
        '--dsw-alias-label-tertiary', '--dsw-alias-bg-layer-1', '--dsw-alias-bg-layer-2', '--dsw-alias-border-l1',
        '--dsw-alias-border-l2', '--dsw-alias-link', '--dsw-alias-state-success-primary', '--dsw-alias-state-warn-primary',
        '--dsw-alias-state-error-primary', '--dsw-radius-sm', '--dsw-radius-md', '--dsw-radius-lg']
      try {
        const cs = getComputedStyle(document.body)
        return ':root{' + names.map(n => n + ':' + cs.getPropertyValue(n).trim()).join(';') + '}'
      } catch (e) { return '' }
    }

    /** The sandboxed JS widget: iframe sandbox="allow-scripts", CSP default-src 'none'. */
    function Js({ node }) {
      const block = useContext(BlockContext)
      const iframeRef = useRef(null)
      const code = toText(node.code)
      const stateKey = block + '|' + hashText(nodeKey(node))
      const [height, setHeight] = useState(Math.min(JS_HEIGHT.max, Math.max(JS_HEIGHT.min, num(node.height, JS_HEIGHT.default))))
      const [error, setError] = useState('')
      const sessionId = useContext(SessionContext)
      const initial = cacheGet(stateKey) !== undefined ? cacheGet(stateKey) : readPersisted(sessionId, stateKey)
      /* v0.13 — the Js bridge: the block's named scope is visible inside the iframe
       * (ui.vars / ui.getVar / ui.setVar / ui.onVars). The initial snapshot is read at
       * srcdoc build time via a ref so named changes NEVER rebuild the iframe. */
      const named = useContext(NamedContext)
      const namedVars = named && named.values ? named.values : {}
      const varsRef = useRef(namedVars)
      varsRef.current = namedVars
      const srcdoc = useMemo(() => buildSandboxDocument(code, initial, themeTokenSnapshot(), varsRef.current), [code, stateKey])
      const postVars = () => {
        const frame = iframeRef.current
        if (!frame || !frame.contentWindow) return
        try { frame.contentWindow.postMessage({ __intelligent_ui_host: true, type: 'vars', vars: namedVars || {} }, '*') } catch (e) { /* ignore */ }
      }
      useEffect(() => {
        const onMessage = (ev) => {
          const frame = iframeRef.current
          if (!frame || ev.source !== frame.contentWindow) return
          const data = ev.data
          if (!data || data.__intelligent_ui !== true) return
          if (data.type === 'save') {
            const v = validateSavedState(data.value)
            if (v.ok) { cacheSet(stateKey, v.value); writePersisted(sessionId, stateKey, v.value) }
          } else if (data.type === 'setHeight') {
            const px = num(data.px, 0)
            if (px > 0) setHeight(Math.min(JS_HEIGHT.max, Math.max(JS_HEIGHT.min, px)))
          } else if (data.type === 'error') {
            setError(toText(data.message).slice(0, 200))
          } else if (data.type === 'setVar') {
            /* v0.13 — ui.setVar(name, value) → the block's named scope (other primitives read it) */
            if (!named || typeof named.set !== 'function') return
            const name = data.name
            if (typeof name !== 'string' || !IDENT_RE.test(name) || DANGEROUS_KEYS.has(name)) return
            const v = validateSavedState(data.value)
            if (v.ok) named.set(name, v.value)
          }
        }
        window.addEventListener('message', onMessage)
        return () => window.removeEventListener('message', onMessage)
      }, [stateKey, named])
      /* push the named scope into the iframe whenever it changes (and after a reload) */
      useEffect(() => { postVars() }, [namedVars])
      return h('div', null,
        h('iframe', {
          ref: iframeRef, title: 'intelligent-ui interactive script', srcDoc: srcdoc,
          sandbox: 'allow-scripts', className: 'iui-iframe',
          style: { height: height + 'px' }, onLoad: postVars,
        }),
        error ? h('div', { role: 'status', style: { fontSize: '12px', color: C.dim, marginTop: '4px' } }, 'intelligent-ui: script error — ' + error) : null)
    }

    /* ------------------------------------------------------------------ *
     *  v0.12 — Html: the inline-HTML escape hatch (sandboxed iframe)       *
     * ------------------------------------------------------------------ */

    const HTML_HEIGHT = { min: 60, max: 600, default: 160 }

    /**
     * Shared base styles for a model-written HTML block: it should feel like
     * part of the answer — DSH's font and text colours (from the theme token
     * snapshot) plus light defaults for common tags.
     */
    const HTML_BASE_CSS = [
      'html,body{margin:0;padding:0;background:transparent}',
      'body{font-family:var(--dsw-font-family, system-ui, -apple-system, "Segoe UI", sans-serif);font-size:var(--dsh-content-font-size, 14px);line-height:1.6;color:var(--dsw-alias-label-primary, #111)}',
      '*{box-sizing:border-box}',
      'h1{font-size:20px;font-weight:600;line-height:1.3;margin:0 0 8px}',
      'h2{font-size:17px;font-weight:600;line-height:1.35;margin:0 0 6px}',
      'h3{font-size:15px;font-weight:600;margin:0 0 4px}',
      'p{margin:0 0 8px}',
      'a{color:var(--dsw-alias-link)}',
      'code,pre{font-family:var(--ds-font-family-code, ui-monospace, monospace);font-size:12px}',
      'pre{padding:10px 12px;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-2);overflow-x:auto}',
      'button{font:inherit;padding:5px 12px;border-radius:var(--dsw-radius-md);border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);cursor:pointer}',
      'button:hover{background:var(--dsw-alias-interactive-bg-hover)}',
      'input,select{font:inherit;padding:5px 9px;border-radius:var(--dsw-radius-md);border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary)}',
      'table{border-collapse:collapse;font-size:13px}',
      'th,td{padding:6px 10px;border-bottom:1px solid var(--dsw-alias-border-l1);text-align:left}',
      ':focus-visible{outline:2px solid var(--dsw-focus-ring-color);outline-offset:1px}',
    ].join('')

    /** Build the srcdoc for an Html node: theme tokens + the shared base styles + the model's HTML. */
    function buildHtmlDocument(html, themeCss) {
      return [
        '<!doctype html><html><head><meta charset="utf-8">',
        '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; img-src data: http: https:">',
        '<meta name="viewport" content="width=device-width,initial-scale=1">',
        '<style>', themeCss || '', '</style>',
        '<style>', HTML_BASE_CSS, '</style>',
        '</head><body>', String(html), '</body></html>',
      ].join('')
    }

    /**
     * Html {html: string, height?: number} — the HTML escape hatch.
     * The HTML runs in the same kind of sandbox as Js (`iframe sandbox=allow-scripts`,
     * CSP `default-src 'none'`); the theme token snapshot + a small base stylesheet
     * are injected so it reads like part of the answer.
     */
    function Html({ node }) {
      const html = toText(node.html)
      const height = Math.min(HTML_HEIGHT.max, Math.max(HTML_HEIGHT.min, num(node.height, HTML_HEIGHT.default)))
      const srcdoc = useMemo(() => buildHtmlDocument(html, themeTokenSnapshot()), [html, height])
      return h('iframe', {
        title: 'intelligent-ui html', srcDoc: srcdoc, sandbox: 'allow-scripts', className: 'iui-iframe',
        style: { height: height + 'px' },
      })
    }

    /** v0.7 — `Each` is expanded by bindNode before rendering; this is the never-hit fallback. */
    function Each() { return null }

    const TYPES = { Stack, Row, Card, Heading, Text, Callout, Badge, Stat, KeyValue, Table, Bar, Slider, Toggle, Tabs, Button,
      List, Code, Progress, Accordion, Image, Js, Each, Chart, TextInput, Select, Html,
      Sparkline, Timeline, Link }

    /* ------------------------------------------------------------------ *
     *  v0.7 — the binding pass: `when`, `Each`, `{{ expr }}`               *
     * ------------------------------------------------------------------ */

    /** Merge every `vars` object standing in the tree (parents first, deeper wins). */
    function collectStaticVars(tree) {
      const out = {}
      const walk = (n) => {
        if (!isObject(n)) return
        if (isObject(n.vars)) for (const k of Object.keys(n.vars)) if (!DANGEROUS_KEYS.has(k)) out[k] = n.vars[k]
        if (Array.isArray(n.children)) n.children.forEach(walk)
        if (Array.isArray(n.tabs)) n.tabs.forEach((t) => walk(t && { children: t.children }))
        if (Array.isArray(n.items)) n.items.forEach((it) => { if (isObject(it) && Array.isArray(it.children)) walk({ children: it.children }) })
      }
      walk(tree)
      return out
    }

    /** Interpolate every string inside a plain value (arrays / objects). */
    function bindDeep(v, scope) {
      if (typeof v === 'string') return interpolate(v, scope)
      if (Array.isArray(v)) return v.map((x) => bindDeep(x, scope))
      if (isObject(v)) { const o = {}; for (const k of Object.keys(v)) if (!DANGEROUS_KEYS.has(k)) o[k] = bindDeep(v[k], scope); return o }
      return v
    }

    /** Bind one field of a node: skip the structural/expression keys, and Js code. */
    function bindField(k, v, ownerType, scope) {
      if (k === 'type' || k === 'when' || k === 'of' || k === 'as' || k === 'index' || k === 'vars') return v
      if (ownerType === 'Js' && k === 'code') return v
      return bindDeep(v, scope)
    }

    /** Bind a list of sibling nodes; an `Each` node expands to zero or more. */
    function bindNodes(list, scope, keySuffix) {
      if (!Array.isArray(list)) return list
      const out = []
      for (const n of list) for (const b of bindNode(n, scope, keySuffix)) out.push(b)
      return out
    }

    /**
     * Bind one node: apply `when`, expand `Each`, interpolate its strings.
     * `keySuffix` (v0.16) is the Each-iteration path ("#0", "#0#2", …) appended to
     * the state key — without it every iteration of an `Each` template shares
     * one state cell (a Slider inside Each would move all its copies together).
     * @returns {object[]} zero (when false), one, or many (Each) nodes.
     */
    function bindNode(node, scope, keySuffix) {
      const suffix = keySuffix || ''
      if (!isObject(node)) return [node]
      if (node.when !== undefined && !exprTruthy(evalExpr(String(node.when), scope))) return []
      if (node.type === 'Each') {
        const list = evalExpr(String(node.of), scope)
        if (!Array.isArray(list)) return []
        const asName = (typeof node.as === 'string' && node.as) ? node.as : 'item'
        const idxName = (typeof node.index === 'string' && node.index) ? node.index : 'index'
        const out = []
        list.forEach((item, i) => {
          const inner = Object.assign({}, scope)
          if (!DANGEROUS_KEYS.has(asName)) inner[asName] = item
          if (!DANGEROUS_KEYS.has(idxName)) inner[idxName] = i
          for (const c of (Array.isArray(node.children) ? node.children : [])) for (const b of bindNode(c, inner, suffix + '#' + i)) out.push(b)
        })
        return out
      }
      const out = {}
      for (const k of Object.keys(node)) {
        if (k === 'children' && Array.isArray(node.children)) { out.children = bindNodes(node.children, scope, suffix); continue }
        if (k === 'tabs' && Array.isArray(node.tabs)) {
          out.tabs = node.tabs.map((t) => isObject(t)
            ? Object.assign({}, t, { label: bindDeep(t.label, scope), children: bindNodes(t.children || [], scope, suffix) })
            : t)
          continue
        }
        if (k === 'items' && node.type === 'Accordion' && Array.isArray(node.items)) {
          out.items = node.items.map((it) => isObject(it)
            ? Object.assign({}, it, { title: bindDeep(it.title, scope), children: bindNodes(it.children || [], scope, suffix) })
            : it)
          continue
        }
        out[k] = bindField(k, node[k], node.type, scope)
      }
      out.__key = JSON.stringify(node) + suffix
      return [out]
    }

    /** The named-state context: v0.7 named Slider/Toggle/Tabs bind their value into the scope. */
    const NamedContext = React.createContext(null)

    /** Read the named values of one block (persisted alongside the rest of block state). */
    function readNamed(sessionId, block) {
      const v = readPersisted(sessionId, block + '|$named')
      return isObject(v) ? v : {}
    }

    /** Render one node (an unknown type shows a small muted placeholder, never a crash). */
    function renderNode(node) {
      const Cmp = TYPES[node.type]
      if (!Cmp) {
        return h('span', { 'data-intelligent-ui': 'unknown', style: { display: 'inline-block', fontSize: '12px', color: C.dim } },
          'Unknown component: ' + node.type)
      }
      return h(Cmp, { node, render: renderNode })
    }

    /** Catches a render-time error from a malformed tree and falls back to the code block. */
    class FenceErrorBoundary extends React.Component {
      constructor(props) { super(props); this.state = { failed: false } }
      static getDerivedStateFromError() { return { failed: true } }
      render() { return this.state.failed ? this.props.fallback : this.props.children }
    }

    /** Read a `title="…"` (or bare `title=…`) attribute from the fence info string. */
    function metaTitle(meta) {
      if (typeof meta !== 'string' || meta.trim() === '') return ''
      const m = meta.match(/(?:^|\s)title\s*=\s*(?:"([^"]*)"|'([^']*)'|(\S+))/)
      if (!m) return ''
      return (m[1] ?? m[2] ?? m[3] ?? '').trim().slice(0, 120)
    }

    /** v0.11 — the Host compile projection key (sessionProjections unit in index.js). */
    const HOST_PROJECTION_KEY = 'intelligentUi'

    /* ------------------------------------------------------------------ *
     *  v0.8 — early image prefetch while the block is still streaming     *
     * ------------------------------------------------------------------ */

    /** URLs already handed to the browser's image cache (module-level, bounded). */
    const prefetchedImages = new Set()
    const PREFETCH_LIMIT = 200

    /**
     * Warm the browser cache for every `Image` node's http(s) src in a tree —
     * including a partial tree parsed from a still-streaming block. Called from
     * a useEffect so the model's image starts loading before the block settles.
     * @returns {number} how many new URLs were started.
     */
    function prefetchImages(tree) {
      // NB: the local `Image` component shadows the DOM constructor — read globalThis.Image.
      const ImageCtor = (typeof globalThis !== 'undefined') ? globalThis.Image : undefined
      if (typeof ImageCtor !== 'function') return 0
      let started = 0
      const one = (src) => {
        if (typeof src !== 'string' || !/^https?:\/\//i.test(src)) return
        if (prefetchedImages.has(src)) return
        if (prefetchedImages.size >= PREFETCH_LIMIT) return
        prefetchedImages.add(src)
        try { const img = new ImageCtor(); img.src = src; started++ } catch (e) { /* ignore */ }
      }
      const walk = (node) => {
        if (!isObject(node)) return
        if (node.type === 'Image') one(node.src)
        if (Array.isArray(node.children)) node.children.forEach(walk)
        if (Array.isArray(node.tabs)) node.tabs.forEach((t) => { if (isObject(t)) walk(t) })
        if (Array.isArray(node.items)) node.items.forEach((it) => { if (isObject(it) && Array.isArray(it.children)) walk(it) })
      }
      walk(tree)
      return started
    }

    /** The fence layer component: parse, then render; fall back to the plain code block. */
    function IntelligentUiFence(props) {
      const { code, streaming, meta, children } = props
      const parsed = useMemo(() => (streaming ? parsePartialTree(code) : parseTree(code)), [code, streaming])
      const block = useMemo(() => blockIdOf(code), [code])
      const title = metaTitle(meta)
      const sessionId = typeof props.sessionId === 'string' ? props.sessionId : ''
      /* v0.8: every hook is called unconditionally, before any early return — the
       * old `if (!parsed.ok) return` between hooks broke React's hook-order rule
       * when a streaming block went from "not parsable" to "parsable". */
      const actionsEnv = useMemo(() => ({ inputActions: props.inputActions, sessionId }), [props.inputActions, sessionId])
      /* v0.7 — named state + the expression scope, then one binding pass over the tree. */
      const [named, setNamed] = useState(() => readNamed(sessionId, block))
      const staticVars = useMemo(() => (parsed.ok ? collectStaticVars(parsed.tree) : {}), [parsed])
      const scope = useMemo(() => Object.assign({}, staticVars, named), [staticVars, named])
      const bound = useMemo(() => (parsed.ok ? bindNodes([parsed.tree], scope) : []), [parsed, scope])
      const namedEnv = useMemo(() => ({
        get: (name) => named[name],
        set: (name, value) => setNamed((prev) => {
          const next = Object.assign({}, prev, { [name]: value })
          writePersisted(sessionId, block + '|$named', next)
          return next
        }),
        /* v0.13 — the whole named scope (for the Js bridge `ui.vars`) and the
         * evaluated scope (for a Button's `set` expressions). */
        values: named,
        scope,
      }), [named, sessionId, block, scope])
      /* v0.8 — prefetch Image srcs from the (possibly partial) tree. */
      useEffect(() => { if (parsed.ok) prefetchImages(parsed.tree) }, [parsed])
      /* v0.11 — read the Host compile projection: useProjection is a slot standard
       * prop; `blocks[blockId]` is this block's compiled record
       * `{ok, nodes?, types?, problems?}` (from the last settled assistant/message). */
      let hostCompile
      try { hostCompile = typeof props.useProjection === 'function' ? props.useProjection(HOST_PROJECTION_KEY) : undefined } catch (e) { hostCompile = undefined }
      const hostBlock = hostCompile && hostCompile.blocks ? hostCompile.blocks[block] : undefined

      if (streaming && !parsed.ok) return children
      if (!parsed.ok) {
        /* the Host's problem list is the fuller verdict (up to 8 entries) — use it when there. */
        const why = hostBlock && Array.isArray(hostBlock.problems) && hostBlock.problems.length
          ? hostBlock.problems.slice(0, 3).join('; ')
          : parsed.reason
        return h(React.Fragment, null, children,
          h('div', { role: 'status', style: { fontSize: '12px', color: C.dim, marginTop: '4px' } },
            'intelligent-ui: could not render this block — ' + why))
      }
      return h(FenceErrorBoundary, { fallback: children },
        h(SessionContext.Provider, { value: sessionId },
          h(ActionsContext.Provider, { value: actionsEnv },
            h(NamedContext.Provider, { value: namedEnv },
              h(BlockContext.Provider, { value: block },
                h('div', { className: 'iui-root', role: 'group', 'aria-label': title || 'intelligent-ui', style: { padding: '4px 0' }, 'data-host-compiled': hostBlock && hostBlock.ok ? '1' : undefined },
                  h(StyleLayer),
                  title ? h('div', { style: { fontSize: '12px', color: C.dim, marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '6px' } },
                    h('span', { style: { fontSize: '10px', letterSpacing: '.04em', textTransform: 'uppercase', border: '1px solid ' + C.line, borderRadius: '4px', padding: '0 4px', color: C.dim } }, 'intelligent-ui'),
                    h('span', null, title)) : null,
                  bound.length === 1 ? renderNode(bound[0]) : bound.map((n, i) => h(React.Fragment, { key: (typeof n.__key === 'string' ? n.__key : '') + '|' + i }, renderNode(n)))))))))
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        clientRuntime = { remote: (typeof ctx.get === 'function' ? ctx.get('remote') : undefined) }
        ctx.slots.inject('conversation.chat.markdown.fence', () => ctx.slots.register({
          name: 'conversation.chat.markdown.fence',
          key: 'intelligent-ui',
          id: '@swizard/dsh-plugin-intelligent-ui/blocks',
        }, IntelligentUiFence))
      },
      // Exposed for unit tests only; not part of the plugin contract.
      __test: { parseTree, parsePartialTree, tryClosePrefix, blockIdOf, validateTree, LIMITS, TYPES, metaTitle, stateCache, blockHash, hashText, cacheGet, cacheSet, buildSandboxDocument, selectOptionsOf, staleNamedValue, staleNamedMessage, escapeScript, validateSavedState, readSessionState, readPersisted, writePersisted, LS_PREFIX, LS_MAX_KEYS, runButtonAction, ActionsContext, setClientRuntime: (v) => { clientRuntime = v },
        tokenizeExpr, parseExpr, evaluateAst, evalExpr, interpolate, templateProblem, exprProblem, collectStaticVars, bindNodes, bindNode, NamedContext, readNamed, nodeKey,
        prefetchImages, prefetchedImages, getPartialFail: () => lastPartialFail, resetPartialFail: () => { lastPartialFail = null },
        IUI_CSS, StyleLayer, buildHtmlDocument, HTML_BASE_CSS, HTML_HEIGHT, applyButtonSet,
        compileJsx, closeJsx, looksLikeJsx, parsePartialJsx },
    }
  },
})
