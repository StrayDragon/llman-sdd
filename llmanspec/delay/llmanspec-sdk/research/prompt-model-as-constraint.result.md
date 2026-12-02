## 1. 问题重述与前置定义

核心矛盾在于**静态自洽**与**行为约束**的断层：文本里的表通过了图论/格式门禁，不代表生产代码遵守这张表。当表涵盖四种异构形态（状态机边表、流程图边表、节点目录表、决策表）时，不存在单一的「逐行断言」能同时校验行为转移与结构引用。Gherkin 宿主进一步放大了断层：其官方文法（`gherkin.berp`）允许 `Scenario Outline` 下出现 0 个步骤（`Step*`），但 `PickleCompiler` 将 `Examples` 严格定义为步骤占位符的替换表——0 步即无有效可执行测试，迫使宿主工具与叠加方言争夺解释权 [1][2]。

### 核心术语的可操作定义

| 术语 | 可操作定义 | 能触发红灯/暴露失真的反例 |
| --- | --- | --- |
| **文档** | 仅给人读的意图说明；改表或改实现，自动化检查全绿。 | 将状态机表中 `Pending → Paid` 改为 `Pending → Cancelled`，CI 全绿。 |
| **可追溯** | 表中某行通过 ID/tag 链到测试或代码，但断言与该行语义解耦 [31][32]。 | `@edge-01` 链到 `test_checkout()`，但该测试只断言 HTTP 200，未校验终态。 |
| **约束** | 存在自动检查：表与实现的可观察行为或结构不一致时**必红**（需指明红在编译/单测/属性测/运行时/模型检测）。 | 改实现中 `match` 分支返回值，单测 oracle 或运行时守卫直接 panic/失败。 |
| **解释 DSL** | 合法宿主语法（Gherkin/MD/YAML）上叠加的 tag、列名、嵌套约定；语义归属权决定是否漂移。 | 宿主 parser 把 0 步 `Examples` 当描述吞掉，方言工具当边表解析，两套语义分叉。 |
| **降级** | 工程可继续推进，但人类必须核对第二份真源（测试代码、手抄 fixture、手写 parser）才能确认真实行为。 | 前端测试手抄一份 JSON 状态图跑单测，`.feature` 改了但测试 JSON 未改且绿灯。 |

### 四种形态 × 被校验对象

| 形态 | 表达结构 | 生产侧常见落点 | 真正被校验的对象 | 扁平 FSM 校验为何失效 |
| --- | --- | --- | --- | --- |
| **状态机边表** | `(from, event[, guard]) → to` | `enum` + `match`、FSM 库、DB 状态列 + 服务函数、协议机 | 单步转移确定性、守卫条件、非法事件拒绝 | 基准形态（成立）。 |
| **流程图边表** | `step + branch → next_step` | 管道、UI wizard、批处理、跨服务编排 | 阶段执行顺序、分支路由、终态到达（常含异步副作用） | 多数流程无纯函数 `apply(s, e)`，强行 mock 会造第二真源。 |
| **节点/目录表** | `node_id + 属性 / ref(子图)` | 模块目录、路由表、嵌套子机入口 | **结构与引用完整性**（节点存在、子图出口契约匹配） | 无运行时转移语义，迭代边 API 无对象可调。 |
| **决策表** | `条件组合 → 动作/结果` | 规则函数、策略对象、嵌套 `if/else` | 输入空间完备性、命中策略（Unique/First）与纯函数输出 [13] | 无状态概念，不需要 `from → to` 状态迁移。 |

---

## 2. 机制谱系表（按约束落点划分）

