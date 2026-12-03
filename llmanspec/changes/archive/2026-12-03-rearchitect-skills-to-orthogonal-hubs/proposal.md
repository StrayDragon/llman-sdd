---
depends_on: []
title: "重构 0.12 技能为 5 个纯粹领域能力、结果导向门禁与独立裁判多侧面审查"
needs_specs_change: true
branch: sdd/rearchitect-skills-to-orthogonal-hubs
base_branch: main
base_sha: 1db17123a8b92244c7b650b08c8b05f183c7d4d4
---

# 重构 0.12 技能为 5 个纯粹领域能力、结果导向门禁与独立裁判多侧面审查

## Why

当前内置技能与流程存在四类结构性痛点：

1. **过程仪式绑架工作流**：`show.ts` 硬编码强制 `hasDesign && hasTasks` 与 `tasksDone && total > 0`，导致清晰的中小型改动也被迫编写一次性过程文档（`proposal`/`design`/`tasks`）并反复打勾。
2. **技能膨胀与高维护债**：21 个平铺顶层技能（渲染 79,802 字符，59% 为 `units/` 静态复制）混杂了通用工程技能（`arch-review`/`research`/`wayfinder`）与纯 CLI 包装（`validate`/`graph`）；旧 `specs-structure` 负触发阻断了提案期落 Studio 图谱。
3. **选手当裁判流于形式**：由刚写完代码的同一 Agent 在同一上下文中执行 `verify`，确认偏误严重，难以发现真实逻辑盲区。
4. **机械文风门禁制造额外维护债**：`check:stc` 与 `stc-baseline.json` 强推生硬词汇表，不利于自然、中立客观、少黑话的人机协作体验。

> **提案整合说明**：本提案统一吸收并替代 `guide-studio-graph-dsl-in-skills` 与 `extract-llman-sdd-specs-skill`，面向 0.12 版本一步到位完成技能与门禁范式升级。

## What Changes

1. **结果导向门禁（松绑过程文档强制门槛）**：
   - 调整 `packages/core/src/report/show.ts` 与生命周期校验：`design.md` 与 `tasks.md` 变为真正可选（缺席时 `stage-complete` 与 `tasks-done` 自动豁免通过；存在时严格校验）。
2. **21 技能收敛为 5 个纯粹领域正交技能 + 按需子手册（表达清楚优先，杜绝重复冗余）**：
   - `llman-sdd-specs`（写/改/删 `.feature` + 五类选型 + `references/graph-dsl.md` + `playbooks/{doctor,compact}.md`）
   - `llman-sdd-studio`（`playbooks/{onboard,collab,drift}.md`）
   - `llman-sdd-change`（可选跨会话脚手架：`playbooks/{draft,archive}.md`）
   - `llman-sdd-review`（独立裁判：内置 `review-agent-env-preflight` 与通用复杂度评估参考）
   - `llman-sdd-autopilot`（可选 7x24 选手↔独立裁判↔门禁 自治编排）
   - 剥离通用技能（`explore`/`arch-review`/`research`/`wayfinder`）交由用户自由组合外部技能；`validate` 与 `graph` 纯下沉 CLI；`quick` 随零仪式日常流自然消解。
3. **独立裁判预检（`review-agent-env-preflight`）与通用多侧面审查**：
   - 不新增独立的子代理模型配置文件，模型选择交由用户 `AGENTS.md` 或各自 coding agent harness 处理；仅在 `llmanspec/config.yaml` 新增极简可选 `review.handoff_mode`（`ask` 默认 / `inline` / `file`）与 `review.handoff_file`（默认 `.llman-sdd/review-handoff.md`），控制无子代理环境终止自审时的提示词交接方式。
   - `llman-sdd-review` 专注做好两件事：① **环境预检**（无 subagent 工具则禁止自审，按 `review.handoff_mode` 询问、直接贴出或写入文件交由人类决定）；② **通用多侧面只读独立审查**（按变更复杂度派发全新只读子代理，分别覆盖合约与定理 / 工程与测试 / 边界回归，文件指针 kickoff 且绝不传入选手推理历史）。
4. **目录式生成器、治理下沉托管块、移除 STC 门禁与下游无感升级**：
   - 生成器与 `embedded.ts` 支持技能目录内嵌套 `playbooks/*.md` / `references/*.md` 渲染；`init --update` 原子清理过期 `llman-sdd-*` 目录与子文件并输出迁移摘要。
   - 人类定理只读协议、全局治理底线、中立客观不谄媚协作原则与 **「必须完整阅读并响应 `llman-sdd` 子命令输出（含 `next:`/`hint`/stderr `[NOTE]`）」** 下沉至 `llmanspec/AGENTS.md` 托管块（每会话仅加载 1 次），裁撤冗余 `units/`。
   - 移除 `scripts/check-stc.ts`、`scripts/stc-baseline.json` 及 `qa` 中的 `check:stc` 聚合项。

## Capabilities

### Modified Capabilities
- `init-generators`：升级为目录式 5 技能包渲染、托管块治理门禁、移除 STC 文风门禁、下游无感升级迁移摘要，并落盘 Studio 可解析的 `@flow` + `@nodes` 技能渐进式加载与 `review-agent-env-preflight` 图大纲。
- `change-lifecycle` / `config`：松绑 `design.md`/`tasks.md` 强制门槛为「缺席豁免、存在即校验」，在 `config.yaml` 新增极简可选 `review.handoff_mode` / `review.handoff_file`。

## Impact

- 核心域：`packages/core/src/config/schema.ts`、`packages/core/src/templates/`、`packages/core/src/init/`、`packages/core/src/report/show.ts`。
- 模板与产物：`packages/core/templates/zh-Hans/`、`.agents/skills/`、`tests/golden/baseline/`。
- 门禁与脚本：移除 `scripts/check-stc.ts` 与 `scripts/stc-baseline.json`，同步更新 `scripts/qa.ts` 与 `package.json`。
- CLI 适配：`apps/cli/src/commands/init.ts`。
- 规格与测试：`llmanspec/specs/`、`tests/unit/`、`tests/bdd/`。
