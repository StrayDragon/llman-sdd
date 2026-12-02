# Design: 专业领域建模技能 `llman-sdd-specs` 与技能族重构

## 1. 核心决策资产：规格建模选型判断标准（直接落入 `llman-sdd-specs`）

撰写或修改任何 `.feature` 规格前，**先判行为形态，再选表达形式**——核心判据不是“画出来好不好看”，而是**节点本质 + 归属主体 + 门禁特性 + 是否对应生产代码契约**：

### 1.1 五类表达形态选型矩阵

| 形态 | 适用场景与核心问题 | 节点/条目本质 | 归属主体 | 门禁特性 | 与生产代码及测试的关系 |
| --- | --- | --- | --- | --- | --- |
| **`@state`（状态机）** | 回答「对象处于什么离散模式、收到什么事件迁到什么模式」 | **稳定模式/状态**（名词或状态词，含明确终态 `[结束:X]`） | **单一实体或单一进程内编排**（如事务引擎、会话生命周期、文件防护态） | 受 **E1–E4 活性门禁**（允许 `[结束:X]` 终态，严禁回不去的死锁环） | **强代码契约**：① 含异步/重试/回滚/硬安全不变量的编排 → 推荐用 **XState** 实现纯拓扑 + 依赖注入 + **Spec↔XState 拓扑对账单测**；② 一次性磁盘快照分类 → 纯分类函数 + 转移表即可，不过度设计 |
| **`@flow`（流程图）** | 回答「跨角色/多步骤任务按什么路径推进、分支去哪」 | **动作/阶段/判断步骤**（动词短语） | **跨多执行方/多系统宏观协作**（人类 + Agent + CLI + CI） | 跳过 E4，支持 `验证` 列索引多条 `@req` | **宏观协作地图**：给人与 Studio 看全局导航，**不得**强行逐行硬写成单进程状态机 |
| **`@decision_table`（决策表）** | 多条件维度组合决定确定性结果（2 列 2 行以上） | 条件列组合 → 动作/结论列 | 纯规则/权限/路由判定 | 受 **D1/D2 门禁**（防过小与同条件冲突结果） | **强代码契约**：直接对应纯判定函数，单测逐行覆盖表中全部组合 |
| **嵌套 GWT `场景:`** | 任何可自动断言的输入→动作→输出行为 | `假如 / 当 / 那么` 可执行步骤 | 任意可测系统边界 | 须可被 `specs.check_command`（BDD runner）执行 | **可执行行为验证**：图大纲与 GWT 场景互补（同规则下可既有 0 步图大纲，又有真实 GWT 场景） |
| **裸 `规则:`（无嵌套）** | 暂无法自动化的抽象原则或治理约束 | 自由文本声明 | 治理/体验约束 | 计入 `unbound` 聚合，交 `specs-compact` 压降 | 仅在确不可自动化时保留，并在 proposal/design 记录理由 |

### 1.2 分层子图与防 Token 浪费最佳实践

1. **以 `.feature` 图大纲替代重复 Mermaid（净省 Token）**：
   - 凡需求属于 `@state` / `@flow` / `@decision_table`，直接在 `.feature` 落 0 步图大纲；`design.md` 只用 `@req:rN` 指针引用并解释工程权衡，**不再重复绘制等价 Mermaid**。
2. **主从分层拆分阈值（降低人类认知与 Studio 拥挤）**：
   - 顶层主图建议控制在 **6–10 个节点**；复杂的状态枚举或故障恢复细节拆成独立 `@req:<id>` 的子 `@state` / 子 `@flow`，在父图 `@nodes` 中用 `引用: @req:<id>` 嵌套挂接；
   - 每个节点在 `@nodes` 中标注 `执行方`（人类/Agent/CLI 等）、白话 `人类说明` 与 `落地锚点`。
3. **一次过 `studio validate --specs` 三条速查（省返工 Token）**：
   - **N6 出口对齐**：子图若声明 `[结束:X]` / `[终止:Y]`，父图引用节点的出边 `分支` 必须覆盖同名 `X` / `Y`；
   - **F3 判断出度**：`@flow` 中被 `@nodes` 标为 `类型=判断` 的节点出度必须 >= 2；
   - **E4 活性与 A1 说明**：`@state` 中每个异常态必须有恢复或终态路径（无死锁环），且不得带 `验证` 列；无 `引用` 的叶子节点至少填 `人类说明` 或 `落地锚点`。

---

## 2. `llman-sdd-specs` 完整 CRUD 操作流（写 / 改 / 删）

