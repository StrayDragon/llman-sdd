# Research prompt：单引擎图 DSL SDK + 多语言客户端代码生成

把下面「PROMPT」整段交给调研 agent / 自己开会话。本文件是草稿 `llmanspec-sdk` 的调研题面，不是规格。

---

## PROMPT

你是在给 **llman-sdd** 设计「图方言 SDK」的方案调研，不是写实现、不改仓库代码。

只引一手资料（官方文档、规范、源码、发布说明）。每条论断带 URL 或路径。禁止用「业界常用」这类无出处句子。产出一份可比对的方案报告，不是教程。

### 产品是什么

llman-sdd 是 spec 驱动开发 CLI（Bun + TypeScript monorepo）。用户项目的行为合约写在 `llmanspec/specs/**/*.feature`（Gherkin，本产品 locale 为 zh-Hans）。

其中一部分 `.feature` 用**图方言 DSL**描述状态机 / 流程图 / 节点表 / 决策表，不是普通 BDD 场景：

| tag | 含义 | 0 步大纲 | zh-Hans 列族（锁定，无英文别名） |
| --- | --- | --- | --- |
| `@state` | 状态机边表 | 必须 | `当前` `触发` `目标`，可选 `条件` 等 |
| `@flow` | 流程图边表 | 必须 | `当前步骤` `分支` `下一步` |
| `@nodes` | 节点属性表 | 必须 | `节点` + 可选 `引用`（嵌套另一台图：`@req:rN` 或 `@req:rN#场景名`） |
| `@decision_table` | 决策表 | 必须 | 另列族 |

方言大纲 **MUST** 直接挂 `例子:`，禁止为了 runner 展开而写占位 `假如/当/那么`（E1：`dialect outline must not carry placeholder steps`）。E1–E4 只证图自洽（列名、确定性、可达、活性），**不证**表格与生产实现一致。

`llman-sdd spec unbound` 对「挂方言 tag 且 `例子:` 有数据行」的 0 步大纲已经算 bound。这只说明规格形状，不说明行被执行。

### 问题（GitHub #14）

用户按文档写完图、`validate --specs --strict` 全绿，仍然：

1. 没有任何官方、稳定的「边列表」给测试消费。`studio validate --specs --json` 只有 `{machineKey, mode, sourceFile, valid, diagnostics}`，没有 edges。`spec transitions` 是规则文档，不是表导出。
2. 声明 `framework: rstest-bdd` 无法兑现 0 步大纲：rstest-bdd 0.6 要步骤里有 `<占位符>` 才按行生成 case。
3. 更底层：cucumber-rs `gherkin` 0.16（含 xylitol 的 `vendor/gherkin` fork）`excluded_scenario_outline` **不含** examples 关键字，0 步大纲的 `例子:` 会被吃进 description，AST 里没有表。假 GWT 在这条栈上首先是 parser 脚手架。假 GWT 还和 E1 对撞，不能当正统。

真实代价：xylitol（Rust，第一外部用户）自己 parse `.feature` 表驱动 `TurnCoordinator::transition`，第一张 11 行表就打中错边；门禁始终绿。本仓自举 `studio-web` 九行 `@state` 同样空洞：XState 测读手写 `demos.ts`，不是活规格。

### 否决方向

- **用户契约做成 CLI dump JSON**（`spec transitions --json` 或 validate 载荷加 `edges`）。每个仓会再 parse 一遍中文列名；DSL 语义散落在用户胶水里。JSON 最多当 SDK 内部实现细节。
- **每个语言手写一套 SDK、各 parse Gherkin。** 我们要的是：一份引擎 + 自动生成各语言客户端（或等价的「单实现、多语言面」），而不是 N 份手维护绑定。
- **在 `.feature` 里为 rstest-bdd / bun-bridge 复制同文假 GWT。** 约束要换绑到「SDK 迭代边 → 打生产 API」，不是解绑成纯文档。SDK 落地前，xylitol 现有 `#[scenario]`+领域步骤仍是生产约束，调研方案不得建议「先拆测试只留表」。
- **修 rstest-bdd 上游当主路径。** 即便宏按 0 步展开，gherkin 0.16 仍然可能没有 Examples。

### 目标用户 API（示意，调研可改形状，但语义必须覆盖）

```ts
const spec = await LlmanSpec.load(repoRoot); // 读用户项目 llmanspec/specs，不要强迫用户先装 CLI 再 pipe JSON
const m = spec.machine("capability/rN/场景名"); // 稳定键，与现有 machineKey 对齐
for (const e of m.edges) {
  // 边要带方言列语义：当前/触发/条件/目标（或 flow 列族），不要强迫用户记 uid
  assertTransition(e);
}
```

Rust / Python / 其它语言必须是**同一语义**：`load` → `machine` → `for e in edges`。禁止文档把「自己 parse Gherkin」或「自己啃 CLI JSON」写成推荐路径。

现有仓内抽取（不是稳定用户面，但是语义真源）：

- `packages/core`：`extractStudioMachines(SpecEntry[]) → { machine: StudioMachineIR, draft }`
- `StudioMachineIR`：`machineKey, capability, reqId, ruleTitle, scenarioName, graphKind, initialStateUid, columns, states[], transitions[]`
- `StudioTransitionEdge`：`uid, fromUid, event, condition?, action?, actor?, edgeKind?, meta?, toUid`
- 解析：`@cucumber/gherkin`（官方 i18n，含 zh-CN「规则」），**不是** cucumber-rs gherkin 0.16
- core 纯域：无文件系统；CLI 才碰盘。SDK 的 `load(root)` 必然有 I/O，但图语义必须与 core 同一套规则，禁止第二套列名/tag 实现