| 机制族 | 约束方向 | 四种形态覆盖（状态/流程/节点/决策） | 多语言路径 | 红灯条件（何处红） | 典型工具与一手出处 | 典型失败与降级判定 |
| --- | --- | --- | --- | --- | --- | --- |
| **1. 对话式 BDD** | 表 → 码（经步骤胶水） | 弱 / 中 / 无 / 弱 | 各语言独立 runner + 共享 Gherkin 解析器 | 单测/集成测：step 内断言失败 | Cucumber [1][2] | 0 步大纲无合法地位；硬塞状态机导致写同文假步骤，**属降级**（BDD 退化为测试脚本 [3]）。 |
| **2. 可执行说明书 / 拟合测试** | 表 → 码（列绑定夹具） | 中 / 弱 / 无 / 强 | 跨语言协议（SliM RPC / Gauge gRPC） | 验收测：夹具返回值与表列不符 | FitNesse SliM [5]、Concordion [7]、Gauge [8]、Robot DataDriver [9] | 嵌套引用与图自洽门禁难共存；夹具层膨胀后表格变脆 [6]。 |
| **3. 表驱动 Oracle** | 表 → 码（单 driver 迭代行） | 强 / 弱 / 结构仅反射 / 强 | 共享 IR 编译器 + 各语言轻量 loader | 单测：参数化用例断言 `f(in) == out` 失败 | `rstest`、`pytest.mark.parametrize` + 统一解析物 | 若各仓手写 parser 或 `jq` 裸 JSON，列漂移即**降级**；缺少「码 → 表」覆盖。 |
| **4. 规格生成测试** | 表 → 测试代码/路径 → 码 | 强 / 中 / 弱 / 强 | 单生成器产出多语言测试或经 HTTP/WS 驱动 | 单测/端到端：生成路径上的断言失败 | GraphWalker [22]、`@xstate/test` [10]、Schemathesis [27] | 生成物进 git 易被手改造成双真源；CI 现造可避免，但需编写动作适配器。 |
| **5. 规格生成或直接执行实现** | **同一人工物**（表 ≡ 码） | 强 / 强 / 强 / 强 | 编译器生成目标语言代码，或嵌入式引擎解释执行 | 编译期（类型/穷尽检查）或引擎加载期报错 | DMN/Drools [13]、BPMN/Camunda [14][15]、SCXML [11][12]、StateSmith [16]、Ragel [17]、P [18] | **无双真源**；但已有手写 `match` 存量仓改造成本极高。 |
| **6. 代码抽取模型对拍** | 码 → 模型 ↔ 表 | 中（仅声明式）/ 弱 / 中 / 弱 | 强绑定语言 AST / 字节码分析器或运行时 trace | 架构测/CI 对拍：抽取图与表 diff 不一致 | ArchUnit [23]、TLA+ Trace Validation [24] | 任意手写 `match`/`if` 静态抽取不可判定；退化为仅对声明式库或运行时 trace 有效。 |
| **7. 模型检测 / 性质测试** | 模型 ↔ 码（抽样序列） | 强 / 中 / 无 / 弱 | 独立建模语言 + 目标语言 PBT harness | 模型检测器反例，或 PBT 收缩出失败序列 | TLA+ [24]、Alloy [25]、PropEr/QuickCheck [20]、`proptest-state-machine` [21] | Gherkin 表表达力不足以刻画并发/时序不变量；另写 TLA+ 产生**模型-代码鸿沟** [24]。 |
| **8. 运行时合约 / 守卫** | 码 → 表（反向拦阻） | 强 / 中 / 无 / 弱 | 各语言中间件/库加载同一边表白名单 | 集成测/预发/生产：非法转移抛异常 | Eiffel DbC [28]、`transitions` [29]、`aasm` [30] | 只防「码走出表」，**不防「表里某条边从未实现」**；需与前向覆盖配对。 |
| **9. 纯追溯** | 指针链（无行为断言） | 均可（仅作导航） | 文本/ID 扫描器，语言无关 | CI 门禁：链接断裂或指纹变更告警 | Doorstop [31]、StrictDoc [32] | 表改错但测试未改仍可标绿；对业务规则是**诚实的文档降级**。 |
| **10. 可视化真源导出文本** | 图 → 文本/码 | 强 / 强 / 强 / 中 | 画布工具导出标准 IR/代码 | 导出/编译期结构校验 | Stately Studio [10]、Draw.io+StateSmith [16] | 与「人类直接维护仓库文本」冲突；diff 审查退化为审查导出物。 |

---

## 3. 用户项目矩阵（真实生态切片）

