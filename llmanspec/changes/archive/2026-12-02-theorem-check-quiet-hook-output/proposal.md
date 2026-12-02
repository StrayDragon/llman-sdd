---
depends_on:
  - replace-prek-with-lefthook-hooks
title: "theorem check 支持静默门禁模式并消除 git commit hook 噪音输出"
needs_specs_change: true
branch: sdd/theorem-check-quiet-hook-output
base_branch: main
base_sha: d5137d4a9ef815c4c03fef3c0c877fcecea9b1d3
---

# theorem check 支持静默门禁模式并消除 git commit hook 噪音输出

## Why

`llman-sdd theorem check` 缺省采用 TOON 报告输出，全部通过时仍打印 4 行结构化结果（`ok`、`theoremCount`、`stateCode`、`failures`）。噪音有两个来源：

1. `lefthook.yml` 的 `theorem-guard` 带 `files: git diff --cached --name-only -- llmanspec/theorems/` 过滤，提交触及定理文件时执行 `scripts/check-theorem-hook.ts`，脚本再调用 `theorem check --strict --require-locked`，终端被这 4 行占满。
2. `bun run qa` 的 `check:theorems` 步骤（`scripts/qa.ts` 以 `stdio: inherit` 运行）每次都会打印这 4 行，与仓库「门禁默认静默」的约定冲突。

4 行内容不携带可操作信息，却会被编码 Agent 的上下文窗口反复吸收。真正需要人看见的是「定理未锁定、提交前需执行 `theorem lock`」这一降级信号；健康通过时不需要任何输出。

## What Changes

1. **新增 `theorem check -q, --quiet`**，按状态分流：
   - 健康态静默：`ok === true` 且 `stateCode` 为 `S0_ABSENT`、`S1_EMPTY` 或 `S2_LOCKED_STRONG` 时，stdout 与 stderr 均为空，退出码 `0`。
   - 降级态提醒：`ok === true` 且 `stateCode` 为 `S3_LOCKED_WEAK`、`S4_UNLOCKED`、`S5_SPLIT_BRAIN` 或 `S8_UNSUPPORTED_FS` 时，向 stderr 输出一行锁提醒（含 `stateCode` 与 `RECOVERY_ACTIONS` 文案，`S5` 附 culprits），退出码 `0`。
   - 失败：`ok === false` 时沿用既有模式选择输出完整失败诊断（缺省 TOON 走 stdout，`--output human` 时失败详情走 stderr），退出码 `1`。
   - 互斥：`--quiet` 与 `--json`、`--compact-json`、`--output json|compact-json` 组合为用法错误，退出码 `2`；`--output human|toon` 允许。
2. **更新 lefthook 守卫脚本**：`scripts/check-theorem-hook.ts` 调用 `theorem check` 时追加 `--quiet`。
3. **更新 qa 门禁**：`package.json` 的 `check:theorems` 改为 `theorem check --strict --quiet`，同步 `tests/bdd/assert/quality-gates.ts` 的钉死断言。
4. **同步规格**：更新 `llmanspec/specs/validation.feature` 的 `@req:r161` 旗标清单并补可执行场景。
5. **刷新 skills**：CLI 旗标面变动后在绑定分支运行 `init --update`，预期零 diff。

## Capabilities

### Modified Capabilities
- `validation`：`theorem check` 增加静默模式（健康态零输出、降级态锁提醒）与机器输出互斥契约；lefthook `theorem-guard` 与 `bun run qa` 默认静默调用。

## Impact

- CLI 命令：`apps/cli/src/commands/theorem.ts`
- 静默映射：`apps/cli/src/theorems/quiet.ts`（新增）
- 守卫脚本：`scripts/check-theorem-hook.ts`
- qa 门禁：`package.json`、`tests/bdd/assert/quality-gates.ts`
- 规格合约：`llmanspec/specs/validation.feature`
- 测试与快照：`tests/unit/`、`tests/bdd/steps/validation.ts`、`tests/golden/`
