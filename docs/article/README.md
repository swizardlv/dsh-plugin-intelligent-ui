# Launch article — 「把 Intelligent UI 带进 DeepSeek Harness」

A standalone, self-contained launch post for the website. `index.html` + `bundle.js`
(React + the real `client.js` fence renderer) — every demo block on the page is a
live intelligent-ui block rendered by the plugin's own client code.

Open `index.html` in a browser. No server, no network.

## Rebuild

The page is generated from `demos.mjs` (the live demo blocks) by `build-page.mjs`:

```sh
cd docs/article
node build-page.mjs           # writes index.html from demos.mjs
bun build entry.js --outfile bundle.js --minify
```

`entry.js` bundles `../client.js` (as a string, `client-src.js`), React and
react-dom, and mounts every `[data-iui]` block on the page.
