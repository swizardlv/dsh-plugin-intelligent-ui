/**
 * Host half of dsh-plugin-intelligent-ui.
 *
 * Two things:
 *  - a system-prompt section that teaches the ```intelligent-ui fenced block
 *    (a declarative JSON component tree the client half renders);
 *  - the `intelligent_ui_check` tool: validate a candidate block's JSON text
 *    and report the problems, so the model can fix a block before writing it.
 */
import { LIMITS, TYPES, validateTree, usedTypes, countTree } from './src/schema.js'
import { intelligentUiProjection, PROJECTION_KEY } from './src/compile.js'
import { looksLikeJsx, compileJsx } from './src/jsx.js'

export const inject = ['systemPrompt', 'tools', 'sessionProjections']

/**
 * Update this text when a primitive is added or removed in client.js.
 * Keep it compact: it sits in every system prompt.
 */
export const FORMAT_GUIDE = `## Intelligent UI blocks

You can answer with a fenced code block tagged \`intelligent-ui\`. Its body is
a JSON component tree that DSH renders as an interactive widget inside the
answer. Use it only when a diagram, comparison or control makes the answer
clearer than plain Markdown; otherwise answer normally.

\`\`\`intelligent-ui
{"type":"Stack","children":[
  {"type":"Heading","text":"Recipe for 7 bagels"},
  {"type":"Stat","label":"Flour","value":"525 g"},
  {"type":"Slider","label":"Servings","min":1,"max":12,"value":7}
]}
\`\`\`

The root is one node object with a \`type\` field. Layout nodes carry
\`children\` (an array of nodes). Numbers may be strings too.

JSX-lite (v0.15): the body may instead be JSX-like. Same components/fields; the
component name is the type, attributes are fields, and a text child goes to the node's
\`text\` field (Button: \`label\`). Use \`{expr}\` for an expression attribute or inside
text (becomes \`{{ expr }}\`), and literal values for arrays/objects/numbers:

\`\`\`intelligent-ui
<Stack gap={10}>
  <Heading>Recipe for 7 bagels</Heading>
  <Slider name="n" label="Servings" min={1} max={12} value={3} />
  <Text>Flour: {n * 75} g</Text>
  <Callout tone="warn" when={n > 8}>A big batch.</Callout>
  <Each of={items} as="it"><Text>{it.name}</Text></Each>
</Stack>
\`\`\`

Rules: \`a="text"\` string attr, a bare \`a\` = true, \`a={...}\` = a literal (number, string,
bool, [array], {object}) or, when not a literal, an expression (\`when\` and \`of\` take the
raw expression; other fields become a \`{{ expr }}\` template). Children with elements are
\`children\`. Unclosed JSX while streaming is closed implicitly (like the article's compiler).
Tabs / Accordion sugar: <Tabs><Tab label="One">…</Tab></Tabs> and
<Accordion><Section title="More">…</Section></Accordion> (Section or Item) compile to the tabs/items arrays.

- Stack {children, gap?}: vertical stack
- Row {children, gap?}: horizontal row
- Card {title?, children}: bordered surface
- Heading {text, level?: 1|2|3}
- Text {text} — short paragraph
- Callout {tone?: "info"|"ok"|"warn"|"err", text}
- Badge {text, tone?}
- Stat {label, value}: one big number
- KeyValue {items: [{k, v}]}
- Table {columns: string[], rows: any[][], title?}: title renders a <caption>
- Bar {label?, value, max?}: a proportional bar
- Chart {kind?: "bar"|"line", values: number[], labels?: string[], max?, height?: number, unit?: string, label?}: a small SVG bar (default) or line chart. values is the series; labels (same order) name the x positions. height 120-320, default 160. Example: {"type":"Chart","kind":"line","values":[3,7,5,12],"labels":["Q1","Q2","Q3","Q4"],"unit":"k"}
- Sparkline {values: number[], height?, label?}: a tiny inline trend line (no axes) — 24-120 height, default 40
- Timeline {items: [{time?, title?, text?}]}: a vertical timeline with a dot per entry
- Link {href, text?, external?}: an http(s):// or mailto: link (opens in a new tab unless external=false)
- Progress {label?, value, max?}: a progress bar
- List {items: (string | {text, tone?})[], ordered?: boolean}
- Code {text, lang?}: monospace block
- Accordion {items: [{title, children}]}: collapsible sections
- Image {src, alt?, width?}: an http(s):// or data:image/ URL
- Slider {label?, value, min?, max?, step?, name?}: interactive
- Toggle {label, value?, name?}: interactive checkbox
- Tabs {tabs: [{label, children}], name?}: interactive tab strip
- TextInput {label?, value?, placeholder?, name?}: a text field (its value binds to name like a Slider's)
- Select {label?, options: (string | {label, value})[], value?, name?}: a dropdown
- Each {of, as?, index?, children}: repeat children for each item of an array (see Expressions)
- Button {label, action?, set?}: without action, a demo button with a local counter.
  With an action, a click runs one of three allowed actions (exactly one key):
  {prompt: "..."} sends that text as a new user message (a follow-up turn);
  {copy: "..."} copies the text; {command: "/name args"} runs a DSH slash command.
  Example: {"type":"Button","label":"Explain more","action":{"prompt":"Explain that in more detail."}}
  With \`set\` ({name: expression | literal, ...}) a click WRITES the named scope: each
  value is an expression (string, evaluated against the block scope) or a JSON literal.
  Example: {"type":"Button","label":"+1 serving","set":{"n":"n + 1"}} — a Slider named n moves.
- Js {code, height?}: run model-authored JavaScript in a sandboxed iframe. Inside the
  iframe a \`ui\` object is available: \`ui.root\` (a container element), \`ui.state\` (the
  last value passed to \`ui.save\`), \`ui.save(value)\` (persist a JSON value across
  remounts), \`ui.setHeight(px)\`. It also shares the block's named scope:
  \`ui.vars\` (live object of named values), \`ui.getVar(name)\`, \`ui.setVar(name, value)\`
  (writes the named scope — other primitives update), \`ui.onVars(cb)\` (called after a change).
  No network access and no same-origin access. Code is
  vanilla JS (no React/JSX), max 64 KiB. Example:
  {"type":"Js","code":"const b=document.createElement('button');b.textContent='Count: '+(ui.state.n||0);b.onclick=()=>{ui.state.n=(ui.state.n||0)+1;b.textContent='Count: '+ui.state.n;ui.save(ui.state)};ui.root.appendChild(b)","height":60}

- HTML escape hatch: Html {html, height?}: raw model-written HTML in a sandboxed iframe
  (same sandbox as Js: allow-scripts, CSP default-src 'none'). Theme token snapshot plus a
  small base stylesheet (h1/h2/h3, p, table, button, input, code) are injected, so it looks
  like part of the answer. Use it only when the primitives cannot express the answer (e.g.
  a canvas game, Web Audio, an exotic layout). height 60-600, default 160; html ≤ 32 KiB.

Optional: put a title in the fence info string — \`\`\`intelligent-ui title="My chart" —
to add a small caption above the block.

Expressions (v0.7). Any node may carry \`when: "<expr>"\` — the node is rendered only
when the expression is truthy. Any string field may embed \`{{ expr }}\`. The root (or
any node) may carry \`vars: {name: value}\` — a scope all descendants can read. A
Slider / Toggle / Tabs / TextInput / Select may carry \`name: "n"\` to bind its live value into that scope
(Slider → number, Toggle → boolean, Tabs → index). \`Each {of: "<expr>", as?, index?,
children}\` repeats its children for each item of an array. Expressions are a tiny
data-only language: numbers, strings, true/false/null, a.b / a[0], + - * / %, == !=
< <= > >=, && || !, cond ? a : b, and helpers: len(), round(), floor(), ceil(), max(), min(),
upper(), lower(), join(), sum(), avg(), first(), last(), slice(a,i,j), reverse(), sort(),
distinct(), includes(), indexOf(), concat(), range(n) / range(a,b), keys(), values(),
split(s,sep), replace(s,a,b), startsWith(), endsWith(), trim(); and the string-lambda
helpers filter(items, "x => x.price > 10"), map(items, "x => x.name"), find(), some(),
every(), sortBy(items, "x => x.price", "desc"). A lambda string may also omit the arrow —
then the item is \`it\` (e.g. filter(items, "it > 4")). No eval, no calls other than those.
Example:
{"type":"Stack","vars":{"n":3},"children":[{"type":"Slider","name":"n","label":"Servings","min":1,"max":12,"value":3},{"type":"Text","text":"Flour: {{ n * 75 }} g"},{"type":"Callout","tone":"warn","text":"A big batch.","when":"n > 8"}]}

Rules: the JSON must parse exactly as written (double quotes, no trailing
commas). Keep the block small — under 300 nodes and 32 KiB. Apart from a Js
node's \`code\` string, a block is data only — no scripts in other fields.
An unknown type shows a placeholder; a malformed block or an unfinished
stream shows the raw code block instead.
Before writing a large or tricky block you can call the intelligent_ui_check
tool with its JSON text to see the problems it would report.`