后续方言会给边加可选 `验证` 列（一个或多个 `@req` 指针）。SDK 边对象要能演进加字段，生成出的客户端要跟着变，而不是每个语言仓库改一遍。

### 硬约束

| 项 | 要求 |
| --- | --- |
| 解析真源 | 只承认一套图 DSL 解释器（与现有 E 门、locale 列族、0 步、`引用` 嵌套同一规则） |
| 多语言 | 客户端代码**生成**或由单实现暴露（WASM / FFI / 稳定 IR codegen），禁止 N 份手写 parser |
| 第一刀语言 | TypeScript（本仓已是 TS；用户测试也会是 bun/node） |
| 第一外部用户 | xylitol：Rust workspace，rstest-bdd 0.6，vendor gherkin 0.16（已知不能当 0 步边源） |
| 运行时 | 本仓运行时代码只准 `node:` / Web 标准 API；Bun 专属 API 仅构建/测试。SDK 若进本仓须遵守 |
| 分发 | CLI 目前 `bun build --compile`；SDK 是给**用户项目依赖**的库，不是只给 CLI 内部用 |
| `load` | 用户项目根有 `llmanspec/specs` 即可；调研需比较「纯库读盘」vs「必须已安装 llman-sdd CLI」 |
| 兼容 | 不改 E1–E4、不改 0 步方言来迁就某语言 runner |
| 生成物 | 生成的客户端必须能进用户 CI（可复现、可锁定版本），不能「每次开发机手跑脚本才有绑定」 |

### 请评估的方案族（可增，须说明为何增）

对每一族给出：成熟度、典型项目、生成入口（schema 从哪来）、TS/Rust/Python 现状、0 步 Gherkin 是否根本碰不到、与「单引擎」的契合度、对 xylitol 的落地路径、主要风险。

1. **共享 WASM 引擎**：core 编译成 WASM，各语言薄绑定（wasm-bindgen / wasmtime / wasmer）。解析仍在 TS 还是要把抽取改成可编译目标？
2. **稳定 IR + 多语言 codegen**：引擎输出一份规范 IR（JSON Schema / protobuf / Cap’n Proto / FlatBuffers / CUE / Smithy / OpenAPI / TypeSpec / zod→JSON Schema）。各语言从同一 schema 生成类型 + 很薄的 `load`（load 若仍要 parse `.feature`，codegen 只解决了类型，没解决引擎）。
3. **UniFFI / Diplomat / napi-rs / PyO3 / rust-cpython**：若引擎改写成 Rust 再向外生成。代价：本仓今天是 TS core。
4. **Tree-sitter / 自研 PEG 再生成**：不要默认这条；Gherkin 已有 `@cucumber/gherkin`。只有在证明官方 parser 不能进 WASM/FFI 时才考虑。
5. **CLI 当引擎、客户端只是生成的 RPC/JSON 包装**：用户契约仍禁止「手写 jq」；若生成的 client 把 CLI 当实现细节，须说明离线、版本对齐、Windows、无 Node 的 Rust CI 怎么跑。
6. **cucumber 官方 pickle / messages（`@cucumber/messages`）当 IR**：0 步大纲在官方 pickle 里会展开成 N 个 0-step pickle。这能不能当边源？和方言列族、E 门、`@nodes` 引用如何对齐？rstest-bdd 不走 pickle。
7. **其它 2024–2026 仍在维护的「一份 API 多语言 SDK」工具链**（Google 的 gapic、AWS smithy、Connect/Buf、typespec、openapi-generator、tnk-go 等）：只列**仍然活着、能从一份 IDL 出 TS+Rust** 的；过期工具标过期并丢掉。

特别回答：

- 「只生成类型、解析仍各写」算不算违反「不要多 SDK 维护」？我们的判断是算违反，除非你能证明解析是平凡的（它不是：locale 列、0 步、tag 白名单、嵌套 `引用`）。
- cucumber-rs gherkin 0.16 能否靠给 `excluded_scenario_outline` 补 examples 关键字变成可信边源？即使能，它仍不是 `@cucumber/gherkin`，会不会变成第二套引擎？
- 生成物放哪：本 monorepo 发多包（`@llman-sdd/spec`、`llmanspec` crate on crates.io），还是独立 `llmanspec-sdk` 仓库？和 llman-sdd 版本如何对齐（semver / 同发行源）？

### 成功标准（用来打分，不是口号）

用户（含 xylitol）新增一张 `@state` 0 步表后：

1. 不改方言、不写假 GWT；
2. 测试里 `for e in machine.edges` 能看到新行；
3. 打生产转移函数，错边会红；
4. 本工具发版后，TS 与 Rust 客户端的边语义同期更新，不靠人工各改一份 parser。

### 你不要做的

- 不要写 llman-sdd 补丁或 xylitol 补丁。
- 不要建议改 E1 放行假 GWT。
- 不要把「每个语言维护一份 OpenAPI client 手写 parse feature」包装成 codegen。
- 不要给未引用的推荐。

### 产出格式

1. **一句话结论**：推荐哪一族，为什么另外几族淘汰。
2. **对比表**：方案 ×（单引擎、TS、Rust、Python、生成管线、xylitol 路径、版本对齐、风险）。
3. **推荐架构草图**（mermaid）：哪一块是人写引擎、哪一块生成、用户测试依赖什么包。
4. **最小 API 面**：`load` / `machines()` / `machine(key)` / `edges` / 校验（可选跑 E 门）各语言签名草案。边字段用方言列名还是 `from/event/to`？给出取舍（本产品列族锁定中文，但 Rust ident 不能用 `当前` 当字段名——必须给映射方案）。
5. **对 #14 的重新评估条件**：怎样才算 xylitol 能删手写 parser；TS-only 第一刀算不算只解决问题 1 的一半。
6. **引用列表**。

字数：事实紧，散文 < 1500 词。表可以密。
