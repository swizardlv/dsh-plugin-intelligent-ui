/**
 * Client half of dsh-plugin-intelligent-ui.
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
  id: '@swizardlv/dsh-plugin-intelligent-ui',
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
    function parseTree(code) {
      if (typeof code !== 'string' || code.trim() === '') return { ok: false, reason: 'empty block' }
      if (code.length > LIMITS.maxCodeBytes) return { ok: false, reason: 'block is too large (over 32 KiB)' }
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

    /** Turn a streamed, cut-off JSON text into a renderable tree (inline copy of src/partial.js). */
    function parsePartialTree(text) {
      if (typeof text !== 'string' || text.trim() === '') return { ok: false, reason: 'empty' }
      try {
        const v = JSON.parse(text)
        if (isObject(v) && typeof v.type === 'string' && validateTree(v).length === 0) return { ok: true, tree: v }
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
      for (let k = cuts.length - 1; k >= from; k--) {
        const { cut, stack: st } = cuts[k]
        if (text.length - cut > PARTIAL_LOOKBACK) break
        let s = text.slice(0, cut).replace(/[\s,]+$/, '')
        for (let j = st.length - 1; j >= 0; j--) s += st[j] === '{' ? '}' : ']'
        let v
        try { v = JSON.parse(s) } catch (e) { continue }
        if (!isObject(v) || typeof v.type !== 'string') continue
        if (validateTree(v).length !== 0) continue
        return { ok: true, tree: v }
      }

      const v = tryClosePrefix(text)
      if (isObject(v) && typeof v.type === 'string' && validateTree(v).length === 0) return { ok: true, tree: v }
      return { ok: false, reason: 'not yet a complete tree' }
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
     *  Primitives                                                          *
     * ------------------------------------------------------------------ */

    const box = { fontFamily: FONT, color: C.text, boxSizing: 'border-box' }

    /** Render a `children` array: each child through renderNode. */
    function kids(node, render) {
      const list = Array.isArray(node.children) ? node.children : []
      return list.map((c, i) => h(React.Fragment, { key: i }, render(c)))
    }

    function Stack({ node, render }) {
      return h('div', { style: { ...box, display: 'flex', flexDirection: 'column', gap: num(node.gap, 8) + 'px' } }, kids(node, render))
    }
    function Row({ node, render }) {
      return h('div', { style: { ...box, display: 'flex', flexDirection: 'row', gap: num(node.gap, 8) + 'px', alignItems: 'center', flexWrap: 'wrap' } }, kids(node, render))
    }
    function Card({ node, render }) {
      return h('div', {
        style: { border: '0.5px solid ' + C.line2, borderRadius: 'var(--dsw-radius-lg)', background: C.bg, padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: '8px' },
      },
        node.title ? h('div', { style: { fontSize: '15px', fontWeight: 500 } }, toText(node.title)) : null,
        kids(node, render))
    }
    function Heading({ node }) {
      const size = node.level === 3 ? 16 : node.level === 2 ? 18 : 20
      return h('div', { style: { ...box, fontSize: size + 'px', fontWeight: 600, lineHeight: 1.4 } }, toText(node.text))
    }
    function Text({ node }) {
      return h('div', { style: { ...box, fontSize: '13px', lineHeight: 1.6, color: C.sub } }, toText(node.text))
    }
    function Callout({ node }) {
      return h('div', { style: { borderLeft: '3px solid ' + toneColor(node.tone), background: C.bg2, borderRadius: '0 var(--dsw-radius-sm) var(--dsw-radius-sm) 0', padding: '8px 12px', fontSize: '13px', lineHeight: 1.6, color: C.text } }, toText(node.text))
    }
    function Badge({ node }) {
      const c = toneColor(node.tone)
      return h('span', { style: { display: 'inline-block', fontSize: '12px', lineHeight: 1.5, padding: '1px 8px', borderRadius: '999px', border: '0.5px solid ' + c, color: c } }, toText(node.text))
    }
    function Stat({ node }) {
      return h('div', { style: { ...box } },
        h('div', { style: { fontSize: '22px', fontWeight: 600, lineHeight: 1.3 } }, toText(node.value)),
        h('div', { style: { fontSize: '12px', color: C.sub } }, toText(node.label)))
    }
    function KeyValue({ node }) {
      const items = Array.isArray(node.items) ? node.items : []
      return h('dl', { style: { ...box, margin: 0, display: 'grid', gridTemplateColumns: 'auto 1fr', columnGap: '16px', rowGap: '4px', fontSize: '13px' } },
        items.map((it, i) => h(React.Fragment, { key: i },
          h('dt', { style: { color: C.sub } }, toText(it && it.k)),
          h('dd', { style: { margin: 0 } }, toText(it && it.v)))))
    }
    function Table({ node }) {
      const cols = Array.isArray(node.columns) ? node.columns : []
      const rows = Array.isArray(node.rows) ? node.rows : []
      return h('div', { style: { ...box, overflowX: 'auto' } },
        h('table', { style: { borderCollapse: 'collapse', fontSize: '13px', minWidth: '100%' } },
          cols.length ? h('thead', null, h('tr', null, cols.map((c, i) =>
            h('th', { key: i, style: { textAlign: 'left', padding: '6px 10px', borderBottom: '1px solid ' + C.line2, color: C.sub, fontWeight: 500 } }, toText(c))))) : null,
          h('tbody', null, rows.map((r, i) => h('tr', { key: i },
            (Array.isArray(r) ? r : [r]).map((cell, j) =>
              h('td', { key: j, style: { padding: '6px 10px', borderBottom: '0.5px solid ' + C.line } }, toText(cell))))))))
    }
    function Bar({ node }) {
      const value = num(node.value, 0)
      const max = num(node.max, 0) > 0 ? num(node.max, 0) : Math.max(1, value)
      const pct = Math.max(0, Math.min(1, value / max)) * 100
      return h('div', { style: { ...box, display: 'flex', alignItems: 'center', gap: '10px', fontSize: '13px' } },
        node.label ? h('span', { style: { minWidth: '5em', color: C.sub } }, toText(node.label)) : null,
        h('div', { style: { flex: 1, height: '10px', borderRadius: '5px', background: C.bg2, overflow: 'hidden' } },
          h('div', { style: { width: pct + '%', height: '100%', borderRadius: '5px', background: C.accent } })),
        h('span', { style: { fontVariantNumeric: 'tabular-nums' } }, toText(node.value)))
    }
    function Slider({ node }) {
      const block = useContext(BlockContext)
      const [value, setValue] = useCachedState(block, node, num(node.value, 0))
      const label = toText(node.label)
      const step = num(node.step, 1) > 0 ? num(node.step, 1) : 1
      return h('label', { style: { ...box, display: 'flex', gap: '10px', alignItems: 'center', fontSize: '13px', cursor: 'pointer' } },
        label ? h('span', { style: { color: C.sub } }, label) : null,
        h('input', { type: 'range', min: num(node.min, 0), max: num(node.max, 100), step, value,
          'aria-label': label || 'value', 'aria-valuetext': String(value),
          onChange: (e) => setValue(Number(e.target.value)) }),
        h('span', { style: { minWidth: '3em', fontVariantNumeric: 'tabular-nums' }, 'aria-hidden': true }, String(value)))
    }
    function Toggle({ node }) {
      const block = useContext(BlockContext)
      const [on, setOn] = useCachedState(block, node, Boolean(node.value))
      return h('label', { style: { ...box, display: 'flex', gap: '8px', alignItems: 'center', fontSize: '13px', cursor: 'pointer' } },
        h('input', { type: 'checkbox', checked: on, onChange: (e) => setOn(e.target.checked) }),
        toText(node.label))
    }
    function Tabs({ node, render }) {
      const block = useContext(BlockContext)
      const tabs = (Array.isArray(node.tabs) ? node.tabs : []).filter(isObject)
      const [i, setI] = useCachedState(block, node, 0)
      const selected = Math.min(i, Math.max(0, tabs.length - 1))
      const cur = tabs[selected]
      const baseId = useId()
      if (tabs.length === 0) return null
      const tabId = (j) => baseId + '-tab-' + j
      const panelId = baseId + '-panel'
      return h('div', { style: { ...box } },
        h('div', { role: 'tablist', style: { display: 'flex', gap: '4px', borderBottom: '1px solid ' + C.line2, marginBottom: '8px' } },
          tabs.map((t, j) => h('button', { key: j, id: tabId(j), type: 'button', role: 'tab',
            'aria-selected': j === selected, 'aria-controls': panelId, tabIndex: j === selected ? 0 : -1,
            onClick: () => setI(j),
            onKeyDown: (e) => {
              if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
              e.preventDefault()
              const next = (selected + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length
              setI(next)
              const el = e.currentTarget && e.currentTarget.parentElement && e.currentTarget.parentElement.children[next]
              if (el && el.focus) el.focus()
            },
            style: { padding: '4px 10px', fontSize: '13px', border: 'none', background: 'transparent', cursor: 'pointer',
              color: j === selected ? C.text : C.sub, fontWeight: j === selected ? 600 : 400,
              borderBottom: j === selected ? '2px solid ' + C.accent : '2px solid transparent' } }, toText(t.label)))),
        cur ? h('div', { role: 'tabpanel', id: panelId, 'aria-labelledby': tabId(selected) },
          (Array.isArray(cur.children) ? cur.children : []).map((c, k) => h(React.Fragment, { key: k }, render(c)))) : null)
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

    function Button({ node }) {
      const env = useContext(ActionsContext) || {}
      const [n, setN] = useState(0)
      const [status, setStatus] = useState('')
      const action = node.action
      const onClick = () => {
        if (action === undefined) { setN(n + 1); return }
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
      return h('button', { type: 'button', onClick,
        'data-action': action ? Object.keys(action)[0] : undefined,
        style: { fontFamily: FONT, fontSize: '13px', padding: '5px 12px', borderRadius: 'var(--dsw-radius-md)', cursor: 'pointer',
          border: '0.5px solid ' + C.line2, background: C.bg, color: C.text } },
      text, action === undefined ? (n > 0 ? ' ×' + n : '') : null,
      status && status !== 'working' ? h('span', { role: 'status', style: { marginLeft: '6px', fontSize: '12px', color: C.dim } }, status) : null)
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

    /** Read/write one primitive's state in the in-memory cache by a stable node hash. */
    function useCachedState(block, node, initial) {
      const sessionId = useContext(SessionContext)
      const key = block + '|' + hashText(JSON.stringify(node))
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
      return h(Tag, { style: { ...box, margin: 0, paddingLeft: '20px', fontSize: '13px', lineHeight: 1.7 } },
        items.map((it, i) => {
          const text = isObject(it) ? toText(it.text) : toText(it)
          const tone = isObject(it) && it.tone ? toneColor(it.tone) : undefined
          return h('li', { key: i, style: tone ? { color: tone } : undefined }, text)
        }))
    }
    function Code({ node }) {
      return h('pre', { style: { ...box, margin: 0, padding: '8px 10px', borderRadius: 'var(--dsw-radius-sm)', background: C.bg2, fontSize: '12px', lineHeight: 1.5, overflowX: 'auto', fontFamily: 'var(--ds-font-family-code)', whiteSpace: 'pre' } }, toText(node.text))
    }
    function Progress({ node }) {
      const value = num(node.value, 0)
      const max = num(node.max, 100) > 0 ? num(node.max, 100) : 100
      const pct = Math.max(0, Math.min(1, value / max)) * 100
      const label = toText(node.label)
      return h('div', { style: { ...box, display: 'flex', alignItems: 'center', gap: '10px', fontSize: '13px' } },
        label ? h('span', { style: { color: C.sub, minWidth: '5em' } }, label) : null,
        h('div', { role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': max, 'aria-valuenow': value,
          style: { flex: 1, height: '8px', borderRadius: '4px', background: C.bg2, overflow: 'hidden' } },
          h('div', { style: { width: pct + '%', height: '100%', borderRadius: '4px', background: C.accent } })),
        h('span', { style: { fontVariantNumeric: 'tabular-nums' } }, String(value) + '/' + String(max)))
    }
    function Accordion({ node, render }) {
      const items = (Array.isArray(node.items) ? node.items : []).filter(isObject)
      return h('div', { style: { ...box, display: 'flex', flexDirection: 'column', gap: '4px' } },
        items.map((it, i) => h('details', { key: i, style: { border: '0.5px solid ' + C.line2, borderRadius: 'var(--dsw-radius-sm)', padding: '6px 10px' } },
          h('summary', { style: { fontSize: '13px', cursor: 'pointer' } }, toText(it.title)),
          (Array.isArray(it.children) ? it.children : []).map((c, k) => h(React.Fragment, { key: k }, render(c))))))
    }
    function Image({ node }) {
      return h('img', { src: node.src, alt: toText(node.alt), loading: 'lazy',
        style: { maxWidth: '100%', height: 'auto', borderRadius: 'var(--dsw-radius-sm)', display: 'block' },
        width: num(node.width, undefined) })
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

    /** Build the srcdoc HTML for a Js node (identical logic to src/sandbox.js). */
    function buildSandboxDocument(code, initialState, themeCss) {
      const stateJson = JSON.stringify(initialState === undefined ? null : initialState)
      const safeState = stateJson.replace(/</g, '\\u003c')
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
        'var root = document.getElementById("app");',
        'function post(m){ try { parent.postMessage(Object.assign({__intelligent_ui: true}, m), "*") } catch (e) {} }',
        'var ui = {', '  root: root,', '  state: state,',
        '  save: function(value){ post({ type: "save", value: value }) },',
        '  setHeight: function(px){ post({ type: "setHeight", px: px }) },', '};',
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
      const stateKey = block + '|' + hashText(JSON.stringify(node))
      const [height, setHeight] = useState(Math.min(JS_HEIGHT.max, Math.max(JS_HEIGHT.min, num(node.height, JS_HEIGHT.default))))
      const [error, setError] = useState('')
      const sessionId = useContext(SessionContext)
      const initial = cacheGet(stateKey) !== undefined ? cacheGet(stateKey) : readPersisted(sessionId, stateKey)
      const srcdoc = useMemo(() => buildSandboxDocument(code, initial, themeTokenSnapshot()), [code, stateKey])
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
          }
        }
        window.addEventListener('message', onMessage)
        return () => window.removeEventListener('message', onMessage)
      }, [stateKey])
      return h('div', { style: { ...box } },
        h('iframe', {
          ref: iframeRef, title: 'intelligent-ui interactive script', srcDoc: srcdoc,
          sandbox: 'allow-scripts',
          style: { width: '100%', height: height + 'px', border: '0.5px solid ' + C.line2, borderRadius: 'var(--dsw-radius-sm)', background: 'transparent', display: 'block' },
        }),
        error ? h('div', { role: 'status', style: { fontSize: '12px', color: C.dim, marginTop: '4px' } }, 'intelligent-ui: script error — ' + error) : null)
    }

    const TYPES = { Stack, Row, Card, Heading, Text, Callout, Badge, Stat, KeyValue, Table, Bar, Slider, Toggle, Tabs, Button,
      List, Code, Progress, Accordion, Image, Js }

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

    /** The fence layer component: parse, then render; fall back to the plain code block. */
    function IntelligentUiFence(props) {
      const { code, streaming, meta, children } = props
      const parsed = useMemo(() => (streaming ? parsePartialTree(code) : parseTree(code)), [code, streaming])
      const block = useMemo(() => blockIdOf(code), [code])
      if (streaming && !parsed.ok) return children
      if (!parsed.ok) {
        return h(React.Fragment, null, children,
          h('div', { role: 'status', style: { fontSize: '12px', color: C.dim, marginTop: '4px' } },
            'intelligent-ui: could not render this block — ' + parsed.reason))
      }
      const title = metaTitle(meta)
      const sessionId = typeof props.sessionId === 'string' ? props.sessionId : ''
      const actionsEnv = useMemo(() => ({ inputActions: props.inputActions, sessionId }), [props.inputActions, sessionId])
      return h(FenceErrorBoundary, { fallback: children },
        h(SessionContext.Provider, { value: sessionId },
          h(ActionsContext.Provider, { value: actionsEnv },
            h(BlockContext.Provider, { value: block },
              h('div', { style: { padding: '8px 0' } },
                title ? h('div', { style: { fontSize: '12px', color: C.dim, marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '6px' } },
                  h('span', { style: { fontSize: '10px', letterSpacing: '.04em', textTransform: 'uppercase', border: '0.5px solid ' + C.line2, borderRadius: '4px', padding: '0 4px', color: C.dim } }, 'intelligent-ui'),
                  h('span', null, title)) : null,
                renderNode(parsed.tree))))))
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        clientRuntime = { remote: (typeof ctx.get === 'function' ? ctx.get('remote') : undefined) }
        ctx.slots.inject('conversation.chat.markdown.fence', () => ctx.slots.register({
          name: 'conversation.chat.markdown.fence',
          key: 'intelligent-ui',
          id: '@swizardlv/dsh-plugin-intelligent-ui/blocks',
        }, IntelligentUiFence))
      },
      // Exposed for unit tests only; not part of the plugin contract.
      __test: { parseTree, parsePartialTree, tryClosePrefix, blockIdOf, validateTree, LIMITS, TYPES, metaTitle, stateCache, blockHash, hashText, cacheGet, cacheSet, buildSandboxDocument, escapeScript, validateSavedState, readSessionState, readPersisted, writePersisted, LS_PREFIX, LS_MAX_KEYS, runButtonAction, ActionsContext, setClientRuntime: (v) => { clientRuntime = v } },
    }
  },
})
