---
depends_on: []
title: "[Deferred] llmanspec 内绑定并由 llman-sdd 作 TS 一级 runner"
---

# llmanspec 内绑定并由 llman-sdd 作 TS 一级 runner

## Why

Gherkin `.feature` 同时是 Studio 规格 SSOT 与各语言 BDD 的执行键。正向 undefined 由项目 runner 保证；反向 unused 默认不红。若要 **unused 与解析同源、和 Studio 同一份 feature**，一条路是：可执行绑定写在 `llmanspec/` 合适子目录，llman-sdd 当 TypeScript 一级 runner。

本仓与 crystalith 的 bun 桥已经靠近这条。升成产品则维护面从工作流扩到跨语言 BDD 运行时。当前不落地，停在 delay。问题背景与本仓死胶水实证见 `../add-spec-glue-hygiene/`。

## What Changes（未实施）

- 可执行场景与 step 写在 `llmanspec/` 内，统一 TS runner（`bun:test` / cucumber-js 一类），单一解析。
- 其它语言仓把被测系统当 CLI / HTTP / 子进程；step 在 TS 里编排。
- 未定义与 unused 同一套 IR，可进产品门。

**A'.** 不改测试语言，只收一份 usage JSON（pattern、文件、是否被当前 feature 用到）。各语言薄适配器上报，TS 只汇总。比完整一级 runner 轻，仍要养每种 reporter。

纯 TS 去验跨语言仓的三档：

| 档 | 做法 | 实际得到什么 |
| --- | --- | --- |
| 执行 | feature 仍在 specs，step 改 TS，step 里 spawn CLI / HTTP / `cargo test` | unused 同源；夹具极重；用户必须跑 Bun；本质是 TS 编排别人的测试 |
| 扫描 | TS 用字符串扫 `#[given]`、`@scenario`、pytest 名 | 不知道 glue 长什么样；`{param}`、共用步骤、两棵树会误报 |
| 汇总 | 即 A' | 匹配跟真实 runner 走；每种 runner 要养 reporter |

扫描档不是本 delay 的目标。更诚实的产品形态是完整一级 runner 或 A'。

## Capabilities

未定。正式化时才划。可能动 runner、`init-generators`、`config-schema`，并要求用户仓能跑 Bun。

## Impact

- 不改活规格、不加 CLI、不绑分支。
- xylitol 级 Rust 夹具要么迁 TS，要么再包库；scalim 要新运行时；Rust-only / Python-only 团队未必接受 Bun。
- 项目自备反向检查命令（`specs.check_dangling_bdd_command`）与规格体检技能是另一条已立项的路，不在本 delay 实施。

## Open Questions

- 用户是否接受「工作流工具变成测试框架供应商」？
- A' 的 usage JSON 最小字段是什么？谁养各语言适配器？
- 用 TS cucumber 去验收另一种语言的产品（step 里 spawn CLI）养不养得下去？
- 上层检查器要求用户仓装 Bun，能不能接受？
