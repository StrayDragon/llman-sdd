# language: zh-CN
# purpose: 定义 Studio 图元锚定评论、非破坏修订建议层、纯域三方语义勾选合并、备注单窗口提交、同步快照去重与活动 Prompt 裁剪契约。

功能: studio-collaboration

  @req:r131
  规则: 图元锚定评论与不覆盖人类草稿的修订建议层
    评论线程与 Agent 修订建议 MUST 锚定到稳定图元句柄；Agent 提交的 `StudioRevisionProposal`（支持 `rename_state`、`add_state`、`remove_state`、`add_transition`、`remove_transition`、`update_transition`）MUST 仅以 `pending` 状态追加到建议层，经 `previewRevisionProposal` 预演且人类显式调用 `acceptRevisionProposal` 后才原子应用到 `current`。

    场景: Agent 修订建议经预演与显式采纳后才生效
      假如 一份含待审 Agent 修订建议的草稿会话
      当 先预演再显式采纳该修订建议
      那么 采纳前人类草稿零改动且采纳后状态改名与新转移原子生效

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

  @req:r165
  规则: 图上勾选合并、白话冲突条与自动世界线快照
    当本页载入后已有画布写入且目标文件哈希相对 `baseHashes` 前进、且域 IR 与磁盘有语义差时，Studio Web MUST 进入同步态：为该状态机最多拍一格世界线（格子文案「刚才在画布上的版本」；当前 IR 与已存在的同步快照 head 语义等价时 MUST 复用该格，MUST NOT 重复追加），在底栏操作区上方向上展开白话冲突条（带注意图标，不占用顶栏单槽），当前图保持可交互并叠加「你在本画布的调整」与「文件里新来的」，相关节点与边 MUST 高亮闪烁。
    本页尚未改图时的过期处理见 @req:r185，MUST NOT 使用本规则的默认留画布。
    生产可见文案 MUST 使用「这份规格在别处被改过了。你在画布上的修改还在。」「你在本画布的调整」「文件里新来的」「两条都留」「做完了」，严禁出现 `BASE` / `LOCAL` / `REMOTE` / `baseHash` / `409` / `SSE`。批量入口可用短词「本画布 / 文件」（完整「先留我刚改的 / 先用文件里的」作 title）。
    「本画布 / 文件」MUST 只预填勾选；「做完了」才提交 `sync-apply`、跑方言 Linter，并在结果与磁盘语义等价时刷新该文件 `baseHashes` 为当前磁盘哈希。真正写回 `.feature` 仍走底栏「保存变更」。多 Tab `409` 提示 MUST 为「另一扇窗口刚保存了这份草稿」，不得与文件过期混用同一句。冲突条可见时顶栏中轴可见浮条数 MUST `<= 1`。

    场景: 文件过期进入同步态时拍世界线、操作栏上方白话冲突条且 409 文案不混用
      假如 一份含画布草稿与已前进磁盘哈希的 Studio 会话
      当 进入同步态并分别读取冲突条文案、世界线快照格与多 Tab 修订冲突提示
      那么 世界线含「刚才在画布上的版本」、冲突条含规定白话且不含技术术语
      而且 多 Tab 提示为「另一扇窗口刚保存了这份草稿」且顶栏中轴浮条不超过 1

  @req:r166
  规则: 活动小标记、评论请谁看与 Prompt 只带勾选看法
    Studio Web MUST 在右上角工作区胶囊旁展示「还有人在改 · N」（N 为未读条目数，0 则整颗隐藏）；点开浮层列出白话条目并可跳到锚点。计入条目（丢弃本端回声）包括：其他窗口或工作区保存规格、`author: 'agent'` 的开放评论、`source: 'drift-trace'` 的 pending 建议。会话打开与草稿刷新时 MUST 立即从当前草稿折叠评论与建议，不得只等后续推送。冲突条展开时活动 MUST 只留小标记，不升格为第二条横幅。
    就近评论浮窗 MUST 提供可选「请谁看」（`human` / `agent` / 自由短标签，缺省等于现有 `author`）。「生成调整 Prompt」MUST 提供「只带我勾的看法」；未勾选时行为与今天一致（全部未解决评论）。生产按钮 MUST NOT 出现 `@agent` 字面。

    场景: 活动小标记折叠已有评论与他处保存、评论请谁看默认等于作者、Prompt 可只带勾选看法
      假如 一份含他处保存事件、Agent 开放评论与 drift-trace 建议的 Studio 会话
      当 折叠活动条目、为评论设置请谁看并分别生成全部与勾选子集 Prompt
      那么 活动条目为白话且 N>0 才显示标记、缺省请谁看等于作者
      而且 未勾选 Prompt 含全部未解决看法、勾选后只含被勾条目且按钮无 @agent
