<!-- LLMANSPEC:START -->

本项目以 `llmanspec/` 承载 llman-sdd 工作流；动手前先读 `llmanspec/AGENTS.md`（托管块，每会话仅加载一次）。
已启用的可选模块配置：specs、changes、glossary、theorems（见 `llmanspec/config.yaml` 的 `modules:` 段）。
<!-- LLMANSPEC:END -->

# 项目速览

llman-sdd:spec 驱动开发(SDD)工作流 CLI(Bun + TypeScript monorepo)。本节为项目自述。

| 目录 | 职责 |
| --- | --- |
| `packages/core/` | 纯域逻辑,副作用经接口注入 |
| `apps/cli/` | commander 入口 |
| `apps/studio/` | Studio Web 可视化工作台前端 |
| `tests/` | unit / bdd / golden / integration |
| `scripts/` | 仓库级门禁与生成脚本;首行模块注释即用途 |
| `llmanspec/` | 规范、change、项目规则 |

- 项目规则、技术选型、文风:`llmanspec/AGENTS.md`
- 门禁入口:`bun run qa`(等价 CI,默认静默;`QA_VERBOSE=1 bun run qa` 排障)。任务面以 `bun run` 为准
- 过程性结论不落独立文档;强约束收敛至 `llmanspec/AGENTS.md`