/** Tool name: validate one ```intelligent-ui block body. */
export const CHECK_TOOL = 'intelligent_ui_check'

/** JSON Schema for the tool's parameters: one string field. */
const CHECK_PARAMETERS = {
  type: 'object',
  properties: {
    block: {
      type: 'string',
      description: 'The JSON text of an intelligent-ui block (what goes between the ```intelligent-ui fence lines).',
    },
  },
  required: ['block'],
  additionalProperties: false,
}

const CHECK_OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    problems: { type: 'array', items: { type: 'string' } },
    summary: {
      type: 'object',
      properties: {
        nodes: { type: 'integer' },
        types: { type: 'array', items: { type: 'string' } },
      },
      additionalProperties: false,
    },
  },
  required: ['ok', 'problems'],
  additionalProperties: false,
}

/**
 * Pure validation entry used by the tool (and unit tests).
 * @param {string} block - the JSON text of an intelligent-ui block.
 * @returns {{ok:boolean, problems:string[], summary?:{nodes:number, types:string[]}}}
 */
export function checkBlock(block) {
  if (typeof block !== 'string' || block.trim() === '') return { ok: false, problems: ['block is empty'] }
  if (block.length > LIMITS.maxCodeBytes) return { ok: false, problems: ['block is too large (over ' + LIMITS.maxCodeBytes + ' bytes)'] }
  /* v0.15 — JSX-lite bodies are validated by compiling them first. */
  if (looksLikeJsx(block)) {
    const j = compileJsx(block)
    if (!j.ok) return { ok: false, problems: [j.reason] }
    return { ok: true, problems: [], summary: { nodes: countTree(j.tree), types: usedTypes(j.tree) } }
  }
  let value
  try { value = JSON.parse(block) } catch (e) { return { ok: false, problems: ['not valid JSON: ' + String(e && e.message || e)] } }
  if (value === null || typeof value !== 'object' || Array.isArray(value) || typeof value.type !== 'string') {
    return { ok: false, problems: ['missing a root object with a "type" string'] }
  }
  const problems = validateTree(value)
  if (problems.length) return { ok: false, problems }
  const unknown = usedTypes(value).filter(t => !TYPES.includes(t))
  if (unknown.length) return { ok: false, problems: unknown.map(t => 'unknown component type: ' + t) }
  return { ok: true, problems: [], summary: { nodes: countTree(value), types: usedTypes(value) } }
}

