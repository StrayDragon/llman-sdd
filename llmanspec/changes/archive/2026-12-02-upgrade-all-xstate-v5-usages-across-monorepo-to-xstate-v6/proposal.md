---
depends_on:
  - rewrite-human-theorems
title: "全仓统一将 XState v5 迁移升级至 XState v6"
needs_specs_change: true
branch: sdd/upgrade-all-xstate-v5-usages-across-monorepo-to-xstate-v6
base_branch: main
base_sha: 8a4a2c007a89137329c432b0f3ba38f9cba285de
---

# 全仓统一将 XState v5 迁移升级至 XState v6

## Why

1. 版本现状：根目录、`apps/studio` 与 `packages/core` 三处 `package.json` 均为 `xstate: ^5.20.0`，锁文件解析到 `5.33.4`；消费点共 6 处（定理机、CLI 事务驱动、Studio 编译器、2 个单测）。
2. 已实测可行：`6.0.0-beta.7` 在 Bun 1.4.5 下类型检查通过，1131 个测试通过、5 个跳过，Studio 构建与 4 组 e2e 全绿。
3. 长期收益：动作、守卫、转移收敛为内联函数模型；`schemas` 提供事件 map 与 `meta` 类型；inspection 事件公开 `microsteps`，可去掉对私有 `_transitions` 的依赖；`machineFromJSON` 为动态 IR 编译提供受支持入口。
4. 分割复杂度：机械改写交 `@xstate/codemod` 闭环，手工收敛到 `schemas` 契约与 Studio 轨迹，一次扫清全仓消费点。

## What Changes

1. 依赖：三处 `package.json` 精确锁定 `6.0.0-beta.7`；新增开发依赖 `@xstate/test@2.0.0-beta.4`，只使用 `@xstate/test/paths` 入口。
2. 定理机：契约迁到 `schemas`（`types<T>()`），异步槽改 `createAsyncLogic`，守卫内联，`纯域YAML与ID校验` 决策节点改 `type: 'choice'`。
3. CLI 事务驱动：`provide` 注入的 actor 改 `createAsyncLogic`。
4. Studio 编译器：IR 生成 JSON 定义后走 `machineFromJSON` 与命名 guard，轨迹改读 `@xstate.transition` 的 `eventType`、`snapshot` 与 `microsteps`。
5. 测试：适配 `createAsyncLogic` 与 `schemas`；静态可达性改读 r190 规格边表；新增 `tests/unit/theorem-model.test.ts`，用 `testPaths` 断言稳定态 100% 覆盖。
6. 规格：`studio-web.feature` 的 r148 实现约束去掉 `v5` 版本号，改为引擎无关表述；嵌套场景行为不变。
7. 技能：删除仓库内 `xstate-v5` 技能与 `skills-lock.json` 条目。
8. 不接入 `xstate validate/test` CLI：函数式转移被序列化为 `@code`，data-only 定义又缺 guard 实现，CLI 以 `EVALUATOR_REQUIRED` 或 `INVALID_MACHINE` 拒绝。

## Capabilities

### Modified Capabilities
- `studio-web`：r148 的实现约束措辞改为引擎无关，嵌套场景行为不变。
- `validation`：r190 拓扑与外部契约不变，仅升级实现引擎。

## Impact

- 依赖与锁：`package.json`、`apps/studio/package.json`、`packages/core/package.json`、`bun.lock`。
- 实现：`packages/core/src/theorems/transactionMachine.ts`、`apps/cli/src/theorems/transaction.ts`、`apps/studio/src/simulate/xstateCompiler.ts`。
- 测试：`tests/unit/theorems.test.ts`、`tests/unit/theorem-write.test.ts`、新增 `tests/unit/theorem-model.test.ts`。
- 规格与技能：`llmanspec/specs/studio-web.feature`、`.agents/skills/`、`skills-lock.json`。
- 触发时机：立即执行；beta 波动由精确锁版本与包内文档约束。
