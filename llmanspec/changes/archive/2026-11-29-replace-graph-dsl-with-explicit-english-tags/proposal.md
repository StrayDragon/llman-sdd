---
depends_on: []
title: 图 DSL 改为显式英文 tag 并去掉伪步骤
branch: sdd/replace-graph-dsl-with-explicit-english-tags
base_branch: main
base_sha: 0581938d6e893946d5cfd8d81d9e98a98e2c45d8
---

# 图 DSL 改为显式英文 tag 并去掉伪步骤

## Why

现行 `@transitions` / `@states` / 子机 / 守卫 / 网关 是状态机黑话；`假如 状态 / 当 读取属性` 是迁就 Gherkin 的空壳步骤。Agent 会当成要落地的动作，人类读表也费劲。无 tag 嗅探会把普通例子表误收成图。决策表没有一等方言。

断代重写表面语法：标准 Gherkin 结构不变，方言只走场景 tag + `例子:` 表。不保留旧 tag、旧列名、嗅探与伪步骤别名。存量文件靠迁移手册与独立迁移提示词升级。

已拍板：控制面英文 tag；去伪步骤；起点 `*` 通配不进本 change（delay：`add-graph-star-source-wildcard`）。

## What Changes

- 方言 tag 白名单（无旧词别名、无后门跳过 tag）：`@flow` 流程图、`@state` 状态机、`@nodes` 节点属性表、`@decision_table` 决策表。同一场景挂两个白名单 tag → ERROR。无 tag 不抽图（即使表头长得像边表）。取消表头嗅探。
- 列名随 `config.yaml` locale 锁定、不混用别名。zh-Hans（本产品唯一 locale）只认中文列族：状态机 `当前 | 触发 | 目标`，流程图 `当前步骤 | 分支 | 下一步`。`from/event/to`、`current/trigger/target`、旧中文 `初始状态/事件/目标状态` 一律 ERROR（消息含期望列名与迁移提示），不 WARNING、不静默归一。公开 skills 只写中文列名，要求直接改写。
- 边表可选 `条件` `动作` `执行方` `边类型` `元信息`。伪节点 `[开始]` `[结束]` `[结束:名]` `[终止]` `[终止:名]`。不要 `*`。
- 节点表 `@nodes`：`节点 | 类型 | 引用 | 执行方 | 人类说明 | 落地锚点 | 完成标准`。`引用` = `@req:rN` 嵌套指针。类型：`常规 | 判断 | 并行 | 汇聚 | 终态 | 异常终态`。
- 方言大纲 0 步骤合法；E1 不再要占位符步骤。绑定口径：runnable 场景或带数据行的方言 `例子:` 均可绑定规则。
- 门禁：E2 对 `类型=并行` 放行扇出；E3/E4 认伪节点；N6 命名出口契约；D 系列决策表；A 系列叶子缺说明/锚点 WARNING。
- Studio 抽写回新列与新 tag；无语义改动仍原样返回；改属性后不得丢掉未建模列——IR 必须承载这些列。
- `migrations/v0.11-v0.12/` + `project migrate` 登记；收口后产出迁移提示词（实施期写入约定路径，不在默认分支提前落盘）。

## Capabilities

- `validation`：r104 发现、r124–r127 图门、r169 嵌套与 N6。
- `spec-parsing`：r9 绑定口径。
- `peripheral-commands`：r90 术语、r105 `spec transitions` 自省。
- `studio-core`：r168 抽取写回 diff 同步。
- `studio-web`：r146 决策表显式化；画布边类型/节点类型/引用下钻。
- `init-generators`：skills/onboard 模板新语法（`init --update`）；公开 skill 写明白名单与 0 步骤方言大纲。

## Impact

- 破坏性：旧 `.feature` 图方言全部 ERROR，直到按迁移手册改写。
- 本仓全部含 `@transitions`/`@states`/`@flow`/`@no-transitions` 的夹具、golden skills、demo 一并改。
- 不改人类定理。
