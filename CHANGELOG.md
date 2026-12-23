# Changelog

All notable changes to `@swizard/dsh-plugin-intelligent-ui`.
Release notes for each tag are also on GitHub Releases.

## v0.20.0 — 2026-12-23

**Stale named values — keep the user's input, ask again when it stops being valid.**

- When the model rewrites a named control's option set (Select `options`, Tabs list)
  or a Slider's `min`/`max` while the user has already chosen a value that is no
  longer valid, the value is **kept** in the named scope (never silently coerced)
  and the control is flagged: `aria-invalid`, `aria-describedby` and a `role="status"`
  (`aria-live`) note — `Range changed — 12 is outside 1–6. Please choose again.` /
  `Options changed — "B" is no longer available. Please choose again.` /
  `Tabs changed — please choose again.`
- A stale Select renders a disabled `Please choose…` placeholder instead of pretending
  the first option was selected; choosing any valid option (or moving the slider /
  clicking a tab) clears the flag.
- `useNamedOrCachedState` now returns `[value, setValue, stale]`; new helpers
  `selectOptionsOf`, `staleNamedValue`, `staleNamedMessage`.
- React keys for rendered children now use node identity (`__key|index`) instead of a
  bare index — inserting a sibling no longer lends the old state of an unnamed control
  to the new one (named values were never positional).
- CSS: `.iui-stale`.
- Tests: 233 total (adds `test/stale.test.mjs`).
- Design: `docs/superpowers/specs/2026-12-23-intelligent-ui-v0.20-design.md`.

## v0.19.1 — 2026-12-21

**npm metadata.** Adds `repository`, `homepage`, `bugs` (the GitHub repo / the launch
article), so the npm registry record links back to the repo (the awesome-dsh-plugin
npm probe requires it). Also the first npm publish: `@swizard/dsh-plugin-intelligent-ui`.
- `publishConfig` → registry.npmjs.org, access public; `private` removed.

## v0.19.0 — 2026-12-19

**Accessibility pass.**

- `Heading` renders a real `<h2>/<h3>/<h4>` (level 1|2|3 → one step below the page h1).
- `Bar` is a `role="meter"` (aria-valuemin/max/now + aria-label); `Progress` gets an
  `aria-label`; `Toggle` falls back to `aria-label="toggle"` without a label.
- `Tabs`: tablist aria-label (node.label or "tabs") + Home/End keyboard.
- `Code` is `<pre><code>`; `Table` has `<th scope="col">` and an optional `title?` →
  `<caption>`; block root is a `role="group"` with an aria-label.
- CSS: focus-visible for link / details summary / slider / switch; prefers-reduced-motion.
- Tests: 221 total (adds `test/a11y.test.mjs`); ssr Code assertion updated.
- Design: `docs/superpowers/specs/2026-12-19-intelligent-ui-v0.19-design.md`.

## v0.18.0 — 2026-12-19

**More primitives — `Sparkline`, `Timeline`, `Link`.**

- `Sparkline {values, height?, label?}` — a tiny inline trend line (no axes):
  polyline + soft area + a dot on the last point; height 24–120, default 40.
- `Timeline {items: [{time?, title?, text?}]}` — a vertical timeline: a dot and a line
  per entry (ordered list).
- `Link {href, text?, external?}` — an http(s):// or mailto: link; text defaults to
  href; opens in a new tab unless `external: false`; javascript:/file: rejected.
- TYPES + validation in both copies, `IUI_CSS` classes, FORMAT_GUIDE lines.
- Tests: 214 total (adds `test/primitives2.test.mjs`).
- Design: `docs/superpowers/specs/2026-12-19-intelligent-ui-v0.18-design.md`.

## v0.17.0 — 2026-12-19

**JSX-lite structural sugar — `<Tabs><Tab>` and `<Accordion><Section>`.**

- `<Tabs><Tab label="One">…</Tab><Tab label="Two">…</Tab></Tabs>` compiles to
  `tabs: [{label, children}]`; `<Accordion><Section title="…">…</Section></Accordion>`
  (also accepts `<Item>`) compiles to `items: [{title, children}]`.
