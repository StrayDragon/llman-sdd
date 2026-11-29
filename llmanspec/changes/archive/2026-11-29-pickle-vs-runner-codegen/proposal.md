---
depends_on: []
title: 图大纲保持 0 步；图方言是文档模型，不写假 GWT
branch: sdd/pickle-vs-runner-codegen
base_branch: main
base_sha: dc8d3dc590d791074c0d6fce859385b829833fbe
---

# 图大纲保持 0 步；图方言是文档模型，不写假 GWT

Gherkin 是图方言的**文档宿主**，不是可执行宿主。0 步大纲留给 Studio 与人读；BDD runner 不跑这些行。本工具近期不提供 SDK，因此图表格对代码没有官方约束。

| 本族 | 角色 |
| --- | --- |
| delay `llmanspec-sdk` | 单解释器 / IR / 分发：本轮不做 |
| `link-graph-rows-to-reqs` | 导航图（`@flow` / `@nodes`）：追溯到已有 `@req`，不冒充行级 oracle |
| `table-driven-machine-oracle` | 仅 `@state` / `@decision_table`：若项目要行为约束，自备 `apply` / `decide` |
| **本条** | 钉口径：0 步留下；假 GWT 不写；E 门 ≠ 可执行规格；bound ≠ 被测覆盖 |

## Why

E1–E4 只证图自洽（列名、确定性、可达、活性）。`spec unbound` 对挂方言 tag 且有数据行的 0 步大纲已经算 bound（r9）。那只说明规格形状。改表或改实现，validate 都可以继续绿。

rstest-bdd 和本仓 bun-bridge 都不会对 0 步大纲逐行生成测试。缺口是 runner 语义，也是宿主选择：Gherkin Outline 的 `Examples` 是给步骤填参的，不是图编译器。不要为迁就 runner 在每张图上抄同文假 GWT——那是噪音，且撞 E1（`dialect outline must not carry placeholder steps`）。

曾经把「执行面是 SDK」当成换绑。SDK 本轮不做，所以换绑不成立。诚实状态：图是可校验文档；约束若存在，只在项目自己的测试里（领域 GWT，或项目自备表驱动）。没有后者就不要拆前者。

```mermaid
flowchart LR
  table["0 步图 例子表"]
  egate["E1-E4 自洽"]
  studio["Studio / 人读"]
  tests["项目测试 非本工具"]
  table --> egate
  table --> studio
  table -.->|"无官方消费面"| tests
```

## What Changes

- 技能 / 文档（`init-generators`：`llman-sdd-specs-structure` 等）：写清两套语义。validate / `studio validate --specs` 只宣称**可校验的规格模型**，不宣称可执行规格。`spec unbound` 的 bound 不是 oracle-covered。
- 拆图类：`@state` / `@decision_table` 在产品上仍是「业务即图」候选，但**无 SDK 时不强制、也不提供**行级消费；`@flow` / `@nodes` 是导航/结构文档。禁止用「迭代边」假装四种形态都有行为约束。
- 技能现有句「每个新场景必须有可被 `bun test tests/bdd` 执行的步骤」与 0 步方言冲突，propose 本条时改掉：方言 0 步表不是 BDD 场景。
- **拒绝**：每张大纲抄「处于/收到/后继」；拒绝空 `#[scenario]` 当绑定；拒绝平行第二张有步表；拒绝把 CLI JSON / 自写 `.feature` parser 写成官方路径。
- **不改** r124 去放行占位步骤。不把「没写 oracle」做成 `--strict` ERROR（没有声明方式，且会滑向扫描用户测试）。
- bun-bridge：继续跳过 0 步。
- rstest-bdd：不修上游当本工具主路径。

## Capabilities

- `init-generators`：技能口径（无 SDK 包名）。
- 不改 validation r124；不改 E1–E4 算法。

## Impact

- 图规格保持短、可画。噪音 GWT 不进 SSOT。
- 用户项目（含 xylitol）必须自己保住 spec↔测试↔实现；本工具不保证图表格驱动代码。
- 交接题面：`research/prompt-xylitol-graph-as-docs.md`。

## Open Questions

- 人读 `spec transitions` 是否加一句「本命令不是表导出，图不是可执行规格」？
- specs-structure 技能「每个新场景必须有步骤」与 0 步表的具体改写句。

## Further Notes

- MVP：`research/zero-step-vs-fake-gwt.md`。0 步表在官方 pickle 里按行展开、在 bun-bridge 被 skip、在 gherkin 0.16 里表丢失。
- 约束 vs 文档调研：`../../delay/llmanspec-sdk/research/prompt-model-as-constraint.result.md`。
