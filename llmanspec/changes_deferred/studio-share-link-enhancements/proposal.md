---
title: Studio 分享深链增强：短工作区/短图谱锚点与程序化深链生成能力
depends_on: []
needs_specs_change: true
---

# Studio 分享深链增强：短工作区/短图谱锚点与程序化深链生成能力

## Why

当前 Studio Web 已支持 `/p/<wsKey>?kind=...&target=...&nest=...&focus=...` 深链与内容协商机制，但存在两方面可进一步演进的体验问题：

1. **链接长度与中文锚点膨胀**：多分支/多 worktree 场景下 `<wsKey>` 含 `%40` 编码，且 `@state`/`@flow` 目标依赖中文场景名（`rN#<中文场景名>`），URL 编码后常达 250+ 字符、在聊天与 PR 评论中易折行，且修改中文场景标题会导致旧深链失效。
2. **程序化精确跳转与批量深链生成**：当前暂通过 `[[引导面]]` 技能规则引导 Agent 后台运行 `llman-sdd studio open --no-open` 并手工拼接 URL；后续面向 IDE 插件或自动化工作流时，可能需要统一的只读深链生成命令或插件级程序化跳转能力。

## What Changes（待重启时结合当时基线重新收敛）

### 方向一：缩短多分支深链与图谱锚点
- **短工作区段**：单 Hub 挂载多 worktree 时以 `<repo>~<6位确定性短码>` 替代长分支 `wsKey`（默认分支简写 `<repo>`），销毁原 worktree 后优雅回退至默认分支并提示。
- **短图锚点与极简路径路由**：探索 `/p/<ws>/m/<graphAnchor>[?f=<id>]` 替代冗长查询串，单图 `@req:rN` 直用 `rN`；多图 `@req:rN` 评估纯计算序号（`rN.1`/`rN.2`）或可选短标识方案（重启时再决定是否触及 Gherkin 语法），向下兼容旧查询串深链。

### 方向二：面向 Agent / 插件的只读深链生成能力
- **只读 CLI 或插件导出能力**（`apps/cli/` + `packages/core/src/studio/`）：自动探测本地活 Hub 与当前 `wsKey`，按 `<capability|machineKey> [--focus <id>]` 或 `--changed`（扫描 `merge-base..HEAD` 变动图谱）输出结构化精确深链清单，兼容 `human` / `toon` / `--json`。

## 定理前置核对

- `core-zero-io`：纯 URL 编解码与锚点映射落 `packages/core/src/studio/`。
- `cli-dual-runtime`：CLI 适配层仅用 `node:*` / Web 标准 API，零 `Bun.*`。
- `studio-production-hygiene`：不破坏默认分支写保护与六真言。
