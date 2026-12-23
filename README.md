# dsh-plugin-intelligent-ui

English | [中文](README.zh.md)

Give DeepSeek Harness (DSH) an **Intelligent UI** answer format.

A model writes a fenced block tagged `intelligent-ui` whose body is a JSON
component tree. DSH renders it as an interactive React widget inside the
answer — stacked layouts, stats, tables, bars, tabs, sliders and toggles —
instead of showing raw code. While the block is still streaming the normal
code block is shown; a malformed block falls back to it too.

This is an independent implementation inspired by OpenAI's
[How we built Intelligent UI in ChatGPT](https://openai.com/index/how-we-built-intelligent-ui/).
It is not affiliated with OpenAI.

[Read the launch article (English, live demos)](https://aiphayuan.com/blog/intelligent-ui/en/index.html).

## What it does

- **Host side** (`index.js`): registers one system-prompt section
  (`intelligent-ui:format`, order 4000) that teaches the model the block
  syntax and the available primitives, plus the **`intelligent_ui_check`**
  tool: the model passes the JSON text of a candidate block and gets
  `{ok, problems}` back (and a node/type summary when valid).
- **Client side** (`client.js`): registers a layer on the
  `conversation.chat.markdown.fence` slot with `key: 'intelligent-ui'`. The
  layer parses the block's JSON and renders the component tree.
- **Safety**: the block is **data only** — no `eval`, no `new Function`, no
  script. Unknown types render a placeholder. Limits: 32 KiB code, depth 24,
  300 nodes.
- **Streaming**: `streaming === true` → the plain code block (`children`)
  shows until the block arrives; then the widget appears.
- **Failure note**: when a settled block is not valid JSON or breaks the
  schema, the plain code block is shown with a small `role=status` line
  naming the reason (e.g. `not valid JSON`). A render-time error is caught
  by an error boundary and falls back to the code block. An unknown `type`
  shows a muted "Unknown component: X" placeholder.
- **Theme**: styles only use `--dsw-alias-*` / `--dsw-radius-*` /
  `--dsw-font-family` tokens, so light and dark mode follow the app.

### When does the model use it?

When the plugin is enabled, the Host registers two things for every session: the
`intelligent-ui:format` system-prompt section is assembled into the system prompt
(each `agent/pre-step` reassembly), and `intelligent_ui_check` is in the model's
tool list. The guide's opening line tells the model to use an `intelligent-ui`
block only when a diagram, comparison or control makes the answer clearer than
plain Markdown — so the model chooses it per answer; nothing forces a call.
`intelligent_ui_check` is optional: the model can call it to validate a block
before sending it.

## Block syntax

````markdown
```intelligent-ui
{"type":"Stack","children":[
  {"type":"Heading","text":"Recipe for 7 bagels"},
  {"type":"Stat","label":"Flour","value":"525 g"},
  {"type":"Slider","label":"Servings","min":1,"max":12,"value":7}
]}
```
````

| type | fields |
|---|---|
| `Stack` | `children`, `gap?` — vertical stack |
| `Row` | `children`, `gap?` — horizontal row |
| `Card` | `title?`, `children` |
| `Heading` | `text`, `level?` (1/2/3) |
| `Text` | `text` |
| `Callout` | `tone?` (`info`/`ok`/`warn`/`err`), `text` |
| `Badge` | `text`, `tone?` |
| `Stat` | `label`, `value` |
| `KeyValue` | `items: [{k, v}]` |
| `Table` | `columns: string[]`, `rows: any[][]`, `title?` — caption |
| `Bar` | `label?`, `value`, `max?` |
| `Chart` | `kind?` (`bar`/`line`), `values`, `labels?`, `max?`, `height?`, `unit?`, `label?` — SVG chart |
| `Sparkline` | `values`, `height?`, `label?` — tiny inline trend line |
| `Timeline` | `items: [{time?, title?, text?}]` — vertical timeline |
| `Link` | `href` (http(s):// or mailto:), `text?`, `external?` |
| `Slider` | `label?`, `value`, `min?`, `max?`, `step?`, `name?` — interactive |
| `Toggle` | `label`, `value?`, `name?` — interactive |
| `Tabs` | `tabs: [{label, children}]`, `name?` — interactive |
| `TextInput` | `label?`, `value?`, `placeholder?`, `name?` — text field bound to `name` |
| `Select` | `label?`, `options` (string or `{label, value}`), `value?`, `name?` — dropdown |
| `Button` | `label`, `action?` — demo button with a local counter |
| `Each` | `of`, `as?`, `index?`, `children` — repeat children for each array item |
| `List` | `items: (string \| {text, tone?})[]`, `ordered?` |
| `Code` | `text`, `lang?` |
| `Progress` | `label?`, `value`, `max?` |
| `Accordion` | `items: [{title, children}]` |
| `Image` | `src` (http(s):// or data:image/ URL), `alt?`, `width?` |
| `Js` | `code` (vanilla JS, ≤ 64 KiB), `height?` — runs in a sandboxed iframe |
| `Html` | `html`, `height?` (60–600) — raw HTML in a sandboxed iframe (escape hatch) |

## Install

**DSH Desktop** — open **Plugins → Add plugin → Install third-party plugin** and enter the npm package
`@swizard/dsh-plugin-intelligent-ui` (the dialog accepts npm packages, git repos and local directories).
Or find it in the plugin marketplace (`dsh-market`, Plugins → Marketplace): the plugin is listed in
[awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) under `ui`.

**DSH CLI** — the official `dsh plugin` command, pointed at your profile:

```sh
dsh plugin --profile <profile> add @swizard/dsh-plugin-intelligent-ui
```

`<profile>` is the profile you run (e.g. `web`); Desktop profiles are managed by the app's Plugins page.

**npm** — `npm install @swizard/dsh-plugin-intelligent-ui`
([`@swizard/dsh-plugin-intelligent-ui`](https://www.npmjs.com/package/@swizard/dsh-plugin-intelligent-ui)).
The unscoped npm name `dsh-plugin-intelligent-ui` is taken by an unrelated placeholder, hence the scope.

**From a local checkout** (development) — in the Plugins page add this directory as a local bundle, or:

```
plugin_manager action: install_bundle target: /absolute/path/to/dsh-plugin-intelligent-ui
```

Requires DSH `^0.3.0-rc.3` (`dsh.engines.dsh`).

## Development

```
npm test     # node --test — 233 tests: schema, parity, SSR, host + tool, storage, partial, action, expr, chart, inputs-security, perf, compile, design, bridge, expr2, jsx, each-state, jsx-sugar, primitives2, a11y, stale
npm run check  # syntax check + tests
```

## License

MIT — see [LICENSE](LICENSE).

## Release notes

Version history, newest first. Each version has a detail section in the [CHANGELOG](CHANGELOG.md).

### v0.20 — stale named values

- When the model changes a named control's options / range while the user's value is
  no longer valid, the value is kept and the control shows an aria-live note
  (`aria-invalid` + `aria-describedby`) asking to choose again — never a silent reset.
- Select shows a `Please choose…` placeholder; moving the slider / choosing a tab clears it.
- React keys use node identity (`__key|index`), so an inserted sibling no longer
  inherits an unnamed control's state.

### v0.19.1 — npm metadata

- npm: `@swizard/dsh-plugin-intelligent-ui@0.19.1` (renamed scope; `private` off).
- `repository` / `homepage` / `bugs` added, so the npm record links back to the repo.

### v0.19 — accessibility pass

- `Heading` → real `<h2>/<h3>/<h4>`; `Bar` → `role="meter"`; `Progress`/`Toggle` get
  an aria-label; `Tabs` tablist name + Home/End; `Code` = `<pre><code>`;
  `Table` `<th scope="col">` + optional `title?` caption; root = `role="group"`.
- CSS: focus-visible for link / summary / slider / switch; prefers-reduced-motion.

### v0.18 — more primitives: Sparkline / Timeline / Link

- `Sparkline {values, height?, label?}` — a tiny inline trend line (no axes).
- `Timeline {items: [{time?, title?, text?}]}` — a vertical timeline with a dot per entry.
- `Link {href, text?, external?}` — an http(s):// or mailto: link (new tab by default).

### v0.17 — JSX-lite structural sugar for Tabs / Accordion

```
<Tabs>
  <Tab label="One"><Text>t</Text></Tab>
  <Tab label="Two">hi</Tab>
</Tabs>

<Accordion>
  <Section title="More"><Text>in</Text></Section>
  <Item title="Less">x</Item>
</Accordion>
```

- `<Tabs><Tab label>…</Tab></Tabs>` → `tabs: [{label, children}]`
- `<Accordion><Section title>…</Section></Accordion>` (Section or Item) → `items: [{title, children}]`
- Tab / Section / Item are structural wrappers — their text children become `{type:'Text'}` nodes
- the `tabs={[...]}` / `items={[...]}` attribute form still works

### v0.16 — per-Each state identity + format eval

- **Fix**: an `Each` template's iterations shared one state key (`__key` was the same
  JSON for every iteration) — a Slider inside `Each` moved all its copies together.
  `bindNode` now suffixes `__key` with the iteration path (`#0`, `#0#1`); trees without
  `Each` keep the old key.
- `name` may be a template — `name: "n_{{ i }}"` / `name: "n_{{ it.id }}"` — giving each
  item its own named state.
- `npm run format-eval` (`bench/format-eval.mjs`): a JSON↔JSX-lite corpus (6/6 accepted,
  5/5 invalid rejected) plus a token-effort comparison — JSX-lite is 16.4% shorter than
  compact JSON on the corpus.

### v0.15 — JSX-lite syntax

A block body may now be JSX-like instead of JSON — same fence, starts with `<`:

```
<Stack gap={10}>
  <Heading>Recipe for 7 bagels</Heading>
  <Slider name="n" label="Servings" min={1} max={12} value={3} />
  <Text>Flour: {n * 75} g</Text>
  <Callout tone="warn" when={n > 8}>A big batch.</Callout>
  <Each of={items} as="it"><Text>{it.name}</Text></Each>
</Stack>
```

- component name = type; attributes = fields: `a="s"` string, bare `a` = true,
  `a={...}` literal (number / string / bool / null / `[...]` / `{...}`) or, when not a
  literal, an expression (`when` / `of` take the raw expression; other fields become a
  `{{ expr }}` template).
- text child → `text` (Button → `label`); mixed content → `{type:'Text'}` nodes.
- **implicit closing** while streaming: `closeJsx` drops a cut tag/expression and
  appends the missing `</Tag>`s.
- host `checkBlock` / `compileBlock` accept JSX too.

### v0.14 — bigger expression helper set

- Array / object / string helpers: `sum() avg() first() last() slice() reverse() sort()
  distinct() includes() indexOf() concat() range() keys() values() split() replace()
  startsWith() endsWith() trim()`.
- String-lambda helpers: `filter(items, "x => x.price > 10")`, `map(items, "x => x.name")`,
  `find()`, `some()`, `every()`, `sortBy(items, "x => x.price", "desc")` — an arrow-less
  string uses `it` as the item (`filter(items, "it > 4")`).
- `range(n)` / `range(a, b)` generate lists for `Each`.

### v0.13 — Js ↔ named scope bridge + Button `set`

- `Js` iframe gets the block's named scope: `ui.vars`, `ui.getVar(name)`,
  `ui.setVar(name, value)` (writes the named scope → other primitives update),
  `ui.onVars(cb)`.
- `Button` gains `set: {name: expression | literal}` — a click writes the named scope:
  `{"type":"Button","label":"+1","set":{"n":"n + 1"}}`. Expressions evaluate against
  the block scope; literals pass through; can coexist with `action`.

### v0.12 — design pass + `Html` escape hatch

A class-based stylesheet (`IUI_CSS`, one `<style data-intelligent-ui="style">` per block)
replaces scattered inline styles: hover/focus states on every control, the DSH content
font size (`var(--dsh-content-font-size, 14px)`), a type scale, tone-tinted Callout /
Badge, a rounded Table with header + row hover, a switch Toggle, accent-colored Slider,
chart gridlines and area fill.

New `Html` node — the inline-HTML escape hatch: `{"type":"Html","html":"<p>hi</p>","height":180}`
renders the model's HTML in a sandboxed iframe (`allow-scripts`, CSP `default-src 'none'`)
with the DSH theme token snapshot + a small shared base stylesheet.

### v0.11 — Host compile projection (`sessionProjections`)

The Host now compiles every ```intelligent-ui block it sees in a settled
`assistant/message` and publishes the verdict as a session projection —
`key: 'intelligentUi'`, view `{ blocks: { [blockId]: {ok, nodes?, types?, problems?} } }`
where the block id is the same leading-120-char hash the fence computes.

- `src/compile.js`: `intelligentUiFences(text)`, `compileBlock(code)`,
  `compileText(text)`, and the projection unit `intelligentUiProjection`.
- `index.js` registers it with `ctx.sessionProjections.register(...)`
  (`inject` gains `sessionProjections`; `apply` is now async).
- The fence reads it through the slot standard prop `useProjection('intelligentUi')`:
  a host-compiled block is marked `data-host-compiled="1"`, and a parse failure
  shows the Host's fuller `problems` list when present.

### v0.10 — perf: streaming failure memo + benchmark

An **invalid** block is the expensive case: every streaming chunk used to re-try
up to 400 candidate cuts (`JSON.parse` + `validateTree`) that had already failed.
`parsePartialTree` now remembers a failed prefix's cut count and, for the next
chunk (same text + more), skips those cuts — only new cuts are tried.
28 KB block: 817 ms → 107 ms total over 141 chunks (avg 5.8 → 0.76 ms).

`npm run bench` runs `bench/perf.mjs`: `parseTree` / `validateTree` / `bindNodes`
unit costs plus a valid and an invalid streaming simulation.

### v0.9 — input primitives + security hardening

- **`TextInput`** — `{"type":"TextInput","name":"q","label":"关键词"}`: a text field
  whose live value binds to `name` (like a Slider's) — `{{ q }}`, `when`, `Each`
  can all read it.
- **`Select`** — a dropdown: `options` is a non-empty array of strings or
  `{label, value}` objects.
- Both join `NAMED_TYPES` (a `name` may be bound on them) and get validated.
- **Security**: `__proto__` / `constructor` / `prototype` are never copied into the
  expression scope and are rejected as a `name` / `as` / `index` (they used to pass
  the identifier check and change the scope object's prototype). Red-team suite:
  `test/inputs-security.test.mjs`.

### v0.8 — Chart + streaming image prefetch

- **`Chart`** — a dependency-free SVG bar (default) or line chart:
  `{"type":"Chart","kind":"line","values":[3,7,5,12],"labels":["Q1","Q2","Q3","Q4"],"unit":"k"}`.
  `values` is the series, `labels` name the x positions, `height` is 120–320, `max`
  sets the y top. Each bar/point has a `<title>` tooltip and the svg is `role="img"`.
- **Early image prefetch** — while a block is still streaming, every `Image` src found
  in the parsed partial tree is handed to the browser's image cache
  (`new Image().src = url`), so the picture starts loading before the block settles.
  Deduplicated (≤ 200 URLs per page).
- Fix: all hooks in the fence now run before the early `return` (a streaming block
  going from not-parsable to parsable used to break React's hook order).

### v0.7 — expression layer (`vars`, `{{ expr }}`, `when`, `Each`, `name`)

The tree can now read data. Add `vars: {"n": 3}` to a node (usually the root) and any
descendant can use it: `"text": "共 {{ n }} 份"` interpolates, `"when": "n > 8"` hides
a node, and `Each {of: "items", as: "it", children: [...]}` repeats its children per
item. A `Slider` / `Toggle` / `Tabs` with a `name` binds its **live** value into the
scope (number / boolean / index) — drag the slider and the text changes.

The expression language is a small data-only evaluator: numbers, strings, `true` /
`false` / `null`, `a.b` / `a[0]`, `+ - * / %`, `== != < <= > >=`, `&& || !`,
`cond ? a : b`, and helpers `len() round() floor() ceil() max() min() upper() lower()
join() sum() avg() first() last() slice() reverse() sort() distinct() includes()
indexOf() concat() range() keys() values() split() replace() startsWith() endsWith()
trim() String() Number()`. String-lambda helpers: `filter(items, "x => x.price > 10")`,
`map(items, "x => x.name")`, `find()`, `some()`, `every()`, `sortBy(items, "x => x.price", "desc")`
(an arrow-less string uses `it`). No `eval`; a syntax error is a validation problem.

### v0.6 — Button actions

A `Button` can carry an `action` object — exactly one of:
`{"prompt": "…"}` (send that text as a follow-up user message),
`{"copy": "…"}` (clipboard), `{"command": "/name args"}` (run a DSH session command through
`ctx.remote.commands.execute`, a Host round-trip). Without `action` a Button is the old
local-counter demo. The action whitelist is validated by the same schema.

### v0.5 — streaming partial render (see the answer while it streams)

While a block is still streaming, DSH no longer shows raw JSON: the plugin
repairs the cut-off JSON (closes the open string / bracket at the latest
finished-value boundary) and renders the complete part immediately. A prefix
that is not yet parsable still falls back to the code block. The block id used
for state is now stable while streaming (`blockIdOf`: hash of the leading 120
chars), so a Slider dragged mid-stream keeps its value through the later
chunks and the final render.

### v0.4 — state that survives a page reload

Interaction state is also written to the page's `localStorage`, keyed by
`sessionId` + the block content: after a reload (or reopening the session),
the slider you dragged and the Js widget's `ui.state` read back the last
value. Stored under `dsh-intelligent-ui:v1:<sessionId>` (JSON object, at most
200 keys per session; oldest drop first). Storage failures (quota, private
mode) are swallowed — the in-memory cache still works. This is per-browser
and per-session; it is not synced between devices.

### v0.3 — sandboxed JavaScript (`Js`)

A `Js` node runs model-authored JavaScript inside `<iframe sandbox="allow-scripts">`
(opaque origin — no access to the DSH page, cookies or storage) with a CSP of
`default-src 'none'` (no network). Inside the iframe the code gets one object:

| member | meaning |
|---|---|
| `ui.root` | a container element to fill |
| `ui.state` | the last value given to `ui.save` (or `null`) |
| `ui.save(value)` | persist a JSON value (≤ 16 KiB) across remounts of this block |
| `ui.setHeight(px)` | ask the host to resize the iframe (60–600) |

```intelligent-ui
{"type":"Js","height":60,"code":"var b=document.createElement('button');b.textContent='Count: '+(ui.state&&ui.state.n||0);b.onclick=function(){b.textContent='Count: '+((ui.state.n=(ui.state&&ui.state.n||0)+1))};ui.save({n:0});ui.root.appendChild(b)"}
```

It is vanilla JS (no React/JSX). An exception inside the iframe shows a small
`script error` note under the frame; the rest of the answer is unaffected.

### v0.2 — additions

- **Validator tool** `intelligent_ui_check` (see above).
- **Fence title**: put `title="…"` in the info string —
  ```` ```intelligent-ui title="My chart" ```` — for a small caption bar.
- **Interaction state survives a remount**: Slider / Toggle / Tabs remember
  their value for the same block content in a bounded in-memory cache
  (200 entries).
