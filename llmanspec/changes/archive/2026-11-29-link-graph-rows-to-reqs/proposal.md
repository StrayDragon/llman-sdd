---
depends_on:
  - pickle-vs-runner-codegen
title: 导航图边挂 @req 作追溯，不冒充行级约束
branch: sdd/link-graph-rows-to-reqs
base_branch: main
base_sha: 3c227d3d16ffebeb3cd5afb7337c0ed1927590a9
---

# 导航图边挂 @req 作追溯，不冒充行级约束

流程图 / 节点目录继续当**驱动表**（Studio 画、E 门查自洽）。行上的具体行为，靠指向已有 `@req` 的可执行规则来维护，而不是在图大纲里写 GWT，也不是 SDK 迭代边。

这是诚实的文档降级（追溯）：指针悬空可以红；指针指向的场景没测「这一行」仍可绿。

| 本族 | 角色 |
| --- | --- |
| delay `llmanspec-sdk` | 边对象带本列：本轮不做 |
| **本条** | 可选验证列；只给导航图（`@flow`，以及需要索引的 `@nodes` 之外的边表） |
| `table-driven-machine-oracle` | `@state` / `@decision_table` 不能只靠本列 |
| `pickle-vs-runner-codegen` | 0 步图大纲仍不是 runner 场景 |

与 delay `add-spec-glue-hygiene` 方向 C 同族：稳定 id 当键，不拿 GWT 原文当键。C 是「测试对齐 `@req`、不执行 GWT」；本条更窄：只给**导航图的每一行**挂验证指针。

## Why

人改表、Studio 画图。嵌套 `场景:` 已经在别的规则里测 Hub、XState、世界线。缺的是「这一行转移」和「哪几条可执行需求」之间的稳定钉。

现在有两套相近但不一样的指针：

| 列 | 挂在 | 含义 |
| --- | --- | --- |
| `@nodes` 的 `引用` | 节点 | 嵌套另一台图：`@req:rN` 或 `@req:rN#场景名`（N1–N6） |
| 边表 `条件` | 边 | MAY 写 `@req:rN` 指向**决策表**规则 |

都不是「这条边的行为由哪些可执行规则守护」。`引用` 被嵌套占了，不宜复用。

本仓 `studio-web` 示意（列名落实时再钉，草案用 `验证`）：

```
| 当前 | 触发 | 条件 | 目标 | 验证 |
| 启动与工作区就绪 | 打开主视图或深链 | | 主视图与导航态 | @req:r144 |
| 画布直编与草稿态 | 启动单步推演 | | 推演试跑态 | @req:r148 |
| 世界线与验收闭环 | 校验通过保存变更 | 门禁全绿 | 写保护与保存变更 | @req:r151 |
```

一格多个：`@req:r144 @req:r145`（分隔符落实时钉一种）。空格 = 这行还没有可执行守护（**导航图仍可过 E 门**；不要把空单元格做成 `--strict` ERROR）。

## 能守住什么，守不住什么

能：

- 指针悬空（req 不存在）→ ERROR，类似 N1。
- 指向的规则没有可运行嵌套场景 → 与 `spec unbound` 同口径（INFO 或 WARNING，落实时钉）。
- 改图时人 / agent 看见「这行声称由 r148 守护」，去改 r148 的场景而不是在 0 步大纲上编假 GWT。

不能（故意）：

- 不证明 r148 的 GWT **真的覆盖**「启动单步推演」这条边。指针是追溯，不是行级 oracle。
- 若业务逻辑**就是**这张状态图（xylitol `TurnCoordinator`、本仓 XState 编译器），空 `验证` 或只挂旁路 req 不够。那是 `table-driven-machine-oracle`，且本轮无 SDK。

```mermaid
flowchart LR
  table[导航表 E门]
  ptr[验证列 @req]
  scn[嵌套场景 已有 GWT]
  table --> ptr --> scn
```

## What Changes

- `@flow` 边表增加可选列（草案名 `验证`）。单元格：零个、一个或多个 `@req:<id>`，可选 `#场景名`。`@state` / `@decision_table` **不**靠本列冒充已测。
- MUST NOT 与 `@nodes` `引用`（嵌套）混义。
- 门禁：悬空 req ERROR；多值语法唯一；与 N1–N6 分号段，避免「嵌套失败」和「验证指针失败」分不清。空单元格静默（导航图允许无指针）。
- Studio 画边上可看见 / 编辑该指针。
- 不要求图大纲因此长出 GWT；0 步方言保持。
- 不实现 SDK 字段；无 SDK 时本列只服务 Studio / validate。

## Capabilities

- `validation`：新列族 + 指针门禁。
- `studio-core` / `studio-cli`：IR 与画布。
- `init-generators`：specs-structure 技能写清 `引用` vs `验证`；写清本列不是 oracle。

## Impact

- 旧表无该列仍合法（可选列）。
- 不替代 `check_command`；被指到的 `@req` 仍靠项目 runner 跑嵌套场景。
- 本仓 dogfood：r143 若是产品状态机，挂指针不等于 XState 已按行测。

## Open Questions

- 列名：`验证` / `需求` / `守护`？不用 `引用`。
- 多值分隔：空格、逗号、还是重复列？
- `@state` 边是否允许同列（仅作索引、文档仍写「不是 oracle」）？默认否，避免混义。
