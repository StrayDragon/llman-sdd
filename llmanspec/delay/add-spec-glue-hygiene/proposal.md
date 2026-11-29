---
depends_on: []
title: "[Deferred] Gherkin 规格与跨语言测试绑定的反向缺口"
---

# Gherkin 规格与跨语言测试绑定的反向缺口

## Why

Gherkin `.feature` 在本工作流里同时扛两件事：Studio / 人看的规格 SSOT，以及项目 BDD runner 按步骤原文、场景标题去匹配 glue。人把约 99% 注意力放在 Studio 改规格、再写回 `llmanspec/specs`。两边用同一份自然语言当键，改规格必然留下测试树里的死绑定。

两层「绑定」不要混：

| 层 | 口径 | 谁保证 | 缺了会怎样 |
| --- | --- | --- | --- |
| SDD 需求绑定 | `spec unbound` / `ruleHasRunnableScenario` | 本工具 | 规则没有可跑场景，review / validate INFO 能看见 |
| BDD 执行绑定 | 步骤原文、场景标题 vs glue | 项目 runner | 正向 undefined 会红；反向 unused 默认仍绿 |

反向缺口会骗人：覆盖口径还在，人 / agent 把死函数当还有效的契约。以后每次改规格都更贵。本仓实证见 `research/`。用户 runner 组合不可断言，不能靠自动发现表当真理。

根因：同一份 Gherkin 原文既当规格又当执行键。下面两条已经分走，本 delay 只留还没选边的根治方向。

| 条目 | 落点 |
| --- | --- |
| 一级 TS runner / usage JSON | `../add-unified-ts-spec-runner/` |
| 项目自备反向检查命令 + `llman-sdd-specs-doctor` | 活跃 change `add-specs-doctor-and-reverse-check` |

## 边界

| 不做 | 因为 |
| --- | --- |
| 新 CLI 用 git + rg 出 Prompt 假装统一跨栈匹配 | 匹配语义不是一份 |
| 封闭指纹表断言用户 runner | 组合不可穷尽 |
| 第二套需求绑定表（与 `spec unbound` 并列） | SDD 需求绑定与 BDD step-def 不是同一层 |
| core 解析 rstest-bdd / pytest-bdd AST | 匹配语义必须跟真实 runner 走，或根本不匹配 GWT |

## Directions (unsolved)

### C. 测试用 `@req` 对齐，不执行 GWT 字符串

`.feature` 给人看、给 Studio 画。pytest / cargo / bun 用 `@req:r12` 对齐需求，不匹配 `假如/当/那么`。scalim 已经这样。

| | |
| --- | --- |
| 利 | 改规格文案不炸 glue；跨语言零新 DSL；和「99% 注意力在 Studio」相容 |
| 害 | 失去「场景即测试」；嵌套场景变成说明书，可能和代码再漂——但漂在稳定 id 上。与经典 BDD 反着 |

这是从根上换键的方向，也因此和社区正统最拧。未拍板。

### E. 产品 specs 与可执行 features 两棵树

crystalith 已拆：`llmanspec/specs` vs `apps/server/tests/bdd/features`。改产品文案不必改 glue；两份 Gherkin 会漂，Studio 写回不再驱动测试。不建议当主线。

## Capabilities

未定。C 可能根本不改本工具、只改用法。

## Impact

- 不改活规格、不加 CLI。本条目在 delay，无绑定分支。
- 本仓 unused step 由活跃 change `add-specs-doctor-and-reverse-check` 的 `check_dangling_bdd_command` 清扫；同文双注册仍可能存在，不是本 delay 的实施范围。

## Open Questions

- `.feature` 在社区里主要是可执行验收、给人看的规格，还是故意两份？死 glue 有没有人当 CI 红门？
- 用 `@req` 当测试键、Gherkin 只给人看，有没有长期实践？丢失「场景即测试」之后规格和代码怎么防再漂？
- 若必须保留「场景即测试」，有没有比 usage 报告更稳、又不解析每种语言 AST 的做法？
