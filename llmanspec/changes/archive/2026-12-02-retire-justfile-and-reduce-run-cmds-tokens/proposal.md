---
depends_on: []
title: "退役 justfile 并将门禁收敛至 bun run，默认静默降低 token 消耗"
needs_specs_change: true
branch: sdd/retire-justfile-and-reduce-run-cmds-tokens
base_branch: main
base_sha: 337ef1086bf09efba73b6036dc55cbb3a0efe243
---

# 退役 `justfile` 并将门禁收敛至 `bun run`

## 目标

1. 默认降低 token 消耗：成功门禁只输出每步一行摘要，测试 pass 静默，错误立即完整输出。
2. 保留明显但不默认的展开入口：`QA_VERBOSE=1` 展开全量，不推荐高频使用。
3. 退役 `justfile`：全部任务以 `bun run` 为入口，相关文档、断言与规格同步。

## Why

1. 同一门禁集合在 `justfile`、`package.json` 与 `.github/workflows/ci.yml` 三处定义，靠 `tests/bdd/assert/quality-gates.ts` 只读对账兜底；新增或调整一门要同步三处。
2. `just` 不随 `bun install` 安装，新机器与 CI 多一道系统依赖；纯 Bun/TS 仓库可直接以 `bun run` 为唯一任务运行器。
3. 默认输出噪音大：`just qa` 4,736 B，`bun run test` 112,438 B，`bun run lint` 44,890 B，`just QA_VERBOSE=2 qa` 159,398 B。高频门禁输出挤占 agent 上下文。
4. 现有三档中 L1 与 L0 重合，没有独立价值；只保留「默认静默」与「展开全量」两档。
5. `justfile` 的 `link` 与 `clean` 绑定 POSIX bash，退役后由 TypeScript 脚本承接。

## What Changes

```mermaid
flowchart LR
  B["bun run check / qa"] --> S["scripts/qa.ts"]
  S -->|"默认: 安静旗标"| G["逐门子进程"]
  S -->|"QA_VERBOSE=1: 全量"| G
  G --> O["[check]/[pass] 摘要 + 失败全量"]
```

1. **门禁聚合器**：新增 `scripts/qa.ts`，承接 `check` 与 `qa` 的步骤表、两档旗标、`[check]/[pass]` 摘要与退出码。`package.json` 的 `check`/`qa` 改为调用该脚本。
2. **直呼命令默认安静**：`bunfig.toml` 设 `[test] onlyFailures = true`；`lint` 改 `oxlint --quiet` 并留 `lint:full`；`test` 改 `bun test tests/ --only-failures` 并留 `test:full`（`--reporter=dots`）；`qa-studio-e2e` 构建加 `--log-level silent` 并留 `qa-studio-e2e:full`。
3. **测试进程内 console 泄漏**：`runInstall` 增加 `deps.out` 注入；`runWriteTransaction` 增加 `context.out`/`context.err`；`enforceArchiveTheoremGate` 增加 `options.warn`。测试传 no-op，默认行为保持 `console.*`。
4. **门禁脚本两档**：`scripts/check-stc.ts`、`scripts/pending-gate.ts`、`scripts/gen-schema.ts`、`tests/golden/check.ts` 的成功摘要只在展开时打印；失败保持全量。
5. **退役 `justfile`**：删除 `justfile`；`link` → `scripts/link-local.ts`（POSIX）；`clean` → `scripts/clean.ts`；`eval` → `package.json eval`（`bun run eval -- <args>`）；其余任务登记到 `package.json`。任务发现直接复用 `bun run` 列表，不新增清单脚本。
6. **合约与对账**：`monorepo-structure` r2 改为点名 `scripts/qa.ts` 与 `package.json`；`studio-web` r156 改为 `bun run qa-studio-e2e`；`validation` r161 的「接入 `just qa`」改为 `bun run qa`。`quality-gates.ts` 与三个解析 justfile 的测试改为读 `package.json` 与 `scripts/qa.ts`。
7. **文档与关联提案**：根 `AGENTS.md`、`llmanspec/AGENTS.md`、`README.md` 改为 `bun run` 口径；`replace-prek-with-lefthook-hooks` 提案同步改为复用 `bun run` 脚本。

## 需求点清单

| 编号 | 需求点 | 结论 |
| --- | --- | --- |
| R1 | `scripts/qa.ts` 同时承接 check 与 qa | 采纳 |
| R2 | `package.json check`/`qa` 调脚本 | 采纳 |
| R3 | `justfile` 在本 change 内删除 | 采纳 |
| R4 | `QA_VERBOSE` 两档（非空且非 `0` 展开） | 采纳 |
| R5 | `bunfig.toml onlyFailures` | 采纳 |
| R6 | `lint`/`test`/`qa-studio-e2e` 默认安静 + `:full` | 采纳 |
| R7 | 三处测试 console 注入 | 采纳 |
| R8 | 门禁脚本成功摘要两档 | 采纳 |
| R9 | `link` 仅 POSIX；`clean`/`eval` 等迁移 | 采纳 |
| R10 | 不新增任务清单脚本，复用 `bun run` | 采纳 |
| R11 | r2/r156/r161 改写 | 采纳 |
| R12 | 四个解析器改写 | 采纳 |
| R13 | 文档口径 | 采纳 |
| R14 | lefthook 提案改口径 | 采纳 |

## Capabilities

### Modified Capabilities

- `monorepo-structure`（`@req:r2`）：门禁入口与三处对账从 `justfile` + `package.json` + `ci.yml` 收敛为 `scripts/qa.ts` + `package.json` + `ci.yml`；新增默认静默与 `QA_VERBOSE` 展开两档。
- `studio-web`（`@req:r156`）：Studio 浏览器门入口从 `just qa-studio-e2e` 改为 `bun run qa-studio-e2e`，聚合关系保留。
- `validation`（`@req:r161`）：`theorem check` 的门禁接入点从 `just qa` 改为 `bun run qa`。

## Impact

- 删除：`justfile`。
- 新增：`scripts/qa.ts`、`scripts/qa-verbose.ts`、`scripts/link-local.ts`、`scripts/clean.ts`。
- 修改：`package.json`、`bunfig.toml`、`tests/bdd/assert/quality-gates.ts`、`tests/bdd/steps/init.ts`、`tests/bdd/steps/studio-web.ts`、`tests/unit/eval-groups-schema.test.ts`、`AGENTS.md`、`llmanspec/AGENTS.md`、`README.md`、`llmanspec/specs/monorepo-structure.feature`、`llmanspec/specs/studio-web.feature`、`llmanspec/specs/validation.feature`、`llmanspec/changes/replace-prek-with-lefthook-hooks/proposal.md`。
- 不改：`llmanspec/theorems/`、CI 的分步集合、`packages/core/templates/`（模板未引用 `just`）。
- 迁移：不涉及 CLI 命令面，无 `migrations/` 目录。

## 验收基准

| 命令 | 默认 | 展开 |
| --- | --- | --- |
| `bun run qa` | ≤ 1 KB，退出码 0 | 全量 |
| `bun run test` | ≤ 300 B | dots 进度 + 失败详情 |
| `bun run lint` | ≤ 200 B | 94 条 warning 详情 |
| 反例 | 非零退出码，错误详情完整 | 同左 |
