# 发布到 DSH 插件 market

两条路：**社区市场（dsh-market / awesome-dsh-plugin 目录）** 和 **自己发布一个 format-1 Index**。

## A. 社区市场（dsh-market）—— 就是「DSH 的插件 market」

dsh-market（`dshmarket` 包）的列表来自 **awesome-dsh-plugin** 这个 curated 目录：
<https://github.com/awesome-dsh-plugin/awesome-dsh-plugin>。
要上架，去那个仓库开 PR，**只加一个文件** `data/plugins/<owner>__<repo>.yml`。
（不要往 dsh-market 仓库 PR 插件条目——那个仓库只是市场 App。）

本仓库要交的文件见 [`swizardlv__dsh-plugin-intelligent-ui.yml`](swizardlv__dsh-plugin-intelligent-ui.yml)：

```yaml
url: https://github.com/swizardlv/dsh-plugin-intelligent-ui
name: swizardlv/dsh-plugin-intelligent-ui
category: ui
description:
  en: Renders a fenced intelligent-ui JSON component tree as an interactive React widget inside DSH answers.
  zh: 把 intelligent-ui 代码块（JSON 组件树）渲染成回答里的可交互 React 组件。
```

可选字段：`icon:`（GitHub 图床上的**位图** png/jpg/webp——不接受 SVG）、`tarball:`（GitHub Release 的 .tgz 预构建包）。
可用的 `category`：`agi ui usage theme model identity session memory tools wsl browser vision voice docs skill workflow git notify dev security remote market fun` → 用 `ui`。

### 先决条件（awesome-dsh-plugin 的 CI 会自动检查）

| 条件 | 本仓库现状 |
|---|---|
| `package.json` 声明 **`dsh.bundle`**（只声明 `dsh.client` 不行）| ✅ `dsh.bundle.patch: ./cordis.patch.yml` |
| 仓库**至少 1 天**（created_at ≥ 24h）| ❌ 2026-12-19 03:39Z 创建 → **2026-12-20 11:39 (+08) 之后**才能交 |
| GitHub topic **`dsh-plugin`** | ✅ 已加（`dsh-plugin`, `deepseek-harness`, `intelligent-ui`）|
| 真实可用的代码、活跃维护 | ✅ |

### 步骤

1. 等仓库满 1 天（或到时间后再提；被拒可以重交，不影响）。
2. fork `awesome-dsh-plugin/awesome-dsh-plugin`，加 `data/plugins/swizardlv__dsh-plugin-intelligent-ui.yml`，提 PR。
   （也可以先在本地跑 `npm ci && node scripts/generate-readme.mjs` 做 CI 同款校验。）
3. 合并后 README 会重新生成，`awesome-dsh-plugin.com` / dsh-market 自动收录（通常一天内）。
4. 该目录同时是 **format-1 marketplace index**：`https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json`。
   用户可在 **Plugins → Discover → Index sources** 加这个地址，Discover 标签页 / `plugin_market` 工具就能搜到。

> 注意：dsh-market 只接受 curated 目录（awesome-dsh-plugin）里列出的安装源。
> 还想在 npm 上「可安装」：本包 `"private": true` 会挡 `npm publish`，且 `@swizardlv/...` 这个 scope 尚未发布；
> 另外 pnpm/dsh 在 24h 内不会自动选到新发布的版本（要写 `@0.4.0` 才装得到）。

## B. 自己发一个 format-1 Index（不用 PR）

DSH 的 Plugins → Discover → **Index sources** 接受任意 index URL（https JSON 或 `git+https://…?path=…&ref=…`）。
自己写一个 `index.json`（format 1），宿主就会列出来：

```json
{
  "format": 1,
  "title": "Intelligent UI",
  "plugins": [
    {
      "name": "@swizardlv/dsh-plugin-intelligent-ui",
      "title": { "en": "Intelligent UI blocks" },
      "description": { "en": "..." },
      "versions": [
        { "version": "0.4.0", "publishTimestamp": 1766144000,
          "source": { "type": "git", "url": "https://github.com/swizardlv/dsh-plugin-intelligent-ui", "commit": "<40-hex sha>" },
          "engines": { "dsh": "^0.3.0-rc.3" } }
      ]
    }
  ]
}
```

- `source.type: "git"` → `{url, commit (40 位小写 SHA), path?}`；`source.type: "npm"` → `{registry?}`。
- `publishTimestamp` 是 Unix 秒；`versions` 必须非空、按 SemVer 降序；`name` 是 npm 包名。
- 这个 index 可以放 GitHub Pages / 任意 HTTPS，或者用 `git+https` 指向仓库里的一个文件
  （加 `?path=market/index.json&ref=main`）。
