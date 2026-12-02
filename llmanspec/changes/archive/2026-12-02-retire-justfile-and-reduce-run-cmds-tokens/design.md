# 设计：退役 justfile 与两档静默门禁

## 目标与不变量

- 默认静默：成功只输出每步一行摘要；测试 pass 不逐条打印；失败立即输出完整详情与非零退出码。
- 展开入口：`QA_VERBOSE` 非空且非 `0` 时展开全量；不推荐高频使用。
- 失败行为不变：任何档位下，失败详情与退出码完整。
- 退役 `justfile` 后，`bun run` 是唯一入口。

## 两档契约

| 档位 | 触发 | 输出 |
| --- | --- | --- |
| 默认 | `QA_VERBOSE` 为空或 `0` | 每步一行 `[check]`/`[pass]`；工具安静旗标；失败全量 |
| 展开 | `QA_VERBOSE` 非空且非 `0` | 工具原始输出；测试 `--reporter=dots`；门禁脚本成功摘要 |

`QA_VERBOSE=2` 自动落入展开档，不保留独立中间档。

## `scripts/qa.ts`

步骤表：

| 序号 | 步骤 | 标签 | 默认脚本 | 展开脚本 |
| --- | --- | --- | --- | --- |
| 1 | typecheck | check | `typecheck` | `typecheck` |
| 2 | lint | check | `lint` | `lint:full` |
| 3 | format | check | `format:check` | `format:check` |
| 4 | test | pass | `test` | `test:full` |
| 5 | check:stc | pass | `check:stc` | `check:stc` |
| 6 | check:skills-template-render | pass | `check:skills-template-render` | 同 |
| 7 | pending-gate | pass | `pending-gate` | 同 |
| 8 | check:schema | pass | `check:schema` | 同 |
| 9 | check:theorems | pass | `check:theorems` | 同 |
| 10 | qa-studio-e2e | pass | `qa-studio-e2e` | `qa-studio-e2e:full` |

执行语义：

- `--check` 只跑 1–3；无参数跑 1–10。
- 每个子进程 `spawnSync(bun, [run, ...(verbose ? [] : [--silent]), script], { stdio: inherit })`。
- 子进程非零即 `process.exit(status)`，不再跑后续步骤。
- 成功后在 stdout 打印 `[<tag>] <step>`。
- 失败详情由子进程直接继承，不做二次捕获或过滤。

`--silent` 只隐藏 `bun run` 的命令回显，不隐藏子进程输出；安静由工具旗标承担。

## 安静旗标

| 命令 | 默认 | 展开 |
| --- | --- | --- |
| `bun run lint` | `oxlint --quiet` | `oxlint` |
| `bun run test` | `bun test tests/ --only-failures` | `bun test tests/ --reporter=dots` |
| `bun run qa-studio-e2e` | `rsbuild build --log-level silent` | 默认日志 |
| `bun test tests/` 直呼 | `bunfig.toml [test] onlyFailures = true` | 同（无法按次关闭） |
| `bun run typecheck` / `format:check` | 工具本身只在失败时输出 | 同 |

`bunfig.toml` 的 `onlyFailures` 无法按次关闭，因此展开档用 `--reporter=dots` 显示进度点与失败详情；逐条 pass 不再显示。

## 测试进程内 console 泄漏

| 函数 | 注入 | 默认 | 测试 |
| --- | --- | --- | --- |
| `runInstall` | `deps.out?: (text: string) => void` | `console.log` | `self-completion.ts` 传 no-op |
| `runWriteTransaction` | `context.out?` / `context.err?` | `console.log` / `console.error` | `theorem-write.test.ts` 传 no-op |
| `enforceArchiveTheoremGate` | `options.warn?: (line: string) => void` | `console.error` | `theorem-write.test.ts` 传 no-op |

失败路径的 `CliError` 与退出码不变；注入只覆盖诊断打印。

## 门禁脚本两档

`scripts/qa-verbose.ts` 导出 `isVerbose()`：`QA_VERBOSE` 非空且非 `0`。

- `scripts/check-stc.ts`：成功摘要包在 `if (isVerbose())` 内；失败逐条报错不变。
- `scripts/pending-gate.ts`：同上。
- `scripts/gen-schema.ts`：`--check` 成功摘要同上。
- `tests/golden/check.ts`：成功摘要同上。
- `tests/e2e/studio/*`：已只打一行，保持。

## 退役映射

| 旧 recipe | 新入口 |
| --- | --- |
| `default` | 无；`bun run` 列表 |
| `link` | `bun run link` → `scripts/link-local.ts`（POSIX） |
| `check` | `bun run check` |
| `qa` | `bun run qa` |
| `test` | `bun run test` |
| `lint-fix` | `bun run lint:fix` |
| `format` | `bun run format:write` |
| `qa-pending` | `bun run pending-gate` |
| `qa-stc` | `bun run check:stc` |
| `qa-skills-render` | `bun run check:skills-template-render` |
| `qa-theorems` | `bun run check:theorems` |
| `qa-schema` | `bun run check:schema` |
| `qa-studio-e2e` | `bun run qa-studio-e2e` |
| `gen-schema` | `bun run gen:schema` |
| `dangling-bdd` | `bun run check:dangling-bdd` |
| `smoke-binary` | `bun run smoke:binary` |
| `perf` | `bun run perf` |
| `check-perf` | `bun run check:perf` |
| `coverage` | `bun run coverage` |
| `eval *args` | `bun run eval -- <args>` |
| `eval-example` | `bun run eval:example` |
| `clean` | `bun run clean` → `scripts/clean.ts` |
| `generate-skills-template-baseline` | `bun run generate:skills-template-baseline` |

`link` 只覆盖 POSIX；Windows 直接报不支持。`clean` 删除 `apps/cli/dist`。

## 规格改动

- `monorepo-structure` r2：门禁聚合器改为 `scripts/qa.ts`；三处对账改为 `scripts/qa.ts` + `package.json` + `ci.yml`；新增默认静默与 `QA_VERBOSE` 两档。
- `studio-web` r156：入口改为 `bun run qa-studio-e2e`；场景步骤字面同步改为 `package.json`。
- `validation` r161：`theorem check` 接入点改为 `bun run qa`。

## 风险与权衡

1. `bunfig.toml onlyFailures` 无法按次关闭，展开档看不到逐条 pass；用 dots 进度与失败详情补偿。
2. 测试进程内 console 泄漏靠注入修复；若遗漏调用点，默认档仍会泄漏。
3. `link` 仅 POSIX；Windows 用户需自行处理全局链接。
4. 退役 `justfile` 后失去 `just --list` 描述；`bun run` 列表是唯一发现入口。
5. `scripts/qa.ts` 自身成为门禁面；需单测覆盖步骤表与退出码。

## 验收

- `bun run qa` 默认 ≤ 1 KB，退出码 0。
- `bun run test` ≤ 300 B。
- `bun run lint` ≤ 200 B。
- `QA_VERBOSE=1 bun run qa` 全量。
- 反例：临时 TS 错误、`debugger`、失败测试、schema 篡改、坏 theorem YAML，全部非零退出且详情完整。
- `tests/bdd/assert/quality-gates.ts` 绿。
