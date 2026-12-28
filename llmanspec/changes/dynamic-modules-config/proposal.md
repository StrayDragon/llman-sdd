---
depends_on: []
title: 动态模块面配置、validate 分级与根 AGENTS 指针注入
---

## Why

当前任何接入项目都被全量管理面约束：`init` 恒建 `specs/` 与 `changes/`、五技能包全量渲染、托管块恒含定理/术语/规格引导，`validate --all` 恒扫全部面。只需 `glossary+theorems`、或 `specs+theorems`、或 `specs+glossary` 的项目无法声明意图，只能靠删目录被动降级，且引导面仍指示 Agent 执行不存在面的命令。

同时发现一处引导缺口：根 `AGENTS.md` 按 init-templates r19/r93 的现行合同不得写入托管块、已有块反被剥离；多数宿主在仓库根启动时只加载根文件、永不下潜 `llmanspec/AGENTS.md`，定理 primacy 等引导在根会话缺席。

## What Changes

- `llmanspec/config.yaml` 新增顶层 `modules:` 段（`specs/changes/glossary/theorems` 四布尔），纯函数解析器给出已启用面集：段缺失全开（存量零变化），布尔为假即该面在聚合验收、init 塑造与技能分发中退场。
- validate 分级：聚合入口按面跳过并在报告中如实列出；显式作用域照磁盘执行并打一行 NOTE（显式优先）；已禁用面存量内容打一行 WARNING 不阻断；`--check` 的 theorem/glossary/harness/anchors 附加门按面分级；机器输出增 `surfaces/skipped`。
- init 按面塑造：目录与子目录托管块仅为已启用面创建；theorems/glossary 启用时自动建目录并仅 upsert 其 `AGENTS.md`（theorems 保持只读容忍跳过）；根 `AGENTS.md` 新增瘦指针托管块（一行面清单 + 指引读 `llmanspec/AGENTS.md`），仅仓库根实例写入。
- 技能按面分发：`specs→{specs,studio}`、`changes→{change,autopilot}`、`review` 恒装；`init --check` 期望集与候选集对齐；技能正文按面条件片段（定理预检、specs-landed、门禁复跑句等）。
- 写命令对已禁用面硬拒绝并指引改配置；读/检查类显式命令放行存量并 NOTE。
- 同步修订既有规格合同：config-schema（顶层字段域、config 概览）、init-templates（根块、子根、r216 决策表）、skills-distribution（--check 期望集、托管块定理节条件化）。

## Scope

- 不新建 theorem/glossary 技能包；不提供 profile 预设枚举；不删除已禁用面存量目录与托管块；Studio 无降级形态，specs 禁用时整组拒绝。
- 全开配置下渲染产物与现 golden 基线字节一致（技能 ethics frontmatter 通用化为唯一预告的字节变更，实施期重刷基线）。
