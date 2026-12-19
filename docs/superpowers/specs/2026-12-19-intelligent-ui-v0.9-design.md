# dsh-plugin-intelligent-ui — v0.9 计划

> v0.5 流式 → v0.6 action 通道 → v0.7 表达式层 → v0.8 Chart + 预取。
> **v0.9 = 输入原语（TextInput / Select）+ 安全红队加固。**

## 1. 问题

- 表达式层（v0.7）里的 `name` 绑定目前只支持 Slider / Toggle / Tabs（都是「选数值」的）。
  **没有文本输入**：没法做「输入关键词 → 立刻显示匹配结果」这一类交互。
- gap-analysis 第 5 条「Security red-teaming & perf」还没做。审一遍发现：
  `vars` 的 `Object.assign` 会被 `${"__proto__"}` 键改掉 scope 的原型；
  `name: "__proto__"` 能通过 identifier 校验。

## 2. 新输入原语

### `TextInput`

```json
{"type":"TextInput","name":"q","label":"关键词","placeholder":"输入…","value":""}
```

- 渲染一个 `<input type="text">`（label + htmlFor + aria-label）
- `value` 的活值绑到 `name` → `{{ q }}`、`when`、`Each` 都能读
- 字段：`label?` `value?` `placeholder?` `name?`

### `Select`

```json
{"type":"Select","name":"unit","label":"单位","options":["g","kg",{"label":"毫升","value":"ml"}],"value":"g"}
```

- `<select>` + `<option>`；`options` 必须是非空数组，元素为 string/number 或 `{label, value}`
- `value` 初始值 → 绑到 `name`

两者都加进 `NAMED_TYPES`（name 校验的合法类型表）与 `TYPES`，校验规则：
placeholder/value 必须文本；options 非空；option.value 必须文本。

## 3. 安全加固

- 新增 `DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype'])`
- `collectStaticVars` / `bindDeep` / `Each` 的 inner scope 合并：跳过这些键（不用 `Object.assign` 裸拷）
- 校验：`name` / `as` / `index` 不得是这三个（`must not be __proto__, constructor or prototype`）
- 新增 `test/inputs-security.test.mjs` 红队用例：
  - vars 里 `__proto__` 不污染 scope 原型
  - `name/as/index` 为危险键 → 校验拒绝
  - 60 层括号表达式 → 校验报错（不崩）
  - Table row 里的嵌套 `__proto__` 不污染 Object.prototype
  - 插值出来的字符串不会变 HTML（React 文本转义）
  - `Image src javascript:` / `data:text/html` 被拒

## 4. 测试

- `test/inputs-security.test.mjs`：12 个（TextInput / Select 校验 + SSR + 红队）
- `test/parity.test.mjs`：加 TextInput/Select/__proto__ samples
- 全量：**138** tests

## 5. 里程碑

| M | 内容 | 判据 |
|---|---|---|
| M1 | 本文件 | commit |
| M2 | TextInput / Select 组件 + 校验 + guide | 绿 |
| M3 | DANGEROUS_KEYS 加固 + 安全红队测试 | 绿 |
| M4 | README/CHANGELOG/0.9.0 → tag + release → push | 远端 |
| M5 | 重载 → 验证 | GUI |
