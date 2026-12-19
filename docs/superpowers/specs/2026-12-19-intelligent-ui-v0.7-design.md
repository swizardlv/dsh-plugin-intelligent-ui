# dsh-plugin-intelligent-ui — v0.7 计划

> v0.5 = 1 流式部分渲染；v0.6 = 2 动作通道。**v0.7 = 4 轻量表达式层**（gap-analysis 的第 4 条；
> 第 3 条 host 编译器在 DSH 里没有可用的文本改写钩子，先跳过）。

## 1. 问题

目前树是「死」的：Slider / Toggle / Tabs 只是自己变，**没有任何东西能读它们**；
文本与结构也不能依数据变化 —— 没有条件、没有循环、没有插值。
比如「Survings 调到 7 → 面粉 525 g」这样的联动算不出来，只能写死。

## 2. 设计：`vars` / `{{ expr }}` / `when` / `Each` / `name`

全是 JSON 字段，仍然是**数据 only**（无 eval、无 Function，一个自写的小求值器）。

| 名字 | 位置 | 含义 |
|---|---|---|
| `vars` | 任意节点（通常是根） | 作用域对象，后代都能读：`{"type":"Stack","vars":{"n":3},"children":[…]}` |
| `{{ expr }}` | 任何字符串字段（Js.code 除外） | 插值。`"共 {{ n }} 份"` → `"共 3 份"` |
| `when` | 任意节点 | 表达式为 falsy → 该节点不渲染 |
| `Each` | 新节点类型 | `{of, as?, index?, children}`：对 `of` 数组的每项重复 children |
| `name` | Slider / Toggle / Tabs | 把它的**活值**绑进作用域（Slider→number, Toggle→boolean, Tabs→index）|

### 2.1 表达式语言

```
字面量:   123  1.5  "str"  'str'  true  false  null
路径:     n   a.b   a[0]   items.length
运算:     + - * / %    == != === !==    < <= > >=    && || !    cond ? a : b
小工具:   len(x)  join(arr, sep)  round(x)  floor(x)  ceil(x)  max(...)  min(...)
          upper(s)  lower(s)  String(x)  Number(x)
```

- 手写 tokenizer + Pratt parser + evaluator（`src/expr.js`，client.js 有内联副本 + parity 测试）。
- 缺失的路径 → `undefined`（不抛）；`{{ undefined }}` 渲染成空串。
- 语法错误在 **validateTree 阶段**就报出来（→ 整块回落成代码块并显示原因），不会进入渲染器。
- 字符串里 `{{ … }}` 的表达式也会在 validateTree 里解析校验（`Js` 的 `code` 跳过）。
- 长度上限 500 字符，嵌套深度 20。

### 2.2 绑定 pass（bindTree）

`IntelligentUiFence` 在 parse 之后、渲染之前跑一遍 `bindNodes(tree, scope)`：

- 计算 `scope = { ...collectStaticVars(tree), ...named }`
  - `collectStaticVars`：收集整棵树里的 `vars`（先父后子，深者胜）
  - `named`：命名交互值，`useState` 存在 fence 里（初始值来自 `readPersisted(sessionId, block + '|$named')`）
- 对每个节点：`when` 为假 → 丢掉；`Each` → 展开；其余字符串字段 → `interpolate`
- 绑定的节点对象带一个 `__key`（原始节点的 JSON 字符串）→ `nodeKey(node)` 用于 state 哈希，
  所以状态键跟 v0.6 **完全一样**（旧 localStorage / 内存缓存不丢）。

### 2.3 命名状态

- `Slider {name:"n"}` 的值 = `named['n']`（没写过 → 用 `node.value` 默认值）。
- `useNamedOrCachedState(node, fallback)`：有 `name` → 走 `NamedContext`（`get(name)`/`set(name, v)`）；
  没 name → 照旧走 `useCachedState`。
- `set(name, v)` → fence 的 `setNamed` → `scope` 变 → 整棵树重新 bind → `{{ }}` / `when` 都更新。
- 命名值持久化：`writePersisted(sessionId, block + '|$named', { … })`（跟 v0.4 同一个 storage）。
- 每个 named 也占一个「名字」：必须是 identifier（`^[A-Za-z_$][\w$]*$`），只允许 Slider/Toggle/Tabs。

## 3. 校验（host src/schema.js + client 内联，双份 parity）

- `when`: 非空字符串，`parseExpr` 成功
- `name`: identifier；只有 Slider/Toggle/Tabs 可以带
- `vars`: 必须是 object
- `Each`: `of` 必填（表达式）；`as` / `index` 可选 identifier
- 字符串里的 `{{ expr }}`: 解析失败 → `invalid expression: …`
- TYPES 增加 `Each`

## 4. 测试

- `test/expr.test.mjs`: 求值器（算术/比较/三元/成员/helper/报错）、interpolate、validation、
  host↔client 表达式 parity
- `test/ssr.test.mjs` 追加：`{{ }}` 插值、`when` 隐藏、`Each` 展开、非数组 Each 不炸、
  命名 Slider 的值进 scope
- `test/parity.test.mjs`: 加 v0.7 samples
- 会全绿：118 tests

## 5. 里程碑

| M | 内容 | 判据 |
|---|---|---|
| M1 | 本文件 | commit |
| M2 | `src/expr.js` + 内联副本 | 单测绿 |
| M3 | validateTree v0.7 规则 + parity | 绿 |
| M4 | bindNodes / named state / fence 接入 | SSR 绿 |
| M5 | FORMAT_GUIDE、README/CHANGELOG、0.7.0 | — |
| M6 | 重载 → 验证 → tag v0.7.0 + release → push | 远端 |
