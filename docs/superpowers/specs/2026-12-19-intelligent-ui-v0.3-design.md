# dsh-plugin-intelligent-ui — v0.3 计划

> v0.1：fence 层 + 15 原语 + 系统提示。
> v0.2：`intelligent_ui_check` 工具、5 个原语、fence 标题、状态缓存。
> v0.3：**让模型写真正的 JS —— 在 iframe sandbox 里跑**（文章的 "JavaScript + JSX" 那一半）。

## 1. 为什么是 iframe sandbox

OpenAI 的 Intelligent UI 里，组件用 JavaScript 写交互（`useState`、回调）。v0.1/v0.2 只做了
"声明式 JSON 组件树"，交互靠内置原语。v0.3 把"模型写 JS"补齐，但绝不 `eval` 在主页面里跑：

- 主页面里 `eval` / `new Function` = 模型代码拿到 DSH 页面的全部权限（读 cookie、调 API）。**不做**。
- DSH 自带的 `dsh-client-script-realm` 明确写着 "Same-origin access is not hostile-code isolation" → 不用。
- 用浏览器原生 **`<iframe sandbox="allow-scripts">`**（**不给** `allow-same-origin`）：
  唯一的不透明 origin，碰不到父页面 DOM / cookie / localStorage；**CSP `default-src 'none'`** 封掉一切网络。
  这就是文章图的 "isolated runtime + host bridge + direct network request blocked"。

## 2. 节点类型：`Js`

```json
{ "type": "Js", "code": "const el = document.getElementById('app')\nel.innerHTML = '<button>点我</button>'\nel.firstChild.onclick = () => ui.save({ n: (ui.state.n||0) + 1 })", "height": 120 }
```

- `code`（必填 string，≤ 64 KiB）：模型写的 JS，在一个函数体里执行（参数 `ui`）。
- `height`（可选 number 60–600，默认 140）：iframe 的高度（px）。

**iframe 内可用的 `ui` API**（只有这些）：

| 成员 | 说明 |
|---|---|
| `ui.root` | iframe 内的容器 `<div>`（模型往里放 DOM） |
| `ui.state` | 上次 `ui.save` 的 JSON 值（没有则 `{}`）|
| `ui.save(value)` | 把 JSON 值交给宿主保存（宿主做大小校验 ≤ 16 KiB），**重挂后 `ui.state` 会拿到它**；**不触发持久化到磁盘** |
| `ui.setHeight(px)` | 可选：请宿主把 iframe 高度调成 px |

模型写 Vanilla JS：`document.createElement`、事件监听等都在 iframe 里，只影响它自己。

## 3. 实现

### 3.1 `src/sandbox.js`（Node 可测的纯字符串构造）

`buildSandboxDocument(code, initialJson) → html string`：

- `<!doctype html><meta charset="utf-8">`
- `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">`
- 基础样式（字体/颜色用宿主 theme 变量：宿主把 CSS 变量值以 :root{} 写进 srcdoc）
- `<div id="app" ...></div>`
- bootstrap script：定义 `ui`（root/state/save/setHeight），`postMessage({__intelligent_ui:true, ...}, '*')`
- 模型代码：`<script>;(function(ui){ ...code... })(window.ui)</script>` —— **code 里出现 `</script>` 必须转义成 `<\/script>`** 才能安全嵌入。

`isValidJsonValue(v)`：模型 `save` 的值要在宿主校验（JSON、≤ 16 KiB）。

### 3.2 `client.js` 的 `Js` 原语

- `function Js({ node })`：`useRef` iframe；`useState` 高度；`useMemo` srcdoc = buildSandboxDocument(...)；
  `useEffect` 监听 `window.addEventListener('message', ...)`：只接受 `event.source === iframeRef.current.contentWindow` 的消息；
  按 `type` 处理 `save`（校验 → `cacheSet` for state key）与 `setHeight`。
- iframe 属性：`sandbox="allow-scripts"`（仅此一项）、`srcDoc`、`style={{width:'100%', border:0}}`、`title`（a11y：`aria-label` = 'interactive script widget'）和 `ref`。
- state key 沿用 v0.2 的 `stateCache`：`blockHash(code) + '|' + hashText(JSON.stringify(node))` → `cacheGet` 作为初始 `ui.state`。**注意 `Js` 的 `node` 包含 `code`，所以 key 变了没关系**（代码变了状态重置是对的）。
- 错误：`iframe` 里的错误不会冒到父层；模型代码有错就在 iframe 里空着。可加一层超时提示？保持简单。

### 3.3 校验（src/schema.js 与 client.js 内联双份 + parity 测试）

- `Js.code` 必须是 string、非空、≤ 64 KiB；`height` 若在则必须是有限数字；clamp 到 60..600（在渲染处 clamp）。
- 宿主侧 `checkBlock`（src/schema.js）同样接受 `Js` 并校验 `code`/`height`。

### 3.4 提示词

FORMAT_GUIDE 加一行 `Js` 的说明 + 一个最小例子（告诉模型可用 `ui.root/ui.state/ui.save`，无网络、无 React）。

### 3.5 测试

- `test/sandbox.test.mjs`：文档含 CSP、`sandbox` 属性在 SSR 中为 `allow-scripts` 且不含 `allow-same-origin`；`</script>` 转义；`ui` API 存在；code 超长被拒。
- SSR：`Js` 渲染 `<iframe sandbox="allow-scripts" srcdoc=...>`。
- parity：新节点校验一致。
- host.test 的 TYPES 列表更新。

## 4. 不做（v0.4+）

- 持久化到磁盘的组件状态（现在是 `sessionProjections` 需要依赖 zod & 会话格式——评估后暂缓）。
- Host 异步编译/图片预取。
- iframe 内 React（JSX 编译）。

## 5. 里程碑

| M | 内容 | 判据 |
|---|---|---|
| M1 | 本设计文档 | commit |
| M2 | `src/sandbox.js` + tests | 绿 |
| M3 | `client.js` 的 `Js` 原语 + 校验 + parity | 绿 |
| M4 | FORMAT_GUIDE + README；版本 0.3.0 | — |
| M5 | 安装重载、cordis_inspect 验证、commit push | 远端 |
