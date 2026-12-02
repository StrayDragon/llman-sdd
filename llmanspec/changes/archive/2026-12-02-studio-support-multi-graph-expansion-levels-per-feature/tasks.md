# Tasks: Studio 支持单 capability 多图谱拆分与多级展开交互

## 阶段一：准正式核心与前端实现（已在临时 worktree 完成 Demo 验收）

- [x] T1 核心索引投影与契约扩展：在 `packages/core/src/studio/forest.ts`、`contracts.ts` 与 `apps/cli/src/studio-server/server.ts` 实现 `composite` 分类、`graphItems`（含同文件 `nests`/`nestedBy`）与基于场景标签的精准 `kindCounts`
- [x] T2 主视图 L0 复合卡片与图例过滤：在 `apps/studio/src/components/StateMachineCanvas.tsx`、`BottomChrome.tsx`、`NewTabQuickPage.tsx`、`routing/multiGraph.ts`、`routing/specOpen.ts` 与 `index.css` 接入 `composite` 视觉色槽、构成徽章与 1:1 图例筛选
- [x] T3 主视图 L1 父子容器展开与全局展收：在 `routing/domainGroups.ts`、`store/studioStore.ts`、`StateMachineCanvas.tsx` 与 `BottomChrome.tsx` 实现 `parentId` 父子联动拖拽、半透明容器防遮线、带箭头内部 `引用` 连线、行感知防重叠布局与 `localStorage` 会话持久化
- [x] T4 L2 画布顶栏统一切换器与 `| 文档规则`：在 `TopChrome.tsx` 与 `studioStore.ts` 实现紧贴 Tab 栏下方的全量 capability 切换条（竖线分隔常驻 `文档规则`）、原地切换、互斥高亮与小贴士自动让位

## 阶段二：基线迁移与规格落盘（待原 base branch 合入 `main` 后执行）

- [x] T5 无冲突基线迁移：严格按 `design.md`「第 5 节 跨 Squash-Merge 基线迁移规程」执行 `git rebase --onto main 4609cb8`（或基于 `main` 新分支 `cherry-pick 4609cb8..HEAD`），严禁触碰旧 base branch；随后补齐 `proposal.md` 的 `branch` / `base_branch` 绑定
- [x] T6 落盘规格合约：按 `design.md`「第 4 节 待落盘规格变更」将 `@req:r192`（`studio-core.feature`）与 `@req:r193`（`studio-web.feature`）正式写入 `llmanspec/specs/`（已确认 reqId 全局唯一并补齐可执行 BDD 步骤）

## 阶段三：收尾打磨与全量验证门禁

- [x] T7 决策表滚动定位打磨（可选）：在 `SpecDocCanvas.tsx` 中支持点击 L2 切换条的决策表项时自动滚动聚焦到对应决策表卡片
- [x] T8 补充自动化测试：新增 `tests/unit/studio/multiGraph.test.ts` 单测覆盖 `buildForestGraph` 复合分类/非 `rN` 规则计数/`nests`/`nestedBy` 与 `multiGraph.ts` 布局过滤逻辑，并补齐 `studio-core` / `studio-web` BDD 回归
- [x] T9 全量门禁验证：在迁移后的分支执行 `just qa`（含 `oxlint`、`oxfmt`、`tsc`、单测、BDD、golden）与 `llman-sdd validate --strict --check` 全部通过
