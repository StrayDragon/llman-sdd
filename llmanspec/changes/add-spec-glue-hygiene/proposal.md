---
depends_on: []
title: 规格字面与测试胶水的卫生扫描与技能捷径
---

# 规格字面与测试胶水的卫生扫描与技能捷径

## Why

Studio Web 是人类掌握项目方向的主视图：规格在画布上可视化、真理化，绝大多数改动从那里进，再同步回 `llmanspec/specs/`。日常只剩少量微调。`.feature` 一改，BDD runner 默认只抓「规格有、胶水无」的未定义步骤；「胶水有、规格已无」的死绑定不失败。那些函数在仓库检查器、覆盖口径和 agent 眼里仍像关键业务代码，会误判覆盖、堆无意义绑定。

社区正统是跑项目自己的 dry-run / `--generate-missing` / unused formatter。llman-sdd 的 `validate` 缺省不跑 harness，又不能在 core 里解析 rstest-bdd / pytest-bdd。缺口是：给 agent 一条不依赖具体框架的、从规格出发的字面扫描，加上技能捷径，让日常增量打扫和定期全量清理有程序化出口。真实「必须覆盖什么」只来自 specs；胶水是派生的。

## What Changes

- 新增 `spec hygiene`：按 specs 抽出可执行字面（场景标题、GWT 步骤、图方言单元格），用 git 范围 + 源码固定字符串搜索列出可能受影响的测试路径，stdout 只出一段 Markdown Prompt（不是 TOON 报告）。
- `--base` 做日常增量（相对 merge-base 到工作区）；`--all` 做定期全量（当前 specs 字面在测试树中有没有出现）。
- 不解析任何语言的 step 宏。未定义是否真失败，仍交给项目 `specs.check_command`。SDD 裸规则（无嵌套可执行场景）无字面可扫，执行缺口同样交给项目 runner。
- 缺省 `validate` / `review` / `change archive` 不调用本命令。有待打扫项时退出码 1，供 CI 或 agent 循环程序化监测。
- propose / apply / verify 技能加上：改 specs 后跑 hygiene、就地改 glue、禁止平行注册、禁止为了过测试倒改规格、死绑定不当前需求。
- `studio apply --dry-run` 在写回会改可执行字面时，先打同一段 Prompt 再打 Unified Diff。

## Capabilities

- `peripheral-commands`：`spec hygiene` 命令面、口径与退出码（与 `spec unbound` 的需求绑定口径分开）。
- `init-generators`：propose / apply / verify 模板捷径与对账标记。
- `studio-cli`：`apply --dry-run` 前缀同一 Prompt。
- `validation`：明确缺省结构门与收口 harness 不调用 hygiene。
- `cli`：本命令不是报告命令，不挂 `--output` TOON 面。

## Impact

- 不恢复已删除的 `specs.bindings` 配置，不新增框架 DSL。
- 不把 unused glue 变成默认 `review` 信号或 archive 红门（避免共用步骤误删）。
- 本仓 runner 与 xylitol rstest-bdd、pytest-bdd 都只被字面搜索命中，不在 core 里特判。
- skills 模板与 golden 基线随 `init --update` 刷新。
