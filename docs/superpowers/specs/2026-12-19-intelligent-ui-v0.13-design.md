# dsh-plugin-intelligent-ui — v0.13 计划

> v0.12 视觉重做 + Html 逃生舱。用户选了「先做 ① 跨原语 state 共享 + ② 声明式 set」。
> **v0.13 = Js ↔ named scope 桥 + Button 的 `set`。**

## 1. 跨原语 state 共享：`Js` 的 `ui.vars`

之前：`Slider/Toggle/Tabs/TextInput/Select` 的 `name` 值在 v0.7 的 named scope 里；
`Js` 的 iframe 里只有自己的一份 `ui.state`，两者不通。

v0.13 把 named scope 暴露进 iframe：

| iframe 内 API | 含义 |
|---|---|
| `ui.vars` | 当前 named scope 的快照对象（值变了会更新）|
| `ui.getVar(name)` | 读一个 named 值 |
| `ui.setVar(name, value)` | 写：postMessage → 父页面 `named.set(name, value)` → 其他原语 / `{{ }}` / `when` 跟着更新 |
| `ui.onVars(cb)` | 订阅：named scope 变了就 `cb(vars)` |

实现（client.js `Js` + `buildSandboxDocument(code, state, theme, vars)`，src/sandbox.js 同步）：
- srcdoc 里加 `var vars = <json>`（`<` → `\u003c`，跟 state 一样防 `</script>`）
- 父页面：`useContext(NamedContext).values` → 用 ref 给 srcdoc 初始快照（不因 named 变化重建 iframe）；
  `useEffect [namedVars]` + `iframe onLoad` → `postMessage({__intelligent_ui_host:true, type:'vars', vars})`
- iframe 监听 message（`__intelligent_ui_host === true`）→ 更新 `ui.vars` → 调 `onVars` 回调
- iframe `post({type:'setVar', name, value})` → 父页面校验 name（IDENT_RE / DANGEROUS_KEYS）+
  `validateSavedState(value)` → `named.set(name, value)`
- namedEnv 加了 `values`（整个 named 对象）与 `scope`（表达式用）

## 2. 声明式写：`Button.set`

```json
{"type":"Button","label":"+1 份","set":{"n":"n + 1"}}
```

- `Button` 新增可选 `set`: `{name: expression | JSON literal}`
- 点击 → 每个 key：string → `evalExpr(expr, scope)`；否则原样 literal → `named.set(name, value)`
- 所有表达式对**同一个（点击前的）scope 快照**求值（可交换 `{a:'b', b:'a'}`）
- 与 `action` 可同时存在（先 set 再 run action）；只有 set 时不再显示本地计数
- 渲染 `data-set="1"`
- 校验：只有 Button 可带；非空对象；键为 identifier 且非 `__proto__` 等；string 值要能 parse
  （`exprProblem`），否则必须是 number/boolean/null
- `applyButtonSet(set, named)` 纯函数导出（单测用）

## 3. 测试

- `test/bridge.test.mjs`（10 个）：
  - buildSandboxDocument 带 vars：`var vars = ...`、getVar/setVar/onVars、host 消息 listener
  - vars JSON 的 script 转义；host/client 两个 builder 带 vars 时一致；无 vars → `{}`
  - set 校验：合法、非 Button、空 set、坏键、坏表达式、dangerous key、非字面量
  - applyButtonSet：表达式求值、共享快照、危险键忽略、缺 named
  - Button 渲染 data-set
- `test/parity.test.mjs` 加 set samples
- 全量 175 tests

## 4. 里程碑

| M | 内容 | 判据 |
|---|---|---|
| M1 | 本文件 | commit |
| M2 | sandbox vars bridge + Js 接线 | 绿 |
| M3 | Button.set + 校验 + guide | 绿 |
| M4 | README/CHANGELOG/0.13.0 → tag + release → push | 远端 |
| M5 | 重载 → 验证 | GUI |
