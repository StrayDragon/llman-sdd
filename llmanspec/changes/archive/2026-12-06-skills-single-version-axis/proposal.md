---
depends_on: []
title: 技能版本回归单一 CLI 版本轴
branch: sdd/skills-single-version-axis
base_branch: main
base_sha: 48ebba67ae9b83e699f4cb90348e611a45463e00
---

## Why

上一轮把技能版本拆成独立轴（`SKILLS_VERSION` + `requires_cli`，未对外发布），本意是为将来的独立分发通道铺路。但当前阶段技能仍随 CLI 分发，两个版本号由同一次发版推进，拆分只兑现了「减少重写噪音」，却把多状态机（ahead/mixed/incomplete/incompatible）、`--force` 降级护栏与 `requires_cli` 诚实性维护全付了；审查中还因此暴露了「超前包被静默降级」与「mixed 指引死循环」两个真实缺陷。

维护者判断：现阶段单轴更省心，且 `requires_cli` 声明与真实承载版本容易脱节。故回归单一 CLI 版本轴，只保留真正独立的改进（版本戳退役、技能面缺失告警、toplevel 技能面定位），并把超前/混合告警收在单轴上——判据只依赖 CLI 版本，无需第二个版本号。

## What Changes

- `packages/core/src/templates/skills.ts`：删除 `SKILLS_VERSION` / `SKILLS_REQUIRES_CLI`；`buildTemplateVars` 恢复注入 `llman_version`
- `packages/core/templates/zh-Hans/skills/*/SKILL.md`：`metadata.version` 渲染 `{{ llman_version }}`，删除 `metadata.requires_cli`
- `packages/core/templates/zh-Hans/units/skills/cli-footer.md`：文案改为「本技能包版本 = CLI 版本」，落后提示 update、超前提示升级 CLI
- `packages/core/src/init/skillCheck.ts`：只读 `metadata.version`；判据收敛为主次版本（major.minor）相等；状态收敛为 ok / stale / ahead / mixed / missing / incomplete / unreadable
- `packages/core/src/init/init.ts`：删除超前保留逻辑与 `skillsSkipped`；`runInit` 恢复 `version` 入参
- `apps/cli/src/commands/init.ts`：删除 `--force`；`--check` 按主次版本判据
- `apps/cli/src/cli-shared.ts`：版本提示改为主次版本比较（落后 NOTE、同代静默、超前 WARNING 指引升级 CLI）
- `llmanspec/specs/skills-distribution.feature`：r122/r208/r209 改写为单轴；删除 r210
- `packages/core/src/project/migrations.ts`：未发布的 0.13.0 条目按当前新行为表述（技能版本随 CLI；双轴从未发布，不留 1.0.0 遗留口径）
- `tests/`：单测与 BDD 场景收敛，golden 基线重捕获，仓库 `.agents/skills` 刷新
- 清理本机残留 `llmanspec/.sdd-state.json` 与 `.llman-sdd/`（gitignored，不入库）

## 非目标

- 不改变「技能随 CLI 分发」的现状，也不预留独立分发通道；将来若要做，再单独立项拆分。
- 不恢复模板内容哈希门禁。
- 不改变 `init` 在子根缺省不注入技能的行为与 `isRepoRootInstance` 判定。
- 不改变版本戳退役语义（仍不创建、不读取、不改写）。
