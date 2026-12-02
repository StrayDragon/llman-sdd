# 设计方案：theorem check 静默门禁模式与 Hook 去噪

## 1. 静默语义：健康态才静默

`stateCode` 来自 `apps/cli/src/theorems/diagnose.ts` 的 9 态诊断。`--quiet` 只在健康态静默，降级态输出锁提醒，让人类或 Agent 看到「提交前需要锁定理」。

| stateCode | ok | quiet 行为 | 退出码 |
| --- | --- | --- | --- |
| `S0_ABSENT` / `S1_EMPTY` | true | 静默（无可锁定理） | 0 |
| `S2_LOCKED_STRONG` | true | 静默（健康态） | 0 |
| `S3_LOCKED_WEAK` | true | 一行提醒：锁强度不足，需在支持强锁的文件系统上执行 `theorem lock` | 0 |
| `S4_UNLOCKED` | true | 一行提醒：执行 `theorem lock` 后再提交 | 0 |
| `S5_SPLIT_BRAIN` | true | 一行提醒：先审计 culprits，再执行 `theorem lock` 统一锁 | 0 |
| `S8_UNSUPPORTED_FS` | true | 一行提醒：`--fallback-readonly` 或换支持强锁的文件系统 | 0 |
| `S6_SCHEMA_INVALID` / `S7_LEGACY_CONFLICT` | false | 完整失败诊断（按模式） | 1 |

提醒文案复用 `RECOVERY_ACTIONS`，格式 `theorem check: <stateCode>[ (<culprits>)] — <recovery>`，写 stderr 单行，退出码 `0`。

```mermaid
flowchart TB
  R["theorem check 结束"] --> OK{"ok === true?"}
  OK -->|"否"| F["按模式输出完整失败诊断 + 退出码 1"]
  OK -->|"是"| Q{"--quiet?"}
  Q -->|"否"| O["既有报告输出 + 退出码 0"]
  Q -->|"是"| S{"stateCode 健康?"}
  S -->|"S0/S1/S2"| Z["零输出 + 退出码 0"]
  S -->|"S3/S4/S5/S8"| W["stderr 一行锁提醒 + 退出码 0"]
```

## 2. CLI 接入（`apps/cli/src/commands/theorem.ts`）

`registerCheck` 增加 `-q, --quiet`。互斥校验先于既有输出路径，抛出 `CliError(..., 2)`；失败路径不变。

| 组合 | 健康态（ok true） | 降级态（ok true） | 失败（ok false） |
| --- | --- | --- | --- |
| 默认（无 `--quiet`） | 既有报告输出，退出码 0 | 既有报告输出，退出码 0 | 完整失败诊断，退出码 1 |
| `--quiet` / `-q` | 零输出，退出码 0 | stderr 一行锁提醒，退出码 0 | 完整失败诊断，退出码 1 |
| `--quiet` + `--json` / `--compact-json` / `--output json|compact-json` | 用法错误，退出码 2 | 用法错误，退出码 2 | 用法错误，退出码 2 |

互斥文案：`--quiet cannot be combined with --json, --compact-json, or --output json|compact-json`。

## 3. 静默映射纯函数（`apps/cli/src/theorems/quiet.ts`）

把分流决策抽成纯函数，便于单测覆盖 9 态：

```ts
export type QuietAction =
  | { kind: 'silent' }
  | { kind: 'reminder'; message: string }
  | { kind: 'report' };

export function quietAction(result: TheoremCheckResult): QuietAction;
```

`TheoremCheckResult` 增加 `culprits: string[]`（来自 `workspace.diagnosis.culprits`），供 `S5` 提醒列出可疑文件；其余字段不变，`validate --check` 与 `change archive` 消费方无感知。

## 4. 失败输出形态

`--quiet` 不改变失败路径：`ok === false` 时按 `resolveOutMode` 输出；`--output human` 下失败详情走 stderr、摘要行走 stdout，`main.ts` 追加 `Error: theorem check failed`，退出码 1。

## 5. 门禁接线

- `scripts/check-theorem-hook.ts` 调用参数追加 `--quiet`，保留 `--strict --require-locked`；未暂存定理文件时脚本直接退出，不触发检查。
- `package.json` 的 `check:theorems` 改为 `bun apps/cli/src/main.ts theorem check --strict --quiet`；不升 `--require-locked`，保持现有 qa 门禁语义，未锁时以提醒而非失败呈现。
- `tests/bdd/assert/quality-gates.ts` 的钉死字符串同步更新。

## 6. 规格落点（`llmanspec/specs/validation.feature`）

在 `@req:r161` 规则块内：

1. 旗标清单补 `[-q|--quiet]`。
2. 规则正文补一句静默契约：健康态零输出；降级态输出锁提醒且退出码 0；失败输出完整诊断；与机器输出互斥。
3. 新增嵌套可执行场景：健康态零输出、降级态锁提醒、机器输出互斥。

## 7. 验证要点

1. 单测 `tests/unit/theorem-quiet.test.ts`：覆盖 S0–S8 与 `ok=false` 的全部分流。
2. BDD：临时仓库内定理未锁时跑 `--quiet`，断言退出码 0 且 stderr 含 `S4_UNLOCKED` 或 `S8_UNSUPPORTED_FS` 与 `theorem lock`；互斥组合断言退出码 2。
3. 门禁：`bun run qa` 不再打印 4 行 TOON；`bun run theorem-guard` 在无暂存定理时直接退出。
4. `init --update` 预期零 diff：skills 模板未列 `theorem check` 旗标清单。
