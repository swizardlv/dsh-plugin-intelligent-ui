/**
 * Builds the HTML document that runs inside the `<iframe sandbox="allow-scripts">`
 * for a `Js` node. Pure string work → testable in Node; client.js carries an
 * identical inline copy (the Client bundle is one file).
 *
 * Security model:
 *  - The iframe has sandbox="allow-scripts" and NOTHING else (no
 *    allow-same-origin): the document gets an opaque origin, cannot reach
 *    the parent DOM, cookies or localStorage.
 *  - Its CSP is `default-src 'none'` plus inline style/script only: no
 *    network, no images, no frames.
 *  - The only channel to the host is postMessage; the host accepts messages
 *    only from this iframe's contentWindow and only `save` / `setHeight`.
 */

/** Maximum model-authored JS length. */
export const MAX_JS_BYTES = 64 * 1024
/** Maximum saved state (JSON text) accepted from the iframe. */
export const MAX_STATE_BYTES = 16 * 1024
/** Default / clamped iframe height. */
export const JS_HEIGHT = { min: 60, max: 600, default: 140 }

/** Escape text so it can sit inside a <script> block without closing it. */
export function escapeScript(code) {
  return String(code).replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--')
}

/**
 * Build the sandbox document.
 * @param {string} code - model-authored JS; it runs as a function body with one parameter `ui`.
 * @param {unknown} initialState - JSON value restored into ui.state.
 * @param {string} themeCss - `:root { --dsw-alias-...: ...; }` snapshot from the host page.
 * @returns {string} srcdoc HTML.
 */
export function buildSandboxDocument(code, initialState, themeCss = '', vars) {
  const stateJson = JSON.stringify(initialState === undefined ? null : initialState)
  // JSON inside a <script>: escape `<` so a string value can never close the tag.
  const safeState = stateJson.replace(/</g, '\\u003c')
  const varsJson = JSON.stringify(vars && typeof vars === 'object' ? vars : {})
  const safeVars = varsJson.replace(/</g, '\\u003c')
  return [
    '<!doctype html><html><head><meta charset="utf-8">',
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; img-src data:">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    '<style>',
    themeCss || '',
    'html,body{margin:0;padding:0;background:transparent}',
    'body{font-family:var(--dsw-font-family, system-ui, -apple-system, "Segoe UI", sans-serif);font-size:13px;line-height:1.6;color:var(--dsw-alias-label-primary, #111);}',
    '#app{padding:2px 0}',
    '*{box-sizing:border-box}',
    '</style></head><body><div id="app"></div>',
    '<script>',
    '(function(){',
    'var state = ', safeState, ';',
    'var vars = ', safeVars, ';',
    'var root = document.getElementById("app");',
    'function post(m){ try { parent.postMessage(Object.assign({__intelligent_ui: true}, m), "*") } catch (e) {} }',
    'var varListeners = [];',
    'var ui = {',
    '  root: root,',
    '  state: state,',
    '  vars: vars,',
    '  getVar: function(name){ return vars[name] },',
    '  setVar: function(name, value){ post({ type: "setVar", name: name, value: value }) },',
    '  onVars: function(cb){ if (typeof cb === "function") varListeners.push(cb); },',
    '  save: function(value){ post({ type: "save", value: value }) },',
    '  setHeight: function(px){ post({ type: "setHeight", px: px }) },',
    '};',
    'window.addEventListener("message", function(ev){ var d = ev.data; if (!d || d.__intelligent_ui_host !== true || d.type !== "vars") return; vars = d.vars || {}; ui.vars = vars; for (var i = 0; i < varListeners.length; i++) { try { varListeners[i](vars) } catch (e) {} } });',
    'window.ui = ui;',
    'try {',
    '  (function(ui){', escapeScript(code), '\n})(ui);',
    '  post({ type: "ready" });',
    '} catch (err) {',
    '  post({ type: "error", message: String(err && err.message || err) });',
    '}',
    '})();',
    '</script></body></html>',
  ].join('')
}

/**
 * Validate a state value coming back from the iframe: any JSON value, but
 * its serialized size must stay within MAX_STATE_BYTES.
 * @returns {{ok:true, value:unknown} | {ok:false, reason:string}}
 */
export function validateSavedState(value) {
  let text
  try { text = JSON.stringify(value) } catch (e) { return { ok: false, reason: 'state is not JSON-serializable' } }
  if (text === undefined) return { ok: false, reason: 'state is not JSON' }
  if (text.length > MAX_STATE_BYTES) return { ok: false, reason: 'state is too large (over ' + MAX_STATE_BYTES + ' bytes)' }
  return { ok: true, value: JSON.parse(text) }
}
