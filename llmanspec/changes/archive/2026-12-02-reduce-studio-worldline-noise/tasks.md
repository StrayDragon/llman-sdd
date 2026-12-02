# Tasks: Studio 世界线降噪

## T1 纯域注释模型与提交标记

- [x] 在 `packages/core/src/studio/model.ts` 为 `TimelineEntry` 增加可选 `annotation?: boolean`。
- [x] 在 `packages/core/src/studio/store.ts` 为 `recordWorldlineCommit` 增加 `annotation?: boolean` 输入并在条目落标。
- [x] 在 `packages/core/src/studio/diff.ts` 导出 `isAnnotationField`、`isAnnotationOnlyPatch`、`isAnnotationOnlyEntry`、`isAnnotationOnlyDiff`。
- [x] 在 `packages/core/src/index.ts` 导出新增类型与 helper。
- [x] 单测：注释提交落标、语义提交不落标、注释 Diff 判定、边注释字段子集。

完成判据：`bun test tests/unit/studio/store.test.ts tests/unit/studio/diff.test.ts` 通过。

## T2 纯域同步快照去重与释放

- [x] 在 `packages/core/src/studio/sync.ts` 增加 `machineIrSemanticallyEquivalent(a, b)` canonical deep equal。
- [x] 改造 `snapshotBeforeSync`：已有打开快照幂等；head 为同步快照且与当前 IR 等价时复用 head id 并登记 `syncOpen`；BASE、普通编辑或不等价才追加。
- [x] 增加 `closeAllSyncSnapshots(doc)`，遍历 `syncOpen` 键逐个关闭。
- [x] 单测：等价不追加、复用 head id、不等价追加、关闭释放、重复进入重新评估。

完成判据：`bun test tests/unit/studio/sync.test.ts` 通过。

## T3 Web 属性面板本地草稿与聚合提交

- [x] `MachinePropertyPanel.tsx` 文本字段改为本地草稿；`onChange` 只更新本地值与脏字段集合。
- [x] blur 与 600ms 空闲防抖提交一次聚合 patch；连续输入重置防抖。
- [x] 离散选择（`nodeKind`、`actor`、`edgeKind`）立即提交；`nestKey` 保持 blur 提交。
- [x] 面板关闭、切 Tab、切工作区、切世界线、组件卸载前 flush。
- [x] 提交前比较最新 IR；无变化跳过；注释-only patch 传 `annotation: true`。
- [x] `studioStore.ts` 的 `mutateMachine`、`updateStateMeta`、`updateEdgeMeta` 增加 `annotation` 透传。
- [x] 前端单测：聚合 patch 判定、annotation 判定、无变化跳过、flush 触发。

完成判据：`bun test tests/unit/studio-web-frontend.test.ts` 通过；`bun run qa-studio-e2e` 的属性面板交互用例通过。

## T4 Web 切 head 显式二次确认

- [x] `WorldlineDrawer.tsx` 移除卡片整块切换；仅「切到此节点」按钮发起。
- [x] 新增确认浮层锚点 helper：右侧、左侧、下方、上方、兜底 clamp。
- [x] 浮层展示目标 id、标签、actor、本地时间、branchRef、父条目、当前 head、Diff 计数与分叉提示。
- [x] 确认后 `switchWorldlineHead` 并清除对比；取消、Esc、点外部零改动。
- [x] 目标即当前 head 时不显示切换按钮。
- [x] 前端单测：四角贴边锚点不越界、确认/取消状态转换。

完成判据：`bun test tests/unit/studio-web-frontend.test.ts` 通过；BDD 覆盖确认/取消；`bun run qa-studio-e2e` 的抽屉用例通过。

## T5 回收 helper 与加载/保存调用

- [x] 在 `packages/core/src/studio/time.ts` 增加 `pruneStudioTimelines(doc, nowIso, timeZone, retainDays = 30)`。
- [x] Studio Web bootstrap 载入后调用回收；保存前 `flushPendingSaves` 的 state PUT 前调用回收。
- [x] Studio Server 写盘前调用回收作为兜底。
- [x] 回收保留 BASE、head 祖先链与 30 日窗口；不改 `llmanspec/specs/`。
- [x] 单测与集成：加载回收、保存回收、服务端写盘兜底、head 祖先保留。

完成判据：`bun test tests/unit/studio/time.test.ts tests/integration/studio-server.test.ts` 通过。

## T6 BDD 绑定与规格校验

- [x] 为 `studio-core` r194/r195 与 `studio-web` r196/r197/r198 增加 BDD steps。
- [x] 为 `studio-web` r165/r185 的快照等价复用补充步骤断言。
- [x] 跑 `llman-sdd validate --check`，确保无悬空 BDD 绑定。

完成判据：`llman-sdd validate --check` 退出码 0。

## T7 全量门禁与回归

- [x] 跑 `bun run qa`，全绿。
- [x] 跑 `bun run qa-studio-e2e`；属性连续输入、快照去重、切 head 确认由 BDD/单测覆盖，小视口边缘避让由 2 viewport e2e 与锚点单测覆盖。
- [x] 跑 `bun run check:theorems`，确认 `core-zero-io` 与 `studio-production-hygiene` 仍通过。
- [x] 前后对比基线在 change 分支上相对 merge-base 测量。

完成判据：`bun run qa`、`bun run qa-studio-e2e`、`bun run check:theorems` 均退出码 0。
