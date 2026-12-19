# dsh-plugin-intelligent-ui — v0.2 计划

> v0.1（已发布到 main）做了：`conversation.chat.markdown.fence` 的 `intelligent-ui` 层、
> 15 个原语、系统提示段、locale/icon/docs、33 个测试。
> v0.2 目标：给模型一个**闭环验证**、让组件**更完整**、让交互状态**能活过重渲染**。

## 1. v0.2 范围

| # | 特性 | 价值 | 风险 |
|---|---|---|---|
| 1 | **`intelligent_ui_check` Host 工具**：模型写完块前可以把它交给工具校验；返回 `{ok, problems}` | 闭合 feedback loop；模型不用猜为什么块渲染不出来 | 低（纯函数） |
| 2 | **新原语**：`List`、`Code`、`Progress`、`Accordion`、`Image`（http(s) 或 data:image URL 的 `<img>`） | 覆盖更多常见回答形态 | 低；Image 只渲染 URL，不读本地文件 |
| 3 | **`meta` 标题**：```intelligent-ui title="…" 的 info string 可给整块加标题条 | 帮用户理解这块是什么 | 低 |
| 4 | **交互状态跨重挂保持**：模块级 Map，以 `session 无关的 render key` 缓存 Slider/Toggle/Tabs 的值 | 滚动虚拟化、重挂后滑块不回弹 | 中：内存泄漏 → 设大小上限 |
| 5 | 文档/测试更新（README、FORMAT_GUIDE 提到工具与新原语） | — | — |

**不做（留给 v0.3）**

- iframe sandbox 跑模型 JS（需要独立的安全设计）。
- `sessionProjections` 持久化（需要 zod 依赖 + 涉及会话格式；v0.2 先用内存级 state）。
- Host 编译器 / 图片预取（需异步 host 任务，等 sandbox 方案定了再说）。

## 2. 设计

### 2.1 `intelligent_ui_check` 工具

- 名字：`intelligent_ui_check`，挂在 `ctx.tools.register(<raw ToolDefinition>)`。
- 参数：`{ block: string }` —— 就是 ```intelligent-ui 块体的原文（JSON 文本）。
- 返回：`{ ok: boolean, problems: string[], summary?: { nodes: number, types: string[] } }`。
- 三个错误类别：
  - `not valid JSON`
  - `missing a root "type"`
  - `… : <path>` （validateTree 的问题，最多 20 条）
- **实现不依赖 `@deepseek-ai/dsh-tools` 的 `defineTool`**（第三方插件的真实路径解析不到它）：
  直接写 ToolDefinition 对象：`{ name, description, parameters: <JSON Schema>, output: { schema, render }, execute }`。
- 与 client 的校验逻辑**同构**：`src/schema.js` 是纯 ESM 的 `validateTree/parseTree`。
  client.js 里的内联版本保留（client 是单文件，不能用相对 import）；
  用一个 parity 测试对同一批样例比对两边结论一致。
- 工具描述里附带一句：「在你准备写 ```intelligent-ui 块之前/之后都可以用它验证」。
  另外，FORMAT_GUIDE 里加一句提到这个工具的存在。

### 2.2 新原语

| type | 字段 |
|---|---|
| `List` | `items: (string \| {text, tone?})[]`, `ordered?: boolean` |
| `Code` | `text`, `lang?` — 等宽块（`--ds-font-family-code`） |
| `Progress` | `label?`, `value`, `max?` — 进度条（带 aria `role=progressbar`） |
| `Accordion` | `items: [{title, children}]` — 折叠面板（`<details>`） |
| `Image` | `src` (只允许 `https://`、`http://`、`data:image/`), `alt?`, `width?` |

### 2.3 `meta` 标题

fence 的 `meta` 是语言词后的字符串。约定：`title="…"` 或 `title=…`（无空格也可）。
组件顶层渲染一个标题条（13px 小字 + ‘intelligent-ui’徽标）。不认识/缺失就不渲染。
（meta 由 `MarkdownDelegateFenceInfo.meta` 传入，v0.1 的层已经拿到了，只是没用。）

### 2.4 交互状态跨重挂保持

- 模块级 `const stateCache = new Map()`，key = `idOf(props)`：

  `props.lang + '|' + (props.meta ?? '') + '|' + props.code` 的稳定 hash（简单 FNV-1a）。
- Slider/Toggle/Tabs 的 `useState` 初值从 cache 读；`onChange` 写入。
- 上限 200 条（LRU：Map 的插入序）——超过就删最早的。
- 意义：虚拟化列表滚出去再滚回来、React 重挂时，用户拖过的值还在。
- （页面刷新后丢失——这是有意的，避免污染持久存储。）

### 2.5 兼容性

- 旧块不受影响（新原语、meta 都是可选的）。
- FORMAT_GUIDE 增补：新原语一行、meta 写法一行、提到 `intelligent_ui_check`。

## 3. 测试

- `test/schema.test.mjs` — 纯 ESM 校验器（node import）。
- `test/parity.test.mjs` — src/schema.js 与 client.js 内联的 `validateTree` 对同一批样例结论一致。
- `test/ssr.test.mjs` — 新原语 SSR 显示、meta 标题、stateCache、a11y 检查。
- `test/host.test.mjs` — 工具注册（fake ctx.tools.register 捕获 definition：name/description/parameters/output/execute 正常）。

## 4. 里程碑

| M | 内容 | 判据 |
|---|---|---|
| M1 | 计划文档（本文件）| commit |
| M2 | src/schema.js + parity 测试 | 绿 |
| M3 | client：新原语 + meta + stateCache | 绿 |
| M4 | host：intelligent_ui_check 工具 + FORMAT_GUIDE 更新 | 绿 |
| M5 | 安装重载 → `cordis_inspect` 的 Tool.listTools 出现 intelligent_ui_check；slot 仍活跃 | — |
| M6 | README 更新 → commit → push | 远端 d7ab654.. |
