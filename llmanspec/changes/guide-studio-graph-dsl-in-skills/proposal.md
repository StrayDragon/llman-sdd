---
depends_on:
  - extract-llman-sdd-specs-skill
title: "优化技能路由与 Studio 图方言最佳实践，提升 Agent 主动落图率与 token 效率"
needs_specs_change: true
---

# 优化技能路由与 Studio 图方言最佳实践，提升 Agent 主动落图率与 token 效率

## Why

实战观察表明，Studio 图方言（`@state` / `@flow` / `@nodes` / `@decision_table`）本身语法简洁、低 token 且一次即可通过 `studio validate --specs`，但 Agent 在 `propose` / `explore` 等高频入口几乎不会主动使用它，原因并非 DSL 难用，而是当前技能提示与路由设计存在三处结构性阻断：

1. **负触发隔离**：`llman-sdd-specs-structure` 描述末尾写死「不用于日常提案立项」，直接抑制 Agent 在立项阶段主动加载，将其局限为事后重构既有「规则墙」的补课工具。
2. **入口缺路由**：`llman-sdd-propose` 仅强调「可执行 GWT 场景优先」与「裸规则兜底」，完全未提示在提案涉及状态流转、多分支流程或决策矩阵时应同步落 0 步图大纲并跑 `studio validate --specs`。
3. **双重建模浪费 token**：Agent 惯性在 `design.md` 画纯文字 Mermaid、又在 `.feature` 写大段文字规则，消耗双倍 token 却错失 Studio 可视化复核与 E1–E4/F3/N6/D1–D2 机械门禁。

## What Changes

1. **重定 `llman-sdd-specs-structure` 定位与触发描述**：移除「不用于日常提案立项」的负触发表述，明确其既适用于既有规则墙重构，也适用于 `propose` / `explore` 阶段将有状态或分支逻辑直接落成 Studio 可解析图谱。
2. **在 `llman-sdd-propose` 植入极简 3–5 行图方言触发判据（零语法内嵌）**：
   - 凡提案包含「生命周期状态机 / >=3 步含分支或故障回滚流程 / 多条件组合判定」之一，优先在 `.feature` 落 0 步 `@state` / `@flow` / `@decision_table` + `@nodes` 图大纲，并在 `design.md` 用 `@req:rN` 引用，不再在 `design.md` 重复绘制等价 Mermaid；
   - 语法细节按需查阅 `llman-sdd-specs-structure` 或执行 `llman-sdd spec transitions`，提交规格前追加 `llman-sdd studio validate --specs`。
3. **补充分层子图与一次过门禁最佳实践（`llman-sdd-specs-structure`）**：
   - 增加「主流程 <= 8–10 节点 → 细节通过 `@nodes` `引用: @req:rN` 拆分嵌套子机/子流程」的启发式引导；
   - 凝练 3 条高频避坑速查（N6 子图 `[结束:X]` 与父分支同名对齐、F3 `类型=判断` 出度 >= 2、A1 叶子节点填 `人类说明`/`落地锚点`），减少 Agent 试错返工的 token 消耗。
4. **门禁与基线同步**：确保修改后技能满足 `check:stc`（强度词 0 漂移）、模板轻量化约束与 `check:skills-template-render` golden 基线一致。

## Capabilities

### Modified Capabilities
- `init-generators`（`@req:r163` / `@req:r175`）：更新 `llman-sdd-propose` 与 `llman-sdd-specs-structure` 模板合约，解除提案期负触发、确立「`.feature` 图大纲替代重复 Mermaid」的单一来源与低 token 引导，同步 golden 渲染基线。

## Impact

- 模板层：`packages/core/templates/zh-Hans/skills/llman-sdd-propose.md`、`llman-sdd-specs-structure.md`（及可选 `llman-sdd-explore.md` 1 行指引）。
- 产物与测试：`.agents/skills/`、`tests/golden/baseline/`、`tests/bdd/steps/init.ts`。
- 本变更不修改核心图解析引擎与 CLI 命令面，属于高杠杆提示词工程与 DX 优化。
