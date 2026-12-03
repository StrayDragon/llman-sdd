---
depends_on: []
title: 集成 uncomment AST 注释门禁与 comment-sicko 审查侧面
branch: sdd/integrate-uncomment-and-comment-hygiene
base_branch: main
base_sha: 9cec9020f1dc3f9cdd790a11d452cf2778414339
---

# 集成 uncomment AST 注释门禁与 comment-sicko 审查侧面

## Why

AI 协作编码容易产生大量叙事性注释、分段横幅、被注释掉的死代码，以及用注释“自圆其说”掩盖的 workaround 与 lint/类型抑制。与此同时，`llman-sdd` 依赖两类专用注释与托管标记承载核心语义：

- 源码漂移锚点：`@llmanspec:` 前缀（当前为 `@llmanspec:req:rN` / `@llmanspec:req:rN#<场景名>`，按前缀保护以兼容后续扩展）；
- 托管块边界与规格/定理资产：`LLMANSPEC:`（`<!-- LLMANSPEC:START/END -->`）、`llmanspec/**`、`.llman-sdd/**`、`.agents/skills/llman-sdd-*/**`。

若用户项目或本仓启用 `polylint/uncomment`（基于 tree-sitter AST 的 306 语言注释清理与门禁工具），未经配置的默认运行会误删上述锚点与托管标记；另一方面，仅靠确定性工具无法判断**被刻意保留下来**的注释（`~keep`、lint 抑制、约束声明、文档注释）是否合理或过时。

因此，本变更将确定性 AST 门禁（`uncomment`）与语义级反作弊审查（`comment-sicko` 理念）做成双层互补，既沉淀到 `llman-sdd` 产品面，也在本仓一步到位落地验证。

## What Changes

1. **产品面：`llman-sdd init` / `init --update` 幂等保护 `.uncomment.toml`**
   - 仅当仓库根目录已存在 `.uncomment.toml`（按 `uncomment` 自身优先级 `.uncomment.toml` > `.uncommentrc.toml` > `uncomment.toml` 取最高优先级单个文件）时执行幂等修补；不存在时不主动新建，零污染。
   - 自动确保 `[global].preserve_patterns` 包含 `"@llmanspec:"` 与 `"LLMANSPEC:"`，`[global].exclude` 包含 `"llmanspec/**"`、`".llman-sdd/**"`、`".agents/skills/llman-sdd-*/**"`。
   - 保留用户既有条目、注释、`#:schema` 头与排版；若配置文件 TOML 语法损坏，不覆写并发出明确告警。
2. **产品面：`llman-sdd-review` 第 4 独立只读侧面 + 托管块克制提示**
   - 在 `llman-sdd-review` 新增第 4 独立只读侧面「注释卫生与根因审查」，聚焦审计 diff 中**被保留/纳入的注释**（`~keep`、lint/类型抑制、约束型注释、`@llmanspec:` 锚点时效性），防止选手通过滥贴 `~keep` 或 `oxlint-disable` 绕过 pre-commit `uncomment` 门禁，并将业务约束引导编码为类型、测试、CI 门禁或人类定理。
   - 在 `llmanspec/AGENTS.md` 托管块仅补半句克制提示，不膨胀每会话 token 消耗。
3. **本仓工程落地：一步到位全仓清零 + 门禁闭环**
   - 引入 `@polylint/uncomment` 为 `devDependencies`，新增本仓 `.uncomment.toml`（不启用 `[lint]`；保留 `TODO`/`FIXME`、`@llmanspec:`、`LLMANSPEC:`、`oxlint-disable`；排除 `llmanspec/**`、`.llman-sdd/**`、`.agents/skills/llman-sdd-*/**`、`tests/golden/**` 等快照/夹具路径）。
   - 将 `scripts/*.ts` 首行模块注释规范为 JSDoc `/** ... */` 以天然受保护；对全仓存量可移除注释执行一次完整清理（保留确有外部约束价值的注释并加 `~keep` 或转 JSDoc，清理冗余叙事注释）。
   - 将全仓 `uncomment --check` 接入 `package.json`（`check:comments`）、`scripts/qa.ts`、`lefthook.yml`（pre-commit `--staged --changed-lines`）与 `tests/bdd/assert/quality-gates.ts` 合约对账。

## Impact

- `llmanspec/specs/init-templates.feature`：新增规则定义 `init` / `init --update` 对既有 `.uncomment.toml` 的幂等修补、无文件静默跳过、优先级选择与损坏 TOML 告警行为。
- `llmanspec/specs/skills-distribution.feature`：新增/更新规则覆盖 `llman-sdd-review` 第 4 侧面「注释卫生与根因审查」与 `llmanspec-agents-stub.md` 托管块精简约束。
- `llmanspec/specs/monorepo-architecture.feature`：更新质量门禁集合（`r2`）纳入 `check:comments` 与 `lefthook.yml` `uncomment-check` 接线。
