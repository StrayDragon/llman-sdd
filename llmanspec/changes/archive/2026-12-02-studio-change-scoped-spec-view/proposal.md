---
depends_on: []
title: "Studio 变更分支感知的规格过滤与专属变更视图"
needs_specs_change: true
branch: sdd/studio-change-scoped-spec-view
base_branch: main
base_sha: 6e9e484ad6b6e24a023006be5a4a5c2e042e9b15
---

# Studio 变更分支感知的规格过滤与专属变更视图

## Why

随着项目规格演进（本仓已达 18 个 capability、上百条 `@req` 与多张状态机/流程图），用户在特性分支完成 `propose` 或 `apply` 后打开 Studio 复核改动时，主视图默认展示全仓所有规格，用户必须手动逐个能力翻找本次新增或修改的 `.feature`、规则与图谱，直觉遍历成本高、复核反馈链路长。

当 Studio 检测到当前工作区处于非默认分支（按仓库 `base_branch` / Git 配置推导）或存在未提交的 `.feature` 变更时，应自动聚焦并醒目标识本次变更涉及的规格子集，让人类打开 Studio 第一秒就能直达审阅目标。

## What Changes

1. **后端变更作用域探测（`packages/core/src/studio/` + `apps/cli/src/studio-server/`）**：
   - 复用核心既有的 `base_branch` 推导链（绑定 change 的 `base_branch` → `git config branch.<name>.base` / 本地 upstream → `git config init.defaultBranch` → `main` → `master` → `origin/HEAD`），绝不硬编码分支名或另造推导逻辑。
   - 在 `/api/bootstrap` 新增只读 `changeScope` 载荷：包含当前分支、基准分支、`mergeBaseSha`、绑定的 `changeId`（如有）以及 `touchedCapabilities`（受影响 capability 列表、状态 `added | modified | deleted`、受影响 `touchedReqIds`、受影响 `touchedGraphIds`、是否含未提交工作区改动）。
2. **前端变更过滤视图与语义标识（`apps/studio/`）**：
   - 在能力导航区提供「**本次变更 (N)** / **全部规格 (M)**」主视图过滤分段 Tab（仅当非默认分支且存在 specs 改动或存在工作区未提交 specs 改动时激活并默认聚焦「本次变更」，一键切回全量主视图）。
   - 在两种视图下均为改动过的 capability、规则 `@req:rN` 与图卡片提供克制的语义色点与轻量文字 Badge（`新增` / `已改` / `未提交`），严守 Studio 六真言与 `theorem:studio-production-hygiene`（零彩色 Emoji 滥用、不破坏顶栏单槽约束）。
   - 若本次变更涉及新增或修改的 `@flow`/`@state` 图谱，在变更视图内提供直达入口卡片，减少点击层级。
3. **热更新联动**：工作区 `.feature` 变动或切换分支触发既有刷新/SSE 时，自动重算 `changeScope` 并同步 Badge 与过滤计数。

## Capabilities

### Modified Capabilities
- `studio-web`（新增规则）：定义 `/api/bootstrap` 的 `changeScope` 只读 Zod 契约、基于 `base_branch` 与 `merge-base` 的分支变更范围计算、以及 Studio Web「本次变更 / 全部规格」视图切换与语义 Badge 展示契约。

## Impact

- 共享契约：`packages/core/src/studio/contracts.ts`（扩展 `StudioBootstrapDto`）与纯域受影响 `@req` / 图锚点 diff 辅助函数。
- 本地服务：`apps/cli/src/studio-server/server.ts`（只读 git `merge-base` + `diff` 收集，含 worktree 兼容）。
- 前端界面：`apps/studio/src/`（导航分段 Tab、状态色点与 Badge、分支指示条）。
- 本提案当前处于 `designed` 阶段（未绑定分支、未修改 `.feature` 规格），待选型确认与排期后再细化 `tasks.md` 并推进实现。
