---
depends_on:
  - retire-justfile-and-reduce-run-cmds-tokens
title: "以 lefthook 全面替代 prek，实现 Bun 零记忆自动安装与自研文件卫生门禁"
needs_specs_change: true
branch: sdd/replace-prek-with-lefthook-hooks
base_branch: main
base_sha: 53c142780c8a14f3b5290a042d2bd8fdf6bc326d
---

# 以 lefthook 全面替代 prek，实现 Bun 零记忆自动安装与自研文件卫生门禁

## Why

1. **换机易遗忘的体验断点**：`prek` 无 npm 分发包（`npm view prek` 不存在），新机器 `git clone && bun install` 后无法自动生效，必须额外手动安装系统级 `prek` 二进制并执行 `prek install`；一旦遗忘，本地提交门禁即静默失效。
2. **Bun 原生生态已具备零记忆闭环**：实测 Bun `1.4.5` 执行 `bun install` 会触发根 `package.json` 的 `"prepare"` 生命周期脚本，也会执行 `lefthook` 自带的 postinstall；`lefthook`（Go 原生单二进制，随 `bun install` 自动下载）原生支持并发执行（`parallel: true`）、`{staged_files}` 过滤与 `stage_fixed: true` 自动重暂存，可实现「`git clone` → `bun install` → 后续 `git pull`/`git commit` 全程无感自动同步」。
3. **统一工具链、消除双轨负债**：彻底告别 `prek`（删除本仓 `.pre-commit-config.yaml`），并删除 CLI `theorem hook` 命令；定理守卫改由 `lefthook.yml` + `scripts/check-theorem-hook.ts` 承担，不再有向 `.git/hooks/pre-commit` 盲写的入口。

## What Changes

1. **先清后建（Clean Slate 清理 `prek`）**：
   - 删除 `.pre-commit-config.yaml` 与所有活跃代码/测试/文档中对 `prek` 的引用；历史归档 `llmanspec/changes/archive/` 仅允许尾随空格与尾换行修复，不改内容语义；`migrations/v0.10-v0.11/` 与 `_INTERVIEW/` 保留历史原文。
   - 删除 CLI `apps/cli/src/commands/theorem-write.ts` 中的 `theorem hook` 命令及 `preCommitSnippet()`/`prekSnippet()`/`hookPath()`/`registerHook()`；定理守卫改由 `lefthook.yml` + `scripts/check-theorem-hook.ts` 承担。
2. **引入 `lefthook` + 跨平台 `"prepare"` 自动激活**：
   - 在根 `package.json` 安装 `devDependencies.lefthook` 并配置 `"prepare": "bun scripts/setup-hooks.ts"`；`scripts/setup-hooks.ts` 在 CI、`LEFTHOOK=0|false`、无 `.git`、非空 `core.hooksPath` 时跳过，否则执行普通 `lefthook install`（自动把旧 hook 改名为 `.old`），失败以非零退出码阻断。
   - 新增根 `lefthook.yml`，并发调用并复用 `bun run` 既有与新增的非门禁脚本（`bun run lint`、`bun run format:write`、`bun run check:schema`、`bun run hygiene {staged_files}`、`bun run theorem-guard`），使后续脚本逻辑自动透传到 git hooks。
3. **以自研 Bun 脚本承接原 `pre-commit-hooks` 4 项文件卫生门禁（自动修复模式）**：
   - 新增 `scripts/check-file-hygiene.ts`，零外部 Python/Git 仓库依赖，完整承接：尾随空格自动清理（保留 `.md` 行尾双空格硬换行）+ 缺尾换行自动补全（配合 `stage_fixed: true` 自动重暂存）；严格单文档 YAML（空文件按原 `check-yaml` 放行，多文档/解析错误阻断）；大文件门禁（`> 1000KB` 阻断）；排除 `.agents/skills/`。
   - 不豁免 `llmanspec/changes/archive/`；同时修复全仓 11 个缺尾换行文件（8 个 archive markdown、`reorganize-specs-capability-ddd/proposal.md`、`llmanspec/delay/...result.md`、模板），模板修复后跑 golden 检查。
4. **按需精准触发 `theorem-guard`（覆盖增/改/删/重命名）**：
   - 新增 `scripts/check-theorem-hook.ts` 配合 `lefthook.yml` 自定义 `files: git diff --cached --name-only -- llmanspec/theorems/`；`--diff-filter=D` 阻断删除暂存，`--diff-filter=ACMR` 覆盖新增、修改与重命名后执行 `theorem check --strict --require-locked`；日常提交零额外耗时。
