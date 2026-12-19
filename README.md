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

## What it does

- **Host half** (`index.js`): registers one system-prompt section
  (`intelligent-ui:format`, order 4000) that teaches the model the block
  syntax and the available primitives, plus the **`intelligent_ui_check`**
  tool: the model passes the JSON text of a candidate block and gets
  `{ok, problems}` back (and a node/type summary when valid).
- **Client half** (`client.js`): registers a layer on the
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
| `Table` | `columns: string[]`, `rows: any[][]` |
| `Bar` | `label?`, `value`, `max?` |
| `Slider` | `label?`, `value`, `min?`, `max?`, `step?` — interactive |
| `Toggle` | `label`, `value?` — interactive |
| `Tabs` | `tabs: [{label, children}]` — interactive |
| `Button` | `label` — demo button with a local counter |
| `List` | `items: (string \| {text, tone?})[]`, `ordered?` |
| `Code` | `text`, `lang?` |
| `Progress` | `label?`, `value`, `max?` |
| `Accordion` | `items: [{title, children}]` |
| `Image` | `src` (http(s):// or data:image/ URL), `alt?`, `width?` |

### v0.2 additions

- **Validator tool** `intelligent_ui_check` (see above).
- **Fence title**: put `title="…"` in the info string —
  ```` ```intelligent-ui title="My chart" ```` — for a small caption bar.
- **Interaction state survives a remount**: Slider / Toggle / Tabs remember
  their value for the same block content in a bounded in-memory cache
  (200 entries). A page reload clears it.

## Install

From the Plugins page, add this directory as a local bundle, or:

```
plugin_manager action: install_bundle target: /absolute/path/to/dsh-plugin-intelligent-ui
```

Requires DSH `^0.3.0-rc.3` (`dsh.engines.dsh`).

> The npm name `dsh-plugin-intelligent-ui` is taken by an unrelated placeholder,
> so this package is published as `@swizardlv/dsh-plugin-intelligent-ui`.

## Development

```
npm test     # node --test — 50 tests: schema, parity, SSR, host + tool
npm run check  # syntax check + tests
```

## License

MIT — see [LICENSE](LICENSE).
