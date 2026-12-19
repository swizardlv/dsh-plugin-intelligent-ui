---
title: 把 Intelligent UI 做进 DeepSeek Harness
subtitle: 一个 intelligent-ui 代码块，从 JSON 组件树到可交互的 React 组件——v0.1 到 v0.19
template: doc
theme: blueprint
source: dsh-plugin-intelligent-ui v0.19.0
---

2026-12-18，OpenAI 发文介绍了 ChatGPT 的 Intelligent UI。这个插件把这套想法搬进了 DeepSeek Harness：
模型写一个 ```intelligent-ui 代码块，DSH 把它渲染成回答里的可交互组件 —— 表格、图表、滑块、按钮、表单。
从 v0.1 到 v0.19，同一个界面上长出了 29 个原语、表达式层、JSX-lite 和宿主编译投影。

## A 一个块，一棵树

一个 `intelligent-ui` 代码块，块体是一棵 JSON 组件树。v0.15 起也可以写 JSX-lite。

```intelligent-ui
<Stack gap={10}>
  <Heading>Recipe for 7 bagels</Heading>
  <Slider name="n" label="Servings" min={1} max={12} value={3} />
  <Text>Flour: {n * 75} g</Text>
  <Callout tone="warn" when={n > 8}>A big batch.</Callout>
</Stack>
```

- 渲染：`client.js` 在 `conversation.chat.markdown.fence` 插槽上注册一层，`key: 'intelligent-ui'`。
- 层收到 `{ code, streaming, meta, children }`。它解析块体，再递归渲染 React 原语。
- 坏块回落：`streaming` 时先显示普通代码块；落定后解析失败，显示原因小字。
- 29 个原语，全部只用 `--dsw-alias-*` 主题 token。

## B 一次渲染的路径

```flow LR
(模型回答) -> [intelligent-ui fence]
[intelligent-ui fence] -> [fence 层<br/>client.js]
[fence 层<br/>client.js] -> [parseTree / compileJsx]
[parseTree / compileJsx] -> [validateTree]
[validateTree] -> [bindNodes<br/>表达式求值]
[bindNodes<br/>表达式求值] -> [React 原语树]
```

Host 半（`index.js`）做三件事：

- `systemPrompt.section`：一段 `intelligent-ui:format` 说明，教模型这个格式。
- `intelligent_ui_check` 工具：模型把候选块交给它，得到 `{ok, problems}`。
- `sessionProjections`：`intelligentUi` 投影。它在 `assistant/message` 上 fold，编译每个块。

Client 用 `useProjection('intelligentUi')` 读投影，拿到 `{blocks: {blockId: {ok, nodes, types, problems}}}`。
块的 id 是块体前 120 个字符的 hash（`blockIdOf`），流式期间也稳定。

## C 三种写法

| 写法 | 例子 | 何时用 |
|---|---|---|
| JSON 组件树 | `{"type":"Heading","text":"hi"}` | 默认。数据可序列化，规则最清楚 |
| 表达式层 | `when: "n > 8"`、`{{ n * 75 }}` | 条件、插值、循环 |
| JSX-lite | `<Slider name="n" min={1} max={12} />` | 更省字符，块体以 `<` 开头 |

表达式语言是纯数据的：`vars` 管作用域，`when` 管显示，`Each` 管循环。
它带 `sum() map() filter() sortBy()` 等 helper，还有字符串 lambda：`sortBy(items, "x => x.price", "desc")`。
没有 `eval`。语法错误在 validateTree 阶段就报出来。

```chart bar unit=ch
        | JSON | JSX-lite
recipe  | 326  | 263
chart   | 144  | 125
table   | 88   | 85
tabs    | 110  | 107
each    | 167  | 117
form    | 235  | 197
```

六个语料块的字数对比：JSX-lite 平均比 compact JSON 短 16.4%。

## D 29 个原语

| 类别 | 原语 |
|---|---|
| 布局 | Stack, Row, Card |
| 文字 | Heading, Text, Callout, Badge, Stat, KeyValue, List, Code |
| 数据 | Table, Bar, Chart, Sparkline, Progress |
| 交互 | Slider, Toggle, Tabs, TextInput, Select, Button |
| 内容 | Image, Link, Timeline, Accordion, Html, Js |
| 逻辑 | Each |

`Chart` 是手写的 SVG 柱状图 / 折线图，带网格线和 tooltip。
`Sparkline` 是迷你趋势线。`Timeline` 是带圆点的纵向时间线。
`Js` 和 `Html` 走 `iframe sandbox="allow-scripts"`，CSP `default-src 'none'`。

## E 状态与交互

```flow LR
[Slider name=n] -> [named scope]
[named scope] -> [{{ n * 75 }} 文本]
[named scope] -> [when / Each]
[Button set] -> [named scope]
[Js ui.setVar] -> [named scope]
```

- 交互原语带 `name`，它的活值就进了作用域。`{{ n }}`、`when`、`Each` 都能读。
- 状态进模块内存缓存，也写 `localStorage`。按 `sessionId` + 块 id 存。
- `Button.action` 有三种：`prompt` 发一条用户消息，`copy` 复制，`command` 跑 DSH 命令。
- `Button.set` 是声明式写：`{"n":"n + 1"}`。点一下，named scope 里 `n` 加一。
- `Js` 的 iframe 能读和写这个作用域：`ui.vars`、`ui.getVar`、`ui.setVar`、`ui.onVars`。

## F 流式：边写边看

块还在流式时，块体是半截 JSON。插件把它修好，立刻渲染已经完整的部分。

- `parsePartialTree` 扫描块体，记住「已完成值」的切点，再补齐括号。
- 稳定块 id：取前 120 个字符的 hash。流式中拖过的滑块，不会回弹。
- v0.10 的修复：失败前缀的 cut 数会记下来。下一块不再重试旧候选。

```chart bar unit=ms
              | 修复前 | 修复后
无效块 28KB 总耗时 | 817  | 107
平均每 chunk     | 5.8  | 0.76
最差 chunk      | 12.0 | 2.0
```

有效块 200 节点 / 271 chunks：总 24ms，平均 0.11ms。

## G 从 v0.1 到 v0.19

```timeline v
v0.1 | fence 层 + 15 原语
v0.3 | Js 沙箱 iframe
v0.5 | 流式部分渲染
v0.6 | Button 动作通道
v0.7 | 表达式层
v0.8 | Chart + 图片预取
v0.11 | Host 编译投影
v0.12 | 设计重做 + Html 兜底
v0.13 | 跨原语 state 共享 + Button set
v0.15 | JSX-lite 语法
v0.17 | Tabs / Accordion 结构糖
v0.18 | Sparkline / Timeline / Link
v0.19 | a11y 扫尾
```

## H 质量底座

```limits
块体大小 | 32 / 32 | KiB
节点数 | 300 / 300
嵌套深度 | 24 / 24
```

- 221 个测试，`node --test`。有 parity 测试，保证 Host 和 Client 两份校验一致。
- 安全红队：`__proto__` 这类键绝不进作用域；`javascript:` 的链接和图片源被拒。
- `npm run bench` 测性能；`npm run format-eval` 对比 JSON 和 JSX-lite 的 token。
- 格式 eval 实测：JSX-lite 比 compact JSON 短 16.4%（6 个语料块）。