5. **删除 CLI `llman-sdd theorem hook` 命令**：
   - 删除 `install`/`status`/`print` 三个子命令及 hook 片段生成逻辑；团队通过 `bun i` 自动安装 `lefthook.yml`，定理守卫由 `scripts/check-theorem-hook.ts` 执行。
   - `theorem hook` 不再提供 `core.hooksPath` 感知；相关防盲写职责由 `lefthook.yml` 与 `setup-hooks.ts` 承担。
6. **对账门禁与文档同步**：
   - 更新 `tests/bdd/assert/quality-gates.ts`：断言 `.pre-commit-config.yaml` 不存在，锁定 `lefthook.yml` + `package.json` `prepare` + `scripts/setup-hooks.ts` + `scripts/check-file-hygiene.ts`；断言文件卫生脚本不含多文档放宽或归档路径豁免。
   - 更新 `llmanspec/AGENTS.md` 工具链表格（`prek` → `lefthook`）、`scripts/gen-schema.ts` 注释，以及 `llmanspec/specs/monorepo-structure.feature @req:r2`、`llmanspec/specs/validation.feature @req:r161`；补 `theorem hook` 命令不存在与 lefthook 守卫可执行场景，更新 `tests/bdd/steps/validation.ts`。
   - 同步 `llmanspec/changes/theorem-check-quiet-hook-output/{proposal,design}.md`，移除 `prek` 表述。
   - 不新增 v0.11→v0.12 迁移条目：该 CLI 变更由本仓/团队 `bun i` 自动接管，`theorem hook` 命令直接删除。

## Capabilities

### Modified Capabilities
- `monorepo-structure`（`@req:r2`）：将本仓预提交钩子合约从 `pre-commit(prek)` 迁移为 `lefthook`（`lefthook.yml` + `prepare` 自动安装 + `oxlint`/`oxfmt --write`/`check:schema`/自研文件卫生自动修复与严格单文档 YAML 门/`theorem-guard`），archive 文件允许尾随空格与尾换行修复但不豁免 YAML；由 `tests/bdd/assert/quality-gates.ts` 锁定只读对账。
- `validation`（`@req:r161`）：删除 `theorem hook <install|status|print>` 命令及其 `git|prek`/`git|lefthook` 片段契约；定理守卫改由 `lefthook.yml` 的 `theorem-guard` 与 `scripts/check-theorem-hook.ts` 承担，并补 `theorem hook` 命令不存在与 lefthook 守卫可执行场景。

## Impact

- **破坏性/接口变更面**：
  - 本仓移除 `.pre-commit-config.yaml`，协作者拉取后仅需运行一次 `bun install` 即可自动完成 `lefthook` 接管（旧 `prek` 或旧 `theorem hook install` 留下的 `.git/hooks/pre-commit` 会被普通 `lefthook install` 改名为 `.old` 后接管）。
  - CLI `llman-sdd theorem hook` 命令移除（`install`/`status`/`print`）；不再提供 hook 片段。
  - 不新增 v0.11→v0.12 迁移条目（决策：由本仓/团队 `bun i` 自动接管）。
- **代码与配置影响面**：
  - 删除：`.pre-commit-config.yaml`
  - 新增：`lefthook.yml`、`scripts/setup-hooks.ts`、`scripts/check-file-hygiene.ts`、`scripts/check-theorem-hook.ts`、`tests/unit/check-file-hygiene.test.ts`、`tests/unit/setup-hooks.test.ts`
  - 修改：`package.json`、`bun.lock`、`apps/cli/src/commands/theorem-write.ts`、`tests/unit/theorem-write.test.ts`、`tests/bdd/assert/quality-gates.ts`、`tests/bdd/steps/validation.ts`、`scripts/gen-schema.ts`、`llmanspec/AGENTS.md`、`llmanspec/specs/monorepo-structure.feature`、`llmanspec/specs/validation.feature`、`llmanspec/changes/theorem-check-quiet-hook-output/{proposal,design}.md`
  - 尾换行修复：`llmanspec/changes/archive/` 下 8 个 markdown（`2026-11-30-switch-property-panel-to-right-click`、`2026-12-02-reduce-studio-worldline-noise`、`2026-12-02-retire-justfile-and-reduce-run-cmds-tokens`）、`llmanspec/changes/reorganize-specs-capability-ddd/proposal.md`、`llmanspec/delay/llmanspec-sdk/research/prompt-model-as-constraint.result.md`、`packages/core/templates/zh-Hans/skills/llman-sdd-specs-structure.md`
  - 视 golden 检查结果刷新：`tests/golden/baseline/`、`.agents/skills/`
