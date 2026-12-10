---
depends_on: []
title: "[Deferred] 发布 llmanspec-sdk：图方言 DSL 的官方解释器"
---

# 发布 llmanspec-sdk：图方言 DSL 的官方解释器

本轮不做。没有官方 SDK、没有分型 IR、没有多语言分发。图方言当前是可校验的文档模型，不构成对用户代码的约束。解释器与 WIT 内核调研留在 `research/`，恢复本条时再立项。

> **2026-12-03 裁决备注**：保留在 `delay/` 作为核心长期演进项，**冻结 Rust + WIT 重方案**（在非 TS 重度外部仓成规模前不引入跨语言构建复杂度）。若本仓自举或 TS 生态（含 `../add-llmanspec-acceptance-harness/`）先行需要消费图 IR，优先拆分为极轻的 **TS-only 纯函数导出包**。

活跃口径在 `../../changes/`：`pickle-vs-runner-codegen`（0 步、假 GWT 不写、门禁 ≠ 行为）、`link-graph-rows-to-reqs`（导航图追溯）、`table-driven-machine-oracle`（仅状态机/决策表可由项目自备 oracle）。xylitol 交接题面：`../../changes/pickle-vs-runner-codegen/research/prompt-xylitol-graph-as-docs.md`。

---

本族底座（恢复后）。`@state` / `@flow` / `@nodes` / `@decision_table` 加 zh-Hans 列族已经是一种 DSL。用户项目不该各自 parse `.feature`、也不该把 CLI dump 的 JSON 再解析一遍。

| 本族 | 角色（恢复后） |
| --- | --- |
| **本条** | SDK：按形态分型 IR，不是万能 `edges` |
| `link-graph-rows-to-reqs` | 导航图追溯列 |
| `table-driven-machine-oracle` | 仅 `@state` / `@decision_table` 的项目 oracle 口径 |
| `pickle-vs-runner-codegen` | 0 步；假 GWT 不写；无 SDK 时图是文档 |

## Why

#14：门禁绿，xylitol 仍自己抽表。core 已有 `extractStudioMachines`，但这是仓内库，不是给用户项目的稳定面。若产品只做成 `studio validate --json` dump：

- 每个仓写一遍「调 CLI → 拆 JSON → 对中文列名」
- 列族 / tag / 嵌套 `引用` 一变，所有脚本一起漂
- 图方言的语义（谁算边、谁算节点表、0 步、locale 列）散落在用户胶水里

DSL 的解释权留在本工具。用户测试写的是「对每条边调用我的转移函数」，不是「如何认出一张 `@state` 表」。

## What Changes

发布 **llmanspec-sdk**（包名落实时钉；与 CLI 同发行源）。第一刀 TypeScript（抽取已在 `@llman-sdd/core`，宜收成独立、文档化的用户面，避免用户依赖 CLI 内部模块）。

用户侧形态（示意，不是钉死的 API）：

```ts
const spec = await LlmanSpec.load(repoRoot);
const m = spec.machine("studio-web/r143/Studio Web 主态流转");
for (const e of m.edges) {
  // e.当前 / e.触发 / e.条件 / e.目标
  assertTransition(e);
}
```

Rust / Python 后续 port 必须同语义，用户同样 `for e in machine.edges`，**禁止**把「自己 parse Gherkin」或「自己啃 CLI JSON」写成推荐路径。非 TS 的实现可以是：WASM 同一套解析、或 SDK 内部调本工具引擎。JSON dump 若存在，只是 SDK 的实现细节，不是用户契约。

SDK 守住的 DSL 面（与现有校验同一套规则，不另起列名）：

- 白名单 tag、locale 锁定列族、0 步大纲
- 边 / 节点 / 决策表分流
- `@nodes` `引用` 嵌套
- 之后 `link-graph-rows-to-reqs` 的验证列

不做：

- 新 CLI 子命令当主入口（CLI 可以内部用 SDK）
- 教用户 `jq` 边列表
- 在用户 `.feature` 里为了 runner 展开而复制 GWT（见 `pickle-vs-runner-codegen`）

本仓 dogfood：自举测改走 SDK 读活 `studio-web.feature`，不再以 `demos.ts` 为边的真源（细节在 `table-driven-machine-oracle`）。

## Capabilities

- 新包 / 导出面（monorepo 包布局、init 文档）。
- `init-generators`：技能写「图 DSL 用 SDK 迭代边」，不写 dump JSON 教程。
- `studio-core`：抽取逻辑是 SDK 的实现，不复制第二套。

## Impact

- 用户测试依赖 SDK 版本，与 llman-sdd 发行对齐。
- 不改 E1–E4、不改 0 步方言。
- xylitol 等非 TS 仓要等对应语言 port，或先用过渡绑定；过渡不得变成文档里的正统。

## Open Questions

- 包名：`llmanspec` / `@llman-sdd/spec` / `llmanspec-sdk`？
- TS 是否从 core 再导出一层，以免用户拉进 CLI、模板、git 端口？
- 多语言客户端：**生成或单实现多面**，禁止 N 份手写 parser。调研题面：`research/prompt-multi-lang-sdk.md`。cucumber-rs gherkin 0.16 不能当 0 步边源。
- `load(root)` 是否要求已安装 CLI，还是纯库读 `llmanspec/specs`？→ RFC 建议纯库 `node:fs` / `std::fs`，不经 CLI。见 `research/rfc-wit-kernel.md`。

## Further Notes

- 架构 RFC（Rust kernel + WIT + TS 壳，Clean-Break）：`research/rfc-wit-kernel.md`。结论：可行；内核必须包含整份 `parseCapability` 而非只抽边；Phase 1 对拍期双跑；WASM 禁止 WASI import；Gherkin 主选投影解析器 + corpus 对拍 `@cucumber/gherkin@43`，不选官方 C、不把 cucumber-rs 0.16 当长期引擎。机器可读边与 runner 契约待图方言标签稳定后再评估；Rust crate 落地是重新评估的前置。
