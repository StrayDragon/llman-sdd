---
depends_on: []
title: "按 DDD 有界上下文重组 specs capability 命名与边界"
branch: sdd/reorganize-specs-capability-ddd
base_branch: main
base_sha: 8baec43b9466dcd83322d725a37f44846ee65038
---

# 按 DDD 有界上下文重组 specs capability 命名与边界

## Why

原有 18 个 capability 混杂了命令面（`cli`、`completion`、`config-command`、`peripheral-commands`）、实现层（`studio-core`、`studio-web`、`studio-cli`、`init-generators`）和无主题大筐（`validation`）。其中 `validation` 单文件装了 28 条规则、95 个场景，混放 change/proposal 门禁、spec 校验门禁、图方言门禁与人类定理防护；`studio-web` 28 条、`change-lifecycle` 22 条、`init-generators` 21 条，前 5 个文件占全仓绝大部分体量。

工程架构本身边界清晰（core 纯域、CLI 适配层、Studio 工作台、模板与技能分发、定理治理），需要将规格树按 DDD 有界上下文重组，并通过文档与本仓自动门禁固化长效命名规范。

## What Changes

1. **目录形态锁定为平铺前缀**：统一采用 `llmanspec/specs/<domain>-<subject>.feature`，保持 `specId` 无斜杠，零破坏 Studio `/api/specs/:capId`、`machineKey` 分段与 CLI 传参。
2. **存量 18 个 capability 按 7 个 DDD 有界上下文重组为 27 个 capability**（保留全部 196 条既有 `@req:rN` 编号全局不变）：
   - **规格创作与校验（4）**：`spec-grammar`、`spec-authoring`、`spec-validation`、`spec-graph-validation`
   - **Change 生命周期（4）**：`change-branching`、`change-archive`、`change-inspection`、`change-validation`
   - **CLI 面（3）**：`cli-surface`、`cli-completion`、`cli-output`
   - **初始化与分发（2）**：`init-templates`、`skills-distribution`
   - **Studio 协作（8）**：`studio-ir`、`studio-worldline`、`studio-collaboration`、`studio-drift`、`studio-hub`、`studio-workbench`、`studio-negotiation`、`studio-mcp`
   - **项目治理（3）**：`theorem-guard`、`config-schema`、`scope-boundaries`
   - **质量与运维（3）**：`review-freeze`、`eval-playbook`、`monorepo-architecture`
3. **长效规范固化（文档 + 本仓门禁）**：
   - 在 `monorepo-architecture.feature` 新增 `@req:r204`（本仓 specs capability DDD 命名与域前缀门禁），要求全部 capability id 为至少两段 kebab-case `<domain>-<subject>`、`<domain>` 属于本仓声明的合法域前缀清单、禁止无主题筐名（如 `validation`/`utils`/`misc`/`common`/`helpers`/`core`），并作为自动测试纳入 `bun run qa`（仅约束本仓，不强加给外部用户项目）。
   - 在 `llmanspec/AGENTS.md` 固化 DDD 有界上下文命名约定与域前缀表。
4. **同步消费方引用**：更新 Studio 领域分组（`apps/studio/src/routing/domainGroups.ts`）以及引用旧 capability 文件名的单测与文档注释。

## Capabilities

- 重组 `llmanspec/specs/*.feature`（18 → 27），不改变既有 196 条规则的行为合约与 `@req:rN` 编号。
- 新增 `monorepo-architecture` 规则 `@req:r204`：本仓 specs capability DDD 命名门禁。

## Impact

- 规格树：`llmanspec/specs/*.feature` 重命名与拆分，单文件规模收敛至 3–15 条规则。
- 门禁与测试：新增本仓 capability 命名门禁单测；BDD runner 自动递归扫描 `llmanspec/specs/`，步骤按 GWT 文案绑定不受文件拆分影响；同步更新少量硬编码旧文件名的单测与 `apps/studio/src/routing/domainGroups.ts`。
- 文档：`llmanspec/AGENTS.md` 更新 specs 命名规范与 `studio-workbench.feature` 真源引用。
- 人类定理：不触碰 `llmanspec/theorems/`，与既有 3 条硬定理无冲突。
