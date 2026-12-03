---
depends_on:
  - rearchitect-skills-to-orthogonal-hubs
title: "为 CLI 关键跃迁与门禁报错补齐事件驱动动态提示"
needs_specs_change: true
branch: sdd/add-cli-jit-contextual-hints
base_branch: main
base_sha: d746aa04c02c22bd2070958f1307dbe63bdd20eb
---

# 为 CLI 关键跃迁与门禁报错补齐事件驱动动态提示

## Why

在 `rearchitect-skills-to-orthogonal-hubs` 将冗长的静态 `stage-guard`、`validation-hints` 以及 `validate`/`graph` 从静态技能中剥离后，需要由 CLI 在**状态跃迁与门禁报错**时吐出 1–2 行精准动态提示（Just-in-Time Hints）：

1. **紧贴注意力前沿**：配合 `llmanspec/AGENTS.md` 托管块的「必看 CLI 输出」约定，让模型在真正需要的时刻拿到精准指引。
2. **零冗余噪音与机器纯净**：常规成功且无跃迁时静默；`--json` / `--compact-json` 严禁追加自由文本行。

## What Changes

1. **状态跃迁 1 行 `next:` 提示**（仅非 JSON 模式输出）：
   - `change new` / `change start` 成功后输出 1 行精简下一步引导（不再强制要求先建 `design.md`/`tasks.md`）。
   - `validate --check` 通过且处于特性分支时，可输出 1 行独立裁判提示（提醒按 `llman-sdd-review` 走独立上下文审查，勿选手自审）。
2. **门禁与校验失败精准 `fix:` 提示**：
   - 完善 `show <id>` 的 `gateChecks[].hint` 以对齐结果导向门禁（`design.md`/`tasks.md` 缺席豁免）。
   - 为 `validate` 高频错误与 `studio validate` 图诊断（E1–E4 / F3 / N6 / A1）补充 1 行最小修复提示。
3. **机器格式纯净契约**：
   - `--json` / `--compact-json` 仅在结构化字段携带 `hint`，不污染 stdout。

## Capabilities

### Modified Capabilities
- `cli-output` / `validation` / `studio-validate`：落地 `@decision_table` 0 步图规格明确动态提示触发规则与机器格式纯净约束。

## Impact

- 纯域层：`packages/core/src/report/show.ts`、`packages/core/src/validation/`、`packages/core/src/studio/`（仅返回结构化 `hint`，遵循 `core-zero-io`）。
- CLI 适配层：`apps/cli/src/commands/{change,show,validate,studio,review}.ts`。
- 测试与规格：补齐单测与 BDD 场景。
