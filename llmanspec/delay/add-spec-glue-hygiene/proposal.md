---
depends_on: []
title: "[Deferred] Gherkin 规格与跨语言测试绑定的反向缺口"
---

# Gherkin 规格与跨语言测试绑定的反向缺口

## Why

Gherkin `.feature` 既是 Studio / 人看的规格 SSOT，又常被项目 BDD runner 按步骤原文、场景标题去匹配 glue。正向（规格有 → 必须有实现）由项目 `check_command` 保证。反向（glue / `#[scenario(name=)]` 还在 → 规格已经不要）默认测试仍绿，覆盖口径会骗人，以后每次改规格都要为死绑定付账。

用户用哪种 runner、几种组合叠在一起，工具无法断言（本仓 bun 桥、xylitol rstest-bdd、crystalith 可执行 feature 不在 `llmanspec/specs`、scalim 根本没有 step def）。不能靠自动发现表当真理，也不该再加 CLI 假装统一。

当前没有可落地的方案。先停在 delay，调研和社区反馈补齐后再正式化。实证见 `research/`。

## What we tried (not shipping)

- CLI `spec hygiene`（git + rg 出 Prompt）：跨栈匹配语义不是一份，自己 slop。已撤回。
- 技能清扫剧本（曾名 glue-hygiene / specs-doctor）：只是扫帚，不降低以后改规格的代价；runner 组合仍不可穷尽。未实施。

## Directions (unsolved)

根因：同一份 Gherkin 原文既当规格又当执行键。

| | 做法 | 利 | 害 |
| --- | --- | --- | --- |
| A | `llmanspec/` 内放绑定，llman-sdd 当 TS 一级 runner | unused 与解析同源 | 变成跨语言测试框架；Rust/Python 夹具要迁或包库 |
| A' | 各语言 runner 吐 usage JSON，TS 只汇总 | 匹配跟真实 runner 走 | 每种 runner 要养 reporter |
| B | 项目自备反向检查命令 | 不解析外语言 AST | 用户养脚本；多数 unused 默认不失败；新仓没有 |
| C | 测试用 `@req` 对齐，不执行 GWT 字符串 | 改规格文案不炸 glue | 失去「场景即测试」 |
| D | 体检技能让 agent 观察仓库、人裁 | 零新命令 | 不保证清完，不能默认进 CI |
| E | 产品 specs 与可执行 features 两棵树 | 改产品文案不必改 glue | 两份 Gherkin 会漂 |

纯 TS 去验跨语言仓：若为了执行，重活在 step 如何驱动 Rust/Python；若只为检查绑定，扫描器仍不知道 glue 长什么样。更诚实的是 A' / B，不是「纯 TS 扫描当真理」。

## Capabilities

未定。正式化时再划。可能动 `init-generators`（技能）、`config-schema`（可选反向检查命令），或根本不改工具、改用法（C）。

## Impact

- 不改活规格、不加 CLI、不绑分支。
- 本仓仍有约 30 条死 step 与同文双注册（runner 全绿）；那是债务样本，不是本 delay 的实施范围。

## Open Questions

- `.feature` 在社区里主要是可执行验收、给人看的规格，还是故意两份？死 glue 有没有人当 CI 红门？
- cucumber usage / `cargo bdd unused` 实际用得多吗？
- 用 `@req` 当测试键、Gherkin 只给人看，有没有长期实践？
- 跨语言工具更接受统一 runner、项目自备 unused 命令，还是不要字符串匹配 GWT？
- 用一种语言的 cucumber 去验收另一种语言的产品（step 里 spawn CLI）养不养得下去？
- 上层 TS 检查器要求用户仓装 Bun，Rust-only / Python-only 团队能不能接受？
