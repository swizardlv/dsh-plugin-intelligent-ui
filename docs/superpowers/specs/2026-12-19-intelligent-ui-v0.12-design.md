# dsh-plugin-intelligent-ui — v0.12 计划

> 客户反馈：「实现丑」。同时问：那两条还没做到的格式能力（任意 JSX+JS / 内联 HTML 兜底）
> 还能不能提高。
> **v0.12 = 视觉重做（class 样式层 + 对齐 DSH 的字号/token）+ `Html` 逃生舱。**

## 1. 为什么丑（诊断）

- 每个原语都是**内联 style 对象**：没有 hover / focus / active，按钮像方框，checkbox 是原生方块。
- 字号是写死的 13px；DSH 的正文是 `var(--dsh-content-font-size, 14px)` —— 用户调字号我们不变。
- 文字颜色：`Text` 用的是 secondary 色（整块发灰）。
- 没有间距 / 圆角 / 层级系统；Card -border 0.5px、padding 随手写。
- Slider 还是浏览器默认蓝色；Chart 没有网格线；表头没层次。

## 2. 设计层（v0.12）

- `IUI_CSS`：一张 class 样式表（`.iui-root`, `.iui-btn`, `.iui-slider`, …），
  由 `StyleLayer` 在每个 block 的 root 里以 `<style data-intelligent-ui="style">` 输出（SSR 也有）。
- 所有原语改成 `className`（静态样式走 class）＋保留少量 inline 动态样式（如 gap / width %）。
- 关键改动：
  - 根：`font-size: var(--dsh-content-font-size, 14px)`、`line-height: 1.6`、`color: label-primary`
  - Heading: h1 20 / h2 17 / h3 15，600，letter-spacing -0.01em
  - Text：primary 色（不是 secondary）
  - Card：`1px border-l1` + `--dsw-radius-lg` + `--dsw-elevation-panel`
  - Callout / Badge：`--iui-tone`（custom property）+ `color-mix()` 的 tone 色底
  - Table：外框圆角 + 表头 12px secondary + 行 hover 底色（interactive-bg-hover）
  - Button：hover / active / focus-visible（`--dsw-focus-ring-color`）、过渡
  - Toggle：变成 switch（appearance:none + ::after 圆点）
  - Slider：`accent-color: var(--dsw-alias-link)`
  - Tabs：底部 2px 主题色指示条 + hover
  - Progress/Bar：8px 圆角轨道 + 填充
  - Chart：0/50/100 网格（虚线）、line 图加 area（10% 透明度）+ 圆点描边、数据点描边
  - Js / Html iframe：`className=iui-iframe`（1px border-l1, radius md）
  - Code：`--dsw-alias-markdown-code-block` 背景
- 全部只用主题 token（测试仍校验无字面色）。

## 3. `Html` 逃生舱（内联 HTML）

```
{"type":"Html","html":"<p>hello</p>","height":180}
```

- 渲染 `<iframe sandbox="allow-scripts" srcDoc=…>`，CSP `default-src 'none'` +
  `style-src 'unsafe-inline'` + `script-src 'unsafe-inline'` + `img-src data: http: https:`
- 注入 `themeTokenSnapshot()`（`:root{--dsw-…}`）＋ `HTML_BASE_CSS`（h1/h2/h3/p/table/button/input/code…）
  ——「共享样式」的 DSH 版
- `height` 60–600 默认 160；`html` 非空 ≤ 32 KiB；`buildHtmlDocument(html, themeCss)` 导出给测试
- 校验进 validateTree（host + client 双份 parity）
- 有限度：sandbox 是 allow-scripts（与 Js 一样），没有 same-origin

## 4. 测试

- `test/design.test.mjs` 新增：样式层存在 / 只用 token / hover+focus 规则 / 原语用的 class /
  Html 校验 + SSR + height clamp + CSP + `buildHtmlDocument`
- `test/parity.test.mjs` 加 Html samples
- `test/client.test.mjs` 的 error-boundary 测试适配新的 children 顺序（StyleLayer 在第一个）
- 全量 165 tests

## 5. 里程碑

| M | 内容 | 判据 |
|---|---|---|
| M1 | 本文件 | commit |
| M2 | IUI_CSS + 原语 class 化 | 绿 |
| M3 | Html 节点 + 校验 + guide | 绿 |
| M4 | README/CHANGELOG/0.12.0 → tag + release → push | 远端 |
| M5 | 重载 → 截图 | GUI |
