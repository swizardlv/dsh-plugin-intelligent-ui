# dsh-plugin-intelligent-ui — v0.18 计划

> v0.17 = JSX-lite 结构糖。这一版：**更多原语 — Sparkline / Timeline / Link**。

## 1. 新增的三个原语

### `Sparkline`

```json
{"type":"Sparkline","values":[3,7,5,12],"height":40,"label":"trend"}
```

- 一个小型内联趋势线（无坐标轴）：`<svg viewBox="0 0 120 H">`，polyline + 淡色 area + 末点圆点
- `values: number[]`（有限数字，必填）、`height?`（24–120，默认 40）、`label?`（aria-label 前缀）
- `role="img"`，`aria-label="<label>: sparkline of N values"`
- css: `.iui-sparkline`

### `Timeline`

```json
{"type":"Timeline","items":[{"time":"09:00","title":"称量","text":"面粉 525 g"}]}
```

- `<ol class="iui-timeline">` → 每项 `<li class="iui-tl-item">`：圆点 `.iui-tl-dot`、`time?`、`title?`、`text?`
- 左侧有竖线（最后一个透明）、`<span aria-hidden>` 圆点
- 校验：`items` 数组，每项 object，time/title/text 必须是文本

### `Link`

```json
{"type":"Link","href":"https://example.com","text":"Example"}
```

- `<a class="iui-link" href target="_blank" rel="noopener noreferrer">text || href</a>`
- 校验：href 必须是 `http(s)://` 或 `mailto:`；`text?` 文本；`external?` boolean
  （`external: false` → 不带 target/rel）
- 颜色用 `--dsw-alias-link`，hover 下划线变粗

## 2. 接线（老步骤）

- `TYPES`（host src/schema.js + client）加三个；`schema.js` 和 client 各加 validation block
- `IUI_CSS` 加：`.iui-sparkline`, `.iui-timeline`, `.iui-tl-*`, `.iui-link`
- FORMAT_GUIDE 三条（在 Chart 后面）
- tests: `test/primitives2.test.mjs` 8 个 + parity samples
- CHANGELOG / README / spec / version 0.18.0

## 3. 测试

- Sparkline：跨校验；SSR（svg/polyline/circle/aria-label）；空 values 不抛
- Timeline：校验；SSR（ol + 每项 class + dot）
- Link：href 校验（javascript:/file: 拒绝）；SSR anchor/target/rel；text 缺省 = href
- host↔client 校验一致
- 全量 **214** tests

## 4. 里程碑

| M | 内容 | 判据 |
|---|---|---|
| M1 | 本文件 | commit |
| M2 | 三个组件 + 校验 + CSS | 绿 |
| M3 | guide / README / CHANGELOG / 0.18.0 → tag + release → push | 远端 |
| M4 | 重载 → 验证 | GUI |
