# dsh-plugin-intelligent-ui

[English](README.md) | 中文

给 DeepSeek Harness (DSH) 带来 **Intelligent UI** 回答格式。

模型写一个标着 `intelligent-ui` 的代码块，块体是一棵 JSON 组件树。DSH 在回答里把它渲染成可交互的
React 组件——堆叠布局、数值、表格、条形、标签页、滑块、开关——而不是显示原始代码。块还在流式输出时
显示普通代码块；块格式不对时也回落到普通代码块。

这是一个受 OpenAI [How we built Intelligent UI in ChatGPT](https://openai.com/index/how-we-built-intelligent-ui/)
启发的独立实现，与 OpenAI 无关。

[读介绍文章（中文，含可交互演示）](https://aiphayuan.com/blog/intelligent-ui/index.html)。

## 它做什么

- **Host 部分**（`index.js`）：注册一段 system prompt section（`intelligent-ui:format`，order 4000），
  教模型这个块的语法和可用的原语；外加 **`intelligent_ui_check`** 工具：模型把候选块的 JSON 文本交给它，
  得到 `{ok, problems}`（合法时还附节点数/类型摘要）。
- **Client 部分**（`client.js`）：在 `conversation.chat.markdown.fence` 插槽上注册一个 `key: 'intelligent-ui'`
  的层，解析块的 JSON 并渲染组件树。
- **安全**：块**只是数据**——没有 `eval`、没有 `new Function`、没有脚本。未知 type 渲染占位符。
  上限：32 KiB 代码、深度 24、300 个节点。
- **流式**：`streaming === true` 时显示普通代码块（`children`），块到达后出现组件。
- **失败提示**：落定的块不是合法 JSON 或不符合 schema 时，显示普通代码块并附带一行
  `role=status` 的原因（如 `not valid JSON`）。渲染期错误由 error boundary 捕获并回落到代码块。
  未知 `type` 显示灰色的 "Unknown component: X" 占位。
- **主题**：样式只用 `--dsw-alias-*` / `--dsw-radius-*` / `--dsw-font-family` token，自动跟随深色模式。

### 模型什么时候会用它？

插件启用后，Host 会为每个 session 注册两样东西：`intelligent-ui:format` 这段 system
prompt section 会被组装进系统提示词（`agent/pre-step` 时重建），`intelligent_ui_check`
也出现在模型的工具列表里。指南开头那句话告诉模型：只有当图表、对比或控件能让回答
比纯 Markdown 更清楚时，才用 `intelligent-ui` 块 —— 所以由模型按每次回答自行选择，
没有任何东西强制它调用。`intelligent_ui_check` 是可选的：模型可以在发出前用它检查
一个块是否合法。

## 块语法

````markdown
```intelligent-ui
{"type":"Stack","children":[
  {"type":"Heading","text":"7 个贝果的配方"},
  {"type":"Stat","label":"面粉","value":"525 g"},
  {"type":"Slider","label":"份数","min":1,"max":12,"value":7}
]}
```
````

| type | 字段 |
|---|---|
| `Stack` | `children`, `gap?` — 纵向堆叠 |
| `Row` | `children`, `gap?` — 横向一行 |
| `Card` | `title?`, `children` |
| `Heading` | `text`, `level?` (1/2/3) |
| `Text` | `text` |
| `Callout` | `tone?` (`info`/`ok`/`warn`/`err`), `text` |
| `Badge` | `text`, `tone?` |
| `Stat` | `label`, `value` |
| `KeyValue` | `items: [{k, v}]` |
| `Table` | `columns: string[]`, `rows: any[][]`, `title?` — caption |
| `Bar` | `label?`, `value`, `max?` |
| `Chart` | `kind?`（`bar`/`line`）, `values`, `labels?`, `max?`, `height?`, `unit?`, `label?` — SVG 图表 |
| `Sparkline` | `values`, `height?`, `label?` — 迷你趋势线 |
| `Timeline` | `items: [{time?, title?, text?}]` — 纵向时间线 |
| `Link` | `href`（http(s):// 或 mailto:）, `text?`, `external?` |
| `Slider` | `label?`, `value`, `min?`, `max?`, `step?`, `name?` — 可交互 |
| `Toggle` | `label`, `value?`, `name?` — 可交互 |
| `Tabs` | `tabs: [{label, children}]`, `name?` — 可交互 |
| `TextInput` | `label?`, `value?`, `placeholder?`, `name?` — 文本框，值绑到 `name` |
| `Select` | `label?`, `options`（string 或 `{label, value}`）, `value?`, `name?` — 下拉框 |
| `Button` | `label`, `action?` — 本地计数 / 动作按钮 |
| `Each` | `of`, `as?`, `index?`, `children` — 对数组每项重复 children |
| `List` | `items: (string \| {text, tone?})[]`, `ordered?` |
| `Code` | `text`, `lang?` |
| `Progress` | `label?`, `value`, `max?` |
| `Accordion` | `items: [{title, children}]` |
| `Image` | `src`（http(s):// 或 data:image/ URL）, `alt?`, `width?` |
| `Js` | `code`（原生 JS，≤ 64 KiB）, `height?` — 在 sandbox iframe 里运行 |
| `Html` | `html`, `height?`（60–600）— sandbox iframe 里的原始 HTML（逃生舱） |

## 安装

**DSH Desktop** —— 打开 **插件 → 添加插件 → 安装第三方插件**，填 npm 包
`@swizard/dsh-plugin-intelligent-ui`（支持 npm 包、Git 仓库和本地目录）。
也可以在插件市场（`dsh-market`，插件 → 插件市场）里搜到：已收录于
[awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) 的 `ui` 分类。

**DSH CLI** —— 官方 `dsh plugin` 命令，指定你的 profile：

```sh
dsh plugin --profile <profile> add @swizard/dsh-plugin-intelligent-ui
```

`<profile>` 是你运行的 profile（例如 `web`）；Desktop 的 profile 用应用内的插件页管理。

**npm** —— `npm install @swizard/dsh-plugin-intelligent-ui`
（[`@swizard/dsh-plugin-intelligent-ui`](https://www.npmjs.com/package/@swizard/dsh-plugin-intelligent-ui)）。
不带 scope 的 `dsh-plugin-intelligent-ui` 已被无关占位包占用，所以加了 scope。

**本地源码**（开发）—— 在 Plugins 页面把这个目录作为本地 bundle 添加，或者：

```
plugin_manager action: install_bundle target: /absolute/path/to/dsh-plugin-intelligent-ui
```

要求 DSH `^0.3.0-rc.3`（`dsh.engines.dsh`）。

## 开发

```
npm test       # node --test — 233 个测试：schema、parity、SSR、host + 工具、storage、partial、action、expr、chart、inputs-security、perf、compile、design、bridge、expr2、jsx、each-state、jsx-sugar、primitives2、a11y、stale
npm run check  # 语法检查 + 测试
```

## 许可

MIT —— 见 [LICENSE](LICENSE)。

## 版本历史

版本历史（最新的在前）。每个版本的详细说明见 [CHANGELOG](CHANGELOG.md)。

### v0.20 —— stale named values（选项改了，值失效时）

- 模型改了带 name 控件的选项 / 范围，而用户的值不再合法时：值保留（不悄悄替换），
  控件加 aria-invalid + aria-describedby + role="status" 的提示，请用户重选
- Select 显示 `Please choose…` 占位；拖动滑块 / 点 tab 后提示消失
- React key 改用节点身份（`__key|index`），插入兄弟节点不会再继承未命名控件的旧状态

### v0.19.1 —— npm 元数据

- npm: `@swizard/dsh-plugin-intelligent-ui@0.19.1`（scope 改名；去掉 `private`）
- 补上 `repository` / `homepage` / `bugs`，npm 登记能指回仓库

### v0.19 —— 可访问性扫尾

- `Heading` → 真正的 `<h2>/<h3>/<h4>`；`Bar` → `role="meter"`；`Progress` / `Toggle` 有
  aria-label；`Tabs` tablist 名字 + Home/End；`Code` = `<pre><code>`；
  `Table` `<th scope="col">` + 可选 `title?` caption；根 = `role="group"`
- CSS：link / summary / slider / switch 的 focus-visible；prefers-reduced-motion

### v0.18 —— 更多原语：Sparkline / Timeline / Link

- `Sparkline {values, height?, label?}` —— 迷你内联趋势线（无坐标轴）
- `Timeline {items: [{time?, title?, text?}]}` —— 纵向时间线（每项一个圆点）
- `Link {href, text?, external?}` —— http(s):// 或 mailto: 链接（默认新标签页）

### v0.17 —— JSX-lite 的 Tabs / Accordion 结构糖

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
- `<Accordion><Section title>…</Section></Accordion>`（Section 或 Item）→ `items: [{title, children}]`
- Tab / Section / Item 是结构包装 —— 它们的文本子节点变成 `{type:'Text'}` 节点
- `tabs={[...]}` / `items={[...]}` 属性形式照旧

### v0.16 —— Each 的状态身份 + 格式 eval

- **修复**：`Each` 模板的每次迭代共用一个 state key（`__key` 同一份 JSON）——Each 里的
  Slider 会让所有副本一起动。现在 `bindNode` 给 `__key` 加迭代路径后缀（`#0`、`#0#1`）；
  没有 Each 的树 key 不变。
- `name` 可以是模板：`name: "n_{{ i }}"` / `name: "n_{{ it.id }}"` → 每个 item 自己的 named 状态。
- `npm run format-eval`（`bench/format-eval.mjs`）：JSON↔JSX-lite 语料（6/6 通过、5/5 无效被拒）
  + token 对比 —— 语料上 JSX-lite 比 compact JSON 短 16.4%。

### v0.15 —— JSX-lite 语法

块体可以写 JSX 风格，不再非得是 JSON —— 同一个 fence，以 `<` 开头：

```
<Stack gap={10}>
  <Heading>Recipe for 7 bagels</Heading>
  <Slider name="n" label="Servings" min={1} max={12} value={3} />
  <Text>Flour: {n * 75} g</Text>
  <Callout tone="warn" when={n > 8}>A big batch.</Callout>
  <Each of={items} as="it"><Text>{it.name}</Text></Each>
</Stack>
```

- 组件名 = type；属性 = 字段：`a="s"` 字符串、裸属性 `a` = true、`a={...}` 是字面量
  （number / string / bool / null / `[...]` / `{...}`）否则当表达式（`when` / `of` 原样；
  其它字段变 `{{ expr }}` 模板）
- 文本子节点 → `text`（Button → `label`）；混排 → `{type:'Text'}` 节点
- **流式隐式闭合**：`closeJsx` 丢掉切断的 tag/表达式，按栈补上缺的 `</Tag>`
- host 的 `checkBlock` / `compileBlock` 也接受 JSX

### v0.14 —— 更全的表达式 helper

- 数组 / 对象 / 字符串：`sum() avg() first() last() slice() reverse() sort() distinct()
  includes() indexOf() concat() range() keys() values() split() replace() startsWith()
  endsWith() trim()`。
- 字符串 lambda：`filter(items, "x => x.price > 10")`、`map(items, "x => x.name")`、
  `find()`、`some()`、`every()`、`sortBy(items, "x => x.price", "desc")` —— 不写箭头时
  item 叫 `it`（`filter(items, "it > 4")`）。
- `range(n)` / `range(a, b)` 给 `Each` 生成列表。

### v0.13 —— Js ↔ named scope 桥 + Button `set`

- `Js` 的 iframe 拿到块的 named scope：`ui.vars`、`ui.getVar(name)`、
  `ui.setVar(name, value)`（写 named scope → 其他原语跟着变）、`ui.onVars(cb)`。
- `Button` 新增 `set: {name: expression | literal}` —— 点一下写 named scope：
  `{"type":"Button","label":"+1","set":{"n":"n + 1"}}`。表达式对块 scope 求值，
  literal 原样写入；可与 `action` 共存。

### v0.12 —— 视觉重做 + `Html` 逃生舱

class 样式表 `IUI_CSS`（每块一个 `<style data-intelligent-ui="style">`）取代零散的内联 style：
每个控件都有 hover / focus，字号跟 DSH 正文（`var(--dsh-content-font-size, 14px)`），
tone 色 Callout / Badge，圆角 Table + 表头 + 行 hover，switch 样式的 Toggle，主题色 Slider，
Chart 网格线 + area 填充。

新 `Html` 节点 —— 内联 HTML 逃生舱：`{"type":"Html","html":"<p>hi</p>","height":180}`
在 sandbox iframe（`allow-scripts`，CSP `default-src 'none'`）里渲染模型写的 HTML，
注入 DSH 主题 token 和一份小小的共享基础样式。

### v0.11 —— Host 编译投影（`sessionProjections`）

Host 现在会把每个已结算 `assistant/message` 里的 ```intelligent-ui 块编译一遍，
把结果作为 session projection 发布 —— `key: 'intelligentUi'`，视图
`{ blocks: { [blockId]: {ok, nodes?, types?, problems?} } }`（blockId 就是 fence
用的同一个前 120 字符 hash）。

- `src/compile.js`：`intelligentUiFences(text)`、`compileBlock(code)`、`compileText(text)`、
  projection unit `intelligentUiProjection`
- `index.js` 用 `ctx.sessionProjections.register(...)` 注册（`inject` 加 `sessionProjections`；
  `apply` 变 async）
- fence 通过 slot standard prop `useProjection('intelligentUi')` 读它：host 编过的块带
  `data-host-compiled="1"`；解析失败时若有 host 的 `problems` 就显示它

### v0.10 —— perf：流式失败 memo + 基准

**无效**块是贵的那种：以前每个 chunk 都重试最多 400 个已经失败过的候选 cut
（`JSON.parse` + `validateTree`）。`parsePartialTree` 现在记住失败前缀的 cut 数，
下一 chunk（同文本+更多）跳过这些 cut，只试新的。28KB 块：141 chunk 共 817ms → 107ms
（avg 5.8 → 0.76ms）。

`npm run bench` 跑 `bench/perf.mjs`：`parseTree` / `validateTree` / `bindNodes`
单项成本 + 有效/无效流式模拟。

### v0.9 —— 输入原语 + 安全加固

- **`TextInput`** —— `{"type":"TextInput","name":"q","label":"关键词"}`：文本框，活值绑到
  `name`（和 Slider 一样）——`{{ q }}`、`when`、`Each` 都能读。
- **`Select`** —— 下拉框：`options` 是非空数组，元素是 string 或 `{label, value}`。
- 两者加进 `NAMED_TYPES`（可以带 `name`），也加了校验。
- **安全**：`__proto__` / `constructor` / `prototype` 绝不拷进表达式 scope，
  也不能做 `name` / `as` / `index`（以前能通过 identifier 校验并改掉 scope 的原型）。
  红队测试：`test/inputs-security.test.mjs`。

### v0.8 —— Chart + 流式图片预取

- **`Chart`** —— 无依赖的 SVG 柱状（默认）/ 折线图：
  `{"type":"Chart","kind":"line","values":[3,7,5,12],"labels":["Q1","Q2","Q3","Q4"],"unit":"k"}`。
  `values` 是系列，`labels` 是 x 标签，`height` 120–320，`max` 是 y 轴上限。
  每个柱/点有 `<title>` tooltip，svg 是 `role="img"`。
- **流式图片预取** —— 块还在流式时，已解析出的部分树里的每个 `Image` src 就交给
  浏览器图片缓存（`new Image().src = url`）；块定稿前图片已在下载。去重（每页 ≤ 200 URL）。
- 修复：fence 里的 hooks 现在都在 early return 之前调用（流式块从解析不出到能解析时
  以前会破坏 React 的 hook 顺序）。

### v0.7 —— 表达式层（`vars`、`{{ expr }}`、`when`、`Each`、`name`）

树现在能「读数据」了：节点上写 `vars: {"n": 3}`，后代就能用 `"text": "共 {{ n }} 份"`
插值、`"when": "n > 8"` 隐藏节点、`Each {of:"items", as:"it", children:[…]}` 按数组每项
重复 children。`Slider` / `Toggle` / `Tabs` 带 `name` 时，它的**活值**会绑进作用域
（number / boolean / index）——拖滑块，文字跟着变。

表达式是一门很小的纯数据求值器：数字、字符串、`true`/`false`/`null`、`a.b` / `a[0]`、
`+ - * / %`、`== != < <= > >=`、`&& || !`、`cond ? a : b`，以及 `len() round() floor() ceil()
max() min() upper() lower() join() sum() avg() first() last() slice() reverse() sort()
distinct() includes() indexOf() concat() range() keys() values() split() replace()
startsWith() endsWith() trim() String() Number()`。字符串 lambda helper：
`filter(items, "x => x.price > 10")`、`map(items, "x => x.name")`、`find()`、`some()`、
`every()`、`sortBy(items, "x => x.price", "desc")`（不写箭头时 item 叫 `it`）。
没有 `eval`；语法错误在 validateTree 里报。

### v0.6 —— Button 动作通道

`Button` 可以带一个 `action` 对象，恰好以下之一：
`{"prompt":"…"}`（把这句话当作新的用户消息发出去）、`{"copy":"…"}`（复制到剪贴板）、
`{"command":"/name args"}`（经 `ctx.remote.commands.execute` 跑一条 DSH 会话命令，走 Host 往返）。
不写 `action` 的 Button 还是原来的本地计数演示。action 白名单由同一份 schema 校验。

### v0.5 —— 流式部分渲染（边流边看）

块还在流式输出时，不再显示原始 JSON：插件把截断的 JSON 修好（在最近的「已完成值」边界
关闭未闭合的字符串/括号），立刻渲染已经完整的部分；还凑不出可解析的子树时仍回落到代码块。
用于 state 的块 id 现在在流式期间是稳定的（`blockIdOf`：前 120 个字符的 hash）→ 流式中
拖过的滑块经过后续 chunk 和最终渲染后值仍在。

### v0.4 —— 刷新页面后状态还在

交互状态同时写进页面的 `localStorage`，按 `sessionId` + 块内容作键：刷新页面或重开会话后，
你拖过的滑块、Js 组件的 `ui.state` 都读回上次的值。存在 `dsh-intelligent-ui:v1:<sessionId>`
下（JSON object，每 session 最多 200 条，超了丢最老的）。存储失败（配额、隐私模式）会被吞掉——
内存缓存照常工作。这是按浏览器、按会话的，不跨设备同步。

### v0.3 —— 沙箱 JavaScript（`Js`）

`Js` 节点把模型写的 JS 放进 `<iframe sandbox="allow-scripts">` 里跑（不透明 origin —— 碰不到 DSH 页面、
cookie、存储），CSP `default-src 'none'`（无网络）。iframe 里只有一个 `ui` 对象：

| 成员 | 含义 |
|---|---|
| `ui.root` | 一个容器元素，往里放东西 |
| `ui.state` | 最后一次 `ui.save` 的值（没有则 `null`）|
| `ui.save(value)` | 保存 JSON 值（≤ 16 KiB），本块重挂后 `ui.state` 能读回 |
| `ui.setHeight(px)` | 请求宿主把 iframe 高度调成 px（60–600）|

```intelligent-ui
{"type":"Js","height":60,"code":"var b=document.createElement('button');b.textContent='Count: '+(ui.state&&ui.state.n||0);b.onclick=function(){b.textContent='Count: '+((ui.state.n=(ui.state&&ui.state.n||0)+1))};ui.save({n:0});ui.root.appendChild(b)"}
```

是原生 JS（不是 React/JSX）。iframe 内抛异常会在框下显示一行 `script error` 小字；回答其余部分不受影响。

### v0.2 —— 新增

- **校验工具** `intelligent_ui_check`（见上）。
- **块标题**：在 info string 里写 `title="…"` ——
  ```` ```intelligent-ui title="我的图表" ```` —— 会在块上方显示一行小标题。
- **交互状态跨重挂保持**：Slider / Toggle / Tabs 对同一块内容记住用户拖过的值（内存缓存，上限 200 条）。