| 切片维度 | 真实生态实例（含出处） | 约束落点 | 规格改动时谁红？ | 是否存在第二份真源？ |
| --- | --- | --- | --- | --- |
| **机器住在哪：显式 FSM 库 + UI** | **XState + `@xstate/test**` [10]（JS/TS 前端路由与组件状态） | **同一人工物**（族 5 + 族 4）：状态机定义直接驱动生产 UI，同时遍历图生成测试路径。 | 改状态机定义后，若 UI 渲染未适配，生成的路径测试红。 | **否**（状态图即代码）；但规格是 TS 对象而非独立自然语言文本。 |
| **机器住在哪：协议/分布式状态机** | **AWS S3/DynamoDB 使用 TLA+** [24] | **分离模型检测**（族 7）：TLC 检查设计不变量，但生产为 C++/Java。 | 改 TLA+ 模型只红 TLC，**不红生产代码单测**（除非额外接入 trace 对拍）。 | **是**（AWS 论文明确指出 TLA+ 与生产代码双写存在漂移风险 [24]）。 |
| **机器住在哪：业务规则/工作流引擎** | **DMN 决策表（OMG）+ BPMN（Camunda）** [13][14][15] | **引擎直接执行**（族 5）：XML/表格在生产路径被规则/流程引擎解释。 | 改决策表后，回归单测或引擎编译校验红。 | **否**（表即执行体），但业务必须接入对应引擎，无法用于手写 `if/else`。 |
| **测试族：跨服务契约与模糊测** | **OpenAPI + Schemathesis** [27] / **Pact** [26] | **规格生成测试 / 契约重放**（族 4）：平台方写 OpenAPI/契约，消费者/提供者 CI 重放。 | 规格新增字段或状态码，提供者 CI 自动红。 | **部分存在**（接口契约单真源，但内部状态转移逻辑仍散落在服务代码）。 |
| **语言与 CI：离线 Rust / Erlang 状态机** | **Rust `proptest-state-machine**` [21] / **Erlang `gen_statem` + PropEr** [19][20] | **性质测试模型**（族 7）：用宿主语言写参考状态机，随机发事件比对 SUT。 | 改参考模型断言，离线 `cargo test` / `rebar3 proper` 红。 | **是**（参考模型写在测试代码里，非业务可读的独立文本规格）。 |
| **测试族：Markdown 表与对话混排** | **Gauge（ThoughtWorks）** [8] / **Concordion** [7] | **拟合测试**（族 2）：同一 `.md` 文件混排自然语言说明与表格，列参数经 gRPC/反射绑定步骤。 | 改表单元格期望值，对应语言 runner 单测红。 | **低风险**（无手抄 fixture），但步骤胶水若写错断言仍会假绿。 |
| **规格所有权：跨团队/合规追溯** | **Doorstop / StrictDoc** [31][32]（嵌入式/安全关键仓） | **纯追溯**（族 9）：YAML/SDoc 规格存库，指纹哈希链到代码/测试文件。 | 改规格文本导致指纹失效，CI 报「需人工复审」。 | **是**（验证逻辑在独立测试文件，门禁只校验哈希同步，不校验语义）。 |

---

## 4. 最小约束接口与设计核心追问

### 4.1 Gherkin 该不该当模型宿主？

**不适合作为图与表的唯一可执行宿主。** Gherkin 官方定位是协作示例语言，不是状态机建模语言 [1][3]。在 0 步 `Scenario Outline` 上叠加图方言，属于利用文法空隙（`Step*` 允许 0 步）对抗运行器语义，必然导致与标准 BDD 工具链冲突。若团队同时需要对话场景与形式化表，成熟先例采用**宿主分离或 Markdown 统一宿主**（如 Gauge/Concordion 在 Markdown 中并置说明与数据表 [7][8]，或将表存为独立 CSV/YAML/CUE [33] 并在 `.feature` 中引用），避免让 Gherkin parser 兼任图编译器。

### 4.2 存在统一的「最小约束接口」吗？

**不存在跨四种形态的单一通用接口，但存在按形态分治的最小接口集。**

