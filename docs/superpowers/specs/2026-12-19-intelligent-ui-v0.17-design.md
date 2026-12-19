# dsh-plugin-intelligent-ui — v0.17 计划

> v0.16 = Each state 身份 + 格式 eval。这一版：**JSX-lite 的结构糖**（Tabs / Accordion）。

## 1. 问题

JSX-lite 能写 `<Tabs tabs={[...]} />`，但 `tabs` 的元素是 `{label, children}` 对象、
`children` 里还得塞节点树 —— 在 JSX 的 `{...}` 字面量里写不出来（只能拼 JSON 字面量）：

```jsx
<Tabs tabs={[{label:"A", children:[{type:"Text", text:"t"}]}]} />
```

Accordion 同样：`items={[{title, children}]}`。

## 2. 结构糖

```jsx
<Tabs>
  <Tab label="One"><Text>t</Text></Tab>
  <Tab label="Two">hi</Tab>
</Tabs>

<Accordion>
  <Section title="More"><Text>in</Text></Section>
  <Item title="Less">x</Item>
</Accordion>
```

- `<Tabs>` 的子元素全是 `<Tab label=…>` → `tabs: [{label, children}]`（`children` 缺省 `[]`）
- `<Accordion>` 的子元素全是 `<Section title=…>` 或 `<Item title=…>` → `items: [{title, children}]`
- `Tab` / `Section` / `Item` 是**结构包装**（STRUCT_WRAPPERS）：它们的纯文本子节点不再
  被抬成 `text` 字段，而是变成 `{type:'Text'}` 子节点（`<Tab label="A">hi</Tab>` → children:[Text hi]）
- 如果不全是包装元素（混了别的）→ 不转换 → 走 validateTree 报 `$.tabs: must be an array`
- 缺 label → validateTree 报 `$.tabs[0].label: must be a string or number`
- 属性形式 `tabs={[...]}` 照旧可用

## 3. 实现

- `src/jsx.js` 的 `compileJsx().element()`：children 处理之后加 transform；加 `STRUCT_WRAPPERS` 常量
- client.js 内联副本同步（parity 测）
- FORMAT_GUIDE 的 JSX-lite 段落补一句 sugar 说明

## 4. 测试

`test/jsx-sugar.test.mjs` 7 个：Tabs/Tab 编译、Accordion/Section+Item、空 Tab、属性形式仍可、
缺 label / 混排 拒绝、Tab 内嵌 Card、host↔client 一致。

全量 **206** tests。

## 5. 里程碑

| M | 内容 | 判据 |
|---|---|---|
| M1 | 本文件 | commit |
| M2 | jsx.js + client 镜像 | 绿 |
| M3 | guide / README / CHANGELOG / 0.17.0 → tag + release → push | 远端 |
| M4 | 重载 → 验证 | GUI |