- Tab / Section / Item are structural wrappers: their text children become
  `{type:'Text'}` nodes (not the wrapper's `text` field).
- A mix of wrapper and other children, or a missing label/title, stays a validation
  problem; the `tabs={[...]}` / `items={[...]}` attribute form still works.
- `src/jsx.js` + client inline copy (parity); FORMAT_GUIDE JSX-lite section updated.
- Tests: 206 total (adds `test/jsx-sugar.test.mjs`).
- Design: `docs/superpowers/specs/2026-12-19-intelligent-ui-v0.17-design.md`.

## v0.16.0 — 2026-12-19

**Per-`Each` state identity + format eval / token measurement.**

- Fix: every `Each` iteration shared one `__key` (= JSON.stringify(template)) so a
  Slider / Toggle / Tabs / TextInput / Select inside `Each` shared its state across
  copies. `bindNode` now carries an iteration path suffix (`#0`, `#0#1`) on `__key`;
  a tree without `Each` keeps the exact old key (persisted state survives).
- `name` may be a template: `name: "n_{{ i }}"` interpolates per item → per-item
  named state. Validation accepts `{{ }}` templates for name (templateProblem);
  a non-identifier interpolated name falls back to the per-node cached state.
- New `bench/format-eval.mjs` (`npm run format-eval`): 6-case JSON↔JSX-lite corpus
  (correctness 6/6 + 5/5 invalid rejected) and a token-effort comparison — JSX-lite
  is 16.4% shorter than compact JSON on the corpus.
- Tests: 199 total (adds `test/each-state.test.mjs`).
- Design: `docs/superpowers/specs/2026-12-19-intelligent-ui-v0.16-design.md`.

## v0.15.0 — 2026-12-19

**JSX-lite — the JSX-ish syntax for intelligent-ui blocks (and implicit closing).**

- A fence body may now be JSX-like instead of JSON (same fence, starts with `<`):
  `<Stack gap={10}><Heading>Recipe</Heading><Text>Flour: {n * 75} g</Text></Stack>`.
  Component name = type; attributes = fields (`a="s"`, bare `a` = true, `a={...}` =
  literal number/string/bool/null/array/object, otherwise an expression: `when`/`of`
  take the raw expression, other fields become a `{{ expr }}` template); a text child
  goes to `text` (Button → `label`); mixed content → `{type:'Text'}` nodes.
- `closeJsx(text)` — implicit closing for streaming: drops a cut tag/expression and
  appends the missing `</Tag>`s; `parsePartialJsx` = closeJsx + compileJsx.
- `src/jsx.js` + client inline copy; `parseTree` / `parsePartialTree` route JSX bodies
  to the compiler; host `checkBlock` / `compileBlock` accept JSX too; FORMAT_GUIDE
  has a JSX-lite section.
- Tests: 193 total (adds `test/jsx.test.mjs`).
- Design: `docs/superpowers/specs/2026-12-19-intelligent-ui-v0.15-design.md`.

## v0.14.0 — 2026-12-19

**A bigger expression helper set — arrays, strings, and string lambdas.**

- Array / object / string helpers: `sum() avg() first() last() slice() reverse() sort()
  distinct() includes() indexOf() concat() range() keys() values() split() replace()
  startsWith() endsWith() trim()`.
- String-lambda helpers: `filter(items, "x => x.price > 10")`, `map(items, "x => x.name")`,
  `find()`, `some()`, `every()`, `sortBy(items, "x => x.price", "desc")`; an arrow-less
  string uses `it` as the item (`filter(items, "it > 4")`).
- `range(n)` / `range(a, b)` generate lists for `Each`.
- `src/expr.js` + client inline copy (parity); FORMAT_GUIDE and READMEs updated.
- Tests: 183 total (adds `test/expr2.test.mjs`).
- Design: `docs/superpowers/specs/2026-12-19-intelligent-ui-v0.14-design.md`.

## v0.13.0 — 2026-12-19

**Cross-primitive state sharing (the Js bridge) + Button declarative `set`.**

- `Js` now shares the block's named scope: inside the iframe `ui.vars`, `ui.getVar(name)`,
  `ui.setVar(name, value)` (writes the named scope → other primitives update),
  `ui.onVars(cb)` (called when the scope changes). The host posts
  `{__intelligent_ui_host:true, type:'vars'}` messages; `setVar` is validated
  (identifier + size) before `named.set`.
- `buildSandboxDocument(code, state, theme, vars)` — 4th arg = named-scope snapshot
  (both copies, parity holds).
- New on `Button`: optional `set: {name: expression | literal}` — a click writes the
  named scope (e.g. `{"type":"Button","label":"+1","set":{"n":"n + 1"}}`). Expression
  strings are evaluated against the block scope; literals pass through. Can coexist
  with `action`; renders `data-set="1"`.
- Validation (host + client), parity samples, FORMAT_GUIDE text.
- Tests: 175 total (adds `test/bridge.test.mjs`).
- Design: `docs/superpowers/specs/2026-12-19-intelligent-ui-v0.13-design.md`.

## v0.12.0 — 2026-12-19

**Design pass + the `Html` escape hatch.**

- A class-based stylesheet `IUI_CSS` (emitted by `StyleLayer` as one
  `<style data-intelligent-ui="style">` per block): real hover / focus-visible / active
  states, the DSH content font size (`var(--dsh-content-font-size, 14px)`), a type
  scale (h1 20 / h2 17 / h3 15), `--iui-tone` + `color-mix()` tinted Callout / Badge,
  rounded table with header + row hover, a switch-style Toggle, accent-colored Slider,
  hover Buttons, tab indicator, chart gridlines + area fill.
- All primitives render `className`s instead of scattered inline style objects
  (dynamic values like gap / width stay inline).
- New node `Html {html, height?}` — the inline-HTML escape hatch: model HTML in a
  sandboxed iframe (`allow-scripts`, CSP `default-src 'none'`) with the DSH theme
  token snapshot plus a small shared base stylesheet. height 60–600, default 160.
- Validation for Html (host + client, parity); FORMAT_GUIDE gains the Html line.
- Tests: 165 total (adds `test/design.test.mjs`).
- Design: `docs/superpowers/specs/2026-12-19-intelligent-ui-v0.12-design.md`.

## v0.11.0 — 2026-12-19

**Host compile projection — the `sessionProjections` unit `intelligentUi`.**

- New `src/compile.js`: `intelligentUiFences(text)` (line scanner for the fence),
  `compileBlock(code)` (parse + validateTree → `{ok, nodes?, types?, problems?}`),
  `blockIdOf` = the same hash the Client fence computes, and the projection unit
  `intelligentUiProjection` (`key: 'intelligentUi'`, stateVersion 1, state
  `{ blocks: { [blockId]: record } }`, fold on `assistant/message`).
- `index.js`: `inject` gains `sessionProjections`; `apply` is async and does
  `await ctx.sessionProjections.register(intelligentUiProjection)` (a failure is
  logged and never breaks the prompt section / tool).
- `client.js`: the fence reads the projection via the slot standard prop
  `useProjection('intelligentUi')` → `blocks[blockId]`; marks the rendered block
  `data-host-compiled="1"`; on a parse failure the note shows the Host's fuller
  `problems` list when present.
- Tests: 157 total (adds `test/compile.test.mjs`, host projection registration tests).
- Design: `docs/superpowers/specs/2026-12-19-intelligent-ui-v0.11-design.md`.

## v0.10.0 — 2026-12-19

**Perf: streaming failure memo + a benchmark.**

- `parsePartialTree` remembers the cut count of a prefix that FAILED to parse.
  When the next chunk is that same text plus more, its first `cutsCount` cuts are
  identical (same candidate text → same validation) so they are not retried —
  only the new cuts are. Fixes a per-chunk re-trial of up to 400 JSON.parse +
  validateTree for an invalid block: 28 KB / 141 chunks: 817 ms → 107 ms total,
  avg 5.8 → 0.76 ms/chunk, worst 12 → 2.0 ms/chunk.
- New `bench/perf.mjs` (`npm run bench`): parseTree / validateTree / bindNodes
  unit costs, valid + invalid streaming simulation.
- Tests: 140 total (2 new memo tests in `test/partial.test.mjs`).
- Design: `docs/superpowers/specs/2026-12-19-intelligent-ui-v0.10-design.md`.

## v0.9.0 — 2026-12-19

**Input primitives + security hardening.**

- New node `TextInput {name?, label?, value?, placeholder?}` — a text field whose live
  value binds to `name` like a Slider's (`{{ q }}`, `when`, `Each`).
- New node `Select {name?, label?, options, value?}` — a dropdown; options are
  strings or `{label, value}` objects; the chosen value binds to `name`.
- `NAMED_TYPES` gains TextInput / Select; validation checks these shapes.
- Security: `DANGEROUS_KEYS` (`__proto__`, `constructor`, `prototype`) are never copied
  into the expression scope, and are rejected as a `name` / `as` / `index`.
- New red-team suite `test/inputs-security.test.mjs` (proto pollution, deep
  expressions, HTML-in-var, javascript: Image src).
- Tests: 138 total.
- Design: `docs/superpowers/specs/2026-12-19-intelligent-ui-v0.9-design.md`.

## v0.8.0 — 2026-12-19

**Chart primitive + streaming image prefetch.**

- New node `Chart {kind?: "bar"|"line", values, labels?, max?, height?, unit?, label?}` —
  a dependency-free SVG bar (default) or line chart. height 120–320.
- Early image prefetch (gap-analysis #3, the async half): while a block is still
  streaming, every `Image` src in the parsed partial tree is handed to the browser's
  image cache (`new Image().src` — via `globalThis.Image`, the local `Image` component
  shadows the DOM constructor). Deduplicated, bounded at 200 URLs.
- Fix: the fence called hooks after an early `return`, so a streaming block flipping
  from "not parsable" to "parsable" broke React's hook order. All hooks now run
  unconditionally before any return.
- Tests: 126 total (adds `test/chart.test.mjs`; parity gains Chart samples).
- Design: `docs/superpowers/specs/2026-12-19-intelligent-ui-v0.8-design.md`.

## v0.7.0 — 2026-12-19

**Expression layer — make the tree read data.**

- `vars` on any node: a scope every descendant can read.
- `{{ expr }}` in any string field: interpolation (`"共 {{ n }} 份"`).
- `when: "<expr>"` on any node: render it only when the expression is truthy.
- New node `Each {of, as?, index?, children}` — repeat children for each array item.
- `Slider` / `Toggle` / `Tabs` accept `name: "n"` — their live value is bound into
  the scope (number / boolean / index), so a slider can drive text, `when` and `Each`.
- A hand-written expression language: literals, `a.b` / `a[0]`, `+ - * / %`,
  comparisons, `&& || !`, ternary, and the helpers `len/join/round/floor/ceil/max/min/
  upper/lower/String/Number`. No eval. Syntax errors are validation problems.
- `src/expr.js` + inline client copy, parity-tested (`test/expr.test.mjs`).
- The system-prompt section now sets `interpolate: false` so the `{{ expr }}` examples are
  not parsed as DSH prompt variables (DSH would reject them as malformed references).
- Tests: 118 total (adds `test/expr.test.mjs`, 18 more SSR/validation cases).
- Design: `docs/superpowers/specs/2026-12-19-intelligent-ui-v0.7-design.md`.
- Fix: register the `intelligent-ui:format` prompt section with `interpolate: false`,
  so the literal `{{ expr }}` examples in FORMAT_GUIDE are not treated by DSH as
  prompt-variable references (which failed with "malformed prompt variable reference").

## v0.6.0 — 2026-12-19

**Button action channel — a click can do something.**

- `Button` gains an optional `action` (exactly one of):
  `{"prompt": "..."}` sends a follow-up user message (composer `setDraft` + `submit`),
  `{"copy": "..."}` copies to the clipboard, `{"command": "/name args"}` runs a DSH
  session command via `ctx.remote.commands.execute` (host round-trip).
- Without `action` the Button keeps its local-counter demo behaviour.
- The action whitelist is validated (only Button; one known key; non-empty string ≤ 2000).
- Tests: 100 total (adds `test/action.test.mjs`).
- Design: `docs/superpowers/specs/2026-12-19-intelligent-ui-v0.6-design.md`.

## v0.5.0 — 2026-12-19

**Streaming partial render — see and use the answer while it streams.**

- While `streaming` is true the block is no longer shown as code: `parsePartialTree`
  repairs the cut-off JSON (closes the open string / brackets at the latest
  finished-value boundary) and renders the complete part immediately.
- When the prefix is not yet parsable, the plain code block still shows.
- **Stable block id while streaming**: the state key now uses
  `blockIdOf(code)` = hash of the leading 120 chars, so a Slider dragged
  mid-stream keeps its value through later chunks and the final render
  (previously the block hash changed every chunk → state would reset).
- `src/partial.js` + inline client copy with a parity test.
- Tests: 90 total (adds `test/partial.test.mjs`).
- Design: `docs/superpowers/specs/2026-12-19-intelligent-ui-v0.5-design.md`.

## v0.4.0 — 2026-12-19

**State that survives a page reload.**

- Interaction state (Slider / Toggle / Tabs and the `Js` widget's `ui.state`) is
  written to `localStorage`, keyed by `sessionId` + block hash:
  `dsh-intelligent-ui:v1:<sessionId>` (JSON object, ≤ 200 keys per session).
- Read order: in-memory cache → localStorage → node default. Storage failures
  (quota, private mode, corrupt JSON) are swallowed.
- Per-browser / per-session only — not synced between devices.
- Tests: 76 total (adds `test/storage.test.mjs`, 9 tests).
- Design: `docs/superpowers/specs/2026-12-19-intelligent-ui-v0.4-design.md`.

## v0.3.0 — 2026-12-19

**`Js` node — model-authored JavaScript in a sandboxed iframe.**

- New primitive `Js {code, height?}`: runs vanilla JS inside
  `<iframe sandbox="allow-scripts">` (opaque origin, no `allow-same-origin`) with
  CSP `default-src 'none'` (no network).
- Restricted API inside the frame: `ui.root`, `ui.state`, `ui.save(value)`,
  `ui.setHeight(px)`; the host accepts postMessage only from that iframe's
  `contentWindow`.
- `</script>` / state JSON escaping, 64 KiB code limit, height clamp 60–600.
- `src/sandbox.js` + inline client copy with a parity test.
- Tests: 67 total; design: `docs/superpowers/specs/2026-12-19-intelligent-ui-v0.3-design.md`.

## v0.2.0 — 2026-12-19

**Validator tool, more primitives, fence title, cached state.**

- Host tool `intelligent_ui_check` (`block` → `{ok, problems, summary}`).
- New primitives: `List`, `Code`, `Progress`, `Accordion`, `Image`.
- Fence `title="…"` in the info string renders a caption bar.
- Interaction state survives a remount (bounded in-memory cache, 200 entries).
- `src/schema.js` pure ESM validator + parity test against the client copy.
- Tests: 50 total; design: `docs/superpowers/specs/2026-12-19-intelligent-ui-v0.2-design.md`.

## v0.1.0 — 2026-12-19

**Initial release: the `intelligent-ui` fence layer.**

- Client layer on `conversation.chat.markdown.fence` (`key: 'intelligent-ui'`):
  parses a JSON component tree and renders 15 primitives
  (Stack, Row, Card, Heading, Text, Callout, Badge, Stat, KeyValue, Table, Bar,
  Slider, Toggle, Tabs, Button).
- Streaming / invalid JSON fall back to the plain code block (with a reason note);
  a render-time error boundary, an unknown-type placeholder.
- Host `ctx.systemPrompt.section` teaches the model the block syntax.
- Display metadata: locale (8 languages), icon, detail docs, README (en/zh).
- Tests: 33 total; design: `docs/superpowers/specs/2026-12-19-intelligent-ui-design.md`.
