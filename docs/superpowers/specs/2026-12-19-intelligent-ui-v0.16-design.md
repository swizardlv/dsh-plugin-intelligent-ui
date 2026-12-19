# dsh-plugin-intelligent-ui — v0.16 计划

> v0.15 = JSX-lite。这一版：**修 `Each` 里的 state 键冲突** + **格式 eval / token 测量**。

## 1. 修 bug：`Each` 的副本共享同一个 state 键

`bindNode` 给每个绑定后的节点 `out.__key = JSON.stringify(node)`（v0.7 引入，作为
state 哈希的键源）。`Each` 展开时每个 iteration 用的是同一个模板 node → `__key` 一模一样 →
`useCachedState` 的 key（`block|hash(__key)`）相同 → **Each 里的 Slider / Toggle / Tabs /
TextInput / Select 会共享一个 state**：拖第一个，所有副本一起动。

### 修法

- `bindNode(node, scope, keySuffix)`：Each 的每次 iteration 传 `suffix + '#' + i`（嵌套会累积
  `#0#1`），`out.__key = JSON.stringify(node) + suffix`
- 没有 Each 的树：suffix 为 '' → `__key` 与以前**完全一样**（旧的 localStorage / 内存缓存键不丢）
- `bindNodes` 也透传 suffix

### 顺带：`name` 支持模板（per-item named state）

`name: "n_{{ i }}"` 现在是合法的（校验接受含 `{{ }}` 的模板，走 `templateProblem`）。
bind 时 name 已按 v0.7 被 interpolate → 每个 item 名字不同（n_0, n_1 …）→ 各自的 named 状态。
运行时 guard：插值后的 name 必须是 identifier 且不在 DANGEROUS_KEYS，否则回落到 per-node 缓存。

校验上：`name` 从通用的 `{{ }}` 扫描里排除（已在 name 分支特殊处理）。host + client 两份同步。

## 2. 格式 eval + token 测量（gap 6）

`bench/format-eval.mjs`（`npm run format-eval`）：

- 语料 6 个（recipe / chart / table / tabs / each / form），每个同时给 JSX-lite + 由它编译的 JSON
- **正确性**：compileJsx → tree → JSON → `checkBlock` 全 accept（6/6）；另 5 个 invalid 输入
  必须被拒（5/5：bad tone、missing root、bad JSON、bad JSX close、unknown type）
- **token effort**：字符数 + 粗略 token（chars/4）对比 → 实测 compact JSON 1070 字符 vs
  JSX-lite 894 字符 → **JSX-lite 短 16.4%**（each 29.9%、recipe 19.3% …）
- 打印表格 + 汇总

## 3. 测试

- `test/each-state.test.mjs` 6 个：Each 的 `__key` 有 `#i` 后缀且互不相同；嵌套 Each 累积
  `#0#1`；无 Each 时 `__key` 与以前完全一致；state hash 互不相同；name 模板插值成
  `n_0/n_1/n_2`；坏模板 / 坏 name 被拒
- `test/parity.test.mjs` 加 name 模板 samples
- 全量 **199** tests

## 4. 里程碑

| M | 内容 | 判据 |
|---|---|---|
| M1 | 本文件 | commit |
| M2 | __key suffix + name 模板 | 绿 |
| M3 | bench/format-eval.mjs | 跑出数字 |
| M4 | README/CHANGELOG/0.16.0 → tag + release → push | 远端 |
| M5 | 重载 → 验证 | GUI |
