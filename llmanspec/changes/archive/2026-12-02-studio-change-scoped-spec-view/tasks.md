# Tasks: Studio 变更分支感知的规格过滤与专属变更视图

公共测试边界（seams）：
- 纯域契约与 `.feature` 细粒度 diff：`packages/core/src/studio/changeScope.ts` + `packages/core/src/studio/contracts.ts`（单测 + `core-purity.ts` 定理检查）
- 本地回环服务端只读 git 聚合：`apps/cli/src/studio-server/changeScope.ts` + `/api/bootstrap` 集成测试（临时 git 仓库与 worktree 夹具）
- 前端纯状态/过滤选择器与 UI 集成：`apps/studio/src/routing/changeScopeView.ts` + `TopChrome` / `StateMachineCanvas` / `SpecDocCanvas` / `Modals`（单测 + BDD + `qa-studio-e2e`）

## 1. 核心契约与纯域 Diff（`packages/core`）

- [x] 1.1 在 `packages/core/src/studio/contracts.ts` 新增 `studioChangeItemStatusSchema`、`studioTouchedSpecSchema`、`studioChangeScopeSchema` 并挂入 `bootstrapResponseSchema`，导出对应 TypeScript 类型
- [x] 1.2 [blocked-by: 1.1] 新增纯域模块 `packages/core/src/studio/changeScope.ts`（零 I/O，遵守 `core-zero-io`），实现 `computeFeatureChangeDiff(baseRaw, currentRaw)` 与变更视图激活判定纯函数，精确产出 `touchedReqIds` / `reqStatuses` / `touchedGraphIds` / `graphStatuses`
- [x] 1.3 [blocked-by: 1.2] 编写单元测试 `tests/unit/studio-change-scope.test.ts`，覆盖新增/修改/删除规则、子图锚点识别、空文件与激活判定决策表，并运行 `bun tests/bdd/assert/core-purity.ts`

## 2. Studio 本地回环服务只读探测（`apps/cli`）

- [x] 2.1 [blocked-by: 1.2] 新增 `apps/cli/src/studio-server/changeScope.ts`（零 `Bun.*` 调用，遵守 `cli-dual-runtime`），复用 `packages/core` 既有 `base_branch` 解析序与只读 git 命令（`merge-base` / `diff --name-status` / `show` / `status --porcelain`），兼容 worktree，严禁修改 `llmanspec/specs/`
- [x] 2.2 [blocked-by: 2.1] 在 `apps/cli/src/studio-server/server.ts` 的 `/api/bootstrap` 接入 `changeScope` 计算并在文件刷新/工作区切换时实时重算
- [x] 2.3 [blocked-by: 2.2] 编写服务端集成测试，验证默认分支干净、特性分支已提交改动、未提交工作区改动与 worktree 场景下的 `/api/bootstrap` 返回值与 specs 零写入

## 3. Studio Web 画布原生交互与细粒度高亮（`apps/studio`）

- [x] 3.1 [blocked-by: 1.1] 新增前端纯选择器模块 `apps/studio/src/routing/changeScopeView.ts`，实现「本次变更 / 全部规格」节点过滤、空领域分组隐藏、`<= 4` 复合能力自动展开 L1 计算、以及「`+ 关联规格`」直接上下游邻居计算，并在 `studioStore.ts` 接入 `changeScope` 状态与深链回退保护
- [x] 3.2 [blocked-by: 3.1] 在 `TopChrome.tsx` 实现主视图左上 Tab 栏正下方的变更作用域胶囊（与 `@req:r193` 能力切换条互斥，不占顶栏中轴单槽）：分段切换、分支对比与直达清单浮层、「`+ 关联规格`」开关；在能力内切换条为受影响子图与文档添加语义色点
- [x] 3.3 [blocked-by: 3.1] 在 `StateMachineCanvas.tsx` 主视图卡片与 L1 展开子图挂载低饱和语义左边框、色点与轻量 Badge（`新增`/`已改`/`未提交`/`已删`）及虚线「关联」卡片态（零彩色 Emoji，遵守 `studio-production-hygiene`）
- [x] 3.4 [blocked-by: 3.1] 在 `SpecDocCanvas.tsx` 扩展 `本次变更 (k) | 全部 | 仅文档` 规则过滤、一键展开未改动规则及 `@req` 级 Badge；在 `Modals.tsx`（`⌘K`）与 `NewTabQuickPage.tsx` 置顶「本次变更」分组

## 4. BDD 绑定与全量门禁验证

- [x] 4.1 [blocked-by: 2.3, 3.4] 在 `tests/bdd/` 补齐 `studio-web.feature` 中 `@req:r199` 与 `@req:r200` 的可执行 BDD 步骤绑定
- [x] 4.2 [blocked-by: 4.1] 运行 `bun test tests/unit/studio-change-scope.test.ts`、`bun test tests/bdd`、`bun run qa-studio-e2e` 与 `llman-sdd validate studio-change-scoped-spec-view --check` 确认全部门禁与人类定理全绿
- [x] 4.3 [blocked-by: 4.2] 为修改过的 `@state`/`@flow` 画布补充 `baseMachines` 与 1:1 基准分支红绿叠加对比入口、优化复合能力容器低饱和虚线边框，并新增 Playwright 专项 E2E `tests/e2e/studio/change-scope-run.ts` 接入 `qa-studio-e2e`
