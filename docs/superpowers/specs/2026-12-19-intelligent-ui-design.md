# dsh-plugin-intelligent-ui — 实现计划

> 目标：在 DeepSeek Harness (DSH) 里用插件复刻 OpenAI 的 **Intelligent UI** 回答格式：
> 模型在回答里写一个 ```intelligent-ui 代码块（声明式 JSON 组件树），DSH 把它渲染成可交互的 React 组件。
>
> 基线：DSH 0.3.0-rc.3（`cordis_inspect` `Runtime.getVersion`）。
> 依据：[intelligent-ui-in-dsh 调研](../…) — 核心扩展点是
> `conversation.chat.markdown.fence`（hoc，按 `fence.lang` 分发，带 `streaming`）。

## 0. 范围与不做的事

**做（v0.1 MVP）**

- `conversation.chat.markdown.fence` 的 `key: 'intelligent-ui'` 层：解析 `code` 的 JSON，
  递归渲染一组原语组件；`streaming` 或 JSON 无效时回落到默认的代码块（`children`）。
- 一组小而全的原语：布局（Stack / Row / Card）、文本（Heading / Text / Callout / Badge）、
  数据（Stat / Table / Bar / KeyValue）、交互（Slider / Stepper / Button / Toggle / Tabs）。
- Host 侧 `ctx.systemPrompt.section()`：教模型 ```intelligent-ui 的语法和何时使用。
- 插件展示元数据：locale en/zh、icon、docs/DETAIL.md + preview.svg、README。
- 单元测试（Node 内置 `node:test`，纯解析/树校验，不依赖浏览器）＋ JS 语法/manifest 校验。
- 本地安装到当前 desktop profile，实测在新会话里渲染出来。

**不做（v0.1）**

- 不做 `eval` / `new Function` / 任意 JS 执行（安全边界 → iframe sandbox 是 v0.2 的事）。
- 不做 Host 编译器 / 服务端异步（图片搜索等）→ v0.2。
- 不做 `conversation.chat.node` 新 Chat 行 → 用 fence 就够。
- 不做状态持久化（只用 React 本地 state）→ v0.2 可走 `sessionProjections`。

## 1. 仓库结构

```
dsh-plugin-intelligent-ui/
├── LICENSE                      # 已有 MIT
├── README.md  README.zh.md
├── package.json
├── cordis.patch.yml
├── index.js                     # Host side: systemPrompt.section
├── client.js                    # Client side: fence 层 + 原语
├── src/                         # 可测的纯逻辑（Node 可直接 import）
│   ├── schema.js                # 节点校验 / 规范化
│   └── model.js                 # buildTree(code, {streaming}) → {ok, tree, error}
├── test/
│   ├── schema.test.mjs
│   └── model.test.mjs
├── locale/en.json  locale/zh.json
├── icon.svg
├── docs/DETAIL.md  docs/preview.svg
└── docs/superpowers/specs/2026-12-19-intelligent-ui-design.md   # 本计划
```

- `package.json`
  - `name`: `@swizardlv/dsh-plugin-intelligent-ui`（npm 上 `dsh-plugin-intelligent-ui` 已被他人占位 0.0.1）
  - `type: module`, `exports: { ".": "./index.js", "./client": "./client.js", "./locale/*.json", "./icon" }`
  - `dsh.engines.dsh: "^0.3.0-rc.3"`, `dsh.bundle.patch: "./cordis.patch.yml"`,
    `dsh.client: { platform: "web", immediately: true, inject: ["@deepseek-ai/dsh-client-ui-conversation"] }`
  - `files` 列出所有运行时文件 + locale + docs + icon
- `cordis.patch.yml`：`insert: [{ id: dsh-intelligent-ui, name: <包名>, config: {} }]`

## 2. Client 协议（v0.1）

`conversation.chat.markdown.fence` 给层组件 props：`{ lang, code, streaming, meta, children }`。

