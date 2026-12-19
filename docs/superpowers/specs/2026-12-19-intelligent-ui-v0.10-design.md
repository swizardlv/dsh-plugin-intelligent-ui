# dsh-plugin-intelligent-ui — v0.10 计划

> v0.5 流式 → v0.6 action → v0.7 表达式 → v0.8 Chart/预取 → v0.9 输入原语/安全。
> **v0.10 = perf：流式解析的「失败前缀 memo」+ `bench/perf.mjs` 基准。**

## 1. 问题（实测）

对流式块（`streaming: true`），每个 chunk 都跑一次 `parsePartialTree(code)`。
「有效」块很快：找到第一个候选 cut 就返回（200 节点块 / 271 chunk 共 ~25-30ms）。
但**无效**块（例如某节点 `tone: "purple"` 校验不过）时：候选循环从后往前最多试 400 个 cut，
每个都 `JSON.parse` + `validateTree`，全都失败 → 直到 `tryClosePrefix` 也失败。

实测（28KB / 300 节点 / 141 chunk，chunk 200 字符）：
- 修之前：**total 817ms，avg 5.8ms/chunk，worst 12ms/chunk**（主线程）
- 原因：每 chunk 重新试同一批旧候选 cut ——它们的候选文本和上一 chunk 完全相同，必然同样失败。

## 2. 修法：流式失败 memo（`lastFail`）

`parsePartialTree(text)` 失败时记住 `{ text, cutsCount }`（这一块的 cut 数量）。
下一次 chunk 的 text 如果 `startsWith(lastFail.text)`（流式必然是），那么前 `cutsCount` 个 cut
与上一块完全相同（同一段前缀文本 → 同一候选 → 同一验证结果）→ **只试新 cut**
（`freshFrom = max(from, memo.cutsCount)`）。

- 成功 → `lastFail = null`。
- 非前缀（比如另一块）→ memo 不适用，走原逻辑。
- 语义没变：同样的输入还是同一个结果（`test/partial.test.mjs` 有对照）。

实测（同一样本）：**total 107ms（−87%），avg 0.76ms/chunk，worst 2.0ms/chunk**。
有效块的流式路径 ~不变（24.9ms / 271 chunk）。

双份：`src/partial.js` 与 client.js 内联副本都改了（parity test 保持同步）。

## 3. 基准

新增 `bench/perf.mjs`（`npm run bench`）：
- 200 节点块的 `JSON.parse` / `parseTree` / `validateTree` / `bindNodes` 单项成本
- 4096 字符 chunk 的 valid 流式总时间
- **invalid 块**的流式总时间 / worst / avg（就是上面那个用例）
- 用 `__test.resetPartialFail()` / `getPartialFail()` 控制/读取 memo

## 4. 测试

- `test/partial.test.mjs` 追加 2 个 memo 用例：
  - 失败前缀记下 `cutsCount`；下一 chunk 的 memo 跟着更新
  - memo 不改变结果：每个前缀与纯解析器一致
- 全量 140 tests。

## 5. 里程碑

| M | 内容 | 判据 |
|---|---|---|
| M1 | 本文件 | commit |
| M2 | memo + bench | bench 数字变好；测试绿 |
| M3 | README/CHANGELOG/0.10.0 → tag + release → push | 远端 |
| M4 | 重载 → 验证 | GUI |