### 2.1 写（新增 capability / 规则 / 场景 / 图谱）
1. **分支护栏**：确认处于已绑定的非默认特性分支（`llman-sdd change start <id>`），严禁在默认分支直接改 `llmanspec/specs/**`。
2. **先查后写**：先跑 `llman-sdd list --specs` 与 `llman-sdd spec next-req-id`（严禁手猜 `rN` 编号），直读目标 `.feature`。
3. **结构化工具优先**：优先使用 `spec new`、`spec add-req`、`spec add-scenario`；按第 1 节选型矩阵落 GWT 场景或 0 步图大纲（列名语法随时查 `llman-sdd spec transitions`，skill 不内嵌冗长命令表）。
4. **写后双门禁**：跑 `llman-sdd validate --specs`（含图大纲时加跑 `llman-sdd studio validate --specs` 至 0 error / 0 warning）。

### 2.2 改（演进规则、重构图谱、同步代码与绑定）
1. **锚点稳定**：语义演进尽量保留既有 `@req:rN` 编号，不无故换号破坏历史追溯与跨能力引用。
2. **就地改绑定（铁律）**：修改场景标题或 GWT 步骤时，必须在同一 change 内就地更新 BDD 步骤绑定字面，禁止平行注册副本，严禁为过测试倒改规格。
3. **图谱同步**：修改 `@state` / `@decision_table` 时，同步检查对应的 XState 机器拓扑或纯判定函数及对账单测；修改嵌套子图 `[结束:X]` 出口名时同步更新父图分支（N6）。
4. **改后核验**：跑 `llman-sdd studio validate --specs` +（若配置了 `check_dangling_bdd_command`）`llman-sdd validate --check`。

### 2.3 删（安全下线规则、场景或废弃图谱）
1. **删前引用审计**：删除任何 `@req:rN` 或 capability 前，先跑 `llman-sdd spec resolve-req <rN>` 并在 `llmanspec/specs/` 全局检索 `引用: @req:<rN>`、`验证: @req:<rN>` 与正文 `@req:<rN>` 依赖，防止留下断链（N1–N5 报错）。
2. **清理关联胶水**：同步删除已失效的 BDD 步骤绑定与孤立单测，确保 `validate --check` 无悬空 BDD 绑定。
3. **变更留痕**：删除或破坏性收窄行为合约必须在 `proposal.md` 写明原因与迁移路径（必要时补 `migrations/`），绝不静默删规则过门禁。

---

## 3. 技能生态边界与 Token 瘦身架构

```mermaid
flowchart TB
  subgraph flow_skills["流程编排技能（保持精简路由）"]
    EX["llman-sdd-explore"]
    PR["llman-sdd-propose（瘦身：移除重复 .feature 细则）"]
    AP["llman-sdd-apply（瘦身：只留就地改绑定提醒）"]
  end

  SP["★ llman-sdd-specs（默认技能）<br/>专业领域建模：写 / 改 / 删 + 选型矩阵 + 图谱最佳实践"]

  subgraph specialist["存量治理专项技能"]
    DOC["llman-sdd-specs-doctor（体检与反向胶水诊断）"]
    CMP["llman-sdd-specs-compact（压降裸规则）"]
  end

  EX -->|"建模选型参考"| SP
  PR -->|"编写/变更 specs"| SP
  AP -->|"实施期同步调整 specs"| SP
  DOC -.->|"发现缺口需改写规格"| SP
  CMP -.->|"裸规则转可执行场景/图"| SP
```

### 待排期前拍板的 1 项收敛决策
- **`llman-sdd-specs-structure` 去留**：
  - **选项 A（推荐）**：将其核心内容（图方言选型表、0 步规则、N6/F3/E4/A1 速查）完全融入 `llman-sdd-specs`，下线或折叠 `llman-sdd-specs-structure`（需同步更新 r175 规格与模板清单），消除「该读 `specs` 还是 `specs-structure`」的路由歧义；
  - **选项 B**：保留 `llman-sdd-specs-structure` 专职「将存量长篇规则墙批量转为图谱」的专项重构工作流，由 `llman-sdd-specs` 在遇到大段存量规则墙时引流过去。

## 4. 验收与 Token 效率预期

- 上游 `llman-sdd-propose` 预期缩减 ~30–40 行静态规格细则，日常不需要改 specs 的会话零额外负载；
- 涉及规格建模的会话一次加载 `llman-sdd-specs` 即可覆盖「选型 → 写/改/删 → Studio 门禁 → 代码/XState 对账」全链路；
- 最终落地须通过 `bun run check:stc`、`bun run check:skills-template-render`、`tests/unit/templates.test.ts` 与 `bun run qa`。
