# language: zh-CN
# purpose: 定义 Studio 本地时间线草稿存储、非破坏多叉世界线、过期回收、哈希冲突策略、本地日期折叠与切 head 二次确认契约。

功能: studio-worldline

  @req:r132
  规则: 本地时间线草稿存储契约与内置样例
    本地草稿会话持久化于 `<instanceRoot>/.llman-sdd/studio/states/<stateId>.json`，经注入式 `StudioStateIo` 以临时文件加原子 `rename` 写盘并做 `zod` 与路径安全校验；文档内置以不可变实际真理为 `BASE` 的 Git 式线性变更时间线（统一撤销、只读观测、回滚与净 Diff 聚合），并内置 2 套全绿演示状态机样例。

    场景: 原子读写本地时间线草稿并校验内置样例全绿
      假如 一个内存态 StudioStateIo 端口夹具
      当 写入草稿、追加时间线快照并回滚至基准同时校验内置样例
      那么 草稿经临时文件原子替换落盘、回滚恢复基准且内置样例零错误

  @req:r187
  规则: 世界线过期回收与本地时间纯域格式化
    Studio 纯域 MUST 提供 formatStudioDateTime、partitionTimelineEntries 与 pruneTimelineEntries（零 I/O、零 Date.now()，nowIso 与 timeZone 均由调用方注入）。formatStudioDateTime MUST 产出含本地日期、时刻与时区或偏移的字符串。pruneTimelineEntries 在 retainDays 为 30 时 MUST 保留当前 head 及其祖先链以及窗口内格子，MUST 删除更早且不在祖先链上的分叉，MUST NOT 把用户新提交截成只留固定格数。


    场景: 过期回收保留 head 祖先且格式化含日期
      假如 一条世界线含当前 head 祖先早于三十日与一条无链分叉早于三十日及 nowIso 与时区
      当 执行 pruneTimelineEntries 与 formatStudioDateTime
      那么 祖先仍在、无链过期分叉已删
      而且 格式化结果含本地日期与时区或偏移

  @req:r146
  规则: 非破坏多叉世界线、全量锚点评论与 0-LLM 决策树投影
    `packages/core/src/studio/` MUST 向后兼容扩展 5 类统一 `SemanticAnchor`（`machine`/`state`/`edge`/`forest`/`macro-edge`/`doc`）、评论完整 CRUD（编辑/重开/删除）、非破坏多叉世界线（`TimelineEntry.parentId` 与 `actor`，提交仅追加不截断既有分叉）、规则与决策表文档草稿 `docDrafts`、手拖连线弧度 `edgeBends`、并发 `revision`、净 Diff 边语义签名消元，以及 0-LLM 确定性决策表到决策树 IR 编译。决策表 MUST 仅从挂 `@decision_table` 的场景抽取，MUST NOT 把无 tag 的剩余例子表当决策表。

    场景: 非破坏世界线分叉保留历史、评论全生命周期与 0-LLM 决策树编译
      假如 一份包含状态机、规则文档与决策表的 Studio 会话数据
      当 从历史节点创建人类与 Agent 平行分叉、编辑重开删除评论并编译决策表
      那么 世界线同时保留两个平行分叉且净 Diff 对冲假边噪音
      而且 评论 CRUD 与 0-LLM 决策树节点结构全部准确无误

  @req:r185
  规则: 单人下哈希过期按本页是否改图决定采用文件或冲突条
    单机单人：agent 走规格四步改磁盘，人用 Studio 查阅与微调。多机协作不在本规则。
    目标文件哈希相对 `baseHashes` 前进时，Studio Web MUST 只按「本页载入后是否已有画布写入」与「域 IR 相对磁盘是否有语义差」分流，MUST NOT 再维持「已留草稿」或页面/进程会话旗标。
    本页尚未改图且无语义差：MUST 只刷新该文件 `baseHashes`，MUST NOT 展开冲突条。
    本页尚未改图且有语义差：MUST 保证当前 IR 有一格等价快照（「刚才在画布上的版本」；已存在的同步快照 head 已等价时 MUST 复用该格，MUST NOT 重复追加），将 `current` 域 IR 采用为磁盘重解析（状态、类型、摘要、边；布局坐标不跟），可用短提示「已用仓库里的规格，上次草稿在世界线」，MUST NOT 展开逐条勾选冲突条。
    本页已改图且有语义差：MUST 走 @req:r165。
    本页已改图且无语义差：MUST 只刷新哈希。
    全选文件侧后域 IR MUST 与磁盘语义等价，否则 MUST NOT 刷新该文件哈希。生产可见文案严禁出现 BASE / LOCAL / REMOTE / baseHash / 409 / SSE。

    @decision_table
    场景大纲: 哈希过期谁赢
      例子:
        | 本页改过图 | 有语义差 | 做法             |
        | 否         | 否       | 静默刷哈希       |
        | 否         | 是       | 拍世界线并采用文件 |
        | 是         | 否       | 静默刷哈希       |
        | 是         | 是       | 冲突条默认留画布 |

    @flow
    场景大纲: 单人四步与 Studio 微调
      例子:
        | 当前步骤 | 分支           | 下一步 | 验证       |
        | 打开Studio | 无语义差       | 查阅规格 | @req:r185 |
        | 打开Studio | 有语义差       | 已用文件 | @req:r185 |
        | 查阅规格 | 开始改图       | 画布设计 |           |
        | 已用文件 | 开始改图       | 画布设计 |           |
        | 画布设计 | 生成Prompt     | Agent四步 |         |
        | Agent四步 | 磁盘更新且未改图 | 已用文件 | @req:r185 |
        | Agent四步 | 磁盘更新且已改图 | 冲突条 | @req:r165 |
        | 冲突条 | 做完了         | 画布设计 | @req:r164 |

    场景: 本页未改图且有语义差则采用文件且不展开逐条冲突
      假如 一份上次留下的画布草稿与已前进磁盘哈希且本页尚未改图并有语义差
      当 载入 Studio 并处理过期哈希
      那么 世界线含刚才在画布上的版本且 current 与磁盘语义等价
      而且 不展开逐条勾选冲突条

    场景: 本页未改图且无语义差则静默刷哈希
      假如 一份画布与磁盘域 IR 一致但 baseHashes 已过期且本页尚未改图
      当 载入 Studio 并处理过期哈希
      那么 不展开冲突条且该文件 baseHashes 已刷新

  @req:r186
  规则: 世界线与活动时间用本地日期且默认折叠七日外
    Studio Web 展示世界线条目、冲突快照格与活动时间时 MUST 使用浏览器用时区，字符串 MUST 同时含本地日历日期、时刻与时区或 UTC 偏移，MUST NOT 只截取 ISO 字符串 T 之后的时分秒。世界线列表默认 MUST 展开用时区下含今天在内共 7 个本地日历日的格子；更早且仍保留的格子 MUST 收入可展开的「更早」分组。

    场景: 世界线时间含本地日期且七日外默认折叠
      假如 一组含今日、八日前世界线格子的时间戳及浏览器用时区
      当 格式化展示并按七日窗口分组
      那么 每条展示含日期与时区或偏移且不是只截 ISO 时分秒
      而且 八日前进入更早分组、近七日展开

  @req:r197
  规则: 世界线切 head 显式二次确认
    世界线卡片 MUST NOT 以整卡点击直接切换 head；仅显式「切到此节点」按钮可发起切换。点击按钮 MUST 在按钮旁弹出应用内二次确认浮层；浮层 MUST 智能避让视口边缘（优先右侧，空间不足依次左侧、下方、上方并 clamp），MUST 展示目标条目 id、标签、actor、本地时间、branchRef、父条目、当前 head 标签、与当前画布的语义 Diff 计数与「切换后画布回到该节点，后续修改会从这里分叉」提示。确认 MUST 调用 `switchWorldlineHead` 并清除对比态；取消、Esc、点外部 MUST 零改动。目标即当前 head 时 MUST 不显示切换按钮。浮层 MUST NOT 使用 `window.prompt()`，可见文案 MUST 遵守 r165 的白话术语禁令。

    场景: 卡片点击不切换且显式按钮弹确认
      假如 一份含非 head 世界线条目的 Studio 会话
      当 点击卡片正文再点击「切到此节点」
      那么 卡片点击后 head 不变且确认浮层出现

    场景: 浮层贴按钮并避让视口边缘
      假如 一个靠近视口四角的切换按钮与确认浮层尺寸
      当 计算浮层锚点
      那么 浮层贴按钮且完整落在视口内

    场景: 确认后切 head 并清对比，取消零改动
      假如 一份处于对比态且含非 head 条目的 Studio 会话
      当 分别确认与取消切换
      那么 确认后 head 指向目标且对比态清除
      而且 取消后 head 与对比态均不变

  @req:r198
  规则: 世界线加载与保存回收
    Studio Web MUST 在 bootstrap 载入草稿后与每次保存草稿前调用 `pruneStudioTimelines(doc, nowIso, timeZone, 30)`；纯域 helper MUST 逐状态机调用 `pruneTimelineEntries` 并保留 BASE、当前 head 祖先链与 30 日窗口内条目。服务端写盘 MUST 在写入前执行同一回收作为兜底。回收 MUST NOT 截断用户新提交；MUST NOT 改动 `llmanspec/specs/`。UI 世界线计数与抽屉 MUST 反映回收后条目。

    场景: 加载时回收过期分叉并保留 head 祖先
      假如 一份含早于三十日的 head 祖先与无链分叉的 Studio 草稿
      当 载入 Studio 并执行 pruneStudioTimelines
      那么 无链过期分叉已删且 head 祖先仍在

    场景: 保存时回收且新提交保留
      假如 一份含过期分叉与刚提交格子的 Studio 草稿
      当 保存前执行 pruneStudioTimelines
      那么 过期分叉已删且新提交保留

    场景: 服务端写盘兜底回收
      假如 一份含过期分叉的 Studio 草稿经服务端写盘
      当 服务端写入前执行回收
      那么 写盘结果不含过期分叉且 specs 零修改