```
```intelligent-ui
{ "type": "Stack", "gap": 12, "children": [
    { "type": "Heading", "text": "7 个贝果的面粉用量" },
    { "type": "Stat", "label": "面粉", "value": "525 g" },
    { "type": "Slider", "label": "份数", "min": 1, "max": 12, "value": 7 }
]}
```
```

规范（`src/schema.js` 负责校验）：

- 节点 = `{ type: string, ...fields, children?: Node[] }`。
- 未知 type → 渲染一个"未知组件"占位（不抛错，不影响别的节点）。
- `validateTree(node)` → `{ ok, error }`（带路径的报错，如 `children[2].text`）。
- 大小上限：code < 32 KiB；渲染深度 ≤ 24；节点数 ≤ 300（防爆）。
- 容错：`streaming === true` → 直接 `children`（显示原始代码块）；`JSON.parse` 失败 → 也 `children`。

原语清单（全部只用 `--dsw-alias-*` 主题 token，不 import 任何官方 primitives 包）：

| type | 字段 |
|---|---|
| Stack | children, gap? |
| Row | children, gap? |
| Card | title?, children |
| Heading | text, level? |
| Text | text |
| Callout | tone?: info\|ok\|warn\|err, text |
| Badge | text, tone? |
| Stat | label, value |
| Table | columns: string[], rows: (string\|number)[][] |
| Bar | label?, value, max? |
| KeyValue | items: {k,v}[] |
| Slider | label?, value, min?, max?, step? (React state) |
| Stepper | label?, value, min?, max?, step? (React state) |
| Toggle | label, value? (React state) |
| Tabs | tabs: {label, children}[] (React state) |
| Button | label (本地计数演示) |

（v0.1 实现里先做核心集：Stack/Row/Card/Heading/Text/Callout/Badge/Stat/Table/Bar/KeyValue/Slider/Toggle/Tabs/Button。）

## 3. Host 侧

`index.js`:
```js
export const inject = ['systemPrompt']
export function apply(ctx) {
  ctx.effect(() => ctx.systemPrompt.section({
    name: 'intelligent-ui:format', order: 4000, text: FORMAT_GUIDE,
  }), 'intelligent-ui: prompt section')
}
```
- `FORMAT_GUIDE` 用英文写（系统提示主体是英文），说明：何时用、语法、可用 type、大小限制、不要替代普通 Markdown。
- order 4000：在工具指导之后、SDK/tail 段之前。

## 4. 测试 & 验证

1. `node --check index.js client.js src/*.js`；`JSON.parse` 所有 json；SVG 为合法 XML。
2. `node --test test/` 跑 schema/model 的单元测试。
3. `plugin_manager install_bundle target=<repo 绝对路径>` → 看 `application: applied`。
4. `cordis_inspect` Client Slots → `conversation.chat.markdown.fence` 的 occupants 里出现新条目。
5. 新开一个会话，发一句能触发 ```intelligent-ui 的话 → 看渲染 + 截图确认。
6. 按 verification 要求做一次 UX review（subagent），修观察到的缺陷。
7. 提交 + push（`git push origin main`）。

## 5. 里程碑

| 阶段 | 内容 | 完成判据 |
|---|---|---|
| M0 计划 | 本文件 | 已 commit |
| M1 骨架 | package.json / patch / locale / icon / docs | 可 install |
| M2 解析层 | src/schema.js, src/model.js + tests | `node --test` 全绿 |
| M3 Client | client.js: fence 层 + 原语 | 语法 OK，slot 注册生效 |
| M4 Host | index.js systemPrompt 段 | 新会话里模型知道这个格式 |
| M5 验证 | 实装 + 实渲染截图 | 看到组件树 |
| M6 收尾 | README、UX review、commit + push | 远端有 commit |

## 6. 待定的名字

- npm 包名：`dsh-plugin-intelligent-ui` 已被占（placeholder 0.0.1, 另一位维护者）。
  计划用 scope `@swizardlv/dsh-plugin-intelligent-ui`，并在 README 注明。若要发布得 `npm login`。
