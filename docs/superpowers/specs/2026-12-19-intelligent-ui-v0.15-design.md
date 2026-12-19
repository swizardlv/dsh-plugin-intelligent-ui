# dsh-plugin-intelligent-ui — v0.15 计划

> v0.14 = 更全的表达式 helper。下一步：**JSX-lite 语法 + 编译**（接近 OpenAI 的 JSX 书写 +
> 隐式闭合）。

## 1. 问题

现在的 fence body 必须是 JSON 树。模型（和读过 OpenAI 文章的人）更熟 JSX：
`<Stack><Heading>还是全 JSON</Heading></Stack>`。JSON 嵌套引号/括号写起来啰嗦、易错。
v0.7 的表达式让普通文本有了 `{{ expr }}`，但整棵树的写法还是 JSON。

## 2. JSX-lite 语法

同一个 `intelligent-ui` fence：body 以 `<` 开头 → 走 JSX 编译器（否则 JSON 照旧）。

```
<Stack gap={10}>
  <Heading>Recipe for 7 bagels</Heading>
  <Slider name="n" label="Servings" min={1} max={12} value={3} />
  <Text>Flour: {n * 75} g</Text>
  <Callout tone="warn" when={n > 8}>A big batch.</Callout>
  <Each of={items} as="it"><Text>{it.name}</Text></Each>
</Stack>
```

- 元素名 = 组件 type；属性 = 字段
- `a="str"` → 字符串；裸属性 `a` → true；`a={...}`：
  - 是字面量（number / string / bool / null / `[...]` / `{...}`）→ 直接作为 JSON 值
  - 否则 `when` / `of` → 原表达式字符串；其它字段 → `{{ expr }}` 模板
- 文本子节点 → 该节点的 `text` 字段（Button → `label`）；
  文本和元素混写 → 文本变成 `{type:'Text', text}` 节点
- 文本里的 `{expr}` → `{{ expr }}`
- 元素子节点 → `children: [...]`
- 注释 `{/* … */}` 跳过
- `compileJsx(text)` → `{ok, tree}` 或 `{ok:false, reason}`（validateTree 在最后跑）

## 3. 隐式闭合（streaming）

`closeJsx(text)`：扫描时跟踪开标签栈；文本被切断在 `<...` 或 `{...}` 中间 → 丢掉那一段；
末尾把未闭合的标签按栈逆序补上 `</Tag>`。
`parsePartialJsx(text)` = closeJsx → compileJsx。
`parsePartialTree` 遇到 `looksLikeJsx(text)` 就走它；`parseTree` 也一样。

## 4. 接线

- `src/jsx.js`（Node ESM）+ client.js 内联副本
- client `parseTree(code)`: 开头的 `looksLikeJsx(code)` → `compileJsx(code)`
- client `parsePartialTree(text)`: 开头 `looksLikeJsx(text)` → `parsePartialJsx(text)`
- host `checkBlock(block)`（index.js）和 `compileBlock(code)`（src/compile.js）：
  JSX body 也接受 → compileJsx → summary（nodes/types）
- FORMAT_GUIDE 增加 JSX-lite 段落（示例）

## 5. 测试

`test/jsx.test.mjs` 10 个：looksLikeJsx、基本嵌套、`{expr}` 属性（字面量 vs 表达式）、
文本子节点（Button→label、混排）、错误（不匹配、trailing、validate 失败）→ reason、
closeJsx（切断的 tag / 表达式）、parsePartialJsx、host↔client 一致、client parseTree
在 JSX 上、host checkBlock/compileBlock。

全量 **193** tests。

## 6. 里程碑

| M | 内容 | 判据 |
|---|---|---|
| M1 | 本文件 | commit |
| M2 | src/jsx.js + client 内联 + 接线 | 绿 |
| M3 | FORMAT_GUIDE / README / CHANGELOG / 0.15.0 → tag + release → push | 远端 |
| M4 | 重载 → 验证 | GUI |
