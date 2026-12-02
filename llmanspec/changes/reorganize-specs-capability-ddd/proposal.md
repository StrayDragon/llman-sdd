---
depends_on: []
title: "按 DDD 有界上下文重组 specs capability 命名与边界"
---

# 按 DDD 有界上下文重组 specs capability 命名与边界

## Why

当前 18 个 capability 的命名混了三种东西：命令面（`cli`、`completion`、`config-command`）、实现层（`studio-core`、`init-generators`）和筐（`validation`）。`validation` 一个文件装了 28 条规则、90 个场景，混着 change/frontmatter 门禁、规格语法门禁、图方言门禁与人类定理防护。读者要先翻完整个筐，才能判断某条规则属于哪个域。

体量集中在少数文件：`validation` 59KB/28 规则/90 场景，`change-lifecycle` 38KB/22/75，`studio-web` 29KB/23/28，`init-generators` 24KB/20/32，`peripheral-commands` 19KB/16/33。前 5 个文件占约 62% 的规格质量。

工程架构本身是整洁的：core 纯域、CLI 适配层、Studio 前端、模板与技能分发、定理治理边界清楚。规格树没有跟上这个边界，导致人类查阅与 Agent 提案都要先做一次语义归类。

## What Changes

本草案只暴露问题与目标形态，不修改任何 `.feature`，不建 tasks，不绑分支。

1. **定义 capability 命名规则**：capability 是 bounded context 或 subdomain，不是命令、不是实现层、不是筐。命名采用 `<domain>-<subject>`，主题在前；禁止 `validation`、`utils`、`misc` 这类无主题名。
2. **定义 DDD 有界上下文**：规格创作与校验、change 生命周期、CLI 面、初始化与分发、Studio 协作、项目治理、质量与运维。每个上下文下再分 capability。
3. **给出当前到目标的映射**：`validation` 拆成 `spec-validation`、`graph-validation`、`theorem-guard`；`change-lifecycle` 拆成 `change-branching`、`change-archive`、`change-inspection`；`studio-web` 拆成 `studio-hub`、`studio-workbench`、`studio-worldline`；`studio-core` 评估拆成平台内核与协作子域。
4. **迁移顺序**：先移非图规则，避免 `machineKey` 抖动；再移图规则并迁移 `@llmanspec:machine:` 锚点与草稿 key；最后更新 Studio 领域分组、文档与 BDD 绑定。
5. **目录策略待定**：平铺前缀文件与 `specs/<domain>/...` 目录两种形态二选一；目录形态会改变 spec id，必须先把 Studio 深链与 `/api/specs/:capId` 的斜杠兼容验证清楚。

## 目标有界上下文

| 有界上下文 | 目标 capability | 主题 |
| --- | --- | --- |
| 规格创作与校验 | `spec-grammar`、`spec-authoring`、`spec-validation`、`graph-validation` | 解析、写入助手、结构门、图门 |
| Change 生命周期 | `change-branching`、`change-archive`、`change-inspection` | 分支绑定、收口、diff/stage/next-id |
| CLI 面 | `cli-surface`、`command-output` | 错误/旗标、报告输出 |
| 初始化与分发 | `init-templates`、`skills-distribution` | 模板/locale、skills 基线 |
| Studio 协作 | `studio-hub`、`studio-workbench`、`studio-worldline`、`studio-drift` | Hub 契约、画布、世界线、漂移对账 |
| 项目治理 | `theorem-guard`、`config-schema`、`scope-boundaries` | 定理、配置、实例根 |
| 质量与运维 | `review-freeze`、`eval-playbook`、`monorepo-architecture` | 审查/冷备、评测、仓库骨架 |

`completion` 可并入 `cli-surface` 或保留为 `cli-completion`；`config-command` 可并入 `config-schema`；`studio-cli` 可改名为 `studio-negotiation`；`studio-mcp` 保留为薄壳。

## 当前到目标映射

| 当前 capability | 目标 capability | 说明 |
| --- | --- | --- |
| `validation` | `spec-validation`、`graph-validation`、`theorem-guard` | 按主题拆三刀；定理规则带图，迁移需改 `machineKey` |
| `change-lifecycle` | `change-branching`、`change-archive`、`change-inspection` | 按生命周期阶段拆；非图规则，迁移成本低 |
| `studio-web` | `studio-hub`、`studio-workbench`、`studio-worldline` | 按后端契约、前端工作台、世界线拆；`studio-drift` 可独立 |
| `studio-core` | 平台内核 + `studio-worldline` + `studio-collaboration` | 评估 IR/Linter/Diff/评论/时间线/同步/森林/搜索的边界 |
| `init-generators` | `init-templates`、`skills-distribution` | 模板/locale 与 skills 基线分开 |
| `peripheral-commands` | `command-output`、`spec-authoring` | list/show/graph 输出与 spec 助手分开 |
| `spec-parsing` | `spec-grammar` | 改名，主题更清楚 |
| `monorepo-structure` | `monorepo-architecture` | 改名，主题更清楚 |
| `cli`、`completion`、`config-command` | `cli-surface` / `cli-completion` / `config-schema` | 命令面并入域，不再单列实现层 |
| `review-freeze`、`eval-playbook`、`scope-boundaries`、`spec-authoring`、`config-schema`、`studio-cli`、`studio-mcp` | 保留或小改名 | 域内聚，暂不拆 |

## Capabilities

本草案不修改任何 capability 的行为合约，只提出命名与边界重组。

## Impact

- 规格树：`llmanspec/specs/**` 的 capability id、文件名、`功能:` 标题与 `# purpose:` 头。
- 引用面：`@req` id 保持全局稳定；`@llmanspec:machine:` 锚点与 Studio 草稿 `machineKey` 需迁移。
- Studio：领域分组已知 id、深链路由、`/api/specs/:capId` 斜杠兼容。
- 文档与测试：`llmanspec/AGENTS.md`、BDD 绑定、golden 基线、`tests/bdd/features`。
- 优先级低：本草案只提前暴露问题，不排期、不建 tasks、不绑分支。

## 待确认

1. 目录策略：平铺前缀文件，还是 `specs/<domain>/...` 目录？后者会改 spec id。
2. `studio-core` 是否拆：保留平台内核，还是拆成 IR、Diff、世界线、协作多个 capability？
3. `completion`、`config-command` 是并入域还是保留独立命令面？
4. 外部 `@llmanspec:machine:` 锚点迁移是否接受一次性重写？
