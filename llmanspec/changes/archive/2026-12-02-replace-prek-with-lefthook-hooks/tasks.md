# 任务

## T1 删除 CLI `theorem hook` 命令

- [x] T1a 删除 `registerHook()` 及 `registerTheoremWrites()` 中的调用；删除 `preCommitSnippet()`/`prekSnippet()`/`hookPath()`/`HookOptions` 及相关常量。
- [x] T1b 确认 `llman-sdd theorem hook` 为未知命令，按 CLI 统一错误出口。
- [x] T1c 更新 `tests/unit/theorem-write.test.ts`：移除 hook 片段导入与用例；断言 `theorem hook` 命令不存在。
- [x] T1d 跑 `bun test tests/unit/theorem-write.test.ts`。

## T2 `lefthook` 配置与自动安装 [blocked-by: T1]

- [x] T2a `package.json` 增加 `devDependencies.lefthook` 与 `prepare`；用 `bun add -d lefthook` 更新 `bun.lock`。
- [x] T2b 新增 `scripts/setup-hooks.ts`：`CI`、`LEFTHOOK=0|false`、无 `.git`、非空 `core.hooksPath` 时跳过；否则执行普通 `lefthook install`（旧 hook 自动改名 `.old`）；失败非零。
- [x] T2c 新增 `lefthook.yml`：`lint`、`check-schema`、`theorem-guard`（自定义 `files`）、`format-and-hygiene`（串行 group + `stage_fixed`）。
- [x] T2d 新增 `tests/unit/setup-hooks.test.ts`；跑 `bun test tests/unit/setup-hooks.test.ts`。
- [x] T2e 在临时 git 仓库验证 `bunx lefthook validate`、旧 hook 接管、非空 `core.hooksPath` 跳过。

## T3 文件卫生脚本与全仓修复 [blocked-by: T2]

- [x] T3a 新增 `scripts/check-file-hygiene.ts`：尾随空格（`.md` 保留两空格硬换行）、缺尾换行补全、大文件 `>1000KB` 阻断、严格单文档 YAML（空文件放行，多文档/解析错误阻断）、排除 `.agents/skills/`；支持 `--check`/`--all`。
- [x] T3b 新增 `tests/unit/check-file-hygiene.test.ts`。
- [x] T3c 修复 11 个缺尾换行文件：8 个 `llmanspec/changes/archive/**` markdown、`reorganize-specs-capability-ddd/proposal.md`、`llmanspec/delay/...result.md`、模板。
- [x] T3d 跑 `bun scripts/check-file-hygiene.ts --all --check`；跑 `bun run check:skills-template-render`，有 drift 则刷新 `tests/golden/baseline` 与 `.agents/skills`。
- [x] T3e 跑 `bun test tests/unit/check-file-hygiene.test.ts`。

## T4 `theorem-guard` 脚本 [blocked-by: T2]

- [x] T4a 新增 `scripts/check-theorem-hook.ts`：`--diff-filter=D` 阻断删除；`--diff-filter=ACMR` 覆盖增/改/重命名后执行 `theorem check --strict --require-locked`；两者皆空退出码 0。
- [x] T4b `lefthook.yml` 接入 `theorem-guard`；`package.json` 增加 `theorem-guard` 脚本。
- [x] T4c 临时仓库验证增/改/删/重命名/普通改动。

## T5 对账、文档与规格 [blocked-by: T3, T4]

- [x] T5a 更新 `tests/bdd/assert/quality-gates.ts`：`.pre-commit-config.yaml` 不存在、`lefthook.yml` 接线、`prepare`、脚本、无归档豁免。
- [x] T5b 更新 `llmanspec/AGENTS.md` 工具链表格与 `scripts/gen-schema.ts` 注释。
- [x] T5c 更新 `llmanspec/specs/monorepo-structure.feature @req:r2` 与 `llmanspec/specs/validation.feature @req:r161`：移除 `theorem hook` 条款；补命令不存在与 lefthook 守卫场景；不补 worktree hook 命令场景。
- [x] T5d 确认复用 smoke 的 `执行命令`/`退出码` 步骤，无需新增 step；跑 `bun test tests/bdd`。
- [x] T5e 同步 `llmanspec/changes/theorem-check-quiet-hook-output/{proposal,design}.md`，移除 `prek` 表述。
- [x] T5f 确认不新增 v0.11→v0.12 迁移条目，且 proposal/design 无过期 prek 描述。

## T6 验证 [blocked-by: T5]

- [x] T6a L1：`bun test tests/unit/check-file-hygiene.test.ts tests/unit/setup-hooks.test.ts tests/unit/theorem-write.test.ts`。
- [x] T6b L2：`bunx lefthook validate`、`bun tests/bdd/assert/quality-gates.ts`、`bun scripts/check-file-hygiene.ts --all --check`、`bun run check:skills-template-render`；临时仓库演练增/改/删/重命名/空 YAML/尾空格，并确认 worktree 下 `setup-hooks.ts` 不误判无 `.git`。
- [x] T6c L3：`grep -rn "prek\|\.pre-commit-config" llmanspec/AGENTS.md llmanspec/specs/ packages/ apps/ tests/ scripts/ package.json .github/ | grep -v 'tests/bdd/assert/quality-gates.ts'` 0 命中；`bun run qa`、`bun run build`、`llman-sdd validate --check`、`llman-sdd validate replace-prek-with-lefthook-hooks --strict` 全绿。
- [x] T6d 本 change 无前后对比类判据；记录 QA/build/validate 退出码。
