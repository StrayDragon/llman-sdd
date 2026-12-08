---
title: 基于第一性原则与注意力机制重构全量引导面并增补模板命令门禁
depends_on: []
needs_specs_change: false
---

# 基于第一性原则与注意力机制重构全量引导面并增补模板命令门禁

## Why
发版前双高阶子代理审查发现当前 `[[引导面]]` 与仓库 `**/AGENTS.md` 存在系统性注意力架构问题与多处命令/流程漂移：
1. **Primacy/Recency 倒置与 Lost-in-the-Middle**：`llmanspec-agents-stub.md` 首屏塞入 223–368 字超长单行局部细节，挤占最高优先级项目定理；仓库 `llmanspec/AGENTS.md` 将核心硬门禁埋在 70% 谷底，末尾 Recency 黄金区却放非行动向演进路线，且第 190 行硬编码 `scripts/qa.ts` 触发硬定理 `stable-anchor-references`；仓库根 `AGENTS.md` 漏列 `apps/studio/`。
2. **跨层冗余与长句墙**：定理说教跨 7 处、Studio 深链跨 3 处、`changes_deferred` 跨 4 处高否定词复读；`metadata.ethics.*` 长句占屏；多处 200+ 字单条规则与单格五条表格稀释模型注意力。
3. **Playbook/Skill 实际命令错误与起步死锁**：`collab.md` 误写 `--comment-id` 与裸 `studio revise`；`drift.md` 裸跑 `studio drift` 且 `--write-state` 语义错配；`autopilot` 与 `changes_deferred` 恢复流误用 `validate --changes --strict` 导致起步自锁；`theorems.md` 漏 `--deny-changes --run-verify` / `--require-locked` 旗标；`graph-dsl.md` 漏伪节点/N6/`并行`/`判断`/D1 规则；Skill `description` 路由重叠且缺老项目梳理/`@decision_table`/延后/重栈/审查自然触发词。

## What Changes
- **L0/L1/L2/L3/L4/L5 全量提示词按第一性原则重构**（由主代理亲自撰写）：
  - 重构 `packages/core/templates/zh-Hans/llmanspec-agents-stub.md`（Primacy 最高红线 → 4 行分流表 + 5 受控子目录按需路由 + 5 Skill 正交边界 → Recency 硬门禁，token 压降 ~40%）。
  - 重构 5 份 `subdir-agents/*.md`（≤18 行/份、正向单一动作、精确命令签名与无死锁恢复流）。
  - 重构 5 个 `skills/*/SKILL.md`（正交负边界 `description`、极简 `metadata.ethics.*` 短令牌、拆分长句墙与单格多条表格、Studio 深链收敛为 `llman-sdd-studio/SKILL.md` 单一权威并在 `specs`/`studio` Recency 尾部强化编码注意 `#→%23` / `?auth=` 用 `&`、补 `@decision_table` / 栈式 `base_branch` 定界 / 无 Bash 子代理降级 / `autopilot` 去 `--strict` 自锁）。
  - 修复并补全 `playbooks/{collab,drift,onboard,draft,archive,doctor,compact}.md` 与 `references/graph-dsl.md`（补全保留伪节点、`N6`、`类型=并行|判断`、`D1` 与 `@req` 条件引用）。
  - 优化仓库根 `AGENTS.md`（补 `apps/studio/`）与 `llmanspec/AGENTS.md`（修正 `scripts/qa.ts` 违约、移除末尾非行动向演进路线、把硬门禁移至 Recency 尾区并补齐 `tests/golden/` 基线刷新要求）。
- **程序化防漂移门禁**：
  - 在 `tests/unit/template-guidance-parity.test.ts` 新增「模板内全部 `llman-sdd <cmd> ...` 示例命令对照真实 Commander 命令树校验子命令与选项存在性」测试，根绝 `--comment-id` 等参数幻觉再次发生。
  - 同步刷新 `tests/golden/` 基线与仓库 `.agents/skills/` / `llmanspec/**/AGENTS.md`。
