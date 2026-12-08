---
title: 标准化受控延后目录 llmanspec/changes_deferred/ 并合并迁移现有延后提案
depends_on: []
needs_specs_change: true
---

# 标准化受控延后目录 `llmanspec/changes_deferred/` 并合并迁移现有延后提案

## 动机

用户项目常有暂缓推进或尚待条件成熟的变更规划，若留在 `llmanspec/changes/` 会干扰活跃队列与 `llman-sdd list`/`graph`/`validate --changes`，若各自随意建目录（如 `delay/`）又缺乏统一的 `AGENTS.md` 目录说明与协作纪律。同时，若延后时要求 Agent 编辑原 `proposal.md` 标注原因，会消耗无谓 Token，且未来重启移回 `changes/` 时本就需要重新评估与修订。

## 改动范围

- **受控延后目录 SSOT 注册**：在 `packages/core/` 受控子目录注册表新增 `changes_deferred`（`llmanspec/changes_deferred/`，`createMode: 'when-exists'`，不空建无用目录；存在时随 `init --update` 自动幂等刷新 `AGENTS.md` 托管块）。
- **高质量 `[[引导面]]` 模板与技能对齐**：
  - 新增 `packages/core/templates/zh-Hans/subdir-agents/changes_deferred.md`，确立「**直接移动目录即表达延后语义，不要修改原提案正文省 Token；移回 `llmanspec/changes/` 重启时再统一修订**」纪律；
  - 同步更新 `llmanspec-agents-stub.md`、`subdir-agents/changes.md`、`llman-sdd-change/SKILL.md` 及本仓 `llmanspec/AGENTS.md`；
  - 不新增 CLI 子命令，保持命令面极简。
- **合并并迁移本仓 `llmanspec/delay/`**：
  - 将原 `add-studio-agent-deeplink-helper` 与 `shorten-studio-deeplink-anchors` 合并为 `llmanspec/changes_deferred/studio-share-link-enhancements/proposal.md`；
  - 将 `add-llmanspec-acceptance-harness/` 与 `llmanspec-sdk/` 原样迁入 `llmanspec/changes_deferred/`，移除 `llmanspec/delay/`。
- **活规格与门禁**：更新 `init-templates.feature` `@req:r216` 与 `skills-distribution.feature` `@req:r163`，同步扩展模板奇偶门禁与单测。
