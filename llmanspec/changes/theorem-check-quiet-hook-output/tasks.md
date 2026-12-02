# 任务

## T1 静默映射纯函数与单测

- [ ] T1a 新增 `apps/cli/src/theorems/quiet.ts`：按 `ok` 与 `stateCode` 返回 `silent` / `reminder` / `report`；提醒文案复用 `RECOVERY_ACTIONS`，`S5` 附 culprits。
- [ ] T1b `TheoremCheckResult` 增加 `culprits: string[]`，由 `workspace.diagnosis.culprits` 填充。
- [ ] T1c 新增 `tests/unit/theorem-quiet.test.ts`：覆盖 S0–S8 九态与 `ok=false` 分流。
- [ ] T1d 跑 `bun test tests/unit/theorem-quiet.test.ts`。

## T2 CLI 旗标接入 [blocked-by: T1]

- [ ] T2a `registerCheck` 增加 `-q, --quiet`；与 `--json`、`--compact-json`、`--output json|compact-json` 互斥，抛 `CliError(..., 2)`。
- [ ] T2b 通过时按 `quietAction` 分流：silent 零输出；reminder 写 stderr；`--output human` 时抑制 stdout 摘要行。
- [ ] T2c 失败时保持既有模式输出与 `Error: theorem check failed`。
- [ ] T2d 跑 `bun test tests/unit/theorems.test.ts tests/unit/theorem-write.test.ts`。

## T3 BDD 覆盖 [blocked-by: T2]

- [ ] T3a `tests/bdd/steps/validation.ts` 补 quiet 场景步骤：健康态零输出、降级态锁提醒、机器输出互斥。
- [ ] T3b 跑 `bun test tests/bdd`。

## T4 门禁接线 [blocked-by: T2]

- [ ] T4a `scripts/check-theorem-hook.ts` 调用参数追加 `--quiet`。
- [ ] T4b `package.json` 的 `check:theorems` 改为 `bun apps/cli/src/main.ts theorem check --strict --quiet`。
- [ ] T4c `tests/bdd/assert/quality-gates.ts` 同步钉死断言。
- [ ] T4d 跑 `bun tests/bdd/assert/quality-gates.ts` 与 `bun run theorem-guard`。

## T5 规格与 skills 同步 [blocked-by: T2]

- [ ] T5a 更新 `llmanspec/specs/validation.feature @req:r161`：旗标清单补 `[-q|--quiet]`，补静默契约与可执行场景。
- [ ] T5b 跑 `llman-sdd validate theorem-check-quiet-hook-output`。
- [ ] T5c 在绑定分支运行 `init --update`，确认 `.agents/skills/` 与 `tests/golden/` 零 diff。

## T6 验证 [blocked-by: T3, T4, T5]

- [ ] T6a L1：`bun test tests/unit/theorem-quiet.test.ts tests/unit/theorems.test.ts`。
- [ ] T6b L2：`bun test tests/bdd`、`bun tests/bdd/assert/quality-gates.ts`、`bun run theorem-guard`。
- [ ] T6c L3：`bun run qa`（确认无 4 行 TOON 噪音）、`llman-sdd validate --check`、`llman-sdd validate theorem-check-quiet-hook-output --strict`。
- [ ] T6d 前后对比类判据：在 change 分支相对 merge-base 测量 `bun run --silent check:theorems` 的 stdout 字节数，改造后为 0。