| 形态 | 最小约束接口（用户侧需提供） | 适用比例与边界 |
| --- | --- | --- |
| **状态机边表** | `apply(state, event, ctx?) → Result<next_state, Err>`（纯函数或可注入状态存储） | 覆盖可隔离转移逻辑的仓库；对强耦合 DB 事务、分布式锁或 UI 路由的仓，强行适配会制造 mock 第二真源，须改走**运行时 trace 对拍（族 6/8）**。 |
| **决策表** | `decide(inputs_map) → action/outcome` | 覆盖绝大多数纯规则函数；不适用带隐式全局状态修改的规则。 |
| **流程图边表** | **无通用纯函数接口**；需提供执行轨迹发射器 `emit_trace(step_id, branch)` 与图做子集/路径对拍 | 流程常跨异步边界与外部 I/O，强行套 `apply(s, e)` 会失真。 |
| **节点/目录表** | **无运行时行为接口**；需提供符号清单或路由表导出供**结构存在性校验** | 校验对象是引用与拓扑，不是执行结果。 |

### 4.3 唯一解释权与多语言约束落点

* **为何必须单一解释器**：叠加 DSL 的语义（哪张表是边、列映射、嵌套子图展开）若交由 N 个语言仓各自 parse，语义漂移是必然结果——Cucumber 生态本身正是因各语言自写 Gherkin parser 漂移，才收拢为单一文法与标准化 IR（`cucumber/gherkin` + Messages）[2]。单一解释器可形态为 CLI 产出带版本号的强类型 IR、LSP 或共享库，**但不预设具体封装技术**。
* **多语言不是绑定问题，是约束落点问题**：即使解析只做一次，行为约束仍**必须**进入各语言的本地测试运行器（`cargo test`、`pytest`、浏览器测试）或生产运行时，因为只有宿主环境能调用被测函数。统一解析层只解决「不漂移地读出表」，解决不了「谁来调用被测代码」。

---

## 5. 覆盖方向、静态门禁与历史失败

### 5.1 覆盖方向与默认策略

| 覆盖方向 | 校验命题 | 机制 | 漏报盲区 | 对流程图 / 决策表的翻译 |
| --- | --- | --- | --- | --- |
| **表 → 码（前向 Oracle）** | 表中每一行都被实现遵守 | 表驱动单测 / 生成测试（族 3/4） | 漏报代码中的**未登记后门分支**（实现走出了表） | 流程图：每条分支至少被一条用例走通；决策表：每行条件组合均被断言。 |
| **码 → 表（反向守卫/对拍）** | 实现的每次行为都落在表内 | 运行时白名单断言 / Trace 对拍（族 6/8） | 漏报表中**死边/未实现行** | 流程图：实际执行轨迹必须是图的合法路径；决策表：运行时命中规则必须在表内。 |
| **双向（完备约束）** | 表 ≡ 实现可观察行为 | **前向 Oracle + 反向守卫**，或**单人工物代码生成/引擎执行（族 5）** | 仅剩适配器/输入空间采样盲区 | 存量仓默认用「前向 Oracle + 反向守卫」；绿地规则/状态机优先「单人工物」。 |

### 5.2 静态门禁位置与产品语义分流

静态门禁（确定性、可达性、终态活性）与行为约束（表 ↔ 码）是**严格分离的两层**。仅做第一层时，工具只能宣称「可校验的规格模型」，**不可宣称「可执行规格」**。产品层必须显式拆分两套语义：

* **业务即图（Executable Spec）**：用于状态机边表、决策表。强制要求绑定前向 Oracle 或代码生成，无绑定则 CI 报未覆盖（而非绿灯）。
* **导航图（Structural / Traceable Doc）**：用于高层流程图、节点目录表。显式声明为**结构门禁 + 追溯降级**（族 9），允许无行为 oracle，但禁止向用户暗示「门禁绿 = 代码一致」。

### 5.3 与本标本同构的历史失败案例

1. **FIT / FitNesse 衰弱（夹具膨胀与双真源）**：Jim Shore 在 2005 年复盘指出，FIT 表格在早期看似业务可读，但一旦需要适配复杂系统状态，团队被迫编写庞大脆弱的夹具代码；最终表格不再反映业务，反而成了维护成本高于单元测试的脆皮脚本 [6]。
2. **BDD 沦为测试脚本（宿主误用）**：Cucumber 作者 Aslak Hellesøy 明确指出，把 Gherkin 当作通用测试自动化框架、强行塞入非对话式技术细节，会导致满屏机械化步骤，业务方彻底停止阅读 `.feature` [3]。
3. **形式化模型与生产代码漂移（单向门禁假象）**：AWS 在 CACM 论文中坦承，TLA+ 模型检测能彻底消灭设计缺陷，但因模型与 C++/Java 实现分离，后续维护仍可能产生实现漂移 [24]——这与「静态门禁全绿、实现已分叉」在机制上完全同构。

