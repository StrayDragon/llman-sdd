---
depends_on: []
title: "重写人类定理为结构化 YAML、跨平台 OS 强锁与纵深门禁体系"
needs_specs_change: true
branch: sdd/rewrite-human-theorems
base_branch: main
base_sha: ad3233d89633c498f87ee5412c4279811ddb1a0c
---

# 重写人类定理为结构化 YAML、跨平台 OS 强锁与纵深门禁体系

## Why

现行 Human Theorems 实现（Markdown 手写扫描 + `.theorems.lock.json` + `chmod 0444`）存在系统性安全与可用性缺口（经全量审计定位 G1–G14）：

1. **门禁未接线（G1/G2/G5/G14）**：`theorem check` 未接入 `just qa`、CI、`validate --check` 或 `change archive`；整目录删除时因锁文件一并消失且 `lock: none` 恒判通过，防线在自动流程中事实失效。
2. **本地只读可秒绕（G3/G4）**：`chmod 0444` 不进 Git（新 clone/worktree 默认 `100644`），同用户可改权限或删文件重写，并可直接运行 `theorem lock` 自行重新封签抹平篡改告警。
3. **存储与维护负债（FR3）**：`.theorems.lock.json` 与正文分离、难以多人协同维护；且解析器只扫描一层目录（G13），不支持自然子目录分组。
4. **语义与自举失真（G6/G7/G8/G9/G10）**：`scope` 零消费；`gate` 以无超时 `shell: true` 执行；根 `AGENTS.md` 缺失定理约束、25 个 skill 仅 11 个覆盖；本仓自举定理 `studio-production-hygiene` 的 gate 指向了不含断言的错误目录。
5. **缺少人类友好写入与破坏预演（FR2）**：无结构化校验与交互式维护工具，人类手工操作容易改坏语法或陷入锁态异常。

我们需要按明确边界重写该子系统：**Agent 只读高召回、人类交互式安全写入、目录零 lock 文件所见即所得、核心 5 层纵深防线闭环**。

## What Changes

1. **纯域引擎重写（`packages/core/src/theorems/`，零 I/O）**
   - 废弃 Markdown 正文解析与 `.theorems.lock.json` 哈希封签模块；改为「**单文件单定理（`llmanspec/theorems/**/<id>.yaml`，递归扫描可选子目录）**」+ Zod v4 强契约校验（复用现有 `yaml` 与 `zod` 依赖，零新核心依赖）。
   - 定义结构化 YAML Schema：`id`、`title`、`statement`、`rationale`、`severity`（`hard | advisory`）、`status`（`active | deprecated`）、`scope`（glob 数组，实际用于按改动文件召回）、`tags`、`verify`（`{ command, timeout_sec }`，强制超时上限）。移除无消费者的 `owner`。
   - 接入 `scripts/gen-schema.ts` 生成 `artifacts/schema/theorems/llmanspec-theorem.schema.json` 并纳入 schema 漂移门禁。
   - 提供纯域旧版 `.md` → 新版 `.yaml` 迁移转换函数，供 `theorem migrate` 使用。
2. **跨平台 OS 强权限锁驱动与 9 态诊断（`apps/cli/src/theorems/`）**
   - 实现三平台原生强锁抽象（**仅锁 `.yaml` 文件，目录不锁**，兼顾 Git/worktree 协同）：
     - Linux：`sudo chattr +i` / `lsattr -d` / `sudo chattr -i`
     - macOS：`sudo chflags schg` / `stat -f '%Sf'` / `sudo chflags noschg`
     - Windows (NTFS)：`icacls`（使用 SID `*S-1-5-18` 与当前用户 SID 规避本地化问题，显式拒绝 `(W,D,WDAC,WO)`）/ `takeown` 解锁
   - 提供文件系统能力探针 `probeLockCapability()`、9 态诊断模型（`S0_ABSENT` 到 `S8_UNSUPPORTED_FS`）、显式降级开关（`--fallback-readonly` 标为 `weak` 绝不假装强锁）以及 `--print-commands` 纯原生命令输出。
3. **CLI 命令面重写（`apps/cli/src/commands/theorem.ts`，严格区分只读与人类写入）**
   - **只读面（Agent & 人类，接入共享输出旗标 `--output toon|json|compact-json|human`）**：
     - `theorem list [--for <path>...] [--changed] [--tag <tag>] [--include-deprecated]`
     - `theorem show <id>`
     - `theorem check [--strict] [--require-locked] [--run-verify] [--base <ref>]`
     - `theorem status` / `theorem doctor`
   - **人类专属交互写面（基于 `@inquirer/prompts`、强制 TTY 门禁、无 `--yes` 绕过）**：
     - `theorem add`、`theorem edit [id] [--editor]`、`theorem remove <id>`、`theorem lock [--print-commands] [--fallback-readonly]`、`theorem unlock [id|--all] [--for-git] [--print-commands]`、`theorem hook <install|status|print>`、`theorem migrate`
   - 写操作采用「**内存/临时副本编辑 → Schema/ID 校验 → Diff 与影响预演 → 免责声明确认 → 毫秒级解锁/原子覆写/重锁事务**」，杜绝交互中途失败破坏锁态或原文件，并为所有异常状态输出精确恢复命令与退出码。
