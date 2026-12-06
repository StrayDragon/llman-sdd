---
depends_on: []
title: 技能版本轴与 CLI 版本解耦，版本判断收敛到技能 frontmatter
branch: sdd/skills-version-decouple
base_branch: main
base_sha: d9b5acf8d7fa9158f836f5125e121658d96a02a2
---

> 已被 `skills-single-version-axis` 回收：双轴从未对外发布，当前行为为单一 CLI 版本轴。

## Why

当前技能版本由 CLI 版本渲染而来（`SKILL.md` 的 `metadata.version` 取 `{{ llman_version }}`），三处判断各用一套口径：`init --check` 要求主次版本相等、漂移提示按严格小于比较、`init --update` 无条件重写。由此产生三类问题：

- CLI 仅打补丁也会改写全部技能文件，下游仓库与 golden 基线持续产生版本噪音；
- CLI 升次版本会让所有项目的 `init --check` 变红，即使技能内容毫无变化；
- 技能 `0.12.0` + CLI `0.12.2` 时 `init --check` 通过、漂移 `[NOTE]` 却触发，提示语把用户引向一个会报「匹配」的检查。

另有一个本机私有的版本戳 `llmanspec/.sdd-state.json`（gitignore），只在技能版本读不出时兜底：它记录的是「本机上次 init 用了什么」，不是仓库真相，却在唯一生效的场景里最不可信。

## What Changes

- `packages/core/src/templates/skills.ts`：新增技能版本与 CLI 要求范围 SSOT 常量；渲染变量改为 `skills_version` / `skills_requires_cli`
- `packages/core/templates/zh-Hans/skills/*/SKILL.md`：`metadata.version` 渲染技能版本，新增 `metadata.requires_cli`
- `packages/core/templates/zh-Hans/units/skills/cli-footer.md`：文案改为「技能包 X，要求 CLI 范围」
- `packages/core/src/init/skillCheck.ts`：frontmatter 改用 YAML 解析并精确取 `metadata.version` / `metadata.requires_cli`；扫描结果结构化（条目数、可读数、最高版本）
- `packages/core/src/init/init.ts`：不再写版本戳；`runInit` 去掉 `version` 入参；`--update` 遇到超前技能包时跳过重写与命名空间清理，`--force` 才降级
- `packages/core/src/context/sddState.ts`：删除模块与导出
- `packages/core/src/index.ts`：barrel 导出同步（移除 sddState 导出，新增 frontmatter 解析与技能面扫描 API）
- `apps/cli/src/cli-shared.ts`：漂移提示改为 frontmatter 单源；新增已初始化门控的技能面缺失/不可读 `[WARNING]`、CLI 不满足范围 `[WARNING]`；扫描目标改为 git toplevel 的技能面（读不到可读技能时回退实例根）
- `apps/cli/src/commands/init.ts`：`--check` 按新判据（落后、不一致、缺包、不兼容、不可读均非零；超前放行）；新增 `--force`
- `packages/core/src/project/migrations.ts`：新增升级条目，提示删除两个版本戳文件
- `llmanspec/specs/skills-distribution.feature`：r122/r208 改写、r123 改写为版本戳退役与清理、新增 r210（`--update` 不静默降级超前技能包）与 r209 生命周期 `@flow`/`@state`/`@nodes`
- `tests/`：单测与 BDD 同步，golden 基线重捕获，仓库 `.agents/skills` 刷新

## 非目标

- 不做独立分发通道（独立 npm 包、技能缓存或 hub 安装），技能仍随 CLI 分发；本变更只拆版本轴与判断。
- 不引入模板内容哈希门禁；内容漂移仍由 golden 基线守护，版本递增由 review 纪律保证。
- 不改变 `init` 在子根缺省不注入技能的行为，也不改 `isRepoRootInstance` 的判定语义。
