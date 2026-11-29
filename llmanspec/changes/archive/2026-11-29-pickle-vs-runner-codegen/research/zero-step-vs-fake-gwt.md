# 0 步图 vs 假 GWT：rstest-bdd / vendor gherkin / @cucumber/gherkin MVP

实验仓：`/tmp/llmanspec-pickle-mvp`（xylitol `vendor/gherkin` + crates.io `rstest-bdd 0.6.0` + llman-sdd `@cucumber/gherkin@43`）。

## 三个夹具

**A. 方言 0 步**（`features/a_zero_step.feature`）— 本产品 `@state` 口径：

```
@state
场景大纲: 阶段转换矩阵
  例子:
    | 当前 | 触发 | 目标 |
    | idle | begin | starting |
    | starting | stream | streaming |
    | streaming | cancel | cancelling |
```

**B. 假 GWT 复制**（`features/b_fake_gwt.feature`）— 两张表抄同一组步骤：

```
假如 运行时处于 "<当前>"
当 收到 "<触发>"
那么 后继为 "<目标>"
```

**C. xylitol 现役口径**（`features/c_xylitol_style.feature`，对齐 `agent-runtime.feature` r2905）：

```
假如 运行协调器处于 "<from>" 阶段
当 协调器事件 "<event>" 且守卫 "<guard>"
那么 协调器阶段为 "<to>"
```

列名是英文 `from/event/guard/to`，无 `@state`。

## 实测

| 面 | A 0 步 | B 假 GWT ×2 | C xylitol 口径 |
| --- | --- | --- | --- |
| `@cucumber/gherkin` pickle | **3 pickle / 各 0 step** | 6 pickle / 各 3 step | 3 pickle / 各 3 step |
| llman-sdd bun-bridge | **跳过整张大纲**（`steps.length===0`） | 展开 6 行 | 展开 3 行 |
| xylitol vendor gherkin 0.16 | **Examples 被吃进 description**；`examples_blocks=0` | 2 场景 × 3 行可见 | 3 行可见 |
| rstest-bdd 0.6 `#[scenario]` | 绑不上（表不在 AST） | **6 case 全绿** | **3 case 全绿** |
| E1 `@state` | **过**；`extractStudioMachines` 3 边 | **ERROR** `dialect outline must not carry placeholder steps` | 未 tag → 门禁跳过；extract **0 机** |

0 步被 gherkin 0.16 吞掉的现场（`tests/sdk_iter.rs`）：

```
description=Some("例子:\n| 当前 | 触发 | 目标 |\n| idle | begin | starting | ...")
examples_blocks=0
```

根因：`vendor/gherkin/src/keywords.rs` `excluded_scenario_outline` 含 given/when/then，**不含 examples**（`例子`）。有 GWT 时 description 在 `假如` 处停，表才能挂上。见 cucumber-rs gherkin 0.16；xylitol 只补了 zh-CN `规则` 提升，没补这处。

`@cucumber/gherkin@43` 的 `compile()` 对 0 步大纲按行出 pickle（本仓 `packages/core` / bun-bridge 同源解析）。bun-bridge 随后主动 skip：`tests/bdd/runner.ts` 265、336 行。

## xylitol 现役不是方言图

`llmanspec/specs/agent-runtime/agent-runtime.feature` r2905「阶段转换矩阵」已写那三行协调器 GWT + 英文列。`tests/bdd/bindings_agent_runtime.rs` 空 `#[scenario]` + `steps_agent_runtime.rs` 三步定义打 `TurnCoordinator`。`server-core`「就绪阶段转换表」又抄一版「监听器处于…」。每张状态图都要改三个词，步骤无领域语义。

不能挂 `@state`：假 GWT 撞 E1；英文列撞「unsupported column headers」（`tests/unit/transitions.test.ts`）。

## 更好的模型（MVP 已证）

执行面不要写进 `.feature`：

- **TS / 本仓**：`extractStudioMachines` 已从 0 步 `@state` 拿出 3 边，E 门绿。
- **Rust / xylitol**：不能对 0 步表用现有 vendor gherkin 做 `for e in edges`，除非 SDK 用 `@cucumber/gherkin`（WASM）或给 `excluded_scenario_outline` 补 examples 关键字。在补丁之前，假 GWT 只是 **parser 脚手架**，不是业务。

rstest-bdd `{当前:string}` 编译失败（placeholder 须 ASCII）；大纲替换后的步骤文本可以用 `{from:string}`。中文 **列名当 fn 参数** 在带 GWT、表可见时可以（B 的 6 case）。0 步路径根本走不到这一步。
