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
 * code block (`children`) instead. Any parse error also falls back to it.
 *
 * The block body is data only — this module never evaluates JavaScript.
 */
window.__ModuleLoader__.load({
  id: '@swizardlv/dsh-plugin-intelligent-ui',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useMemo } = React

    /* ------------------------------------------------------------------ *
     *  Schema: normalise a JSON component tree and collect problems.      *
     * ------------------------------------------------------------------ */

    /** Limits keep a malformed or hostile block from locking up the chat. */
    const LIMITS = { maxCodeBytes: 32 * 1024, maxDepth: 24, maxNodes: 300 }

    const TONES = new Set(['info', 'ok', 'warn', 'err'])

    /** A plain object, not null and not an array. */
    function isObject(v) {
      return v !== null && typeof v === 'object' && !Array.isArray(v)
    }

    /**
     * Check one node recursively; returns a list of human-readable problems.
     * An empty list means the tree is renderable.
     */
    function validateTree(root) {
      const problems = []
      let count = 0
      const visit = (node, path, depth) => {
        if (depth > LIMITS.maxDepth) { problems.push(path + ': depth exceeds ' + LIMITS.maxDepth); return }
        count += 1
        if (count > LIMITS.maxNodes) { problems.push(path + ': node count exceeds ' + LIMITS.maxNodes); return }
        if (!isObject(node)) { problems.push(path + ': node must be an object'); return }
        if (typeof node.type !== 'string' || node.type === '') { problems.push(path + ': node.type must be a non-empty string'); return }
        if (node.children !== undefined) {
          if (!Array.isArray(node.children)) problems.push(path + '.children: must be an array')
          else node.children.forEach((c, i) => visit(c, path + '.children[' + i + ']', depth + 1))
        }
        if (node.tone !== undefined && !TONES.has(node.tone)) problems.push(path + '.tone: must be one of info, ok, warn, err')
      }
      visit(root, '$', 0)
      return problems
    }

    /**
     * Depth-first count of nodes in a tree (stops early past the limit).
     * Used as a cheap guard before walking a potentially large block.
     */
    function countNodes(node) {
      if (!isObject(node)) return 0
      let n = 1
      if (Array.isArray(node.children)) for (const c of node.children) n += countNodes(c)
      return n
    }

    /**
     * Parse a fence body into a renderable tree.
     * @returns {{ok: true, tree: object} | {ok: false, reason: string}}
     */
    function parseTree(code) {
      if (typeof code !== 'string') return { ok: false, reason: 'empty' }
      if (code.length > LIMITS.maxCodeBytes) return { ok: false, reason: 'too large' }
      let value
      try { value = JSON.parse(code) } catch (e) { return { ok: false, reason: 'invalid JSON' } }
      if (!isObject(value) || typeof value.type !== 'string') return { ok: false, reason: 'missing type' }
      const problems = validateTree(value)
      if (problems.length) return { ok: false, reason: problems[0] }
      if (countNodes(value) > LIMITS.maxNodes) return { ok: false, reason: 'too many nodes' }
      return { ok: true, tree: value }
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
      brand: 'var(--dsw-alias-brand-primary)',
      ok: 'var(--dsw-alias-state-success-primary)',
      warn: 'var(--dsw-alias-state-warn-primary)',
      err: 'var(--dsw-alias-state-error-primary)',
    }
    const R = 'var(--dsw-radius-md)'
    const FONT = 'var(--dsw-font-family)'

    /** Tone → a colour the theme defines. */
    function toneColor(tone) {
      return tone === 'ok' ? C.ok : tone === 'warn' ? C.warn : tone === 'err' ? C.err : C.brand
    }

    /* ------------------------------------------------------------------ *
     *  Primitives                                                          *
     * ------------------------------------------------------------------ */

    const box = { fontFamily: FONT, color: C.text, boxSizing: 'border-box' }

    function Stack({ node, render }) {
      return h('div', { style: { ...box, display: 'flex', flexDirection: 'column', gap: (node.gap ?? 8) + 'px' } },
        (node.children || []).map((c, i) => h(React.Fragment, { key: i }, render(c))))
    }
    function Row({ node, render }) {
      return h('div', { style: { ...box, display: 'flex', flexDirection: 'row', gap: (node.gap ?? 8) + 'px', alignItems: 'center', flexWrap: 'wrap' } },
        (node.children || []).map((c, i) => h(React.Fragment, { key: i }, render(c))))
    }
    function Card({ node, render }) {
      return h('div', {
        style: { border: '0.5px solid ' + C.line2, borderRadius: 'var(--dsw-radius-lg)', background: C.bg, padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: '8px' },
      },
        node.title ? h('div', { style: { fontSize: '15px', fontWeight: 500 } }, node.title) : null,
        (node.children || []).map((c, i) => h(React.Fragment, { key: i }, render(c))))
    }
    function Heading({ node }) {
      const size = node.level === 3 ? 16 : node.level === 2 ? 18 : 20
      return h('div', { style: { ...box, fontSize: size + 'px', fontWeight: 600, lineHeight: 1.4 } }, node.text ?? '')
    }
    function Text({ node }) {
      return h('div', { style: { ...box, fontSize: '13px', lineHeight: 1.6, color: C.sub } }, node.text ?? '')
    }
    function Callout({ node }) {
      const c = toneColor(node.tone)
      return h('div', { style: { borderLeft: '3px solid ' + c, background: C.bg2, borderRadius: '0 6px 6px 0', padding: '8px 12px', fontSize: '13px', lineHeight: 1.6, color: C.text } }, node.text ?? '')
    }
    function Badge({ node }) {
      return h('span', { style: { display: 'inline-block', fontSize: '12px', lineHeight: 1.5, padding: '1px 8px', borderRadius: '999px', border: '0.5px solid ' + toneColor(node.tone), color: toneColor(node.tone) } }, node.text ?? '')
    }
    function Stat({ node }) {
      return h('div', { style: { ...box } },
        h('div', { style: { fontSize: '22px', fontWeight: 600, lineHeight: 1.3 } }, String(node.value ?? '')),
        h('div', { style: { fontSize: '12px', color: C.sub } }, node.label ?? ''))
    }
    function KeyValue({ node }) {
      const items = Array.isArray(node.items) ? node.items : []
      return h('dl', { style: { ...box, margin: 0, display: 'grid', gridTemplateColumns: 'auto 1fr', columnGap: '16px', rowGap: '4px', fontSize: '13px' } },
        items.map((it, i) => h(React.Fragment, { key: i },
          h('dt', { style: { color: C.sub } }, it.k ?? ''),
          h('dd', { style: { margin: 0 } }, String(it.v ?? '')))))
    }
    function Table({ node }) {
      const cols = Array.isArray(node.columns) ? node.columns : []
      const rows = Array.isArray(node.rows) ? node.rows : []
      return h('div', { style: { ...box, overflowX: 'auto' } },
        h('table', { style: { borderCollapse: 'collapse', fontSize: '13px', minWidth: '100%' } },
          cols.length ? h('thead', null, h('tr', null, cols.map((c, i) =>
            h('th', { key: i, style: { textAlign: 'left', padding: '6px 10px', borderBottom: '1px solid ' + C.line2, color: C.sub, fontWeight: 500 } }, c)))) : null,
          h('tbody', null, rows.map((r, i) => h('tr', { key: i },
            (Array.isArray(r) ? r : [r]).map((cell, j) =>
              h('td', { key: j, style: { padding: '6px 10px', borderBottom: '0.5px solid ' + C.line } }, String(cell ?? ''))))))))
    }
    function Bar({ node }) {
      const max = Number(node.max) > 0 ? Number(node.max) : Math.max(1, Number(node.value) || 1)
      const pct = Math.max(0, Math.min(1, (Number(node.value) || 0) / max)) * 100
      return h('div', { style: { ...box, display: 'flex', alignItems: 'center', gap: '10px', fontSize: '13px' } },
        node.label ? h('span', { style: { minWidth: '5em', color: C.sub } }, node.label) : null,
        h('div', { style: { flex: 1, height: '10px', borderRadius: '5px', background: C.bg2, overflow: 'hidden' } },
          h('div', { style: { width: pct + '%', height: '100%', borderRadius: '5px', background: C.brand } })),
        h('span', { style: { fontVariantNumeric: 'tabular-nums' } }, String(node.value ?? '')))
    }
    function Slider({ node }) {
      const [value, setValue] = useState(typeof node.value === 'number' ? node.value : Number(node.value) || 0)
      return h('label', { style: { ...box, display: 'flex', gap: '10px', alignItems: 'center', fontSize: '13px' } },
        node.label ? h('span', { style: { color: C.sub } }, node.label) : null,
        h('input', { type: 'range', min: node.min ?? 0, max: node.max ?? 100, step: node.step ?? 1, value,
          onChange: (e) => setValue(Number(e.target.value)) }),
        h('span', { style: { minWidth: '3em', fontVariantNumeric: 'tabular-nums' } }, value))
    }
    function Toggle({ node }) {
      const [on, setOn] = useState(Boolean(node.value))
      return h('label', { style: { ...box, display: 'flex', gap: '8px', alignItems: 'center', fontSize: '13px', cursor: 'pointer' } },
        h('input', { type: 'checkbox', checked: on, onChange: (e) => setOn(e.target.checked) }),
        node.label ?? '')
    }
    function Tabs({ node, render }) {
      const tabs = Array.isArray(node.tabs) ? node.tabs : []
      const [i, setI] = useState(0)
      const cur = tabs[Math.min(i, tabs.length - 1)]
      return h('div', { style: { ...box } },
        h('div', { role: 'tablist', style: { display: 'flex', gap: '4px', borderBottom: '1px solid ' + C.line2, marginBottom: '8px' } },
          tabs.map((t, j) => h('button', { key: j, type: 'button', role: 'tab', 'aria-selected': j === i,
            onClick: () => setI(j),
            style: { padding: '4px 10px', fontSize: '13px', border: 'none', background: 'transparent', cursor: 'pointer',
              color: j === i ? C.text : C.sub, fontWeight: j === i ? 600 : 400,
              borderBottom: j === i ? '2px solid ' + C.brand : '2px solid transparent' } }, t.label ?? ''))),
        cur ? h('div', null, (cur.children || []).map((c, k) => h(React.Fragment, { key: k }, render(c)))) : null)
    }
    function Button({ node }) {
      const [n, setN] = useState(0)
      return h('button', { type: 'button', onClick: () => setN(n + 1),
        style: { fontFamily: FONT, fontSize: '13px', padding: '5px 12px', borderRadius: R, cursor: 'pointer',
          border: '0.5px solid ' + C.line2, background: C.bg, color: C.text } },
      (node.label ?? 'Button') + (n > 0 ? ' ×' + n : ''))
    }

    const TYPES = { Stack, Row, Card, Heading, Text, Callout, Badge, Stat, KeyValue, Table, Bar, Slider, Toggle, Tabs, Button }

    /** Render one node (or an unknown-type placeholder, without throwing). */
    function renderNode(node) {
      const Cmp = TYPES[node.type]
      if (!Cmp) {
        return h('div', { style: { fontSize: '12px', color: C.dim } }, '[intelligent-ui: unknown ' + node.type + ']')
      }
      return h(Cmp, { node, render: renderNode })
    }

    /** The fence layer component: parse, then render; fall back to the plain code block. */
    function IntelligentUiFence(props) {
      const { code, streaming, children } = props
      const parsed = useMemo(() => (streaming ? null : parseTree(code)), [code, streaming])
      if (parsed === null || !parsed.ok) return children
      try {
        return h('div', { style: { padding: '8px 0' } }, renderNode(parsed.tree))
      } catch (e) {
        return children
      }
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('conversation.chat.markdown.fence', () => ctx.slots.register({
          name: 'conversation.chat.markdown.fence',
          key: 'intelligent-ui',
          id: '@swizardlv/dsh-plugin-intelligent-ui/blocks',
        }, IntelligentUiFence))
      },
      // Exposed for unit tests only; not part of the plugin contract.
      __test: { parseTree, validateTree, countNodes, LIMITS, TYPES },
    }
  },
})
