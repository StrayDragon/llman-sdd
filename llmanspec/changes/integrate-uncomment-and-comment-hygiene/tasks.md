# 实施任务清单

> 说明：仅列实现与验证任务；`change archive` 属收口流水线步骤，不列在此处。前后对比指标（测试用例数、可移除注释数）须在绑定的 change 特性分支上相对 merge-base 测量。

## 1. 规格先行（绑定分支落盘）

- [ ] 更新 `llmanspec/specs/init-templates.feature`：新增规则定义 `init` / `init --update` 对既有 `.uncomment.toml`（含 `.uncommentrc.toml` / `uncomment.toml` 优先级）的幂等修补（`@llmanspec:`、`LLMANSPEC:`、`llmanspec/**`、`.llman-sdd/**`、`.agents/skills/llman-sdd-*/**`）、无文件静默跳过及 TOML 语法损坏告警行为。
- [ ] 更新 `llmanspec/specs/skills-distribution.feature`：新增/更新规则覆盖 `llman-sdd-review` 第 4 只读侧面「注释卫生与根因审查」与托管块注释纪律提示。
- [ ] 更新 `llmanspec/specs/monorepo-architecture.feature`：更新质量门禁集合纳入 `check:comments` 与 `lefthook.yml` `uncomment-check`。

## 2. 核心实现：`init` 幂等修补 `.uncomment.toml`

- [ ] 引入 `smol-toml` 依赖（纯 JS，遵守 `theorem:core-zero-io` 与 `theorem:cli-dual-runtime`）。
- [ ] 新增 `packages/core/src/init/uncommentConfig.ts`：实现优先级发现、TOML 解析校验、保格式外科修补（含单行/多行数组、缺失 `[global]` 表、已有部分条目去重、损坏 TOML 告警不覆写）及写后二次解析断言。
- [ ] 在 `packages/core/src/init/init.ts`（及 CLI `init` 输出汇总）接入 `patchUncommentConfig`，仅在有实际变更或告警时输出简短提示。
- [ ] 新增单元测试 `tests/unit/init/uncommentConfig.test.ts` 与相关 BDD 用例，覆盖：无文件静默跳过、三名优先级、空白/缺 `[global]`、已有部分条目幂等、重复执行零 diff、保留 `#:schema` 与用户注释、损坏 TOML 不覆写并告警、非法类型字段告警。

## 3. Agent 运行时模板与技能刷新

- [ ] 更新 `packages/core/templates/zh-Hans/skills/llman-sdd-review/SKILL.md`：加入第 4 独立只读侧面「注释卫生与根因审查」（聚焦审计被保留的 `~keep`、lint 抑制、约束型注释、`@llmanspec:` 锚点时效性与只读 `uncomment --check` 复跑）及对应 CRITICAL/WARNING/SUGGESTION 判定标准。
- [ ] 更新 `packages/core/templates/zh-Hans/llmanspec-agents-stub.md`：在协作原则中克制补充注释纪律提示。
- [ ] 运行 `bun apps/cli/src/main.ts init --update` 刷新 `.agents/skills/` 与 `llmanspec/AGENTS.md`，并运行 `bun run generate:skills-template-baseline` 更新 `tests/golden/` 基线。

## 4. 本仓 `uncomment` 集成、全仓清理与门禁闭环

- [ ] 安装 `@polylint/uncomment` 到根 `package.json` `devDependencies`；新增根目录 `.uncomment.toml`（含 `#:schema`、`@llmanspec:`、`LLMANSPEC:`、`oxlint-disable` 与 `exclude`）。
- [ ] 将 `scripts/*.ts` 首行模块注释规范为 JSDoc `/** ... */`。
- [ ] 对全仓存量可移除注释执行一次完整清理：审查高频与外部约束注释（确有必要者加 `// ~keep` 或转 JSDoc，坏抑制/坏 workaround 优先修根因），运行 `uncomment` 清理其余废话注释并跑 `bun run format:write`，直至 `uncomment --check .` 输出 0 violations。
- [ ] 接线 `package.json`（`check:comments` / `check:comments:full`）、`scripts/qa.ts`、`lefthook.yml`（`uncomment-check`）与 `tests/bdd/assert/quality-gates.ts` 合约对账。

## 5. 全量验证（相对 merge-base 对比）

- [ ] 串行执行全量门禁：`bun run qa`、`bun tests/bdd/assert/quality-gates.ts`、`bun apps/cli/src/main.ts validate integrate-uncomment-and-comment-hygiene --check --strict`、`bun apps/cli/src/main.ts theorem check --strict`。
- [ ] 核对相对 merge-base 的测试用例数无回退、全仓 `uncomment --check .` 退出码 0、工作树干净无遗留临时文件。
