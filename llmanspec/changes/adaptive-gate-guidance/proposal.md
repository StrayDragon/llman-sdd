---
depends_on: []
title: 托管引导面按配置自适应验收门禁与幂等 init
---

## Why

- 托管引导面把 `validate --check --strict` 写成无条件硬门禁，但 `specs.check_command` 本身是可选配置。未配置 harness 的纯图谱大纲或原生测试项目会被迫在托管块外打补丁推翻 `--check`，否则裁判与收尾流程会把未运行 `--check` 误判为违规。
- 项目附加核验 `specs.verify_prompt` 会在 `init --update` 时静态烘入 `llman-sdd-review/SKILL.md`；配置中删除或改写命令后，旧命令仍残留在技能正文，形成幽灵指令。
- `init --update` 对已有内容的 `llmanspec/specs/` 仍重建 `.gitkeep`，重复更新会制造与项目无关的脏 diff。

## What Changes

- `llmanspec/AGENTS.md` 托管块、5 个 `llman-sdd-*` 技能与其 playbooks、受控子目录 AGENTS 统一改为读取 `llmanspec/config.yaml` 的 `specs:` 段自判验收门禁：配置了 `specs.check_command` / `specs.check_dangling_bdd_command` 时保留 `validate ... --check --strict` 强门禁与 ethics 证据要求；未配置时改跑 `validate --all --strict`、启用 `specs.anchors.enabled` 时追加 `validate --anchors --strict`，并以项目自身测试输出为证据，不因未执行 `--check` 判违规。
- `llman-sdd-review` 不再接收模板变量注入的 `specs.verify_prompt`，改为裁判开始时直接读取 `llmanspec/config.yaml` 的 `specs.verify_prompt`；模板变量与静态块同步移除。
- `init` 仅在 `llmanspec/specs/` 为空时创建 `.gitkeep`，已有真实内容的目录在 `init --update` 时不再重建；移除 `buildTemplateVars` 中 `specs_verify_prompt` 注入。
- 显式 `--check` 而未配置 harness 时，CLI 输出准确的中文提示（跳过测试 harness，仍执行结构门及已启用的附加校验），并保留既有退出码契约；`change start` 的 JIT 验收提示按同一配置自判。
- 更新 `llmanspec/specs/` 行为合约与 BDD 步骤，刷新 golden 基线、仓库 `.agents/skills/` 与托管块。

## Acceptance Criteria

- 未配置 `specs.check_command` 的纯图谱仓库在 `init --update` 后，托管引导面无需块外补丁即可正确自判门禁；5 个技能均能按配置选择 `--all --strict`（启用 anchors 时追加 `--anchors --strict`）或 `--check --strict`。
- 配置了 `specs.check_command` 的 BDD 仓库维持 `--check --strict` 强门禁、真实 harness 证据要求与 ethics 拒绝/升级约束不降级。
- 修改或删除 `specs.verify_prompt` 后，渲染产物与 `init --update` 结果不残留旧命令；`verify_prompt` 不再进入模板变量。
- 对非空 `llmanspec/specs/` 重复执行 `init --update` 不产生 `.gitkeep` 脏 diff；新建空目录首次 `init` 仍生成 `.gitkeep`。
