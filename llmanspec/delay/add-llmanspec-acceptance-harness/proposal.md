---
depends_on: []
title: "[Deferred] llmanspec 内置中立外部验收测试套与 Studio 可观测集成"
---

# llmanspec 内置中立外部验收测试套与 Studio 可观测集成

## Why

单元测试（`cargo test` / `pytest` / `bun test` 等）绑定在被测系统内部实现上，适合守白盒正确性，但当系统重构、换架构甚至跨语言重写时，内部测试往往跟着一起改写，无法充当**独立于实现的外部稳定性裁判**。同时，传统测试运行结果散落在各语言 CI 日志里，人类在 Studio 审视规格与状态图时，看不到每条 `@req:rN` 或每条转移边最近的外部实测健康度。

我们需要在 `llmanspec/` 内建立一层**公开、中立的外部验收测试套**（TS 编写）：

- **验证外部稳定性**：面向被测系统的公开边界（CLI / HTTP / RPC / 协议产物）做黑盒验收，与内部实现解耦；
- **深度融入 `llman-sdd` 生态**：直接绑定 `@req:rN` 与图方言 IR，运行结果与轨迹回流至 **Studio 可视化观测**，形成「活规格 -> 外部中立验收 -> Studio 实测可观测」闭环。

当前停在 `delay`，待 `llmanspec-sdk` 的轻量 TS IR 导出面与真实外部仓的验收形态进一步收敛后再立项。

## 边界（与常规测试的分工）

| 层 | 定位 | 归属 |
| --- | --- | --- |
| 项目内部测试 | 白盒单测、集成测、语言原生 BDD | 各项目既有框架（`cargo test` / `pytest` / `bun test` 等），本工具不替代 |
| 反向 BDD 胶水门禁 | 防止 GWT 步骤残留死绑定 | `specs.check_dangling_bdd_command` |
| **本提案：中立外部验收套** | **公开契约边界的黑盒稳定性验收 + Studio 可观测** | `llmanspec/` 内 TS 验收套，深度对接 `llman-sdd` 生态 |

明确**不做**：

- 不取代被测项目的语言原生单元测试与内部测试夹具；
- 不以“跨语言扫描/维护各语言 BDD reporter”作为目标；
- 不把 `llman-sdd` 变成大而全的通用测试框架供应商。

## What Changes（草案方向，未实施）

- **`llmanspec/` 中立验收目录与 TS 运行约定**：在 `llmanspec/` 下约定独立子目录存放公开外部验收测试，用 TS 调用被测系统公开边界（子进程 CLI / HTTP / 协议接口），与实现语言解耦。
- **与规格坐标和图 IR 原生对齐**：用例显式声明覆盖的 `@req:rN`、`rN#<场景名>` 或图方言边/决策行（后续可复用 `llmanspec-sdk` 的 TS 纯域 IR），避免手工抄表。
- **结构化观测产物与 Studio 可观测集成**：验收执行产出轻量确定性结果快照（通过/失败、命中需求与边、耗时、失败轨迹摘要），供 Studio 在全景图、状态机画布与需求面板中叠加展示外部实测覆盖与稳定性状态。
- **门禁接入**：作为可选验收入口接入 `validate --check` 或独立子命令，与现有 `check_command` 保持正交。

## Capabilities

未定。正式立项时评估涉及的 capability（预计触及 `studio-workbench` / `studio-hub` / `spec-validation` / `config-schema`，以及与 `llmanspec-sdk` TS 面的协同）。

## Impact

- 不改活规格、不加 CLI、不绑分支；仅作为收敛后的延迟演进方向保留在 `llmanspec/delay/`。
- 被测仓使用该能力需能运行 TS/Bun 执行外部黑盒验收套，但项目自身源码与内部测试保持完全语言无关。

## Open Questions

- 目录布局与命名：`llmanspec/acceptance/`、`llmanspec/verify/` 还是 `llmanspec/tests/`？
- 验收观测快照的 Schema 与落盘位置（如 `.llman-sdd/studio/acceptance/` 本地瞬态，还是允许提交基线）如何避免污染 git diff？
- Studio 可观测首版应优先覆盖哪些信号：仅 `@req:rN` 维度红绿灯，还是直接精确到 `@state`/`@flow` 边级覆盖与轨迹高亮？
- 是否以「TS-only 轻量 `llmanspec-sdk`」作为本提案的前置底座，让外部验收套直接迭代活规格 IR？
