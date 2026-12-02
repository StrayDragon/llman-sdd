# 任务

## T1 测试进程内 console 注入

- [x] T1a `runInstall` 增加 `deps.out`；`self-completion.ts` 传 no-op。
- [x] T1b `runWriteTransaction` 增加 `context.out`/`context.err`；`theorem-write.test.ts` 传 no-op。
- [x] T1c `enforceArchiveTheoremGate` 增加 `options.warn`；`theorem-write.test.ts` 传 no-op。
- [x] T1d 跑 `bun test tests/unit/theorem-write.test.ts tests/bdd`，确认无 console 泄漏且失败路径不变。

## T2 门禁聚合器与安静旗标 [blocked-by: T1]

- [x] T2a 新增 `scripts/qa.ts` 与 `scripts/qa-verbose.ts`。
- [x] T2b `package.json` 的 `check`/`qa` 调脚本；`lint`/`test`/`qa-studio-e2e` 默认安静并留 `:full`。
- [x] T2c `bunfig.toml` 设 `[test] onlyFailures = true`。
- [x] T2d 四个门禁脚本成功摘要两档。
- [x] T2e 单测覆盖 `isVerbose` 与步骤表退出码。

## T3 退役 justfile [blocked-by: T2]

- [x] T3a 新增 `scripts/link-local.ts`（POSIX）与 `scripts/clean.ts`。
- [x] T3b `package.json` 登记 `link`/`clean`/`smoke:binary`/`perf`/`check:perf`/`coverage`/`eval`/`eval:example`。
- [x] T3c 删除 `justfile`。
- [x] T3d 改写 `tests/bdd/assert/quality-gates.ts`、`tests/bdd/steps/init.ts`、`tests/bdd/steps/studio-web.ts`、`tests/unit/eval-groups-schema.test.ts`。

## T4 文档与关联提案 [blocked-by: T3]

- [x] T4a `AGENTS.md`、`llmanspec/AGENTS.md`、`README.md` 改为 `bun run` 口径。
- [x] T4b `replace-prek-with-lefthook-hooks` 提案改为复用 `bun run` 脚本。

## T5 验证 [blocked-by: T4]

- [x] T5a 正例：`bun run qa`、`bun run test`、`bun run lint`、`bun run qa-studio-e2e`、各脚本门，记录字节与退出码（在 change 分支相对 merge-base 测量）。
- [x] T5b 展开：`QA_VERBOSE=1 bun run qa` 全量。
- [x] T5c 反例：临时 TS 错误、`debugger`、失败测试、schema 篡改、坏 theorem YAML。
- [x] T5d `bun tests/bdd/assert/quality-gates.ts` 与 `llman-sdd validate --check` 绿。
