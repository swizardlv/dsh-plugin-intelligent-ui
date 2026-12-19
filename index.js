/**
 * Host half of dsh-plugin-intelligent-ui.
 *
 * Adds one system-prompt section that teaches the model the
 * ```intelligent-ui fenced block: a declarative JSON component tree that the
 * client half (./client.js) renders as an interactive React component inside
 * the answer. The Host side does no rendering.
 */
export const inject = ['systemPrompt']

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

- Stack {children, gap?}: vertical stack
- Row {children, gap?}: horizontal row
- Card {title?, children}: bordered surface
- Heading {text, level?: 1|2|3}
- Text {text} — short paragraph
- Callout {tone?: "info"|"ok"|"warn"|"err", text}
- Badge {text, tone?}
- Stat {label, value}: one big number
- KeyValue {items: [{k, v}]}
- Table {columns: string[], rows: any[][]}
- Bar {label?, value, max?}: a proportional bar
- Slider {label?, value, min?, max?, step?}: interactive, local state
- Toggle {label, value?}: interactive checkbox
- Tabs {tabs: [{label, children}]}: interactive tab strip
- Button {label}: demo button with a local counter

Rules: the JSON must parse exactly as written (double quotes, no trailing
commas). Keep the block small — under 300 nodes and 32 KiB. Do not put
JavaScript in it: a block is data only. An unknown type shows a placeholder;
a malformed block or an unfinished stream shows the raw code block instead.`

/**
 * Register the prompt section for the plugin's lifetime.
 * @param ctx - Host plugin context.
 */
export function apply(ctx) {
  ctx.effect(() => ctx.systemPrompt.section({
    name: 'intelligent-ui:format',
    order: 4000,
    text: FORMAT_GUIDE,
  }), 'intelligent-ui: prompt section')
}
