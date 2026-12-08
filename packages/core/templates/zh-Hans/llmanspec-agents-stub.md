<!-- 由 `llman-sdd init [--update]` 自动维护 -->

## 概念解释

- `llman-sdd`：本项目的规格与工程协作 CLI 工具，提供项目定理校验、高层规格、变更规划与可视化 Studio 工作台。
- `llmanspec/`：由 `llman-sdd` 管理的项目约定目录，包含 `theorems/`（人类维护的项目定理）、`specs/`（高层行为与图谱锚点）、`glossary/`（可选的项目专属术语表）、`changes/`（可选的多任务规划工作区）与 `changes_deferred/`（可选的延后变更存放区，直接移动目录即表达延后、勿改原稿正文）。各受控子目录的局部细则统一沉淀在对应的 `llmanspec/**/AGENTS.md`（`specs/AGENTS.md`、`changes/AGENTS.md`、`changes_deferred/AGENTS.md`、`glossary/AGENTS.md`、`theorems/AGENTS.md`），**进入对应目录或涉及其中概念时须主动查阅 `llmanspec/**/AGENTS.md`**（兼容不会自动加载子目录 `AGENTS.md` 的 Agent）。
- `[[术语]]` 显式术语记号：当用户输入或文档中以 `[[词]]` 包裹某个概念或缩写时，视作本项目专属术语，须先通过 `llman-sdd glossary list` / `llman-sdd glossary show <词>` 或直读 `llmanspec/glossary/`（及目录内 `AGENTS.md`）确认项目内定义与边界后再作答，切勿仅凭通用先验臆测；术语表仅收录项目特有概念或自造缩写，YAML 中 `name`/`aliases` 统一使用 `[[术语]]` 字面形态。
- `llman-sdd-*` 技能：按场景加载的领域操作指南（`specs`、`studio`、`change`、`review`、`autopilot`），定义各环节的协作边界与验收流程。

## 最高优先级：项目定理（人类维护，只读）

- `llmanspec/theorems/` 存放由人类最终决策并独占维护的**项目定理（硬不变量）**，是全仓必须遵守的最高红线。**严禁**修改、删除、绕过其中文件，或非交互调用定理写命令。
- **写代码前先核对定理**：在方案规划、批量创建 change 及动笔改码前，先运行 `llman-sdd theorem list` 查阅全量紧凑索引（覆盖路径规则之外的语义约束）；命中相关作用域或语义时，通过 `llman-sdd theorem show <id>` 或直读对应 `.yaml` 确认细则；验证门禁运行 `llman-sdd theorem check`。
- **冲突停机协议**：当规划、需求、规格或实现与 `severity: hard` 定理冲突时，**立即停止**并向人类报告（定理 `id`、原文、冲突点与可选方案），等待人类最终裁决后再继续。

## 协作准则

- **常规改码**：日常改动直接编码并以常规测试验收；业务约束优先编码为类型、测试或项目定理，注释保持克制（不滥用 `~keep` 与 lint 抑制）。
- **复杂状态与业务主流程**：涉及生命周期、并发重试或多分支协作时，主动提议以 `@state`/`@flow` 绘出宏观主图（5–9 个核心节点），复杂节点通过 `@nodes` 的 `引用` 列拆分为子图表达不同粒度，**经人类确认主干与下钻粒度后再写代码**。
- **跨会话与依赖规划**：使用 `llman-sdd-change` 管理多任务依赖与特性分支（经 `change` 流程推进的分支约定使用 `sdd/` 前缀，便于与常规 `feat/`/`fix/` 分支区分）；`changes/<id>/` 为非标准变化量工作区，按问题需要自由选用最合适的表达方式（短笔记、交互式 HTML、草图、原型等）。
- **高层规格与稳定锚点**：`llmanspec/specs/` 聚焦核心流程、状态机与系统边界，变更时按 `llman-sdd-specs` 维护；长期控制面资产（`specs/`、`theorems/`、`glossary/` 与文档锚点）中的引用优先指向包/目录级粗粒度边界、能力 `@req` 锚点或稳定命令入口，避免硬编码易碎的内部实现叶子文件名。

## 验收与输出约定

- **真实证据**：全量验收须显式运行 `llman-sdd validate --check`（缺省只跑结构门），编辑与验证严格串行。
- **独立裁判**：非平凡改动禁止选手自审放行，须通过 `llman-sdd-review` 派发独立只读裁判核验（优先核查项目定理）。
- **遵循 CLI 提示信号**：执行 `llman-sdd` 子命令后，须完整阅读并遵循带 `[hint]`、`[NOTE]`、`[WARNING]` 前缀的输出指引。
