# dsh-plugin-intelligent-ui — v0.20 计划

> v0.19.1 = npm 元数据。这一版：**stale named values：用户输入在模型改选项时的保留 / 重选**。

## 1. 问题

用户在回答还没生成完（或生成完后的下一块）就动手：拖了 Slider、选了 Select、切了 Tabs。
模型接着把同一控件的选项改了（`options` 列表、Slider 的 `min/max`、Tabs 列表）。会发生什么？

v0.19.1 的现状（实测）：

| 场景 | 行为 |
|---|---|
| 同一个块、`name` 没变 | named scope 保留用户值（block 级 `useState`） |
| 用户选的值不在新 options 里（选 B，options 改成 [A, C]） | 值留在作用域里（`{{ pick }}` 仍是 B），但 `<select>` 找不到匹配就显示第一项 → 不一致 |
| Slider max 12→6（用户是 12） | 值保留 12；`<input type=range>` 被浏览器钳到 6，但数字还是 12 → 不一致 |
| Tabs 列表缩短 | `Math.min` 钳位显示，但存储的 index 还是旧的 |
| 未命名控件 | React 按位置复用状态：在前面插入一个新控件会继承旧状态 |

## 2. v0.20 的做法

**原则：不悄悄改用户的输入；值不再合法时保留它并明确请用户重新选择（aria-live）。**

- `staleNamedValue(node, value)`：
  - `Slider`：值不在 `[min, max]`（数值）→ stale
  - `Select`：值不在当前 `options` 的 value 集合里 → stale
  - `Tabs`：index 不在 `0..tabs.length-1` → stale
  - `Toggle` / `TextInput`：无域限制 → 从不 stale
- `staleNamedMessage(node, value)`：
  - Slider：`Range changed — 12 is outside 1–6. Please choose again.`
  - Select：`Options changed — "B" is no longer available. Please choose again.`
  - Tabs：`Tabs changed — please choose again.`
- `useNamedOrCachedState` 返回 `[value, setValue, stale]`（第三个值）。
- UI：
  - **Slider**：`aria-invalid` + `aria-describedby`，下方 `role="status"` 的 `.iui-stale` 提示
  - **Select**：stale 时显示一个 disabled 的占位 option「Please choose…」，select 的显示值为 `''`；选中任一合法 option → 清掉 stale
  - **Tabs**：`aria-describedby` 挂在 tablist 上，提示放在 tabpanel 后；点任一 tab → 清掉 stale
  - 消息节点：`<div id={noteId} role="status" className="iui-stale">`（role=status → aria-live polite）
- 值的存储不变：named scope 里仍是旧值，`{{ pick }}` 仍能读；用户重新选后更新为新值。
- **React key 改为节点身份**：`kids()` / Tabs 子节点 / Accordion 子节点 / 顶层 bound 都从 `key: i` 改成
  `(node.__key || '') + '|' + i` → 插入/删除兄弟节点时，未命名控件不再按位置继承旧状态；
  状态缓存 key（`block|hash(nodeKey)`）仍按节点 JSON 识别。重排后同一节点的 value 从 cache 回来。
- 新增 CSS `.iui-stale`。

## 3. 仍未做（后续）

- 「name 消失/改名 → 清掉旧 name 的残留」：named scope 里旧 name 的值仍会保留（`{{ n }}` 可能还读得到）。
  暂不改（`when` 隐藏的控件也会暂时不在 bound tree 里，简单清理会误删）。
- block id 变化（模型重写整块）时不重置 Fence 内的 `named` state（useState 只初始化一次）。
- 不自动重新提问：只有用户动手（选合法值）才清除 stale 提示。

## 4. 测试

`test/stale.test.mjs` 12 个（纯函数 + SSR：Select/Slider/Tabs 的 stale/valid、unnamed 不 stale、无 stale 时向后兼容）。
全量 221 → **233** tests。

另外用 Playwright 在真实 bundle 上实测：
- Select 选 B → options 改 [A,C] → 显示「Please choose…」，`aria-invalid=true`，`{{ pick }}` 仍是 B，提示出现；
  选 C → 提示消失，`{{ pick }}=C`。
- Slider 12 → max 6 → 提示 `Range changed — 12 is outside 1–6`；按 ← 到 5 → 提示消失。
- Tabs 选 c → 列表缩到 1 个 → 提示；点 a → 提示消失。
- 在未命名滑块前插入新滑块：新控件用自己的默认值（不再继承 8），旧滑块仍是 8。

## 5. 里程碑

| M | 内容 | 判据 |
|---|---|---|
| M1 | 本文件 | commit |
| M2 | client.js 实现 + tests | 233 绿 |
| M3 | README/CHANGELOG/0.20.0 → tag + release → 重载 | 远端 / GUI |
| M4 | npm publish 0.20.0 | registry latest |
