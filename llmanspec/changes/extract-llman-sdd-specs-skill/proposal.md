---
depends_on: []
title: "抽离专业领域建模技能 llman-sdd-specs（写/改/删与图方言选型标准）并精简上游技能"
needs_specs_change: true
---

# 抽离专业领域建模技能 llman-sdd-specs（写/改/删与图方言选型标准）并精简上游技能

## Why

当前 `llman-sdd` 的规格体系已演进为一门高度专业化的**特定领域行为建模系统**（单轨 zh-CN Gherkin + `@req:rN` 注册表 + 可执行 BDD 场景 + Studio 4 类图方言 `@state` / `@flow` / `@nodes` / `@decision_table` + 嵌套子图 + XState/纯函数代码对账），但对应的技能指引却高度割裂且存在重复：

1. **知识散落、重复烧 token**：`llman-sdd-propose` 内嵌了大量单轨 `.feature` 语法与校验修复细则；`llman-sdd-specs-structure` 只管把存量规则墙重构成图且带负触发（「不用于日常提案立项」）；`llman-sdd-specs-doctor` 管体检；`llman-sdd-specs-compact` 管压降裸规则——唯独缺少一个**覆盖规格「写、改、删」全生命周期与建模选型标准**的权威单一入口。
2. **缺少「何时用状态机 / 流程图 / 决策表 / 普通场景」的工程判断准则**：Agent 容易把跨角色协作硬写成状态机、把本该用 XState 约束的事务引擎只写成说明性流程图、或在 `design.md` 重复画 Mermaid 浪费 token，也容易误把 0 步图大纲当成 BDD 可执行测试。
3. **删除与重构规格缺少安全护栏**：删改 `@req:rN` 时若未检查跨 capability 的 `引用:` / `验证:` 指针及反向 BDD 胶水，极易留下悬空引用或静默漂移。

> **与 `guide-studio-graph-dsl-in-skills` 的关系**：本提案范围更完整，旨在以抽离统一专业技能 `llman-sdd-specs` 的方式**系统性整合与吸收** `guide-studio-graph-dsl-in-skills` 的目标（进入实施排期时可直接以本提案替代合并，避免对技能模板做两次重叠改动）。

## What Changes

1. **新增统一核心技能 `llman-sdd-specs`（纳入默认技能集）**：
   - 作为一切 `llmanspec/specs/**/*.feature` 领域建模动作的唯一专家入口，系统覆盖 **写（新增）、改（演进与重构）、删（安全下线）** 三大操作流与 **建模选型判断矩阵**。
   - 内置清晰可执行的 **`@state` vs `@flow` vs `@decision_table` vs GWT 场景 vs 裸规则** 选型标准（节点本质、归属主体、E4 活性、代码契约映射与 XState 适用边界）。
   - 确立「有状态/分支流程直接在 `.feature` 落 0 步图大纲、`design.md` 以 `@req:rN` 引用而不重画等价 Mermaid」的省 token 最佳实践，并内含分层子图阈值与一次过门禁 3 条速查（N6 / F3 / E4+A1）。
2. **上游流程技能大幅瘦身与路由清晰化**：
   - `llman-sdd-propose`、`llman-sdd-apply`、`llman-sdd-explore` 剥离冗长的 `.feature` 语法/校验修复段落，收敛为 2–3 行路由提示：「涉及新建、修改或删除 `llmanspec/specs/**` 时，遵循 `llman-sdd-specs` 建模标准，提交前运行 `validate --specs` 与 `studio validate --specs`」。
3. **理顺 `specs-*` 技能家族分工**：
   - `llman-sdd-specs`：日常**写 / 改 / 删**与**领域建模选型**主技能（默认加载）；
   - `llman-sdd-specs-doctor`：存量仓库规格健康体检与反向 BDD 胶水诊断；
   - `llman-sdd-specs-compact`：批量压降裸规则（pending）；
   - `llman-sdd-specs-structure`：评估其核心图方言语法与规则墙重构指引是**合并收编进 `llman-sdd-specs`**（推荐，彻底消灭两套入口冲突）还是保留为存量规则墙批量转化专项别名。

## Capabilities

### Modified Capabilities
- `init-generators`（`@req:r163` / `@req:r175` / 新增规则）：注册内置技能 `llman-sdd-specs`、精简 `llman-sdd-propose`/`apply`/`explore` 路由并刷新 golden 渲染基线与 `check:stc` 基线。

## Impact

- 模板与注册层：`packages/core/templates/zh-Hans/skills/llman-sdd-specs.md`、`llman-sdd-propose.md`、`llman-sdd-apply.md`、`llman-sdd-explore.md`、`llman-sdd-specs-structure.md`、`packages/core/src/templates/skills.ts`、`packages/core/templates/zh-Hans/units/spec/feature-contract.md`。
- 渲染产物与测试：`.agents/skills/`、`tests/golden/baseline/`、`tests/unit/templates.test.ts`、`tests/bdd/steps/init.ts`、`scripts/stc-baseline.json`。
- 当前处于 `designed` 阶段（未绑定分支、未修改 `.feature` 规格），待确认是否合并收编 `llman-sdd-specs-structure` 后再进入 `propose` / `apply`。
