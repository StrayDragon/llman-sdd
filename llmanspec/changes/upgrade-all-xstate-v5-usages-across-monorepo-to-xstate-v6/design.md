# Design: 全仓 XState v5 迁移升级至 XState v6

> 阅读顺序：先看第 1 节已确认决策，再看第 2 节迁移映射；第 3 节说明规格与测试如何守住 r190 拓扑；第 4 节列风险与验证证据。

## 1. 已确认决策

| 决策项 | 方案 | 依据与权衡 |
| --- | --- | --- |
| 目标版本 | 精确锁定 `6.0.0-beta.7` | 该版本已在隔离 worktree 全量验证；精确锁把 beta 漂移隔离在升级动作之外 |
| 规格措辞 | r148 改为引擎无关 | 规格只锁行为与 `inspect` 轨迹要求，不锁版本号；减少后续升级回归 |
| Studio 编译路径 | `machineFromJSON` + 命名 guard | 保留 IR 转移数组与守卫优先级，类型检查通过，去掉对私有 `_transitions` 的依赖 |
| Schema 策略 | `types<T>()` 纯类型契约 | 纯拓扑机无运行时校验收益；`{} as T` 形式在 v6 直接类型报错 |
| choice 状态 | 只用于真正的多分支决策节点 | 单目标 `always` 保持对象形式；choice 不能带 `on`、不能改 context |
| 模型测试 | `@xstate/test/paths` 断言稳定态 100% | 瞬态节点不会停留，由 r190 路径测试覆盖 |
| 仓库技能 | 删除 `xstate-v5` 与锁条目 | 仓库代码不再使用 v5，避免后续会话读到过期写法 |
| CLI 门禁 | 不接入 `xstate validate/test` | 函数式转移序列化为 `@code`，data-only 定义缺 guard 实现，CLI 拒绝 |

## 2. 迁移映射

| 消费点 | v5 写法 | v6 写法 |
| --- | --- | --- |
| 定理机契约 | `types: {} as TxTypes` | `schemas: { context, events, meta }`，事件按 type 建 map |
| 定理机异步槽 | `fromPromise` | `createAsyncLogic({ run })` |
| 定理机动作与守卫 | `assign`、命名 guard、转移数组 | 内联返回 context 补丁；守卫内联为布尔判断 |
| 定理机决策节点 | `always` 数组链 | `type: 'choice'` + `choice` 函数 |
| CLI 事务驱动 | `provide({ actors: fromPromise(...) })` | `provide({ actors: createAsyncLogic({ run }) })` |
| Studio 编译 | 动态 `createMachine` + 转移数组 | IR → JSON 定义 → `machineFromJSON(config, { guards })` |
| Studio 轨迹 | `@xstate.microstep` + 私有 `_transitions` | `@xstate.transition` 的 `eventType`、`snapshot`、`microsteps` |
| 单测 | `fromPromise`、`types` | `createAsyncLogic`、`schemas` |

## 3. 规格与测试策略

- r190 状态集合不变：决策节点仍名 `纯域YAML与ID校验`，只改节点类型；`meta.specState` 保留，双向拓扑对账单测继续通过。
- choice 节点不得声明 `on`，因此移除该节点上不可达的 `ABANDON` 分支；`clearIssues` 移到 `Diff与免责声明确认` 的 `entry`。
- v6 函数式转移把 target 藏在函数里，静态可达性测试改为以 r190 规格边表为准；机器实际接线由路径测试证明。
- 新增模型可达门禁：`testPaths` 采样 actor 结果后生成路径，`assertTestCoverage(coverage, { states: 1 })` 断言 9 个稳定态全部被见证。
- 验证阶梯：L1 定向单测 → L2 定向 BDD → L3 `validate --check` → L4 `change archive`。

## 4. 风险与缓解

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| beta API 漂移 | 升级后可能再改一次 | 精确锁版本；以包内 `docs/` 为准；inspection 消费面收敛在 `xstateCompiler.ts` 一处 |
| inspection 事件标记 experimental | 小版本可能改字段 | 只读 `eventType`、`snapshot`、`microsteps`；变化时只改一处 |
| `@xstate/test` 为 beta | 测试依赖波动 | 只用 `@xstate/test/paths` 入口，不引入 fast-check；断言范围限定稳定态 |
| 规格措辞改动 | 需在绑定分支提交规格 | 本 change 声明 `needs_specs_change: true`，在 `sdd/<id>` 分支提交 |

## 5. 验证证据（隔离 worktree）

| 项 | 结果 |
| --- | --- |
| 类型检查 | `tsc -p . --noEmit` 退出码 0 |
| 定向单测 | 定理、定理写入、Studio 前端与模型可达共 68 个通过 |
| 全量门禁 | `bun run qa` 全绿：1131 通过、5 跳过、0 失败；Studio 构建与 4 组 e2e 通过 |
| CLI 探测 | `xstate validate`/`inspect` 返回 `EVALUATOR_REQUIRED`；data-only JSON 返回 `INVALID_MACHINE`（缺 guard 实现）；`xstate diff` 可用 |
