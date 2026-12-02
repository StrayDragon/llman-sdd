---
depends_on:
  - rewrite-human-theorems
title: "全仓统一将 XState v5 迁移升级至 XState v6"
needs_specs_change: false
---

# 全仓统一将 XState v5 迁移升级至 XState v6

> 本文件为 **延后 draft 草案**：将全仓 XState v5 → v6 升级与业务功能变更解耦，待 XState v6 稳定（或团队排期就绪）后统一推进，避免 monorepo 长期双版本并存与单次变更复杂度膨胀。

## Why

1. **当前版本现状**：仓库已在 `apps/studio` 使用 `xstate: ^5.20.0`（`apps/studio/src/simulate/xstateCompiler.ts`），后续 `packages/core` 的人类定理写入事务状态机（`transactionMachine.ts`）也将先对齐 XState v5 并采用 v6 友好写法（对象形式转移、零 I/O 拓扑）以保持全仓版本一致。
2. **演进方向**：XState v6（当前处于 beta 期，如 `6.0.0-beta.7`）内置与版本绑定的包内文档（`docs/agents.md` / `docs/api-stability.json`）、更严格纯粹的转移语法（对象/单函数转移、禁止裸字符串与数组形式）及自带的 `xstate validate` / `simulate` / `test`（`never`/`reachable` 不变量校验）与 `replay` 工具链，长期价值显著。
3. **分割复杂度**：将 v5 → v6 迁移抽离为独立延后变更，可统一按官方 `@xstate/codemod` 闭环（`baseline` → `migrate` → 修复 `manualSites` → `verify`）一次扫清全仓所有消费点，而非分散在各个业务特性里零散混用。

## What Changes（待正式化时细化）

1. **依赖统一升级**：将 monorepo 内全部子包（`apps/studio`、`packages/core` 及相关测试/工具）的 `xstate` 统一升级至目标 XState v6 版本，消除双版本并存。
2. **消费点全量迁移**：
   - `apps/studio/src/simulate/xstateCompiler.ts`（将 v5 转移数组 `on[event] = [...]` 与 `inspect` 回调迁移为 v6 标准 API 与对象/单函数转移语法）；
   - `packages/core/src/theorems/transactionMachine.ts` 与 `apps/cli/src/theorems/transaction.ts`（及届时新增的其他 XState 机器）；
   - 遵循 `xstate-v6` 技能流程：通读包内 `node_modules/xstate/docs/agents.md` 与 `docs/xstate-v5-to-v6.md`，严格通过 `@xstate/codemod` `baseline`/`migrate`/`verify` 闭环验证。
3. **接入 v6 形式化校验能力**：评估在单测或门禁中引入 XState v6 自带的 `xstate validate` / `test`（`never` 与 `reachable` 检查）进一步加固状态机安全不变量。

## Capabilities

### Modified Capabilities
- 无行为合约变更（纯实现引擎升级，保持既有 `studio-web` 与 `validation` 外部契约与全部单测/BDD/E2E 等价通过；若届时引入新 CLI 门禁语义再于 `propose` 阶段转为 `needs_specs_change: true`）。

## Impact

- 潜在影响面：`apps/studio/package.json`、`apps/studio/src/simulate/xstateCompiler.ts`、`packages/core/package.json`、`packages/core/src/theorems/transactionMachine.ts`、`apps/cli/src/theorems/transaction.ts` 及对应单测/E2E。
- 触发时机：建议在 XState v6 进入正式版（或团队确认锁定特定 RC/beta）且 `rewrite-human-theorems` 归档后，经 `llman-sdd-propose` 正式排期执行。
