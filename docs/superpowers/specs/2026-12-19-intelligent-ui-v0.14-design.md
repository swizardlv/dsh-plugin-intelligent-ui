# dsh-plugin-intelligent-ui — v0.14 计划

> v0.13 = Js ↔ named scope 桥 + Button `set`。下一步：**更强表达式 helper**。

## 1. 问题

v0.7 的表达式语言只有 11 个 helper（len, String, Number, round, floor, ceil, max,
min, join, upper, lower）。模型算个「过滤 + 求和」「按价格排序」就只能手写
`items[0].price + items[1].price …`。没有 for-each 式的谓词/投影。

## 2. 新增 helper（`src/expr.js` + client 内联副本）

### 2.1 普通 helper（普通求值参数）

数组/对象：`sum(arr)`, `avg(arr)`, `first(a)`, `last(a)`, `slice(a, i, j?)`,
`reverse(a)`, `sort(a)`, `distinct(a)`, `includes(a, v)`, `indexOf(a, v)`,
`concat(a, b)`, `range(n)` / `range(a, b)`, `keys(obj)`, `values(obj)`

字符串：`split(s, sep)`, `replace(s, a, b)`（split/join 实现，不用正则）,
`startsWith(s, p)`, `endsWith(s, p)`, `trim(s)`

### 2.2 字符串 lambda helper（需要 scope）

语法：第二个参数是一段「lambda 字符串」：

```
filter(items, "x => x.price > 10")
map(items, "x => x.name")
find(items, "x => x.ok")
some(items, "x => x.price > 10")
every(items, "x => x.price > 0")
sortBy(items, "x => x.price")           // 升序
sortBy(items, "x => x.price", "desc")    // 降序
```

- `parseLambda(src)`：在 `=>` 处切 → 左 = 参数名（identifier），右 = 表达式 → `parseExpr`
- 不写箭头 → 参数名默认 `it`（`filter(items, "it > 4")`）
- `lambdaValue(lam, item, scope)`：`{...scope, [param]: item, it: item}` 求值
- 在 `evaluateAst` 的 `call` 分支里：名字在 `LAMBDA_HELPERS` 表里 → 走
  `lambdaHelper(name, ast.args, scope)`（保留未求值的 AST 参数）；否则走普通 `callHelper`
- `sortBy`：用 decorate–sort–undecorate 保稳定；`desc` 反向
- 非数组 / lambda 解析失败 → undefined（不抛）

## 3. 测试

`test/expr2.test.mjs`（8 个）：
- 数组 helper（sum/avg/first/last/slice/reverse/sort/distinct）
- 杂项（includes/indexOf/concat/range/keys/values）
- 字符串（split/replace/startsWith/endsWith/trim）
- lambda：filter/map/find/some/every + `it` 默认 + sortBy asc/desc + 坏 lambda 不抛
- host ↔ client 副本一致性
- 全量 **183** tests

## 4. 里程碑

| M | 内容 | 判据 |
|---|---|---|
| M1 | 本文件 | commit |
| M2 | expr.js + client 镜像 helper | 绿 |
| M3 | guide / README / CHANGELOG / 0.14.0 → tag + release → push | 远端 |
| M4 | 重载 → 验证 | GUI |
