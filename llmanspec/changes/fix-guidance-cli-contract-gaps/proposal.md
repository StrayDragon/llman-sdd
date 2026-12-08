---
title: 修复引导面与 CLI/Core/Studio 契约脱节及假绿门禁
depends_on: []
needs_specs_change: true
---

# 修复引导面与 CLI/Core/Studio 契约脱节及假绿门禁

## Why
发版前双高阶子代理对全量 `[[引导面]]` 与外部用户项目 7 剧本交叉审计，定位出多处代码实现与引导面契约的硬冲突与假绿门禁：
1. `studio open --no-open` 冷启动前台永久阻塞（`--foreground` 未被读取），且无鉴权冷启动输出不含 `/p/<encodedWsKey>`；Studio 前端 `?kind=doc` 误调 `openSpecTab` 导致混合图谱文件打不开决策表，且 `focus=forest` 无画布聚焦处理。
2. `validate <change-id> --check` 完全跳过 `specs.check_command` / `check_dangling_bdd_command`；`validate --check` 调用的 `theorem check` 未跑 `--run-verify` 且失败时缺 `[hint] fix:`。
3. `changeCheck.ts` 仍对「有 `tasks.md` 无 `design.md`」报错并输出已删技能 `llman-sdd-propose`/`llman-sdd-apply`；`validate.ts` 仍输出已删 `change attach`；`cli-shared.ts` 报错泄漏仓内 `migrations/` 路径；`show <id>` 默认 TOON/JSON 模式强求 `## Why` / `## What Changes` 与自由工作区契约冲突。
4. 外部项目运行 Studio 或 `review-handoff.md` 时 `.llman-sdd/` 未自忽略污染工作树；`init` 缺 Day-0 外部宿主接入 `[hint]`；`jitHints.ts` 存在死分支与遗漏诊断码。

## What Changes
- **Studio CLI & Web**：
  - `studio open --no-open`（未显式传 `--foreground`）在无活 Hub 时后台 detached 拉起 Hub、等待 `/api/health` 就绪后打印含真实端口的 `Studio: http://<host>:<port>/p/<encodedWsKey>[?auth=...]` 并立即退出 0；保留 `studio open`（无 `--no-open`）前台交互体验不变。
  - Studio 前端 `applyDeepLink` 命中 `kind === 'doc'` 时调用 `openSpecDocTab(spec)`；`StateMachineCanvas` 响应 `canvasFocus.kind === 'forest'` 高亮并居中对应能力森林节点。
- **Validate & Theorem 门禁**：
  - `validate <change-id> --check` 当 `needs_specs_change !== false` 时同步执行 `specs.check_command` 与 `specs.check_dangling_bdd_command`（遵守 `LLMAN_SDD_HARNESS_ACTIVE=1`）。
  - `validate --check` 下的 `theorem check` 启用 `runVerify`（在非 `LLMAN_SDD_HARNESS_ACTIVE=1` 下）并在失败时发 `[hint] fix:`；`theorem check` 命令对所有失败态均发 `[hint] fix:`。
- **自由工作区与墓碑清理**：
  - 移除 `show <id>` 对 `## Why` / `## What Changes` 的硬报错；移除 `changeCheck.ts` 中 `hasTasks && !hasDesign` 的 `ERROR` 并更新 `COMPLETENESS` 与 `@req:r63` 引导为 `llman-sdd-specs` / `llman-sdd-change`。
  - 清理 `validate.ts` `SPEC_NEXT_STEPS`/`CHANGE_NEXT_STEPS` 与 `cli-shared.ts` 中 `migrations/` 泄漏。
- **外部项目卫生与 JIT Hint**：
  - 写入 `.llman-sdd/` 运行态工件时自动确保 `.llman-sdd/.gitignore`（内容 `*`），防止污染用户工作树。
  - `init` 结束输出简洁外部宿主接入 `[hint]`；补全 `jitHints.ts`（`F1/F2/F4/W1/W2`、`N6/A1`、`changes_deferred/`、`glossary init`、`restack <id>`、草案先提交提醒、人类 `theorem edit` 入口）。