---

## 6. 与标本事故的映射

针对标本中的两类事故——**A. Rust 项目 11 行状态机表出现错边（0 步大纲被底层 parser 吞掉、用户被迫自写 parser）** 与 **B. 前端状态图测试读手抄平行 JSON**——各机制族的表现如下：

| 机制族 | 事故 A（11 行错边） | 事故 B（前端手抄 JSON） | 对写作风格的改动要求 |
| --- | --- | --- | --- |
| **仅静态门禁（现状）** | **仍绿**（图自洽，不查实现） | **仍绿**（测试读手抄副本） | 无 |
| **族 1（对话式 BDD + 假步骤）** | **红**（前提是补全假 GWT 步骤） | 仍需前端跑 BDD runner，易退化 | **强迫改写**：破坏 0 步规则，引入噪音步骤（显式降级）。 |
| **族 3（单解释器 IR + 表驱动 Oracle）** | **必红**（Rust 单测读统一 IR 迭代 11 行，错边即断言失败） | **必红**（前端单测直接消费同一 IR，消除手抄 JSON） | **无须改写作风格**；需提供统一解释器产出的稳定边列表 IR。 |
| **族 5（表生成代码 / 引擎执行）** | **必红/不发生**（转移表直接生成 `match` 或由引擎执行） | **必红/不发生**（前端直接运行该状态机，如 XState/SCXML） | **无须改表**，但要求 Rust/前端放弃手写转移函数。 |
| **族 8（运行时合约）** | **部分红**（仅当集成测触发该错边时红；若表多写一条死边则仍绿） | **部分红**（前端触发非法转移时抛错） | 无须改表；需在测试中覆盖所有状态转移路径。 |
| **族 9（纯追溯）** | **仍绿**（除非人工复审指纹告警） | **仍绿** | 无；但必须诚实降级为「文档」，不可称为约束。 |

**结论分流**：不存在一套零改造成本的统一解。对于**状态机与决策表**，唯一不迫使人类改写业务表、又能同时封杀事故 A 与 B 的路径是**单一解释器产出按形态区分的强类型 IR + 宿主语言单测的前向 Oracle（族 3）**，辅以可选的**反向运行时守卫（族 8）**或绿地**代码生成（族 5）**；对于**高层流程图与节点目录**，应显式接受结构门禁 + 追溯（族 9）的产品语义边界，而非用假通用的边迭代 API 掩盖降级。

---

## 7. 引用列表

