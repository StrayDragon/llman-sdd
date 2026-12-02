---
depends_on:
  - retire-justfile-and-reduce-run-cmds-tokens
title: "以 lefthook 全面替代 prek，实现 Bun 零记忆自动安装与自研文件卫生门禁"
needs_specs_change: true
---

# 以 lefthook 全面替代 prek，实现 Bun 零记忆自动安装与自研文件卫生门禁

## Why

1. **换机易遗忘的体验断点**：`prek` 无 npm 分发包（`npm view prek` 不存在），新机器 `git clone && bun install` 后无法自动生效，必须额外手动安装系统级 `prek` 二进制并执行 `prek install`；一旦遗忘，本地提交门禁即静默失效。
2. **Bun 原生生态已具备零记忆闭环**：实测 Bun `1.4.5` 执行 `bun install` 会自动触发根 `package.json` 的 `"prepare"` 生命周期脚本；`lefthook`（Go 原生单二进制，随 `bun install` 自动下载，零外部系统依赖）原生支持并发执行（`parallel: true`）、`{staged_files}` 过滤与 `stage_fixed: true` 自动重暂存，可实现「`git clone` → `bun install` → 后续 `git pull`/`git commit` 全程无感自动同步」。
3. **统一工具链、消除双轨负债**：彻底告别 `prek`（同时移除本仓 `.pre-commit-config.yaml` 与 CLI 的 `theorem hook --format prek`），并补齐 `theorem hook` 对 `git config core.hooksPath` 的感知，防止在 `lefthook`/`husky` 仓库误写被 Git 忽略的 `.git/hooks/pre-commit`。

## What Changes

1. **先清后建（Clean Slate 清理 `prek`）**：
   - 删除 `.pre-commit-config.yaml` 与所有活跃代码/测试/文档中对 `prek` 的引用（不修改 `llmanspec/changes/archive/` 历史归档记录）。
   - 移除 CLI `apps/cli/src/commands/theorem-write.ts` 中的 `prekSnippet()` 与 `--format prek` 分支。
2. **引入 `lefthook` + 跨平台 `"prepare"` 自动激活**：
   - 在根 `package.json` 安装 `devDependencies.lefthook` 并配置 `"prepare": "bun scripts/setup-hooks.ts"`（Linux / macOS / Windows `windows-check` CI 统一兼容：CI 或非 git 目录静默跳过，本地开发环境自动运行 `lefthook install` 且失败不静默吞错）。
   - 新增根 `lefthook.yml`，并发调用并**优先复用 `bun run` 既有与新增的非门禁脚本**（`bun run lint`、`bun run format:write`、`bun run check:schema`、`bun run hygiene {staged_files}`、`bun run theorem-guard`），使后续脚本逻辑自动透传到 git hooks，减少命令多处维护。
3. **以自研 Bun 脚本承接原 `pre-commit-hooks` 4 项文件卫生门禁（自动修复模式）**：
   - 新增 `scripts/check-file-hygiene.ts`，零外部 Python/Git 仓库依赖，完整承接：
     - 尾随空格自动清理（保留 `.md` 行尾双空格硬换行）+ 缺尾换行自动补全（配合 `lefthook` `stage_fixed: true` 自动重暂存，行为对齐原 `pre-commit-hooks`）；
     - 严格单文档 YAML 校验（基于仓库已有 `yaml` 包，**绝不放宽多文档、绝不豁免归档冻结卡**）；
     - 大文件门禁（`> 1000KB` 阻断）；
     - 严格排除 `.agents/skills/`。
4. **按需精准触发 `theorem-guard`（覆盖增/改/删）**：
   - 新增 `scripts/check-theorem-hook.ts` 配合 `lefthook.yml` 自定义 `files: git diff --cached --name-only -- llmanspec/theorems/`，**仅当暂存区触及 `llmanspec/theorems/**`（含 `git rm` 删除）时触发**，日常提交零额外耗时，同时拦截删除暂存与未加 OS 强锁暂存。
5. **升级 CLI `llman-sdd theorem hook`（仅留 `git | lefthook` + 感知 `core.hooksPath`）**：
   - `theorem hook print --format git|lefthook` 输出原生 `pre-commit` 或 `lefthook.yml` 片段（传入 `prek` 返回参数错退出码 2）。
   - `theorem hook status` / `install` 探测 `git config --get core.hooksPath` 与仓库 `lefthook.yml`，避免向被 Git 忽略的 `.git/hooks/pre-commit` 盲写。
6. **对账门禁与文档同步**：
   - 更新 `tests/bdd/assert/quality-gates.ts` 从检查 `.pre-commit-config.yaml` 转为锁定 `lefthook.yml` + `package.json` `prepare` + `scripts/setup-hooks.ts` + `scripts/check-file-hygiene.ts`。
   - 更新 `llmanspec/AGENTS.md` 工具链表格（`prek` → `lefthook`）。

## Capabilities

### Modified Capabilities
- `monorepo-structure`（`@req:r2`）：将本仓预提交钩子合约从 `pre-commit(prek)` 迁移为 `lefthook`（`lefthook.yml` + `prepare` 自动安装 + `oxlint`/`oxfmt --write`/`check:schema`/自研文件卫生自动修复与严格单文档 YAML 门/`theorem-guard`），并由 `tests/bdd/assert/quality-gates.ts` 锁定只读对账。
- `validation`（`@req:r161`）：将 `theorem hook <install|status|print>` 的配置片段格式从 `git|prek` 调整为 `git|lefthook`，并新增 `core.hooksPath` / `lefthook.yml` 冲突感知契约。

## Impact

- **破坏性/接口变更面**：
  - 本仓移除 `.pre-commit-config.yaml`，协作者拉取后仅需运行一次 `bun install` 即可自动完成 `lefthook` 接管（原有 `prek` 安装的 `.git/hooks/pre-commit` 会被 `lefthook install --force` 或自动迁移接管，详见 `design.md`）。
  - CLI `llman-sdd theorem hook print --format prek` 移除（改为 `--format lefthook`）。
- **代码与配置影响面**：
  - 删除：`.pre-commit-config.yaml`
  - 新增：`lefthook.yml`、`scripts/setup-hooks.ts`、`scripts/check-file-hygiene.ts`、`scripts/check-theorem-hook.ts`、`tests/unit/check-file-hygiene.test.ts`、`tests/unit/setup-hooks.test.ts`
  - 修改：`package.json`、`bun.lock`、`apps/cli/src/commands/theorem-write.ts`、`tests/unit/theorem-write.test.ts`、`tests/bdd/assert/quality-gates.ts`、`scripts/gen-schema.ts`、`llmanspec/AGENTS.md`、`llmanspec/specs/monorepo-structure.feature`、`llmanspec/specs/validation.feature`
- 当前为 `designed` 阶段（未建 `tasks.md`、未绑定分支、未改规格与代码），供后续排期直接经 `llman-sdd-propose` 补齐 `tasks.md` 并推进实施。