4. **核心 5 层纵深防线落地（不耦合特定 Agent 厂商 Hook）**
   - 层 1：只读 CLI（按 `scope` 精准召回）。
   - 层 2：根 `AGENTS.md` + `llmanspec/AGENTS.md` + 全量 Skills 共享只读与**冲突停机升级协议**（发现冲突必须立刻停工，向人类报告定理 ID 与冲突点并请求裁决，严禁擅改定理）。
   - 层 3：跨平台 OS 文件强锁。
   - 层 4：Git `pre-commit` Hook（原生脚本 + `prek` 配置片段，支持 `theorem hook` 管理，拦截未锁提交、坏 YAML 与重复 ID）。
   - 层 5：QA / `validate --check` / `change archive` / CI 门禁——接入 `theorem check` 与基于 `git diff <merge-base>...HEAD -- llmanspec/theorems/` 的变更检测，彻底替代 `.theorems.lock.json`。
5. **Studio Web 只读适配与本仓自举迁移**
   - 更新 `StudioTheoremDto`、`search.ts`、`server.ts` 与 `TheoremsDrawer.tsx` 消费新 YAML 字段与 OS 锁状态（继续严守零写入端点）。
   - 迁移本仓 [llmanspec/theorems/architecture.md](file:///home/l8ng/Projects/__straydragon__/llman-sdd/llmanspec/theorems/architecture.md) 为单条 `.yaml` 文件、移除 `.theorems.lock.json`，并修正 G9/G10 的 `verify.command`。
   - 修正 `cli.feature` 纯父分组计数（5 → 6，纳入 `theorem`，修复 G11/G12）。

## Capabilities

### Modified Capabilities
- `validation`（`@req:r161`，新增 `@req:r189`、`@req:r190`、`@req:r191`）：将人类定理合约从 `.md` + `.theorems.lock.json` 重写为单文件 YAML + Zod Schema、零 lock 文件、跨平台 OS 锁接口、git-diff 变更检测与 `check` 严格/验证门禁，并配套 Studio 可视化主流程 `@flow`、9 态防护子状态机 `@state`、人类写入事务状态机 `@state` 与冲突门禁 `@decision_table`。
- `studio-web`（`@req:r162`）：更新 `/api/bootstrap` 与 `/api/search` 及右锚只读抽屉契约，适配 YAML 字段（`severity`/`status`/`scope`/`verify`）与 OS 锁态，移除封签（lock manifest）表述。
- `init-generators`（`@req:r163`）：将人类定理只读与冲突停机升级协议扩展至根 `AGENTS.md`、`llmanspec/AGENTS.md` 与全量 21 份内置 Skills，刷新 golden 基线。
- `cli`（`@req:r75`、`@req:r76`）：纯父分组明确纳入 `theorem`（共六个：`change`/`spec`/`project`/`self`/`studio`/`theorem`）；`theorem list/show/check/status` 接入报告输出旗标共享面。
- `config-schema`（新增 `@req:r188`）：将 `artifacts/schema/theorems/llmanspec-theorem.schema.json` 纳入 `gen-schema --check` 确定性漂移门禁。

## Implementation Strategy

本变更采用**先清后建（Clean Slate）**策略：首个任务（T1）先完整移除所有旧版 `.md`/`.theorems.lock.json` 域实现、旧 CLI 命令、旧测试与旧目录文件（3 条自举定理的完整目标 YAML 已归档在 `design.md` 附录），避免在旧实现上缝补导致历史耦合残留；随后按 T2–T8 垂直切片逐层重建并通过全量门禁。

## Impact

- **破坏性变更（Breaking Change）**：
  - 废弃 `llmanspec/theorems/*.md` 与 `.theorems.lock.json`；需在 `migrations/v0.11-v0.12/` 补充人类定理迁移文档，并在 CLI 提供 `llman-sdd theorem migrate` 一键无损迁移工具与 `project migrate` 版本条目登记。
- **依赖变更**：
  - `packages/core/package.json` 新增 `xstate` v5（`^5.20.0`，与本仓 `apps/studio` 保持统一主版本，避免 monorepo v5/v6 双版本困惑；写法遵循 v6 友好风格，统一升级 v6 交由独立延后提案推进）。
  - `apps/cli/package.json` 新增 `@inquirer/prompts`（纯 ESM、兼容 Node >= 24 与 Bun、与 `ink` 不同进程混用）。
- **代码影响面**：
  - `packages/core/src/theorems/`、`packages/core/src/index.ts`、`packages/core/src/studio/contracts.ts`、`packages/core/src/studio/search.ts`
  - `packages/core/templates/`（根 AGENTS、llmanspec AGENTS、共享 skill 单元与相关技能模板）与 `.agents/skills/`、`tests/golden/baseline/`
  - `apps/cli/src/commands/theorem.ts`、`apps/cli/src/theorems/`、`apps/cli/src/commands/validate.ts`、`apps/cli/src/commands/change.ts`、`apps/cli/src/studio-server/server.ts`
  - `apps/studio/src/components/TheoremsDrawer.tsx`
  - `scripts/gen-schema.ts`、`justfile`、`package.json`、`.github/workflows/`、`.pre-commit-config.yaml`
  - `llmanspec/theorems/`、`migrations/v0.11-v0.12/`、`tests/unit/`、`tests/bdd/`
