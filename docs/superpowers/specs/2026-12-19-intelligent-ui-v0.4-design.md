# dsh-plugin-intelligent-ui — v0.4 计划

> v0.1 fence + 原语；v0.2 校验工具 + 新原语 + meta 标题 + 内存 stateCache；
> v0.3 `Js` 节点（iframe sandbox 跑模型 JS）。
> v0.4：**状态真的留下来** —— 刷新页面/重开会话后，用户拖过的滑块、点过的计数还在。

## 1. 问题

v0.2/v0.3 的状态只存在内存 Map 里：**刷新页面就没了**。文章的 "local state" 说的是回答的本地
状态；对 DSH 用户来说，一个拖到 7 的滑块在刷新后回到 3，体验很怪。

## 2. 方案：浏览器 `localStorage`，按 sessionId + 块键隔离

- 键：`dsh-intelligent-ui:v1:<sessionId>` 一个 JSON object：`{ <blockHash>|<nodeHash>: value }`。
- fence 层的标准 props 里有 `sessionId`（`conversation.chat.markdown.fence` 的 `standardProps` 列出
  `sessionId: SessionId`）→ 组件把它放进 `SessionContext`，`useCachedState` / `Js` 用它。
- 读：`useState(init)` 的初值 = 内存 `stateCache` ?? `localStorage` 值 ?? 节点默认值。
- 写：`cacheSet` 时同步写 localStorage（try/catch，超 quota 就放弃）。
- 清理：每个 session 的 object 上限 200 条，超了删最老的 keys；整个 localStorage 条目上限 ~200 KiB。
- 不使用：`sessionProjections` —— 需要 zod 依赖 + 会话格式（规则禁止第三方写新事件类型）。
  localStorage 只影响这个浏览器，正好适合"组件交互状态"这种非权威数据。

## 3. 实现（全部在 client.js）

- `readSessionState(sessionId)` → object | {}（try/catch JSON.parse）。
- `writeSessionState(sessionId, key, value)` → 合并进 object、限制 200 条、setItem。
- `SessionContext = React.createContext('')`；`IntelligentUiFence` 用 `props.sessionId ?? ''` 提供。
- `useCachedState(block, node, initial)` → 加 `sessionId` 参数（from context）：先查 cacheGet，
  再查 localStorage；setter 同时写两处。
- `Js` 组件：`ui.state` 初值同理；`save` 时也写 localStorage。
- 状态键形如 `<blockHash>|<nodeHash>` —— 与 v0.2 的 cache key 一样（不带 session，因为
  localStorage 的 object 已按 sessionId 分开）。

## 4. 测试

- `localStorage` 是浏览器全局：把 ``globalThis.localStorage`` 换成内存 stub（node test 里）。
  - `readSessionState` / `writeSessionState` round trip + 200 条上限。
  - SSR：两次渲染同一个 block（有/无 localStorage 值）→ 初始值不同。
- 其它现有 67 个测试不允许坏。加 `test/storage.test.mjs`。

## 5. 不做

- 服务端持久化（跨设备）、sessionProjections。
- 自动清理过期状态（v0.5 可加 TTL）。

## 6. 里程碑

| M | 内容 | 判据 |
|---|---|---|
| M1 | 本文件 | commit |
| M2 | client.js: SessionContext + localStorage 读写 + useCachedState/Js 接入 | — |
| M3 | tests：storage.test.mjs（localStorage stub） | 绿 |
| M4 | README + 版本 0.4.0 + FORMAT_GUIDE 说明 | — |
| M5 | 安装重载、cordis_inspect 验活、commit push | 远端 |
