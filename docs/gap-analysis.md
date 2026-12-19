# Gap analysis: OpenAI Intelligent UI vs. this plugin (v0.4)

Source: OpenAI, *How we built Intelligent UI in ChatGPT* (Dec 18, 2026).

## What we have (v0.4)

- `conversation.chat.markdown.fence` layer (`key: 'intelligent-ui'`), 21 node types
  (20 data primitives + the `Js` sandbox node)
- `intelligent_ui_check` host tool, fence `title="…"` caption
- in-memory + `localStorage` interaction state (per sessionId + block)
- `Js` node: `<iframe sandbox="allow-scripts">` + CSP `default-src 'none'`, `ui.*` API
- system prompt section teaching the format

## Gaps (ordered by impact)

1. **Streaming render** — we fall back to the raw code block while `streaming`;
   ChatGPT renders from the first chunk (JSX auto-close, JS delimiters ahead of body,
   state preserved across streaming updates).
2. **JSX expressions instead of JSON** — no expressions, variables or callbacks in the
   tree; `Js` is vanilla DOM, not React, and doesn't share state with other primitives.
3. **Server-side compiler + early async** — no implicit closing, no early image/data
   prefetch from a tag as the model writes.
4. **Allowed actions / server action** — interactions only change local state; no path
   to invoke a host action from a button (DSH `action-cards` verbs could be borrowed).
5. **Security red-teaming & perf** — no automated red-team (CSP/sandbox/size limits only);
   no profiling; no inline-HTML escape hatch with shared styles.
6. Smaller: platform-native renderers (Web only), no model-format eval, no token-effort
   measurement, more primitives (charts, diagram…).

## Suggested order

1. streaming partial render; 2. action channel; 3. host compiler + async prefetch;
4. a simplified expression layer; 5. an eval for format correctness/usage.
