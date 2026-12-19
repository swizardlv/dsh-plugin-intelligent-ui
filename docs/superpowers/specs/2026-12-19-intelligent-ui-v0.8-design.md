# dsh-plugin-intelligent-ui — v0.8 计划

> v0.5 流式部分渲染 → v0.6 动作通道 → v0.7 表达式层。
> **v0.8 = gap-analysis 第 3 条的「early async」 + 一个可视化原语 `Chart` + 一个 hook 顺序的修复。**

## 1. 问题

- gap 3 的「server-side compiler + early async」：DSH 没有把模型输出改写的现成管道，
  所以「编译器」跳过；但「**early async prefetch**」可以在客户端做：块还在流式时，
  已经解析出的（部分）树里的 `Image` src 就可以先放进浏览器缓存，等节点真正渲染时秒出。
- 图表是常见诉求，现在只能用一堆 `Bar` 凑；缺一个真正的图表原语。
- 顺带修复：`IntelligentUiFence` 里有 `if (...) return` 夹在 hooks 中间（v0.5 引入），
  当一个流式块从「还解析不出」变成「能解析」时 hook 数量变化 → React 的 hook 顺序规则被破坏。
  v0.8 把所有 hook 提到任何 early return 之前。

## 2. `Chart` 原语

```json
{"type":"Chart","kind":"line","values":[3,7,5,12],"labels":["Q1","Q2","Q3","Q4"],"unit":"k"}
```

| 字段 | 含义 |
|---|---|
| `values: number[]` | 系列（必填，有限数字）|
| `kind?: "bar" \| "line"` | 默认 `bar` |
| `labels?: (string\|number)[]` | x 位置的名字（与 values 同序）|
| `max?: number` | y 轴最大值（默认取 values 绝对值的最大）|
| `height?: number` | 120–320，默认 160 |
| `unit?: string` | 数值后缀（tooltip / max 标签）|
| `label?` | 无障碍 aria-label 前缀 |

- 纯 SVG 手写（无依赖）：`viewBox="0 0 400 H"`、`role="img"`；柱子每值一个 `<rect>`，
  线图 `<polyline>` + `<circle>`；每个元素内嵌 `<title>` 提供 tooltip 文案。
- 校验（host src/schema.js + client 内联）：`values` 必须是有限数字数组；`kind` 二选一；
  `labels` 文本数组；`max` 非负；`height` 有限数。
- `Chart` 进 `TYPES`（host + client），`FORMAT_GUIDE` 加一行。

## 3. 流式图片预取（early async）

`prefetchImages(tree)`（client.js）：深度遍历树（children / tabs / accordion items 的 children），
对每个 `Image` 节点的 `http(s)://` src 做 `new Image().src = url`。
- `prefetchedImages` 是模块级 Set（上限 200），同一个 URL 只预取一次。
- fence 里 `useEffect(() => { if (parsed.ok) prefetchImages(parsed.tree) }, [parsed])`。
  `parsed` 在 streaming 时来自 `parsePartialTree`（v0.5）→ 块还没写完，图片已经在下载。
- 注意坑：client.js 里组件 `Image` 与 DOM 的 `Image` 同名（同一 factory 作用域）→
  必须用 `globalThis.Image` 取构造器。
- SSR / 无 DOM 环境：`globalThis.Image` 不存在 → no-op。

## 4. Hook 顺序修复

旧代码：`useMemo` → `if (!parsed.ok) return …` → 又一批 `useMemo/useState` →
流式时 `ok:false → ok:true` 就「Rendered more hooks than during the previous render」。
新代码：所有 hook 无条件调用（`parsed.ok ? collectStaticVars(...) : {}` 等），
early return 只在 hook 之后。`staticVars`/`bound` 用 `useMemo` 保护 `parsed.tree` 的访问。

## 5. 测试

- `test/chart.test.mjs` 新增：Chart 校验、SSR（rect 数量 / polyline / circle / aria）、
  height clamp、prefetchImages（stub 全局 Image）与 SSR no-op。
- `test/parity.test.mjs`: 加 Chart samples。
- `test/client.test.mjs`: stub react 补 `useEffect`/`useRef`（fence 现在总调用）。
- 全量：125 tests。

## 6. 里程碑

| M | 内容 | 判据 |
|---|---|---|
| M1 | 本文件 | commit |
| M2 | Chart 组件 + 校验 + TYPES + guide | 绿 |
| M3 | prefetchImages + fence 重构 | 绿 |
| M4 | README/CHANGELOG/0.8.0 → tag + release → push | 远端 |
| M5 | 重载 → 验证 | GUI |
