---
depends_on:
  - pickle-vs-runner-codegen
title: 仅状态机与决策表可由项目自备 oracle；本工具不提供 SDK
branch: sdd/table-driven-machine-oracle
base_branch: main
base_sha: 174f1702887b424dd1b49be7026412b0a2fb24e1
---

# 仅状态机与决策表可由项目自备 oracle；本工具不提供 SDK

`link-graph-rows-to-reqs` 给导航图挂追溯指针。有一类图**不能**只靠指针：表描述的就是生产状态机或规则函数。本工具本轮不提供边列表 SDK；若项目要行为约束，只在这两种形态上自备测试，且必须自己提供 `apply` / `decide`。

| 本族 | 角色 |
| --- | --- |
| delay `llmanspec-sdk` | 官方 IR：本轮不做 |
| `link-graph-rows-to-reqs` | `@flow` / `@nodes`：追溯，不是本条 |
| **本条** | 口径：只有 `@state` / `@decision_table` 适合项目侧 oracle |
| `pickle-vs-runner-codegen` | 0 步、假 GWT 不写；无 SDK 则图仍是文档 |

## Why

#14 在 xylitol 上已经发生：阶段矩阵 11 行，E 门全绿，第一次用表驱动 `TurnCoordinator::transition` 就打中错边。那次消费是**项目自己 parse `.feature`**，不是本工具出口。本仓同类空洞：`studio-web` 九行门禁绿，XState 测读手抄 `demos.ts`。

四种形态没有同一个最小接口。扁平 `for e in edges` 只对状态机成立，对决策表应变 `decide(inputs)`；流程图往往只能对拍轨迹；节点表只校验引用。本条**不**覆盖 `@flow` / `@nodes`。

无 SDK 时，本条不是产品功能，是用法边界：不要假装 validate 已经替用户测了转移函数。

| 形态 | 项目若要约束须提供 | 无此回调时 |
| --- | --- | --- |
| `@state` | `apply(state, event, ctx?) → next` | 表只是文档 + E 门 |
| `@decision_table` | `decide(inputs) → action` | 同上 |
| `@flow` / `@nodes` | 不适用本条 | 走追溯或保持结构文档 |

## 何时用指针，何时用项目 oracle

| 图在业务里的角色 | 守护 |
| --- | --- |
| 导航 / 说明流程图，真逻辑在别的 `@req` 场景 | `验证` 列指向那些 req（`link-graph-rows-to-reqs`） |
| 转移函数或规则函数就是产品 | 项目测试逐行打生产入口；官方不提供 IR |
| 一行两种都有 | 指针不能代替 oracle |

xylitol 在无 SDK 下的合法形态（示意，不是本工具 API）：

```rust
// 项目自己读表，或保持领域 GWT + #[scenario]
// 不要等 LlmanSpec::load
for row in project_local_rows() {
    let got = TurnCoordinator::transition(parse_state(&row.from), parse_event(&row.event, &row.guard));
    assert_eq!(got, parse_state(&row.to), "{row:?}");
}
```

自写 parser 是已知降级（漏列、错列、gherkin 0.16 可能吞 0 步 `例子:`）。领域 GWT 大纲（无 `@state` tag）可走 rstest-bdd，且不撞 E1。两种里选能红灯的，不要空 `#[scenario]`。

## What Changes

- 文档 / specs-structure：写清「业务即图」仅 `@state` / `@decision_table`；无 SDK 则约束是项目测试的责任，不是 validate。
- 不发明 runner，不导出官方边 JSON 当用户契约。
- 本仓 dogfood（`demos.ts` 对账）依赖官方 IR，跟 delay `llmanspec-sdk`，不在本条实施。
- 反向运行时守卫（实现不得走出表）不在本条。

## Capabilities

- `init-generators`：技能口径。无新包。

## Impact

- 不改 E1–E4。不改 0 步方言。
- xylitol 等仓按交接题面自己保住行为测试：`../pickle-vs-runner-codegen/research/prompt-xylitol-graph-as-docs.md`。

## Open Questions

- 技能里是否点名「自写 `.feature` parser 是降级、优先领域 GWT」？