1. Cucumber, *Gherkin Reference* (Scenario Outline & Examples semantics): [https://cucumber.io/docs/gherkin/reference/](https://cucumber.io/docs/gherkin/reference/)
2. Cucumber, *gherkin* repository (`gherkin.berp` grammar & `PickleCompiler`): [https://github.com/cucumber/gherkin](https://github.com/cucumber/gherkin)
3. Aslak Hellesøy, *The World's Most Misunderstood Collaboration Tool*, Cucumber Blog: [https://cucumber.io/blog/collaboration/the-worlds-most-misunderstood-collaboration-tool/](https://cucumber.io/blog/collaboration/the-worlds-most-misunderstood-collaboration-tool/)
4. Ward Cunningham, *FIT: Framework for Integrated Test*: [https://fit.c2.com/](https://www.google.com/search?q=https://fit.c2.com/)
5. FitNesse, *SliM Decision Table User Guide*: [https://fitnesse.org/FitNesse.UserGuide.WritingAcceptanceTests.SliM.DecisionTable](https://www.google.com/search?q=https://fitnesse.org/FitNesse.UserGuide.WritingAcceptanceTests.SliM.DecisionTable)
6. James Shore, *The Problems With Acceptance Testing* (2005): [https://www.jamesshore.com/v2/blog/2005/the-problems-with-acceptance-testing](https://www.google.com/search?q=https://www.jamesshore.com/v2/blog/2005/the-problems-with-acceptance-testing)
7. Concordion, *Instrumenting Markdown Specifications*: [https://concordion.org/instrumenting/java/markdown/](https://concordion.org/instrumenting/java/markdown/)
8. ThoughtWorks Gauge, *Writing Specifications & Table-Driven Execution*: [https://docs.gauge.org/writing-specifications.html](https://docs.gauge.org/writing-specifications.html)
9. Robot Framework, *DataDriver Library*: [https://github.com/Snooz82/robotframework-datadriver](https://github.com/Snooz82/robotframework-datadriver)
10. Stately / XState, *Model-Based Testing (`@xstate/test`)*: [https://stately.ai/docs/model-based-testing](https://stately.ai/docs/model-based-testing)
11. W3C, *State Chart XML (SCXML): State Machine Notation for Control Abstraction*: [https://www.w3.org/TR/scxml/](https://www.w3.org/TR/scxml/)
12. Qt Project, *Qt SCXML Documentation*: [https://doc.qt.io/qt-6/qtscxml-index.html](https://doc.qt.io/qt-6/qtscxml-index.html)
13. Object Management Group (OMG), *Decision Model and Notation (DMN)*: [https://www.omg.org/dmn/](https://www.omg.org/dmn/)
14. Object Management Group (OMG), *Business Process Model and Notation (BPMN) 2.0*: [https://www.omg.org/spec/BPMN/2.0/](https://www.omg.org/spec/BPMN/2.0/)
15. Camunda, *Camunda 8 / Zeebe Documentation*: [https://docs.camunda.io/](https://docs.camunda.io/)
16. StateSmith, *State Machine Code Generation Tool*: [https://github.com/StateSmith/StateSmith](https://github.com/StateSmith/StateSmith)
17. Adrian Thurston, *Ragel State Machine Compiler*: [https://www.colm.net/open-source/ragel/](https://www.colm.net/open-source/ragel/)
18. Microsoft Research (Desai et al., PLDI 2013), *P: Safe Asynchronous Event-Driven Programming*: [https://p-org.github.io/P/](https://p-org.github.io/P/)
19. Erlang/OTP, *`gen_statem` Behavior Reference*: [https://www.erlang.org/doc/apps/stdlib/gen_statem.html](https://www.erlang.org/doc/apps/stdlib/gen_statem.html)
20. Fred Hebert, *Property-Based Testing with PropEr, Erlang, and Elixir*: [https://propertesting.com/](https://propertesting.com/)
21. Rust `proptest-state-machine` Crate Documentation: [https://docs.rs/proptest-state-machine/latest/proptest_state_machine/](https://docs.rs/proptest-state-machine/latest/proptest_state_machine/)
22. GraphWalker, *Model-Based Testing Tool*: [https://graphwalker.github.io/](https://graphwalker.github.io/)
23. ArchUnit, *User Guide*: [https://www.archunit.org/userguide/html/000_Index.html](https://www.archunit.org/userguide/html/000_Index.html)
24. Chris Newcombe et al., *How Amazon Web Services Uses Formal Methods*, Communications of the ACM, 58(4), 2015: [https://cacm.acm.org/research/how-amazon-web-services-uses-formal-methods/](https://cacm.acm.org/research/how-amazon-web-services-uses-formal-methods/)
25. Daniel Jackson / MIT, *Alloy Analyzer*: [https://alloytools.org/](https://alloytools.org/)
26. Pact Foundation, *Pact Contract Testing Documentation*: [https://docs.pact.io/](https://docs.pact.io/)
27. Schemathesis, *Property-Based Testing for OpenAPI/GraphQL*: [https://schemathesis.readthedocs.io/](https://schemathesis.readthedocs.io/)
28. Bertrand Meyer, *Applying "Design by Contract"*, IEEE Computer, 25(10), 1992 (pp. 40–51).
29. Python `transitions` State Machine Library: [https://github.com/pytransitions/transitions](https://github.com/pytransitions/transitions)
30. Ruby `aasm` (Acts As State Machine): [https://github.com/aasm/aasm](https://github.com/aasm/aasm)
31. Doorstop, *Requirements Management Using Version Control*: [https://github.com/doorstop-dev/doorstop](https://github.com/doorstop-dev/doorstop)
32. StrictDoc, *Software for Technical Requirements Specification*: [https://strictdoc.readthedocs.io/](https://strictdoc.readthedocs.io/)
33. CUE Language Documentation: [https://cuelang.org/docs/](https://cuelang.org/docs/)
