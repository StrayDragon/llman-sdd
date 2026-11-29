---
depends_on: []
title: 项目反向检查命令与规格体检技能
branch: sdd/add-specs-doctor-and-reverse-check
base_branch: main
base_sha: 7ce4eeab3f0c6ee45d0dc24969e8a5d840bbfc1e
---

# 项目反向检查命令与规格体检技能

## Why

正向「规格步骤有没有实现」由 `specs.check_command` 保证（`validate --check` / `change archive`）。反向「测试侧还钉着规格不要的字面」没有配置位、也没有技能剧本：cucumber usage / `cargo bdd unused` 要项目自己开，默认不失败。人在 Studio 改 `.feature` 之后，死 glue 仍像关键代码。

用户 runner 组合不可断言，本工具不得解析各语言 AST，也不得再加扫描 CLI。项目自己提供反向检查命令，匹配语义跟真实 runner 走；通用技能让 agent 观察仓库、列出候选、等人裁。一级 TS runner 不在本 change（见 delay `add-unified-ts-spec-runner`）。

## What Changes

- `llmanspec/config.yaml` 的 `specs` 段增加可选 `check_dangling_bdd_command`。语义是项目自备的反向检查（unused / usage / 自写脚本）。无占位符则 batch-once；占位符与 `check_command` 相同（`{feature_path}` / `{feature_dir}` / `{feature_name}`）。不由 `framework` 派生。旧 config 不加该键仍合法。
- `validate --check`：已配置则执行之，非零为 ERROR（消息含 `dangling bdd check failed` 与展开后的命令）。与 `check_command` 独立：可只配反向、只配正向、或两个都配。两者都未配时，`--check` 的 INFO 仍是「无效果」。嵌套 `LLMAN_SDD_HARNESS_ACTIVE=1` 对两条命令同样跳过。缺省 `validate` 仍不跑 harness。
- `change archive`：在现有 `check_command` 验收之后，若配置了非空 `check_dangling_bdd_command`，同样在合并前执行；失败则 `dangling bdd check failed`、退出码 1、不合并。未配置则跳过、不 WARNING（反向是可选门）。`--no-check` 与 `needs_specs_change: false` 跳过两条。
- 新增技能 `llman-sdd-specs-doctor`（人类指定名）：通用规格体检，经 `init` / `init --update` 渲染。独立 **Features / Gherkin** 章处理反向缺口。先观察 `config.yaml`、测试入口与源码再诊断。已配置 `check_dangling_bdd_command` 时，反向证据来自 `validate --check`。未配置时只观察、列出「胶水有、规格无」候选，停下等人裁：补规格（propose）或删胶水再 rg 实现。MUST NOT 封闭 runner 枚举、MUST NOT 引用未合入命令。正向仍交给 `check_command`；SDD 绑定仍只来自 `spec unbound`。
- propose / apply：改场景标题或 GWT 时就地改绑定字面，禁止平行注册，禁止为过测试倒改规格。已配置 `check_dangling_bdd_command` 时，改完跑 `validate --check`。

## Capabilities

- `config-schema`：`specs` 段字段域纳入 `check_dangling_bdd_command`；schema artifact 同步。
- `validation`：`--check` 执行反向命令、结果映射、与 `check_command` 并存。
- `change-lifecycle`：archive 合并前可选执行反向命令。
- `init-generators`：`llman-sdd-specs-doctor` 模板、propose/apply 预防句、golden / ethics / 指引对账。

## Impact

- 不加新 CLI 子命令。消费面是已有 `validate --check` 与 `change archive`。
- 无破坏性迁移：旧 `config.yaml` 不加键即不跑 dangling 门。
- 本仓 dogfood：`scripts/check-dangling-bdd.ts` 写入 `specs.check_dangling_bdd_command`；与 runner 共用 `compilePattern`，对当前 specs + `tests/bdd/features` 报 unused step 并非零退出。清扫本仓已有死 step，使该门为绿。
- 不在 core 解析外语言 AST；不引入第二套 `spec unbound` 绑定表。
