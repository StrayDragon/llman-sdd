# language: zh-CN
# purpose: 定义 Studio 纯域状态机图 IR、可扩展 Linter 校验、语义 Diff、锚定评论与修订建议、本地时间线草稿存储及无损 .feature 渲染契约。

功能: studio-core

  @req:r128
  规则: 状态机图 IR 与双来源提取
    Studio 纯域 MUST 复用 validation 的状态流转发现与列映射逻辑，从 `SpecEntry[]` 提取纳管状态机为带稳定 `uid` 的纯 JSON `StudioMachineIR`，同时支持 `mode: 'modify'`、`mode: 'create'` 与 `mode: 'remove'`；布局坐标 `(x, y)` MUST 独立存于 `layouts` 中，不得混入领域图模型。

    场景: 从 specs 提取纳管状态机并支持从零新建草稿
      假如 一个含 zh-Hans 列族状态流转表的 spec 条目集合
      当 调用 Studio 纯域提取状态机并创建从零新建草稿
      那么 提取结果保留原列族与稳定 uid 且新建草稿基线为空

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

  @req:r131
  规则: 图元锚定评论与不覆盖人类草稿的修订建议层
    评论线程与 Agent 修订建议 MUST 锚定到稳定图元句柄；Agent 提交的 `StudioRevisionProposal`（支持 `rename_state`、`add_state`、`remove_state`、`add_transition`、`remove_transition`、`update_transition`）MUST 仅以 `pending` 状态追加到建议层，经 `previewRevisionProposal` 预演且人类显式调用 `acceptRevisionProposal` 后才原子应用到 `current`。

    场景: Agent 修订建议经预演与显式采纳后才生效
      假如 一份含待审 Agent 修订建议的草稿会话
      当 先预演再显式采纳该修订建议
      那么 采纳前人类草稿零改动且采纳后状态改名与新转移原子生效

  @req:r132
  规则: 本地时间线草稿存储契约与内置样例
    本地草稿会话持久化于 `<instanceRoot>/.llman-sdd/studio/states/<stateId>.json`，经注入式 `StudioStateIo` 以临时文件加原子 `rename` 写盘并做 `zod` 与路径安全校验；文档内置以不可变实际真理为 `BASE` 的 Git 式线性变更时间线（统一撤销、只读观测、回滚与净 Diff 聚合），并内置 2 套全绿演示状态机样例。

    场景: 原子读写本地时间线草稿并校验内置样例全绿
      假如 一个内存态 StudioStateIo 端口夹具
      当 写入草稿、追加时间线快照并回滚至基准同时校验内置样例
      那么 草稿经临时文件原子替换落盘、回滚恢复基准且内置样例零错误

  @req:r133
  规则: 无损更新 .feature 表格、提案草案与内存 Unified Diff 预览
    `renderUpdatedFeatureSource` MUST 按规则与场景语义定位并无损更新目标 `例子:` 表格（在行号偏移后依然精准替换，保留无关注释与缩进，并支持 `create` 新建或追加及 `remove` 下线移除）；`buildProposalDraft` MUST 生成合法 frontmatter 的 `proposal.md`；`previewFeatureUnifiedDiff` MUST 基于 `diff` 库产出内存行级 Unified Diff 预览且不落盘游离 patch 文件。

    场景: 行号偏移后无损写回 .feature 并通过规范校验
      假如 一份在状态机场景上方插入额外规则的 .feature 源码与修改草稿
      当 渲染更新源码、生成 Unified Diff 预览并组装提案草案
      那么 目标例子表精准替换且注释完好、写回源码通过 parseCapability 与 validateCapability

  @req:r149
  规则: 跨语言 Runtime Trace 对账与 @llmanspec: 最小切片提取
    Studio 纯域 MUST 提供 `parseRuntimeTraceJsonl`、`reconcileRuntimeTrace`、`scanLlmanspecAnchors`、`buildDriftSlicePacket` 与 `buildDriftRevisionProposals`（零 I/O、0 Token、100% 离线确定性）。
    JSONL Trace 解析 MUST 经 `zod` 逐行校验，遇到损坏 JSON 或缺少必填字段时 MUST 明确报出行号与错误原因而不静默跳过；对账引擎 MUST 检出 `shadowTransitions`（附出现次数与样例行号）、`uncoveredTransitions` 与 `unknownMachines`，并支持完整 `machineKey` 或无歧义短名匹配。
    `@llmanspec:` 语义锚点扫描 MUST 覆盖 TS/Rust/Python 注释风格（严格匹配 `@llmanspec:<reqId>` 与 `@llmanspec:machine:<machineKey>`），并按 diff hunk 行号交集打包最小切片 `DriftSlicePacket`；`shadowTransitions` 转 `StudioRevisionProposal` MUST 标注 `source: 'drift-trace'` 且保持 `status: 'pending'`。

    场景: Runtime Trace 漂移对账与跨语言 @llmanspec: 最小切片提取
      假如 一份状态机规范、含未登记后门转移与损坏行的 JSONL Trace 及带 @llmanspec: 注释的多语言代码改动
      当 调用纯域解析对账、生成反向建议层与构建最小切片裁决包
      那么 损坏行精确报出行号、后门转移与未覆盖边准确检出且反向建议带 drift-trace 标记
      而且 最小切片仅包含命中 @llmanspec: 锚点的 hunk 与对应规则原文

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

  @req:r164
  规则: 纯域三方语义条目与勾选合并
    Studio 纯域 MUST 提供 `buildSyncItems` 与 `applySyncPicks`（零 I/O、零 `Date.now()`、100% 离线确定性）。三方对齐 MUST 按状态名与转移语义签名 `(from, event, guard, to)`，不得对 `.feature` 正文做行级合并。
    仅一侧出现的条目 MUST 给出默认勾选（仅画布→ours，仅文件→theirs）；两侧同签名且内容相同 MUST 不进待勾选列表；两侧都有且不同 MUST 不给默认勾选。
    同一 `(from, event, to)` 上仅守卫不同 MUST 合成一条 condition 项；两侧标签 MUST 写画布与文件的**当前**边句。文件当前仍持有该边时，文件侧 MUST NOT 显示「没有」或空标签。
    `applySyncPicks` MUST 从 `baseline` 重建 `current`（先纳入未进入待勾选列表的三方一致部分，再按 picks 写入选中侧的有无与载荷），MUST NOT 从已含画布增量的 `current` 上只删不补。全选文件侧后 `current` 的状态（含类型与摘要）与转移签名集合 MUST 与磁盘重解析语义等价。布局坐标不在此列。
    `applySyncPicks` MUST 支持 ours / theirs / both：both 在不同事件或不同到达状态时把两条都留在当前图；同签名冲突 MUST 禁止 both 并返回可测试的 `blocked` 原因。世界线快照时间 MUST 仅经 `nowIso` 注入。合并结果只改草稿 `current`，MUST NOT 写 `llmanspec/specs/`。

    场景: 三方条目对齐 ours-only、theirs-only、both 与同签名禁止 both
      假如 一份公共基线状态机、一份画布草稿与一份磁盘重解析状态机
      当 构建三方条目并对 ours、theirs、both 与同签名 both 分别执行 applySyncPicks
      那么 仅一侧条目带默认勾选、同签名一致条目不进待勾选
      而且 ours 保留画布、theirs 并入文件侧、合法 both 两条都留、同签名 both 返回 blocked

    场景: 画布改守卫后全选文件则恢复磁盘边
      假如 一份公共基线含带守卫转移且画布只改该守卫、磁盘仍为基线
      当 构建三方条目并对所有条目勾选文件后执行 applySyncPicks
      那么 condition 项两侧都有现值且文件侧不是空
      而且 结果状态与转移与磁盘一致并含原守卫、不含仅画布的类型摘要

    场景: 画布删除文件仍在的边后勾选文件则补回
      假如 一份公共基线含一条转移且画布删除该边、磁盘仍保留
      当 构建三方条目并对该条勾选文件后执行 applySyncPicks
      那么 文件侧标签含该转移
      而且 结果含回该边

  @req:r168
  规则: 流程图方言与引用嵌套的抽取、写回、diff 与同步
    Studio 纯域 MUST 从挂 `@flow` 的边表抽出 `graphKind:'flow'`，从挂 `@state` 的边表抽出 `graphKind:'machine'`，从同规则 `@nodes` 大纲把 `引用`/`类型` 列解析为 `nestKey`/`nodeKind`（`@req:<id>` 或 `@req:<id>#<场景名>`，经全局 req 注册表，允许跨能力与多宿主共享，禁止环）。
    边可选列 条件/动作/执行方/边类型/元信息 与 `@flow` 的 验证，以及节点可选列 执行方/人类说明/落地锚点/完成标准 MUST 进入 IR，写回不得丢列。验证列不是嵌套引用。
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
      假如 一份含条件动作边类型人类说明落地锚点的 @flow 与 @nodes 规格
      当 抽取后修改人类说明与条件再写回再抽取
      那么 再抽取后元数据列与修改值一致且无伪步骤

  @req:r187
  规则: 世界线过期回收与本地时间纯域格式化
    Studio 纯域 MUST 提供 formatStudioDateTime、partitionTimelineEntries 与 pruneTimelineEntries（零 I/O、零 Date.now()，nowIso 与 timeZone 均由调用方注入）。formatStudioDateTime MUST 产出含本地日期、时刻与时区或偏移的字符串。pruneTimelineEntries 在 retainDays 为 30 时 MUST 保留当前 head 及其祖先链以及窗口内格子，MUST 删除更早且不在祖先链上的分叉，MUST NOT 把用户新提交截成只留固定格数。


    场景: 过期回收保留 head 祖先且格式化含日期
      假如 一条世界线含当前 head 祖先早于三十日与一条无链分叉早于三十日及 nowIso 与时区
      当 执行 pruneTimelineEntries 与 formatStudioDateTime
      那么 祖先仍在、无链过期分叉已删
      而且 格式化结果含本地日期与时区或偏移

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

  @req:r194
  规则: 备注字段注释提交与单窗口合并
    纯域 MUST 导出注释字段分类：节点 `summary`/`bind`/`done`/`actor` 与边 `action`/`actor`/`meta` 为 annotation；`nodeKind`/`nestKey`/`event`/`condition`/`edgeKind`/`verify` 为非注释语义字段。`TimelineEntry` MUST 支持可选 `annotation` 标记；`recordWorldlineCommit` MUST 接受 `annotation` 输入并在条目上落标。同一编辑窗口内对同一图元的连续输入 MUST 只产生一格世界线：调用方在 blur 或空闲防抖后提交一次聚合 patch，提交前不得逐键调用提交函数。annotation-only 提交 MUST 标记 `annotation: true`；含任一非注释字段的提交 MUST 标记 `annotation: false` 或省略。纯域 MUST 导出 `isAnnotationField`、`isAnnotationOnlyPatch`、`isAnnotationOnlyEntry` 与 `isAnnotationOnlyDiff`；Diff MUST 能区分 annotation-only 变更与结构变更。

    场景: 注释提交落标且连续输入只留一格
      假如 一份含状态机草稿的 Studio 会话文档与一个连续输入窗口
      当 以 annotation 标记提交聚合后的节点备注 patch 并重复读取世界线
      那么 世界线只新增一格且该格 annotation 为 true
      而且 条目快照为窗口结束时的 IR

    场景: 语义提交不落注释标记
      假如 一份含状态机草稿的 Studio 会话文档
      当 以非注释 patch 提交节点类型变更
      那么 新增条目 annotation 为 false 或未标记
      而且 语义 Diff 判定为非 annotation-only

    场景: 注释与语义字段分类稳定
      假如 一组节点与边的注释字段和非注释字段
      当 调用 isAnnotationField 与 isAnnotationOnlyPatch
      那么 节点 summary/bind/done/actor 与边 action/actor/meta 判为注释
      而且 nodeKind/nestKey/event/condition/edgeKind/verify 判为非注释

  @req:r195
  规则: 同步快照去重与释放
    `snapshotBeforeSync` MUST 在已有打开快照时幂等返回；否则若 head 条目是同步快照（`branchRef` 为 `snapshot-before-sync` 或文案为「刚才在画布上的版本」）且当前 IR 与 head 快照语义等价，MUST 复用 head 条目 id 并登记 `syncOpen`，MUST NOT 追加新条目；BASE、普通编辑提交或语义不等价时才追加一格。语义等价判定 MUST 忽略布局坐标并覆盖状态、边、嵌套、节点类型、注释字段与图类型。`closeSyncSnapshot` MUST 可被同步面板关闭路径调用并移除 `syncOpen`；关闭后再次进入同步态 MUST 重新评估是否需要快照。`closeAllSyncSnapshots` MUST 遍历所有 `syncOpen` 键逐个关闭。

    场景: head 等价复用且不追加
      假如 一份当前 IR 与 head 同步快照语义等价且无打开快照的 Studio 会话文档
      当 执行 snapshotBeforeSync 并读取世界线条目数
      那么 syncOpen 指向 head 条目 id 且条目数不变

    场景: 语义不等价才追加
      假如 一份当前 IR 与 head 快照语义不等价的 Studio 会话文档
      当 执行 snapshotBeforeSync
      那么 世界线新增一格且 syncOpen 指向新条目

    场景: 关闭面板释放快照占用
      假如 一份已登记 syncOpen 的 Studio 会话文档
      当 关闭同步面板并执行 closeAllSyncSnapshots
      那么 syncOpen 被清空且再次进入同步态会重新评估
