# dsh-plugin-intelligent-ui — v0.6 计划

> 按 gap-analysis 建议顺序：v0.5 做了 1（流式部分渲染）。**v0.6 = 2. 动作通道（action channel）**。

## 1. 问题

现在 `Button` 只是「本地计数」的演示，交互只改本地 state：模型写的 UI 没法让「点一下」真的触发
一个动作。OpenAI 文里的图有 "User interaction → Server action"：
"The code can also perform actions through a limited API."

## 2. v0.6 设计：`Button.action`

`Button` 节点新增可选 `action` 字段（纯 JSON，白名单，只能是这三种之一）：

| action | 字段 | 做什么 | 走的通道 |
|---|---|---|---|
| 发一条消息 | `{"prompt":"再详细解释第 2 点"}` | 把这句话当作**用户消息**发给 agent（`inputActions.setDraft(text)` → `inputActions.submit()`） | Client → Conversation 的输入通道 |
| 复制文本 | `{"copy":"…"}` | `navigator.clipboard.writeText(text)` | 浏览器 clipboard |
| 运行 DSH 命令 | `{"command":"/compact"}` | `ctx.remote.commands.execute(sessionId, line, [])` → Host 的 `commands` 服务（Host 往返） | **Host action** |

- 没写 `action` 的 Button 行为不变（本地计数演示）。
- **白名单**：`action` 只允许上面 3 个键之一且值是字符串（`action` 是 object）。其他键 →
  validateTree 报错（如 `$.children[0].action: unknown action`），不能渲染时执行。
- 点击反馈：按钮文字暂停在 "✓ 已发送 / 已复制 / 已执行"，1.5 秒内不可重复点击。
- 失败反馈：`role=status` 的小字（例如命令找不到 / 结果 ok=false）。
- 所有通道都需要在 `IntelligentUiFence` 的 props 里取：
  - `inputActions`（standardProps 里有）
  - `sessionId`（standardProps 里有）
  - `ctx.remote.commands.execute`（在 `apply(ctx)` 时把 ctx 存进模块级 `clientRuntime`）

## 3. 实现

### 3.1 client.js

- 新 `ActionsContext = React.createContext(null)`，值 = `{ inputActions, sessionId }`.
  `IntelligentUiFence` 建值 `useMemo(() => ({ inputActions: props.inputActions, sessionId: props.sessionId }), [...])`。
- `apply(ctx)` 里 `clientRuntime = { remote: ctx.remote }`；`Button` 用 `clientRuntime?.remote?.commands?.execute(...)`。
- `Button` 组件：
  ```js
  const action = node.action // validated shape
  onClick:
    if (!action) old counter
    if (action.prompt) → inputActions.setDraft(prompt); inputActions.submit()
    if (action.copy) → navigator.clipboard.writeText(copy)
    if (action.command) → clientRuntime.remote.commands.execute(sessionId, command, []).then(r => ok? msg : err)
  ```
- `validateTree`: `node.action` 必须 object，恰有 prompt|copy|command 之一（string，长度≤ 2000）。
  且只有 `Button` 类型才能有 action（可选：也可让别的类型有？——只 Button）。

### 3.2 无新 Host 服务

不新造 Remote namespace（typert 是生成代码）。`commands` 就是 DSH 现成的 Host 通道。

## 4. 测试

- validate：action 合法 / 多键 / 未知键 / 非字符串 → 报错。
- SSR：action Button 渲染（label），点击相关不能 SSR。用纯逻辑 `__test.applyButtonAction`? 
  把 action 执行的纯逻辑拆成可测函数（`runButtonAction(action, env)`）→ 用 stub env 断言调用。
- 用 stub 的 `inputActions.setDraft/submit`、`navigator.clipboard`、`remote.commands.execute` 测。
- parity：schema.js TYPES 不变， validate action 也需双份一致。

## 5. 里程碑

| M | 内容 | 判据 |
|---|---|---|
| M1 | 本文件 | commit |
| M2 | validateTree action 规则（client + src/schema 双份）| 绿 |
| M3 | Button action 执行 + ActionsContext | 绿 |
| M4 | README / CHANGELOG / 0.6.0 | — |
| M5 | 重载 → 验证 → tag v0.6.0 + release → push | 远端 |
