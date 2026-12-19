// Launcher for the article page: mounts the real intelligent-ui fence renderer
// (dsh-plugin-intelligent-ui/client.js) on every [data-iui] demo block.
import React from 'react'
import { createRoot } from 'react-dom/client'
import CLIENT_SRC from './client-src.js'

let captured
window.__ModuleLoader__ = { load(d) { captured = d } }
new Function(CLIENT_SRC)()
const mod = captured.factory((id) => {
  if (id === 'react') return React
  throw new Error('unexpected require: ' + id)
})
let Fence
mod.apply({
  slots: { inject: (_k, cb) => cb(), register: (_s, c) => { Fence = c } },
})

// A tiny stand-in for the DSH composer, so a Button `prompt` action has somewhere to go.
const sent = []
const inputActions = {
  setDraft(text) { sent.push(text) },
  submit() {
    const box = document.querySelector('[data-iui-sent]')
    if (box) {
      box.textContent = '↳ 作为用户消息发出：「' + sent[sent.length - 1] + '」'
      box.hidden = false
    }
  },
}

function mount(el) {
  const codeEl = el.querySelector('script.iui-source')
  const mountEl = el.querySelector('.iui-mount')
  if (!codeEl || !mountEl) return
  const code = codeEl.textContent.replace(/^\n+|\n+$/g, '')
  createRoot(mountEl).render(
    React.createElement(Fence, {
      code,
      streaming: false,
      meta: el.dataset.meta || '',
      children: null,
      sessionId: el.dataset.session || 'article',
      inputActions,
      useProjection: undefined,
    }),
  )
}

function mountAll() {
  for (const el of document.querySelectorAll('[data-iui]')) mount(el)
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountAll)
else mountAll()

window.__IUI__ = { Fence, React }
window.__IUI_ROOT__ = (el) => createRoot(el)
window.__IUI_ELEMENT__ = (code, streaming) => React.createElement(Fence, {
  code, streaming: !!streaming, meta: '', children: null, sessionId: 'stream-replay', inputActions,
})
