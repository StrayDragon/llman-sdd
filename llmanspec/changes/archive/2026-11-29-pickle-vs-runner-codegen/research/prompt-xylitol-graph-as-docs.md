# 交给 xylitol 团队的调整题面（图方言 = 文档模型）

把下面「PROMPT」整段交给 xylitol 仓的 agent / 负责人。不是 llman-sdd 的实现任务，不要给 llman-sdd 提 SDK / 边导出 PR 来「等上游」。

---

## PROMPT

你在 **xylitol**（Rust workspace）上调整规格与测试，使「图方言 `.feature`」与「真正约束代码的测试」一致。上游 **llman-sdd 近期不提供 SDK**，也不会把 `validate --specs --strict` 绿当成行为已验证。

只改 xylitol 仓库。不要改 llman-sdd。不要 fork rstest-bdd 当主路径。不要为了 runner 在 `@state` / `@flow` / `@nodes` / `@decision_table` 大纲上写同文假 Given/When/Then（上游 E1 会 ERROR：`dialect outline must not carry placeholder steps`）。

### 上游已经更正的产品事实

1. `@state` / `@flow` / `@nodes` / `@decision_table` 是合法 Gherkin 上的解释 DSL，给人与 Studio 读，E1–E4 只检查表自洽（列名、确定性、可达、活性）。
2. 没有官方 `load → machine.edges`。`studio validate --specs --json` 没有边。`spec transitions` 是规则文档，不是表导出。不要等 CLI dump JSON，也不要等 crates.io 上的 `llmanspec`。
3. `spec unbound` 把「挂方言 tag 且 `例子:` 有数据行」的 0 步大纲算 bound。这只是规格形状，不是行被执行。
4. rstest-bdd 0.6 要求步骤里有 `<占位符>` 才按行展开；cucumber-rs `gherkin` 0.16（含本仓 `vendor/gherkin`）的 `excluded_scenario_outline` 不含 examples 关键字，0 步大纲的 `例子:` 会被吃进 description。只改宏不够。
5. 四种形态不能共用「迭代边」：状态机才是 `apply(state, event) → next`；决策表是 `decide(inputs) → action`；流程图常只能对拍轨迹；节点表只校验引用。

GitHub 背景：`https://github.com/StrayDragon/llman-sdd/issues/14`（问题成立；先前「方向是 SDK」的回复已更正为：当前是文档模型）。

### 你要达成的状态

人看 `llmanspec/specs` 仍能掌握业务方向；**但**凡是「表写错或实现写错必须红」的行为，红灯必须来自 **xylitol 自己的 `cargo test`**，不是 `llman-sdd validate`。

禁止的终态：

- 68 张 0 步图 + 空 `#[scenario]` `{}` + 门禁全绿，以为转移函数已被测。
- 拆掉现有领域 GWT / `#[scenario]`，只留 0 步表，干等 SDK。
- 在方言大纲上抄「假如运行时处于 / 当收到 / 那么后继为」三行脚手架。

### 先分类，再改（必须盘点后动手）

对 `llmanspec/specs/**/*.feature` 里每一张挂了图 tag 的大纲，标成下面之一（写入你的盘点表，不要混标）：

| 类 | 判据 | xylitol 侧怎么约束 |
| --- | --- | --- |
| **A. 业务即图** | 表就是生产转移函数或规则表（例如 `TurnCoordinator` 阶段矩阵、其它 `enum`+`match`、纯决策函数） | 约束必须在 `cargo test`。优先：**领域 GWT 场景大纲**（英文或领域列名、有真实步骤、**不要**挂 `@state` / `@decision_table`，以免 E1）。`#[scenario]` 绑这些步骤，step def 打生产 API。 |
| **B. 导航/说明图** | 给人看阶段/目录/嵌套结构，真逻辑在别的 `@req` 嵌套场景里 | 可以保留 0 步 `@flow` / `@nodes`（及确属导航的 `@state`）。**删除空 `#[scenario]`**。在规则正文或表下用文字指向真正可跑的 `@req`。E 门只保证图画得自洽。 |
| **C. 尚未分清** | 说不清生产入口是哪一个函数 | 先标 C，不要改写成 0 步。找代码评审拍板后再入 A 或 B。 |

若某张表已经 0 步且属于 A：不要加假 GWT。把它改回「有领域步骤、无方言 tag」的大纲，或保留 0 步当文档并**另写** `#[rstest]` / 手写参数化测试打生产 API（自读 `.feature` 是降级：gherkin 0.16 可能看不到 0 步的 `例子:`；漏行风险自负）。两种选能让「改 `目标` 单元格或改 `match` 分支」必红的那一种。

### 本仓现状注意（不要假设 issue 正文等于磁盘）

issue #14 描述过一次全量 0 步迁移（68 张图、0 行被执行）。交接时以**当前 git 树**为准重新计数：有的文件可能仍是领域 GWT + 英文列、无 `@state`（例如历史上的 `agent-runtime`「阶段转换矩阵」）。以磁盘为准分类，不要按 issue 里的数字盲改。

`vendor/gherkin` 已 fork 过 zh-CN `规则`。可选、非必须：给 `excluded_scenario_outline` 补上 examples 关键字，仅当你们决定继续自读 0 步表。这不是上游承诺，也不是 rstest-bdd 的替代。

### 验收（必须自动、可复述）

1. `llman-sdd validate --specs --strict` 仍绿（不要为了 runner 去撞 E1）。
2. 盘点表：每张图 tag 大纲有 A/B/C 标签；C 为 0 或列出明确负责人。
3. 类 A：对应生产函数至少有一条会随错边失败的测试（GWT 展开或参数化）。抽一条已知历史错边（`streaming | finish | turn_id_stale` 曾误写 `starting`，实现是相不变）证明测试会红。
4. 类 B：无空 `#[scenario]`；被指向的 `@req` 场景仍有步骤且 `cargo test` 覆盖那些场景。
5. 禁止新增「无步骤、无项目侧 oracle」的 `@state` 当唯一真源。
6. 不要修改 llman-sdd；不要在 PR 描述里写「等官方 SDK」。

### 你不要做的

- 不要把 `framework: rstest-bdd` 理解成「0 步图会被展开」。
- 不要把假 GWT 当 parser 脚手架（有步骤时 gherkin 0.16 才看得到 `例子:`，但假步骤撞上游 E1）。
- 不要扫描或改 llman-sdd 仓库。
- 不要引入 Node/Bun 才能跑的测试来读图。

### 产出

1. 盘点表（feature 路径、场景名、tag、A/B/C、现有测试入口）。
2. 对 A/B 的具体补丁（规格 + Rust 测）。
3. 仍绿的门禁命令与一条「故意改错边会红」的复现说明。
