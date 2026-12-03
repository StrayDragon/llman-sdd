# language: zh-CN
# purpose: 定义 Studio 纯域状态机与流程图 IR、可扩展 Linter、语义 Diff、无损 .feature 渲染、宏观业务森林投影与工作区 BM25 检索引擎契约。

功能: studio-ir

  @req:r128
  规则: 状态机图 IR 与双来源提取
    Studio 纯域 MUST 复用 spec-graph-validation 的状态流转发现与列映射逻辑，从 `SpecEntry[]` 提取纳管状态机为带稳定 `uid` 的纯 JSON `StudioMachineIR`，同时支持 `mode: 'modify'`、`mode: 'create'` 与 `mode: 'remove'`；布局坐标 `(x, y)` MUST 独立存于 `layouts` 中，不得混入领域图模型。
    `machineKey` MUST 由唯一 `makeMachineKey` 生成：已分配 `reqId` 时为 `rN#<场景名>`，无 `reqId` 的新建草稿为 `draft:<capability>#<场景名>`；`capability` MUST 是独立结构化字段，消费方 MUST NOT 从 `machineKey` 反拆 `capability`（目录式 capability 含 `/` 时反拆必然错位）。

    场景: 从 specs 提取纳管状态机并支持从零新建草稿
      假如 一个含 zh-Hans 列族状态流转表的 spec 条目集合
      当 调用 Studio 纯域提取状态机并创建从零新建草稿
      那么 提取结果保留原列族与稳定 uid 且新建草稿基线为空
      而且 machineKey 为 rN#场景名且含斜杠的 capability 仍取结构化字段

  @req:r129
  规则: 可扩展 Linter 全量图校验
    `validateMachineGraph(machine)` MUST 一次收集全部诊断项而非首错短路，每条诊断携带 `code`、`severity`（`error` 或 `warning`）、精确图元定位及可选 `fixable` 标记；阻断错层严格覆盖 E1 结构完整性、E2 确定性冲突、E3 孤岛不可达与 E4 死锁陷阱，并支持非阻断警告规则（如 W1 条件缺兜底、W2 草稿占位名）。

    场景: 全量诊断同时报告冲突孤岛死锁与警告
      假如 一张同时包含重复冲突边、孤岛状态与占位命名的状态机图
      当 运行 validateMachineGraph 全量校验
      那么 同时返回 E2 冲突、E3 孤岛与 W2 警告且各自附带精确图元 uid

  @req:r130
  规则: 忽略坐标并识别状态改名的语义 Diff
    `computeMachineDiff(draft)` MUST 仅对比 `baseline` 与 `current` 而忽略布局坐标，按 `uid` 精准区分状态新增、删除与重命名（状态改名不得引爆相连边的假删增），并细粒度标注转移变化的字段；`formatSemanticDiff` MUST 产出简洁的 `+ / - / ~` 人读摘要。

    场景: 重命名状态与调整坐标不产生假边删除
      假如 一份基于基线重命名状态并修改条件的草稿
      当 计算语义 Diff 与格式化摘要
      那么 仅报告状态改名与条件修改且无多余边删增

  @req:r133
  规则: 无损更新 .feature 表格、提案草案与内存 Unified Diff 预览
    `renderUpdatedFeatureSource` MUST 按规则与场景语义定位并无损更新目标 `例子:` 表格（在行号偏移后依然精准替换，保留无关注释与缩进，并支持 `create` 新建或追加及 `remove` 下线移除）；`buildProposalDraft` MUST 生成合法 frontmatter 的 `proposal.md`；`previewFeatureUnifiedDiff` MUST 基于 `diff` 库产出内存行级 Unified Diff 预览且不落盘游离 patch 文件。
    `mode: 'create'` 且无合法 `reqId` 的草稿写盘 MUST 经 `allocateNextReqId` 从全仓已占用 id 集合分配 `r<max+1>`，并把草稿 `reqId` 与 `machineKey` 同步升级为 `rN#<场景名>`；MUST NOT 写出 `rTODO` 等非 `rN` 占位。同批多个新建草稿 MUST 在渲染 `.feature` 之前一次性预分配互不冲突的 id，占用集合 MUST 同时纳入磁盘已有 id 与同批显式 `reqId`；分配后 MUST 全量重映射所有机器的 `states[*].nestKey` 与各 `TimelineEntry.snapshot` 的 `machineKey`/`reqId`/`states[*].nestKey`，使同批父子草稿的嵌套引用可直接渲染、世界线回放不写回 `draft:` 键。

    场景: 行号偏移后无损写回 .feature 并通过规范校验
      假如 一份在状态机场景上方插入额外规则的 .feature 源码与修改草稿
      当 渲染更新源码、生成 Unified Diff 预览并组装提案草案
      那么 目标例子表精准替换且注释完好、写回源码通过 parseCapability 与 validateCapability

    场景: 新建无 reqId 草稿写盘自动分配全仓下一个 reqId
      假如 一份全仓已占用 r1 与 r5 的 specs 目录与一个无 reqId 的新建草稿
      当 渲染写回源码并同步状态文档键
      那么 写回源码带 @req:r6 且状态文档 machineKey 升级为 r6#场景名

  @req:r153
  规则: 宏观业务森林纯域投影、交叉桥识别、W3 孤立诊断与 views.json 原子存储
    Studio 纯域 MUST 提供 `buildForestGraph(entries)`（0 Token、零 I/O），将真实 `llmanspec/specs/` 归类为 `machine`/`flow`/`decision`/`doc` 4 类节点并计算权重 `ruleCount + scenarioCount * 0.5 + machineCount * 3`、提取 `tags[]` 与跨能力 `@req:<id>` 自动实线及其 `evidence[]`。
    纯域 MUST 提供 `computeCrossForestBridges(graph, groups)` 识别横跨不同领域分组的自动实线与边界节点，提供 `validateForestIsolation(graph)` 报告 `W3` 孤立规格警告，并提供 `.llman-sdd/studio/views.json` 的 `zod` 契约与原子临时文件读写函数（仅存双向语义视图映射，绝不导出外部双向格式且绝不污染 `llmanspec/specs/`）。

    场景: 纯域森林投影识别四类节点、跨能力证据边、交叉桥与 W3 孤立警告并原子读写 views.json
      假如 包含状态机、决策表、规则文档与孤立规格的 spec 集合及内存态 StudioViewsIo 夹具
      当 运行 buildForestGraph、computeCrossForestBridges、validateForestIsolation 与原子写入 views.json
      那么 节点分类权重与自动实线 evidence 准确提取且交叉桥仅命中跨组契约边
      而且 孤立规格产出 W3 警告且 views.json 经临时文件原子替换校验通过

  @req:r158
  规则: Studio 纯域中英双字分词与 BM25 工作区深度全文检索引擎
    Studio 纯域 MUST 提供 `tokenizeSearchText`、`buildWorkspaceSearchDocuments`、`searchWorkspaceBm25` 与 `extractHighlightSnippet`（零 I/O、0 Token、100% 离线确定性）。
    分词器 MUST 保留 ASCII 标识符与 `@req:rN` 词元，并对中文连续片段产出 unigram 与 bigram 词元；索引构建 MUST 覆盖当前工作区规则正文、Scenario 步骤、转移事件与条件、决策表单元格、评论内容及世界线提交摘要，按 BM25 相关性降序返回带命中片段与精确锚点的检索结果。

    场景: 纯域中英双字 BM25 准确召回规则正文、条件与评论并生成命中摘要
      假如 包含中文规则正文、转移条件与业务评论的 Studio 工作区文档集
      当 分别以中文短语与英文标识符执行 searchWorkspaceBm25
      那么 命中条目按相关性降序返回且携带对应目标锚点与非空命中片段摘要

  @req:r168
  规则: 流程图方言与引用嵌套的抽取、写回、diff 与同步
    Studio 纯域 MUST 从挂 `@flow` 的边表抽出 `graphKind:'flow'`，从挂 `@state` 的边表抽出 `graphKind:'machine'`，从同规则 `@nodes` 大纲把 `引用`/`类型` 列解析为 `nestKey`/`nodeKind`（`@req:<id>` 或 `@req:<id>#<场景名>`，场景名含空白 MUST 以双引号包裹为 `@req:<id>#"带空格 场景"`；经全局 req 注册表，允许跨能力与多宿主共享，禁止环）。
    边可选列 条件/动作/执行方/边类型/元信息 与 `@flow` 的 验证，以及节点可选列 执行方/人类说明/完成标准 MUST 进入 IR，写回不得丢列。验证列不是嵌套引用。
    `@nodes` 大纲 MUST NOT 被当作边表或决策表。方言大纲写回 MUST 为 0 步骤。`renderUpdatedFeatureSource` 在无语义改动时 MUST 原样返回原文；节点改名与引用/类型增删 MUST 同步 `@nodes` 表且再抽取语义等价。
    `computeMachineDiff` MUST 报告引用链接与节点类型变更；`buildSyncItems` 语义签名 MUST 含 `(state, nest)` 与 `(state, kind)`，同签名冲突 MUST 禁止 both。MUST NOT 读写旧字段名 `subMachineKey`/`isGateway` 或旧 tag `@states`/`@transitions`。

    场景: 跨能力嵌套与方言抽取写回往返无损
      假如 一份含 @flow 与 @nodes 且跨能力引用的规格集合
      当 抽取状态机并无改动写回，再改名与增删嵌套后写回再抽取
      那么 抽出 graphKind 为 flow 且 nestKey 与 nodeKind 正确
      而且 无改动写回与原文逐字节相同，改名增删后再抽取语义等价
      而且 抽出边保留验证指针

    场景: 嵌套链接 diff 与同签名同步冲突
      假如 一份基线含引用链接的状态机及画布与磁盘两侧不同的嵌套目标
      当 计算语义 Diff 并对同签名嵌套变更执行 applySyncPicks both
      那么 Diff 摘要含嵌套链接变更且 both 返回 blocked

    场景: 环与悬空引用可被纯域校验看见
      假如 一份引用互相成环的规格与一份悬空 @req 引用的规格
      当 运行 validateFlowAndNesting
      那么 成环规格报 N2 ERROR 且消息含环路径，悬空规格报 N1 ERROR

    场景: 边与节点元数据列往返不丢
      假如 一份含条件动作边类型人类说明完成标准的 @flow 与 @nodes 规格
      当 抽取后修改人类说明与条件再写回再抽取
      那么 再抽取后元数据列与修改值一致且无伪步骤

  @req:r192
  规则: 宏观森林复合能力分类与单文件多图索引投影
    当单个 .feature 文件包含多种规则类型或多张图谱（@flow/@state/@decision_table）时，buildForestGraph MUST 将其归类为 composite 类型，并在 ForestNode / SpecIndexItem 中输出 graphItems（含同文件 @nodes 双向嵌套引用 nests 与 nestedBy）及 kindCounts；常规规则计数 MUST 基于场景标签判定而非依赖 reqId 格式，避免单图规则被误计为常规文档规则。

    场景: 单文件含多张图谱与常规规则时归类为 composite 并输出完整子图索引
      假如 存在包含两张流程图、一张状态机、一张决策表与两条普通规则的 capability 规格且主流程引用状态机与子流程
      当 执行 buildForestGraph 生成宏观业务森林
      那么 该 capability 节点类型为 composite 且 kindCounts 为 flow=2、machine=1、decision=1、doc=2
      而且 graphItems 包含五项且主流程的 nests 包含被引用的状态机与子流程

    场景: 单状态机文件不含常规规则时不被误归类为 composite
      假如 存在仅包含一条非 rN 编号 @state 规则的 capability 规格
      当 执行 buildForestGraph 生成宏观业务森林
      那么 该 capability 节点类型为 machine 且 kindCounts.doc 为 0 且 graphItems 长度为 1
