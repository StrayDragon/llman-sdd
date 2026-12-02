---
depends_on:
  - replace-prek-with-lefthook-hooks
title: "theorem check 支持静默门禁模式并消除 git commit hook 噪音输出"
needs_specs_change: true
---

# theorem check 支持静默门禁模式并消除 git commit hook 噪音输出

## Why

当前 `llman-sdd theorem check` 缺省采用 TOON 报告输出。当通过 `theorem hook install` 安装到 Git `pre-commit` 或 `prek` 后，每次正常的 `git commit` 即使全部通过（0 failures），仍会在终端打印 4 行结构化结果：

```text
ok: true
theoremCount: 3
stateCode: S2_LOCKED_STRONG
failures: []
```

这带来两个问题：
1. **违背仓库静默门禁原则**：`llmanspec/AGENTS.md` 约定门禁默认静默、仅在失败或告警时输出完整详情；正常通过时不应制造额外终端噪音。
2. **消耗 Agent 上下文 token 并拖慢迭代**：编码 Agent 高频执行 `git commit` 时，每次都会把无信息量的 4 行回显带入上下文窗口。

## What Changes

1. **新增 `theorem check --quiet`（`-q`）旗标**：
   - 当校验全部通过（`result.ok === true` 且无告警）时，**零字节 stdout/stderr 输出**，退出码 `0`；
   - 当校验失败（`result.ok === false`）或存在告警时，保持完整错误/告警诊断输出（`--output` 仍决定失败输出格式，缺省输出可读/结构化失败详情），退出码非 `0`；
   - `--quiet` 与显式 `--json` / `--compact-json` 互斥报错（避免机器消费方静默拿到空串导致 `JSON.parse` 失败）。
2. **更新 `theorem hook` 生成片段与安装脚本**：
   - `theorem hook install` / `theorem hook print` 生成的原生 Git `pre-commit` 与 `prek` 片段默认追加 `--quiet`（例如 `llman-sdd theorem check --strict --require-locked --quiet`）；
   - 本仓库 `.git/hooks/pre-commit`（及 `package.json` 中的 `check:theorems` 如适用）同步切换或提供静默入口。
3. **同步更新行为合约与 CLI skills 模板**：
   - 更新 `llmanspec/specs/validation.feature` 中 `theorem check` 与 `theorem hook` 规则；
   - 因涉及 CLI 旗标面变动，在绑定分支运行 `init --update` 刷新 `.agents/skills/`。

## Capabilities

### Modified Capabilities
- `validation`：扩展 `theorem check` 静默模式（`-q` / `--quiet`）及 `theorem hook` 默认静默调用契约。

## Impact

- CLI 命令：`apps/cli/src/commands/theorem.ts`、`apps/cli/src/commands/theorem-write.ts`
- 规格合约：`llmanspec/specs/validation.feature`
- 测试与快照：`tests/unit/`、`tests/bdd/steps/validation.ts`、`tests/golden/`（如刷新 skills）
