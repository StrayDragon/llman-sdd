# Tasks: upgrade-all-xstate-v5-usages-across-monorepo-to-xstate-v6

> 验收 Seam：
> 1. **纯域与类型边界**：`bunx tsc -p . --noEmit` 零错误；`tests/unit/theorems.test.ts` 的 r190 拓扑对账与全故障路径通过；新增 `tests/unit/theorem-model.test.ts` 断言 9 个稳定态 100% 覆盖。
> 2. **Studio 与 CLI 边界**：`tests/unit/studio-web-frontend.test.ts` 的守卫开关与轨迹断言通过；`apps/studio` 的 `rsbuild build` 与 4 组 e2e 通过；`tests/unit/theorem-write.test.ts` 的事务驱动路径通过。
> 3. **全仓门禁边界**：在绑定分支上执行 `bun run qa` 与 `llman-sdd validate --check`，两者退出码均为 0。

- [x] T1 统一依赖到 `6.0.0-beta.7`：根目录、`apps/studio` 与 `packages/core` 的 `package.json` 精确锁定版本；根目录新增开发依赖 `@xstate/test@2.0.0-beta.4`；刷新 `bun.lock`。验收：`bun install --frozen-lockfile` 后 `bunx tsc -p . --noEmit` 无新增错误。

- [x] T2 `[blocked-by: T1]` 迁移定理机到 v6：契约改 `schemas`（`context`/`events` map/`meta`，用 `types<T>()`）；异步槽改 `createAsyncLogic`；命名 `assign` 与守卫内联；`纯域YAML与ID校验` 改 `type: 'choice'`，移除不可达 `ABANDON`，`clearIssues` 移到 `Diff与免责声明确认` 的 `entry`。验收：`THEOREM_TRANSACTION_SPEC_STATES` 与 r190 规格表集合相等；拓扑对账单测通过。

- [x] T3 `[blocked-by: T1]` 迁移 CLI 事务驱动：`provide({ actors })` 全部改 `createAsyncLogic({ run })`；保持 TTY、探针、编辑、确认、提权、回滚、重锁 actor 的原有行为。验收：`tests/unit/theorem-write.test.ts` 的等待与事务路径通过。

- [x] T4 `[blocked-by: T1]` 迁移 Studio 编译器：IR 生成 JSON 定义，`machineFromJSON(config, { guards })` 保留转移数组与守卫优先级；轨迹改读 `@xstate.transition` 的 `eventType`、`snapshot`、`microsteps`，删除对 `_transitions` 的依赖。验收：`tests/unit/studio-web-frontend.test.ts` 的守卫拦截、放行与轨迹计数通过。

- [x] T5 `[blocked-by: T2, T3, T4]` 适配测试：两个既有单测改 `createAsyncLogic` 与 `schemas`；静态可达性测试改读 r190 规格边表，并在注释中说明 v6 函数式转移隐藏 target。验收：三个既有测试文件全绿。

- [x] T6 `[blocked-by: T5]` 接入模型可达门禁：新增 `tests/unit/theorem-model.test.ts`，用 `testPaths` 采样 actor 结果生成路径，`assertTestCoverage(coverage, { states: 1 })` 断言稳定态全覆盖；瞬态节点仍由 r190 路径测试覆盖。验收：新增测试通过且不引入 fast-check。

- [x] T7 `[blocked-by: T1]` 移除仓库内 `xstate-v5` 技能：删除 `.agents/skills/xstate-v5/` 并同步删除 `skills-lock.json` 条目，保持 JSON 合法。验收：`bun run qa` 的技能模板渲染与格式门通过。

- [x] T8 `[blocked-by: T2, T3, T4, T5, T6, T7]` 全量门禁验收：在绑定分支上运行 `bun run qa`、`llman-sdd validate --check` 与 `llman-sdd validate upgrade-all-xstate-v5-usages-across-monorepo-to-xstate-v6 --strict`，全部退出码 0；报告记录测试数量、Studio 构建与 e2e 结果。
