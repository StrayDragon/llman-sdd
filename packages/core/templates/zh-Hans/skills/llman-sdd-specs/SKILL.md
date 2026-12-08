---
name: llman-sdd-specs
description: 编写、维护高层行为锚点与主动以分层 @state/@flow 图谱对齐意图时使用，覆盖子图下钻确认与规格校验。
metadata:
  version: "{{ llman_version }}"
  ethics.risk_level: medium
  ethics.prohibited_actions: 默认分支改写 specs；为过测试倒改规格；平行注册重复 BDD 绑定。
  ethics.required_evidence: 须通过 `llman-sdd validate --specs --strict`；含图时须通过 `llman-sdd studio validate --specs`。
  ethics.refusal_contract: 与人类定理冲突或意图不明时暂停改写并向人类报告冲突点。
  ethics.escalation_policy: 顶层图主干、子图下钻粒度及高风险合约变更交人类确认。
---

# llman-sdd-specs：高层锚点与分层图谱对齐

`llmanspec/specs/*.feature` 聚焦核心状态机、业务主流程与系统边界，通过受控规格标签（图谱标签 `@state`/`@flow`/`@decision_table`/`@nodes` 与锚点标签 `@req:rN`）表达机器可解析锚点；具体实现细节由代码与常规测试承载。

## 主动分层图对齐（先图后码 + 人类确认）

- **主动触发**：涉及生命周期、状态流转或并发重试时，主动提议 `@state`；涉及多阶段业务主干或复杂分支决策时，主动提议 `@flow`。
- **按粒度分层表达**：
  - **顶层主图**：保持 5–9 个核心状态或阶段，聚焦主干与边界。
  - **子图下钻**：内部复杂的节点通过 `@nodes` 表的 `引用` 列（`@req:<id>` 或 `@req:<id>#<场景名>`）拆分为独立子图；简单节点保持黑盒并填写一句 `人类说明`。
- **人类确认门与结束语 Studio 直达**：凡新增或修改 `@state`/`@flow`/`@decision_table`/`@nodes` 图谱，在暂停等待人类确认或输出阶段结束语前，**必须先运行 `llman-sdd studio open --no-open`**（复用活 Hub 或后台拉起 Studio 并获取当前分支的基础地址 `http://127.0.0.1:4710/p/<wsKey>`），并在回复结束语中同时附上：
  1. **变动 `.feature` 文件的可点击路径链接**；
  2. **拼接好的可点击目标图 Studio 直达链接**：
     - `@state` / `@flow` 图谱：`<base>?kind=machine&target=<URL编码后的 rN#场景名>`
     - `@decision_table` 或能力文档：`<base>?kind=doc&target=<capability>`
     - 森林总览聚焦：`<base>?kind=macro&target=default&focus=forest%3A<capability>`
  3. 精简结构预览，请人类确认主干边界及哪些节点继续下钻子图、哪些保持黑盒，确认后再大规模编码。

## 编辑、定位与可执行场景边界

- **定位与写保护**：运行 `llman-sdd list --specs` 定位能力并直读 `.feature`；在非默认特性分支上编辑并提交。
- **结构化助手优先（手改作逃生门）**：`spec next-req-id`、`spec new <capability>`（capability 即 `功能:` 标题）、`spec add-req`、`spec add-scenario`、`spec resolve-req <rN>`。
- **稳定锚点引用**：规格正文、`@nodes` 说明与定位线索优先指向包/目录级粗粒度边界、能力 `@req` 锚点或稳定命令入口，避免硬编码易碎的内部实现叶子文件名，防止代码重构受文档阻力拖累。
- **可执行场景优先判据与就地改绑定**：项目配置了可执行 BDD 时，可自动化判定的行为优先写成嵌套 `场景:`（GWT），抽象边界保留为裸 `规则:`；修改场景标题或步骤时须**就地改绑定**并经 `llman-sdd validate --check` 确认 `check_dangling_bdd_command` 无残留。

## 按需查阅

| 场景 | 子手册 |
| --- | --- |
| `@state` / `@flow` / `@decision_table` / `@nodes` + `引用` 语法细则 | `references/graph-dsl.md` |
| 规格健康体检、未绑定规则或反向 BDD 胶水排查 | `playbooks/doctor.md` |
| 压降裸 `规则:` 与合并冗余条目 | `playbooks/compact.md` |

## 校验

- 结构：`llman-sdd validate --specs --strict`
- 图拓扑：`llman-sdd studio validate --specs`
- 全量验收：`llman-sdd validate --specs --check --strict`
