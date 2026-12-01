# Design: 技能路由与 Studio 图方言最佳实践优化

## 1. 根因复盘：为何 Agent 在提案期忽略 Studio 图方言？

| 阻断环节 | 现状机制 | 实际后果 |
| --- | --- | --- |
| **描述负触发** | `llman-sdd-specs-structure` 的 `description` 明确写「不用于日常提案立项」 | 模型在执行 `propose` 时按描述规则主动回避加载该 skill |
| **主路径断链** | `llman-sdd-propose` 只给二元选择：GWT `场景:` vs 裸 `规则:` | 有状态机/复杂分支的提案被写成规则墙 + `design.md` Mermaid，Studio 看不到图 |
| **Token 经济反向激励** | Agent 担心猜错 DSL 列名/门禁导致多轮报错，倾向只写纯文本 | 实际上跑一次 `spec transitions` + 遵守 3 条门禁速查即可一次 0 error/0 warning，且省掉 `design.md` 重复 Mermaid 的输出 token |

## 2. 目标触发路由（低 Token 原则）

核心原则：**不把语法手册抄进 `propose`，只在 `propose` 放极短的「何时触发 + 省 token 原则」，把语法与分层最佳实践收敛在 `specs-structure` + `spec transitions`**。

```mermaid
flowchart LR
  P["propose / explore 识别行为结构"] --> Q{"含状态机 / 多分支流程 / 决策矩阵？"}
  Q -->|"否"| GWT["常规 规则 + GWT 场景"]
  Q -->|"是"| S["按需读 specs-structure / spec transitions"]
  S --> G["在 .feature 落 0 步 @state/@flow/@nodes/@decision_table"]
  G --> D["design.md 用 @req:rN 引用，不重画等价 Mermaid"]
  D --> V["studio validate --specs（0 error/0 warning）"]
```

## 3. 拟调整的模板内容草案

### 3.1 `llman-sdd-specs-structure.md` frontmatter `description`
- **旧**：`规格大段规则文字需要在 Studio 看见行为逻辑时使用。把规则墙转成状态机、流程图、决策表或嵌套子机。不用于日常提案立项。`
- **新（草案）**：`提案或既有规格涉及状态流转、多分支/故障恢复流程、多条件决策矩阵，或规则墙需在 Studio 可视化时使用。产出 0 步图大纲与嵌套子图。`

### 3.2 `llman-sdd-propose.md` 增补条款（控制在 <= 5 行，零语法复读）
在「步骤 4 绑定分支并提交 specs」下增加与「可执行场景优先判据」并列的条目：
- **Studio 图谱优先判据**：提案含明确生命周期状态机、>=3 步含条件分支/回滚的流程或多条件组合判定时，直接在 `.feature` 落 0 步 `@state` / `@flow` / `@decision_table` + `@nodes` 图大纲（语法查 `llman-sdd-specs-structure` 或 `llman-sdd spec transitions`），提交前跑 `llman-sdd studio validate --specs`；`design.md` 以 `@req:rN` 引用该图，不再重复绘制等价 Mermaid。

### 3.3 `llman-sdd-specs-structure.md` 最佳实践精炼增补
1. **分层降认知阈值**：
   - 主流程节点建议控制在 6–10 个以内；复杂状态枚举或异常恢复细节拆成独立 `@req:<id>` 的子 `@state` / 子 `@flow`，在父图 `@nodes` 用 `引用: @req:<id>` 嵌套挂接。
   - 每个叶子节点填写白话 `人类说明`、`执行方`（人类/Agent/CLI 等）与 `落地锚点`，让审阅者在 Studio 一眼看懂职责边界。
2. **一次过门禁 3 条速查（省返工 token）**：
   - **N6 出口对齐**：子图含 `[结束:X]` / `[终止:Y]` 时，父图引用节点的出边 `分支` 必须覆盖同名 `X` / `Y`；
   - **F3 判断出度**：`@flow` 中被 `@nodes` 标为 `类型=判断` 的节点出度必须 >= 2；
   - **E4 活性与 A1 说明**：`@state` 必须保证每个异常态都有恢复路径（无死锁陷阱）；无 `引用` 的叶子节点至少填 `人类说明` 或 `落地锚点`。
3. **图大纲与 BDD 场景互补**：图大纲负责给人与 Studio 看结构与流转，关键可自动化行为仍在同规则下配真实 `场景:`（假如/当/那么）供 BDD 执行，二者各司其职、绝不混写。

## 4. Token 效益与验收预判

- 模板静态增量：`propose` <= 5 行，`specs-structure` <= 12 行，其余 19 份技能零增重。
- 会话动态收益：免去 `design.md` 中重复维护的 Mermaid 状态/流程图（通常每次提案节省 300–800 output tokens），且消除事后二次补图沟通轮次。
- 后续进入 `planned` / `apply` 时需核对：`bun run check:stc`、`bun run check:skills-template-render` 与 `llman-sdd validate --specs --strict`。
