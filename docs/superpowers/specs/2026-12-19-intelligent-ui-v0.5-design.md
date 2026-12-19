# dsh-plugin-intelligent-ui — v0.5 计划

> v0.1 fence 层 + 原语；v0.2 校验工具 + 原语 + meta；v0.3 Js sandbox；v0.4 localStorage 持久化。
> **v0.5：流式部分渲染 —— 「边流边看」（文章里最大的那条差距）。**

## 1. 问题

现在 `streaming === true` → 直接 `return children`（整块代码块）。所以模型写一个较长的
`intelligent-ui` 块时，用户先看到一大段原始 JSON，直到流结束才出现组件。

OpenAI 文章："You can see and use an answer as it streams."（JSX 自动闭合 / JS 分隔符前置 /
流式更新保留 state）。

## 2. 设计

### 2.1 部分 JSON 修复：`src/partial.js`

`parsePartialTree(text)` → `{ok:true, tree}` 或 `{ok:false, reason}`。

算法（一次扫描 + 候选切点）：

1. 扫描字符串，跟踪：是否在字符串里（含转义）、括号栈（`{`/`[`）。
2. 记录候选切点：在每个「已完成的值之后」的地方（深度 > 0 的数组/对象成员边界）。
3. 从最靠后的候选切点往前试：`text.slice(0, cut)` → 补上未闭合的字符串引号 → 去掉尾随逗号 →
   按栈补齐 `}` / `]` → `JSON.parse`。第一个解析成功且 `validateTree` 通过的就是结果。
4. 最多回溯 ~2000 字符的候选，避免 O(n²)。
5. 都不行 → `{ok:false}` → 调用方继续用 `children`（原始代码块）。

例子：
```
{"type":"Stack","children":[{"type":"Heading","text":"Recipe"
  → {"type":"Stack","children":[{"type":"Heading","text":"Recipe"}]}
```

补充规则：
- 中间截断产生半截字符串值（`"text":"Re`）→ 先按「补引号」试；不行就退到上一个切点。
- 半截的 `type` 值（`"type":"Hea`，未知类型）→ 部分渲染时也会显示 unknown 占位；可接受
  （下一个 chunk 就变成 Heading）。可加：仅当已知类型才渲染，否则该节点先跳过。→ 用简单做法：
  validate 之后把未知 type 的节点在流式时当作占位显示（现有逻辑）。

### 2.2 fence 组件

```js
const parsed = useMemo(() => (streaming ? parsePartialTree(code) : parseTree(code)), [code, streaming])
if (parsed === null) return children
if (!parsed.ok) {
  if (streaming) return children   // 还没凑出任何可渲染的子树
  ... reason note ...
}
render tree ...
```

即：流式中若部分解析成功 → 立即渲染（和最终渲染同一条路径）；否则 `children`。

### 2.3 ★ 流式中的 state 身份（文章的那条要求）

`BlockContext` 的 `block` 现在 = `hashText(code)` —— 每来一个 chunk 都变 → 状态键（`block|nodeHash`）
每 chunk 都变 → 用户中途拖滑块写的 cache 在下一 chunk 找不到，回到默认 → "snap back"。

修正：**稳定块 id = hashText(code 的前 120 个字符)**（`blockIdOf(code)`）。流式中前缀不变 →
同一 id；流结束后前缀同样 → id 不变 → 状态连续。

- `blockIdOf(code)` = `hashText(String(code).slice(0, 120))`。
- `blockHash(code)` 保留原名/签名（= 全量 hash），用于测试里"最终块"的键；v0.5 起 fence 用 blockIdOf。
- 代价：两个"前 120 字符相同"的块共享状态（v0.4 中「完全相同」也共享 → 语义一致）。
- 兼容：v0.4 存下的 key 是 full hash → v0.5 读不到（一次性）。可接受并在 CHANGELOG 注明。

### 2.4 测试

- `test/partial.test.mjs`：
  - 切在字符串中间 / 逗号后 / 括号后 / `:` 后 等各种 prefix → 与期望的子树一致。
  - 完整 text 走 parsePartialTree -> 与 parseTree 同结果。
  - 无效前缀（`{"type":`）→ ok:false。
  - 不完整 text 很长（>32KiB 前）→ ok:false / 走原 fallback。
  - 与 client 内联的 parity。
- SSR：`streaming:true` 传一个半截 code → 应渲染（而不是 FALLBACK）；完全无效仍 FALLBACK。
- `blockIdOf`：流式前缀相同 → id 稳定；state 键在两次（不同 code）间相同。
  - 用 `useCachedState` 的 key 公式断言：blockIdOf(partial)+'|'+nodeHash == blockIdOf(final)+'|'+nodeHash。

### 2.5 文档

README (en/zh) 加 v0.5 段；CHANGELOG 加 v0.5；版本 0.5.0；FORMAT_GUIDE 不需要改。

## 3. 里程碑

| M | 内容 | 判据 |
|---|---|---|
| M1 | 本文件 | commit |
| M2 | src/partial.js + tests | 绿 |
| M3 | client.js 接入 parsePartialTree + blockIdOf | 绿 |
| M4 | README/CHANGELOG/0.5.0 | — |
| M5 | DSH NEXT 重载 → cordis_inspect → commit push | 远端 |
