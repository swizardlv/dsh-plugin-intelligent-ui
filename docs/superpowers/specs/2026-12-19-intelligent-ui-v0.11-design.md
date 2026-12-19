# dsh-plugin-intelligent-ui — v0.11 计划

> 前情：v0.5 流式、v0.6 action 通道、v0.7 表达式层、v0.8 Chart+预取、v0.9 输入原语+安全、
> v0.10 perf。gap-analysis 只剩第 3 条「server-side compiler + early async」。
> **v0.11 = 方案 A：Host 编译投影（`sessionProjections` unit + client `useProjection`）。**

## 1. 问题 / 现状

DSH 的 `assistant/message` 是 append-only 的 durable 事件，没有「在后端改写模型输出」的管道。
但 DSH 有 `sessionProjections`：**Host 把整条 session 事件流 fold 成一个值，Client 直接读**。
官方 `dsh-action-cards` 就用它（`actionCards` 投影）。fence 槽的 standardProps 里有
`useProjection: UseProjection`。

## 2. 设计

### 2.1 `src/compile.js`（Host 编译器，纯同步）

- `intelligentUiFences(text)` → 一段回答文本里的 ```intelligent-ui fence 体（行扫描：
  ```` ``` ```` / `~~~`，≤3 空格缩进，info string 里的语言词 = intelligent-ui（大小写不敏感），
  其他语言的 fence 跳过，未闭合的 fence 到文本尾）
- `compileBlock(code)` → `{ok, nodes?, types?, problems?}`：JSON.parse → validateTree → 汇总
  （和 `checkBlock` 同判；problems 截 8 条）
- `blockIdOf(code)` = `hashText(code.slice(0,120))` — **与 Client 的 blockIdOf 完全相同的 hash**
  → projection 与 fence 用同一个 block id 对上号
- `compileText(text)` → `{ [blockId]: record }`
- `messageText(message)` → assistant message 的 text blocks（reasoning 不读）
- **projection unit** `intelligentUiProjection`：
  - `key: 'intelligentUi'`, `stateVersion: 1`
  - state `{ blocks: { [blockId]: record } }`
  - `init: () => ({blocks:{}})`
  - `apply(state, event)`：只认 `assistant/message`（interrupted 的跳过）；扫 content 的 text blocks →
    `compileText` → merge 进 blocks（新对象，旧 state 不变）
  - `wire: { viewSchema, view: state => state, summary: false }`
  - `stateSchema` / `viewSchema`：`{ parse(v) => v }` 的极小 Zod 兼容对象（运行时只调 `.parse`；
    JSON 已经扁平可序列化）—— 不去 import zod

### 2.2 index.js

- `inject` 加 `'sessionProjections'`（`['systemPrompt','tools','sessionProjections']`）
- `apply` 变 `async`：原有两个 effect 之后 `await ctx.sessionProjections.register(intelligentUiProjection)`
  （失败则 `logger.warn`，不影响 section/tool）

### 2.3 client.js（消费编译结果）

fence 组件里（所有 hooks 都在 early return 之前）：

```js
const hostCompile = typeof props.useProjection === 'function' ? props.useProjection('intelligentUi') : undefined
const hostBlock = hostCompile && hostCompile.blocks ? hostCompile.blocks[block] : undefined
```

- 成功渲染的 div 上 `data-host-compiled="1"`（host 有 ok 记录时）
- 本地解析失败时：错误小字用 host 的 `problems`（前 3 条）代替本地单条 reason（更完整）
- 其余照旧（本地 parse 仍自己算；投影只是 host 侧的「编译结果」）

## 3. 测试

- `test/compile.test.mjs`（~20）：fence 扫描（tilde/title/未闭合/其它语言/空行）、compileBlock、
  blockIdOf 与 client 一致、messageText、fold（init/合并/不关心的事件/interrupted）、
  projection 形状、client 的 useProjection 读取（data-host-compiled、错误用 host problems、无关记录无影响）
- `test/host.test.mjs`：inject 列表 + `apply` 注册投影 + 注册失败不影响 section/tool
- 全量：157 tests

## 4. 里程碑

| M | 内容 | 判据 |
|---|---|---|
| M1 | 本文件 | commit |
| M2 | compile.js + index.js + client.js | 测试绿 |
| M3 | README/CHANGELOG/0.11.0 → tag + release → push | 远端 |
| M4 | 重载 → 看 projection 是否真的注册 / 有值 | GUI |
