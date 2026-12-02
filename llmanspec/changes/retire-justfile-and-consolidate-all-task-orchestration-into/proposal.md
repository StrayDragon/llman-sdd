---
depends_on: []
title: "评估退役 justfile 并收敛全部任务编排至 package.json（bun run SSOT）"
needs_specs_change: true
---

# 评估退役 `justfile` 并收敛全部任务编排至 `package.json`（`bun run` SSOT）

> 本文件为 **draft 草案**：评估是否彻底移除 `justfile`、将全部开发与门禁编排收敛至 `package.json` `scripts` + `scripts/*.ts`（以 `bun run` 作为唯一任务运行器），消除双轨维护成本与新机器安装 `just` 的额外前置要求。暂不锁定设计方案、任务清单与规格改动。

## Why

1. **违反 SSOT 的三处维护成本**：当前 `llman-sdd` 作为 Bun + TypeScript 单仓项目，几乎所有核心命令都已经同时定义在 `package.json` `scripts`、`justfile` 与 `.github/workflows/ci.yml` 三处，甚至需要专门维护 `tests/bdd/assert/quality-gates.ts` 来回对账 `justfile` 与 `package.json` 是否漂移（见 `justfile:85` 注释本身就承认「门名真源 = 根 `package.json` scripts」）。
2. **新机器多一层系统依赖**：与 `prek` 类似，`just` 不随 `bun install` 自动安装；如果进一步让 `lefthook` 或日常开发依赖 `just`，换机或 CI 环境多一道外部工具前提，而在纯 Bun/TS 项目中 `bun run <script>` 天然开箱即用、零额外安装。
3. **跨平台一致性**：`justfile` 中部分配方（如 `link` 的 `#!/usr/bin/env bash` 与 `clean` 的 `rm -rf`）强绑定 POSIX bash，而收口为 `package.json` + TypeScript `scripts/*.ts` 天然支持 Linux / macOS / Windows 三平台一致运行。

## What Changes（待讨论与权衡范围）

后续进入 `design` / `propose` 阶段时，需逐一评估并承接当前 `justfile` 承担的 5 类职责，确保退役后能力不降级：

1. **`QA_VERBOSE=2` 三档静默门禁（`justfile:9-12, 80-97`）**：
   - `justfile` 目前最有价值的独有能力是默认 L0 静默（`--silent` / `--only-failures` / `--quiet` + 每步一行 `[check]`/`[pass]` 摘要）与 `QA_VERBOSE=2` 全量排障切换；
   - 收口方案候选：新增 `scripts/qa.ts`（读取 `process.env.QA_VERBOSE`，支持 `bun run qa` 静默与 `QA_VERBOSE=2 bun run qa` 全量排障），统一由 `package.json` `scripts.qa` 与 CI 调用，直接消灭 `justfile` 与 `package.json` 两套 `qa` 串行命令对账。
2. **复杂开发脚本迁入 `scripts/`**：
   - `just link`（清理全局 npm/pnpm/bun 旧包、处理 fnm shadow symlink 并建立直指 `apps/cli/src/main.ts` 的双 symlink）→ 迁移为 `scripts/link-local.ts`（`bun run link`）；
   - `just smoke-binary` / `just perf` / `just check-perf` / `just coverage` / `just dangling-bdd` / `just eval` / `just clean` → 统一登记到 `package.json` `scripts`（或按命名空间前缀如 `qa:*` / `dev:*` 分组，`bun run` 裸调即列出全部脚本）。
3. **合约、对账与文档同步**：
   - `llmanspec/specs/monorepo-structure.feature`（`@req:r2`）：将 `justfile` 聚合门合约收敛为 `package.json` `scripts` + CI 两处一致对账；
   - `tests/bdd/assert/quality-gates.ts`：移除 `justfile` 解析与 `qa-*` 配方对账，改为锁定 `package.json` `scripts` / `scripts/qa.ts` / `ci.yml` / `lefthook.yml` 一致性；
   - `AGENTS.md`、`llmanspec/AGENTS.md`、`lefthook.yml` 与内置 skills 模板（含 golden 基线）：将 `just qa` / `just QA_VERBOSE=2 qa` / `just <recipe>` 引用统一切换为 `bun run ...`。

## 需在设计阶段拍板的开放问题

1. **命令发现体验**：`just --list` 带有每个 recipe 的中文注释说明；切到 `package.json` 后，是否接受 `bun run` 列出脚本名，还是希望保留一个小助手脚本（如 `bun run help`）打印带中文说明的任务清单？
2. **与 `replace-prek-with-lefthook-hooks` 的先后关系**：若本提案决定实施，建议明确两者顺序——先落地 `lefthook` 再退役 `justfile`（把 `lefthook.yml` 从 `just <recipe>` 切回 `bun run <script>`），或直接将两项合并排期，避免 `lefthook.yml` 改两次。

## Capabilities

### Modified Capabilities
- `monorepo-structure`（`@req:r2`）：将质量门禁入口与三处对账合约从 `justfile` + `package.json` + `ci.yml` 收敛为 `package.json`（`bun run`）+ `ci.yml` 单源对账。
- `init-generators`（若内置技能或托管块引用了 `just qa`）：同步刷新模板与 golden 基线。

## Impact

- 潜在影响面：删除 `justfile`；新增 `scripts/qa.ts`、`scripts/link-local.ts`；修改 `package.json`、`lefthook.yml`、`tests/bdd/assert/quality-gates.ts`、`AGENTS.md`、`llmanspec/AGENTS.md`、`llmanspec/specs/monorepo-structure.feature` 及引用 `just qa` 的模板/测试。
- 当前仅 `draft` 阶段，待评估是否值得投入改造成本后再决定推进或搁置。