/**
 * Build the raw ToolDefinition for intelligent_ui_check. Plain object on
 * purpose: a third-party plugin cannot import `defineTool` from
 * `@deepseek-ai/dsh-tools`.
 */
export function checkToolDefinition() {
  return {
    name: CHECK_TOOL,
    description: 'Validate the JSON text of an intelligent-ui fenced block (a JSON component tree). '
      + 'Call it with the block body to get {ok, problems}; a valid block also returns a summary of its '
      + 'node count and component types. It does not modify anything.',
    parameters: CHECK_PARAMETERS,
    output: {
      schema: CHECK_OUTPUT_SCHEMA,
      render(_args, value) {
        if (!value || value.ok !== true) {
          const problems = (value && Array.isArray(value.problems)) ? value.problems : []
          return [{ type: 'text', text: 'intelligent-ui block INVALID:\n' + problems.map(p => '- ' + p).join('\n') }]
        }
        const s = value.summary
        return [{ type: 'text', text: 'intelligent-ui block valid' + (s ? ' (' + s.nodes + ' nodes; types: ' + s.types.join(', ') + ')' : '') + '.' }]
      },
    },
    execute(args) {
      return Promise.resolve(checkBlock(args && args.block))
    },
  }
}

/**
 * Register the prompt section, the validator tool and (v0.11) the Host
 * compile projection for the plugin's lifetime.
 *
 * The projection: on every committed `assistant/message` the Host finds the
 * ```intelligent-ui fences, compiles (parse + validate + node/type summary)
 * and stores the verdicts under the block id the Client fence computes.
 * The Client reads it with the slot standard prop `useProjection('intelligentUi')`.
 *
 * @param ctx - Host plugin context.
 */
export async function apply(ctx) {
  ctx.effect(() => ctx.systemPrompt.section({
    name: 'intelligent-ui:format',
    order: 4000,
    // FORMAT_GUIDE contains literal `{{ expr }}` examples for the model; without
    // this DSH's prompt-variable interpolation rejects them as malformed refs.
    interpolate: false,
    text: FORMAT_GUIDE,
  }), 'intelligent-ui: prompt section')
  ctx.effect(() => ctx.tools.register(checkToolDefinition()), 'intelligent-ui: check tool')

  /* v0.11 — the Host compile projection (sessionProjections unit). */
  const projections = ctx.sessionProjections
  if (projections && typeof projections.register === 'function') {
    try {
      await projections.register(intelligentUiProjection)
      ctx.logger?.info?.('intelligent-ui: compile projection registered (key intelligentUi)')
    } catch (e) {
      // A projection failure must not take the prompt section / tool down.
      ctx.logger?.warn?.('intelligent-ui: projection registration failed: ' + (e && e.message ? e.message : e))
    }
  }
}

export { intelligentUiProjection, PROJECTION_KEY }
