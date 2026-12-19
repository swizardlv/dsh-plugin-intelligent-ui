# dsh-plugin-intelligent-ui — v0.19 计划

> v0.18 = 更多原语。这一版：**a11y 扫尾**。

## 1. 审计发现（按影响）

| 问题 | 修法 |
|---|---|
| `Heading` 是 `div`，无 heading 语义 | 渲染真正的 `<h2>/<h3>/<h4>`（level 1→h2，2→h3，3→h4 —— 比页面 h1 低一级），保留 `.iui-h1/2/3` class |
| `Bar` 无角色/无读屏文字 | `role="meter"` + `aria-valuemin/max/now` + `aria-label="<label>: value of max"` |
| `Progress` 的 progressbar 没有可访问名 | `aria-label={label || 'progress'}` |
| `Toggle` 无 label 时无名字 | `aria-label={label || 'toggle'}`（已有 role=switch + aria-checked）|
| `Tabs` 的 tablist 没名字；只支持 ←→ | `aria-label=node.label || 'tabs'`；键盘加 **Home/End** |
| `Code` 是裸 `<pre>` | `<pre><code>…</code></pre>` |
| `Table` 的 th 没有 scoped header；无 caption | `<th scope="col">`；可选 `title?` → `<caption class="iui-table-caption">` |
| 根容器不是区域 | `role="group" aria-label={title || 'intelligent-ui'}` |
| focus 环只给了 input/select/btn/tab | 也加 `.iui-link`, `.iui-details summary`, `.iui-slider input`, `.iui-switch input` |
| 动画不考虑 reduced motion | `@media (prefers-reduced-motion: reduce) { .iui-root * { transition: none !important } }` |

## 2. 兼容测试

- `test/ssr.test.mjs` 的 Code 断言改成 `<pre><code>…</code></pre>`
- 新 `test/a11y.test.mjs` 7 个：heading 元素、meter、progress aria-label、toggle label fallback、
  tablist name + Home/End source 检查、pre>code + caption + scope、group role + CSS rules
- 全量 **221** tests

## 3. 文档

- FORMAT_GUIDE 的 Table 行加 `title?` 说明；README table 同样
- CHANGELOG / spec / README release notes；version 0.19.0

## 4. 里程碑

| M | 内容 | 判据 |
|---|---|---|
| M1 | 本文件 | commit |
| M2 | a11y 修改 | 绿 |
| M3 | README/CHANGELOG/0.19.0 → tag + release → push | 远端 |
| M4 | 重载 → 验证 | GUI |
