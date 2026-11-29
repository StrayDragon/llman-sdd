# 规格字面卫生扫描

## 问题切分

两层不要混：

| 层 | 口径 | 本提案是否碰 |
| --- | --- | --- |
| SDD 需求绑定 | `ruleHasRunnableScenario`（`spec unbound` / review unbound） | 否，零漂移 |
| 规格字面 vs 测试树 | 场景标题 / GWT 原文 / 图单元格在 `tests/` 里还在不在 | 是，新命令 |
| 项目 runner 胶水匹配 | cucumber/pytest-bdd/rstest-bdd/本仓 bun runner | 否；undefined 仍靠 `check_command` |

Studio 是人类主视图：画布改的是 specs 真理。写回之后，仓库里旧 step 函数、`#[scenario(name=)]`、e2e 文案可能还钉着旧字面。检查器仍把那些当关键代码。这不是「Gherkin 未定义步骤」一种失败，而是规格已换、代码未打扫。

## 为什么是扫描器而不是解析各 runner

core 解析 Gherkin IR 已经是 SSOT。再解析 `#[scenario]`、`@scenario`、`bdd.thenStep` 等于按语言做第三套 DSL，和「维持大众通识、少引入 per-form DSL」冲突，也违反「bindings 配置已删除」。

扫描器只做：specs → 字面 → 测试树固定字符串命中 → Prompt。命中是发现线索，不是新的绑定枚举。rstest-bdd 的标题键、pytest-bdd 的 `@scenario`、本仓的 step pattern 只要还写着旧原文，就会被列出来。

项目若没有测试树字面（或只用 regex 宽匹配），扫描器会漏。那一类「未绑定到字面的项目」明确依赖其 `specs.check_command`（及可选 unused formatter）。本命令 Prompt 里写这一句，不假装扫到了 glue 库。

## 分层（人类定理）

`packages/core` 不得直接 `node:*`、不得自己 spawn `rg`。

- core：从新旧 `.feature` 文本抽出字面、做集合差、渲染 Markdown Prompt（纯函数；搜索命中由调用方注入）。
- CLI：解析 `--base` / `--all`、调 git（已有 `GitLike`）、在实例根下搜 `tests/**`（排除 `llmanspec/specs/`），把命中喂给 core。

搜索实现放 CLI 适配层。可用进程内扫描或外部 `rg`；契约只要求固定字符串、路径:行、过短字面跳过。

## 命令形状

```
llman-sdd spec hygiene [--base <git-ref>] [--all]
```

- 日常（缺省）：`--base` 缺省为当前绑定 change 的 `base_branch`，否则仓库默认分支。范围是 `merge-base(base, HEAD)` 到工作区（含未提交），只看 `llmanspec/specs/**/*.feature`。
- 定期：`--all` 忽略 git 范围，对当前全部 specs 的可执行字面搜测试树。
- `--base` 与 `--all` 同用：用法错误，退出码 2。

抽出的字面：

- `场景:` / `场景大纲:` 标题
- `假如|当|那么|而且|但是` 步骤原文（去关键字）
- 带 `@flow`/`@state`/`@nodes`/`@decision_table` 的 `例子:` 单元格文本（相对范围时仅 diff 触及的单元格）

不抽：规则描述散文、`# purpose:`、标签名。裸规则无嵌套可执行场景 → 本命令无字面；Prompt 若整次扫描都只有这类，写一句「无规格字面可扫；执行缺口用项目 spec 验证命令」。

过短或过泛字面（例如长度过短、或命中测试文件数超过固定上限）跳过搜索，Prompt 里写「已跳过搜索」和原因，不列文件。

## Prompt 与退出码

stdout 是 Markdown Prompt，不是报告 IR：

- MUST NOT 注册 `--output` / `--json` / `--compact-json`（不是 cli r76 报告命令）。
- 固定短指令头 + 按字面分组的「旧原文仍出现 / 新原文在测试树未找到 / 已跳过」路径列表。
- 禁止 staleEvidence、atoms、hitCount 等仪表字段。
- 头里写明实际 base / merge-base 短哈希，避免对错分支。

退出码：

- 0：没有需要 agent 处理的字面项（含「specs 无 diff」「只有散文变化」「全量扫描字面均有命中或均被跳过」）
- 1：有「旧原文仍在测试树」或「新/当前字面在测试树未找到」（程序化监测：agent 循环或 opt-in CI）
- 2：用法错误

`validate`、`review`、`change archive` MUST NOT 调用本命令。archive 继续只跑 `check_command`（抓未定义，不抓死绑定）。死绑定不默认红门，避免把共用步骤当垃圾删掉。

能否删一条 glue：增量 diff 只说明「这次 specs 改了什么」；删之前必须确认旧字面在**当前全量 specs**里已经不出现。Prompt 指令头写清这一句。

## 技能捷径（理想闭环）

不新开一条流水线 skill。挂在既有 propose / apply / verify：

1. 改完 specs（含 Studio 写回）跑 `spec hygiene`（日常 `--base`）。
2. 就地改已有 step/bindings 的字面，禁止并列再注册一条「新定义」却留下旧 pattern。
3. 旧字面在全量 specs 已不出现 → 删对应测试侧字面；仍被其他场景使用则留下。
4. 未定义是否真断，再跑 `validate --check`（项目 runner）。
5. 冲突时规格胜出，不得为了过测试把刚落地的场景原文改回去。
6. verify / 定期：`--all` 一次，不把 leftover 函数当前需求清单。

模板不内嵌命令表，指向 `--help`。

## Studio

`studio apply --dry-run` 在将写入的 `.feature` 相对磁盘会改可执行字面时，stdout **先**打同一 Prompt，再打既有 Unified Diff；退出码仍为 0；零写盘。既有「输出含 `+++ b/…feature`」的验收仍成立。

本提案不做画布顶栏徽章（人眼 99% 在 Studio，但第一刀把 agent 可执行的 Prompt 接到写回预览即可）。

## 非目标

- 在 core 识别 cucumber expression / rstest-bdd 宏
- 把 unused 计入 `review` unbound
- 复活 `specs.bindings`
- 默认 `just qa` 失败于 hygiene 退出码 1（监测是 opt-in；本仓门禁是否挂上另议，不在本 change 红线）
