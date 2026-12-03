# language: zh-CN
# purpose: 定义图方言场景 tag 显式发现、边表与状态流转门禁（E1–E4）、@flow/@nodes 与引用嵌套门禁（N1–N6）、决策表（D）与叶子落地 Lint（A1）。

功能: spec-graph-validation

  @req:r104
  规则: 图方言表按场景 tag 显式发现
    validate MUST 对每个含例子表的场景按场景级 tag 决定是否纳入图校验,不依赖配置开关,MUST NOT 按表头嗅探纳入。
    合法方言 tag 仅为白名单 `@flow`(流程图,E1–E3,跳过 E4)、`@state`(状态机,E1–E4)、`@nodes`(节点属性表,不当边表)、`@decision_table`(决策表,见 @req:r177)。MUST NOT 提供跳过白名单的后门 tag。
    同一场景同时挂白名单中任意两个 MUST 判 ERROR,消息含 conflicting。
    无上述 tag 的例子表 MUST 跳过图提取,即使列名是 当前/触发/目标、from/event/to 或 初始状态/事件/目标状态。
    旧 tag `@transitions` `@no-transitions` `@states` `@ignore` `@decision` MUST 视为未知,MUST NOT 纳入或跳过图。
    列名合法集由 `llmanspec/config.yaml` 的 locale(经 r18 归一)锁定,MUST NOT 中英别名混用、MUST NOT 按文件 `# language:` 另开一套表头。
    纳入之后的图论门禁见 @req:r124、@req:r125、@req:r126、@req:r127。issue 挂载路径为 <cap>/transitions/<req_id>。

    场景: @state 强制纳入残缺表
      假如 一个挂 @state 且缺触发列的流转表临时仓库
      当 运行 validate --specs --json
      那么 该流转表判 ERROR 且消息含 "requires a runnable non-empty Examples table"

    场景: @flow 与 @state 冲突
      假如 一个同时挂 @flow 与 @state 的合法流转表临时仓库
      当 运行 validate --specs --json
      那么 该流转表判 ERROR 且消息含 "conflicting"

    场景: 无 tag 的边形表不纳入
      假如 一个无 tag 且含孤岛状态的流转表临时仓库
      当 运行 validate --specs --json
      那么 该 capability 通过且无状态流转 ERROR

    场景: 无 tag 即使中文边列表头也不纳入
      假如 一个无 tag 且表头为 当前 触发 目标 的流转表临时仓库
      当 运行 validate --specs --json
      那么 该 capability 通过且无状态流转 ERROR

  @req:r124
  规则: 图边表结构门禁
    locale 归一为 zh-Hans 时,已纳入的 `@state` 例子表 MUST 具备且仅认 当前/触发/目标 三列,`@flow` 例子表 MUST 具备且仅认 当前步骤/分支/下一步 三列;可选列 `@state` 仅认 条件/动作/执行方/边类型/元信息,`@flow` 另认 验证。MUST NOT 把 from/event/to/current/trigger/target 或旧中文 初始状态/事件/目标状态/守卫 当作合法别名。`@state` 或 `@decision_table` 出现 验证 列 MUST 判 ERROR,消息含 unsupported column headers。
    出现非本 locale 列族(含英文旧列与旧中文列) MUST 判 ERROR,消息含 unsupported column headers,并列出本 locale 期望列名与迁移提示;MUST NOT 降 WARNING、MUST NOT 静默归一。
    表 MUST 非空、核心三列无空单元格、至少两个不同节点。任一不满足 MUST 判 ERROR,消息含 requires a runnable non-empty Examples table,并且不再执行后续门禁。
    方言大纲 MUST 为 0 步骤(直接挂 例子:)。出现 Given/When/Then 占位符步骤 MUST 判 ERROR,消息含 dialect outline must not carry placeholder steps。

    场景: 缺触发列被结构门禁拒绝
      假如 一个挂 @state 且缺触发列的流转表临时仓库
      当 运行 validate --specs --json
      那么 该流转表判 ERROR 且消息含 "requires a runnable non-empty Examples table"

    场景: 残留占位符步骤被拒绝
      假如 一个挂 @state 且带占位符步骤的流转表临时仓库
      当 运行 validate --specs --json
      那么 该流转表判 ERROR 且消息含 "dialect outline must not carry placeholder steps"

    场景: 空单元格被拒绝
      假如 一个触发单元格为空的流转表临时仓库
      当 运行 validate --specs --json
      那么 该流转表判 ERROR 且消息含 "requires a runnable non-empty Examples table"

    场景: 只有一个状态被拒绝
      假如 一个只有一个状态的流转表临时仓库
      当 运行 validate --specs --json
      那么 该流转表判 ERROR 且消息含 "requires a runnable non-empty Examples table"

    场景: 中文列名的合法 0 步骤流转表通过
      假如 一个使用中文列名且来回切换的合法流转表临时仓库
      当 运行 validate --specs --json
      那么 该 capability 通过且无状态流转 ERROR

    场景: 中文列缺触发列被结构门禁拒绝
      假如 一个使用中文列名且缺触发列的流转表临时仓库
      当 运行 validate --specs --json
      那么 该流转表判 ERROR 且消息含 "requires a runnable non-empty Examples table"

    场景: 英文 from event to 列名被拒绝
      假如 一个挂 @state 且使用 from event to 列名的流转表临时仓库
      当 运行 validate --specs --json
      那么 该流转表判 ERROR 且消息含 "unsupported column headers"

    场景: 旧中文 初始状态 事件 目标状态 列名被拒绝
      假如 一个挂 @state 且使用 初始状态 事件 目标状态 列名的流转表临时仓库
      当 运行 validate --specs --json
      那么 该流转表判 ERROR 且消息含 "unsupported column headers"

  @req:r125
  规则: 状态流转确定性门禁
    同一 (源, 标签, 条件) MUST 只出现一次。完全相同的重复行,或同一键指向不同目标,都 MUST 判 ERROR,消息含 non-deterministic or duplicate transition。
    条件不同的两行是不同转移,MUST 通过本门禁。
    当同规则 `@nodes` 声明该源节点 `类型` 为 `并行` 时,MUST 放行同一源的多条出边扇出;未声明并行时仍按确定性拦截。

    场景: 同一事件指向不同目标被拒绝
      假如 一个同一事件指向两个目标状态的流转表临时仓库
      当 运行 validate --specs --json
      那么 该流转表判 ERROR 且消息含 "non-deterministic or duplicate transition"

    场景: 完全相同的重复行被拒绝
      假如 一个同一转移重复两行的流转表临时仓库
      当 运行 validate --specs --json
      那么 该流转表判 ERROR 且消息含 "non-deterministic or duplicate transition"

    场景: 不同条件的同一触发通过
      假如 一个同一触发按不同条件通往不同目标且都能回到初始状态的流转表临时仓库
      当 运行 validate --specs --json
      那么 该 capability 通过且无状态流转 ERROR

    场景: 并行节点多出边通过
      假如 一个 @nodes 声明类型为并行且同起点扇出的流转表临时仓库
      当 运行 validate --specs --json
      那么 该 capability 通过且无状态流转 ERROR

  @req:r126
  规则: 状态流转可达门禁
    初态为 `[开始]`(若出现),否则为例子表首行源节点。沿有向边不可达的节点 MUST 判 ERROR,消息含 unreachable state。`[开始]` `[结束]` `[结束:名]` `[终止]` `[终止:名]` 是保留伪节点名。

    场景: 孤岛状态被拒绝
      假如 一个挂 @state 且含孤岛状态的流转表临时仓库
      当 运行 validate --specs --json
      那么 该流转表判 ERROR 且消息含 "unreachable state"

  @req:r127
  规则: 状态流转终态与回初态门禁
    `[结束]` `[结束:名]` `[终止]` `[终止:名]` 以及出度为 0 的节点是终态。存在终态时,到不了任何终态的非终态 MUST 判 ERROR,消息含 cannot reach any terminal state。
    没有终态时,回不到初态的节点 MUST 判 ERROR,消息含 cannot return to the initial state。只指向自身的吸收态属于这一类。
    每个节点都能回到初态的纯环 MUST 通过。`@flow` MUST NOT 施本门。

    场景: 到不了终态被拒绝
      假如 一个存在终态但有状态到不了终态的流转表临时仓库
      当 运行 validate --specs --json
      那么 该流转表判 ERROR 且消息含 "cannot reach any terminal state"

    场景: 单向环区回不到初始状态被拒绝
      假如 一个没有终态且存在回不到初始状态的环区的流转表临时仓库
      当 运行 validate --specs --json
      那么 该流转表判 ERROR 且消息含 "cannot return to the initial state"

    场景: 自环吸收态回不到初始状态被拒绝
      假如 一个进入后只指向自身的吸收态流转表临时仓库
      当 运行 validate --specs --json
      那么 该流转表判 ERROR 且消息含 "cannot return to the initial state"

    场景: 合法纯环通过
      假如 一个两个状态互相到达的合法流转表临时仓库
      当 运行 validate --specs --json
      那么 该 capability 通过且无状态流转 ERROR

  @req:r169
  规则: @flow 与 @nodes 门禁及引用嵌套 N1–N6
    挂 `@flow` 的边表 MUST 施 E1/E2/E3、MUST NOT 施 E4，并 MAY 产出 F3/F4 级 WARNING。
    `@nodes` 大纲 MUST NOT 当边表或决策表；MUST 为 0 步骤且 MUST NOT 写 Given/When/Then（残留占位步骤走 E1 ERROR）；列族为 节点(必填) 与可选 类型/引用/执行方/人类说明/完成标准，出现表外列（含已废弃的 `落地锚点`）MUST 判 ERROR 且消息含 unsupported column headers。
    引用单元格 MUST 为 `@req:<id>`、`@req:<id>#<场景名>` 或 `@req:<id>#"带空格 场景"`，且 MUST 以 `@req:` 前缀开头；裸 `rN` 与 `@llmanspec:req:` 源码锚点形态 MUST 判非法（`@flow` 验证 列落 `verify pointer syntax` ERROR，`@nodes` 引用 列不解析为嵌套指针）。场景名含空白 MUST 用双引号包裹，双引号内不得含散落引号或换行；`#` 之后 MUST NOT 有前导空格，未加引号的空白场景名 MUST 判语法非法并落 N1。引用经全局 req 注册表解析，anchor 为 `<cap>/transitions/<req_id>`：
    N1 悬空引用（req 不存在或目标规则无边表）MUST ERROR；N2 嵌套成环 MUST ERROR 且消息含环路径；N3 宿主节点不在宿主边表 MUST ERROR；N4 同一宿主节点在同一规则内被映射两次 MUST ERROR；N5 节点名在同规则多张图出现 MUST ERROR。
    N6：子图声明了命名出口 `[结束:X]`/`[终止:Y]` 时，父节点出边的触发或分支集合 MUST 覆盖全部出口名 X/Y，缺漏 MUST ERROR 且消息含 nested exit。合法跨能力引用与多宿主共享同一引用目标 MUST 通过。不设嵌套深度上限。

    场景: N1 悬空引用被拒绝
      假如 一个 @nodes 引用不存在 req 的临时仓库
      当 运行 validate --specs --json
      那么 该流转表判 ERROR 且消息含 "dangling nested machine reference"

    场景: N1 合法引用通过
      假如 一个 @nodes 引用同仓另一规则唯一状态机的临时仓库
      当 运行 validate --specs --json
      那么 该 capability 通过且无状态流转 ERROR

    场景: N2 嵌套成环被拒绝
      假如 一个两台机器互相嵌套成环的临时仓库
      当 运行 validate --specs --json
      那么 该流转表判 ERROR 且消息含 "nested machine cycle"

    场景: N2 无环嵌套通过
      假如 一个单向嵌套无环的临时仓库
      当 运行 validate --specs --json
      那么 该 capability 通过且无状态流转 ERROR

    场景: N3 宿主状态不存在被拒绝
      假如 一个 @nodes 宿主节点不在转移表中的临时仓库
      当 运行 validate --specs --json
      那么 该流转表判 ERROR 且消息含 "host state"

    场景: N3 宿主状态存在通过
      假如 一个 @nodes 宿主节点存在于转移表的临时仓库
      当 运行 validate --specs --json
      那么 该 capability 通过且无状态流转 ERROR

    场景: N4 同一宿主映射两次被拒绝
      假如 一个同一宿主节点在 @nodes 中出现两行的临时仓库
      当 运行 validate --specs --json
      那么 该流转表判 ERROR 且消息含 "mapped more than once"

    场景: N4 每宿主映射一次通过
      假如 一个每个宿主节点在 @nodes 中只出现一行的临时仓库
      当 运行 validate --specs --json
      那么 该 capability 通过且无状态流转 ERROR

    场景: N5 同规则多机同名歧义被拒绝
      假如 一个同规则两台机器共享节点名且 @nodes 映射该名的临时仓库
      当 运行 validate --specs --json
      那么 该流转表判 ERROR 且消息含 "ambiguous"

    场景: N5 同规则状态名唯一通过
      假如 一个同规则两台机器节点名互不重叠且 @nodes 可消歧的临时仓库
      当 运行 validate --specs --json
      那么 该 capability 通过且无状态流转 ERROR

    场景: N6 命名出口缺漏被拒绝
      假如 一个引用目标含命名出口但父边未承接的临时仓库
      当 运行 validate --specs --json
      那么 该流转表判 ERROR 且消息含 "nested exit"

    场景: N6 命名出口对齐通过
      假如 一个引用目标命名出口与父边触发对齐的临时仓库
      当 运行 validate --specs --json
      那么 该 capability 通过且无状态流转 ERROR

    场景: 引用列带引号空格场景名通过
      假如 一个 @nodes 引用列使用双引号包裹带空格场景名的临时仓库
      当 运行 validate --specs --json
      那么 该 capability 通过且无状态流转 ERROR

    场景: 引用列未加引号空格场景名被拒绝
      假如 一个 @nodes 引用列场景名含空白且未加双引号的临时仓库
      当 运行 validate --specs --json
      那么 该流转表判 ERROR 且消息含 "dangling nested machine reference"

    场景: 节点表出现落地锚点列被拒绝
      假如 一个 @nodes 表含落地锚点列的临时仓库
      当 运行 validate --specs --json
      那么 该流转表判 ERROR 且消息含 "unsupported column headers"

    场景: @flow 陷阱态不施 E4
      假如 一个挂 @flow 且含回不到初始状态的环区的流转表临时仓库
      当 运行 validate --specs --json
      那么 该 capability 通过且无状态流转 ERROR

  @req:r177
  规则: 显式决策表门禁
    挂 `@decision_table` 的例子表 MUST 纳入 D 系列：D1 表至少两列两行数据，否则 ERROR；D2 除缺省行外，条件列取值组合 MUST NOT 指向冲突结果，冲突 ERROR。无 `@decision_table` 的表 MUST NOT 再被抽成决策树。边表 `条件` 列 MAY 写 `@req:rN` 引用决策表规则。
    `@decision_table` 出现 `验证` 列 MUST 判 ERROR 且消息含 unsupported column headers，与 `@state` 同口径（验证列只属 `@flow` 边表）。

    场景: 决策表过小被 D1 拒绝
      假如 一个挂 @decision_table 且只有一行的例子表临时仓库
      当 运行 validate --specs --json
      那么 该流转表判 ERROR 且消息含 "decision table"

    场景: 决策表条件冲突被 D2 拒绝
      假如 一个挂 @decision_table 且条件组合冲突的例子表临时仓库
      当 运行 validate --specs --json
      那么 该流转表判 ERROR 且消息含 "decision table"

    场景: 无 tag 的剩余表不抽决策树
      假如 一个无 tag 且像决策表的例子表临时仓库
      当 运行 validate --specs --json
      那么 该 capability 通过且无状态流转 ERROR

    场景: 决策表带验证列被拒绝
      假如 一个挂 @decision_table 且含验证列的决策表临时仓库
      当 运行 validate --specs --json
      那么 该流转表判 ERROR 且消息含 "unsupported column headers"

  @req:r178
  规则: 叶子节点落地 Lint
    无 `引用` 的叶子节点若缺少 `人类说明`，validate MUST 产出 WARNING（A1），MUST NOT 升 ERROR。

    场景: 叶子缺人类说明仅 WARNING
      假如 一个 @nodes 叶子缺少人类说明的临时仓库
      当 运行 validate --specs --json
      那么 该 capability 通过且无状态流转 ERROR

  @req:r184
  规则: 流程图边验证列追溯指针
    `@flow` 边表 MAY 带可选列 验证。单元格为空合法;非空时 MUST 为空白分隔的一个或多个 `@req:<id>` 或 `@req:<id>#<场景名>`,MUST NOT 与 `@nodes` 的 引用 混义。
    指针指向不存在的 req MUST ERROR,消息含 dangling verify pointer,anchor 为 `<cap>/transitions/<req_id>`。单元格语法非法 MUST ERROR,消息含 verify pointer syntax。
    指向的规则没有可运行嵌套场景 MUST WARNING,消息含 verify pointer unbound。空列或空单元格 MUST NOT 因此失败。

    场景: 验证列悬空 req 被拒绝
      假如 一个 @flow 验证列指向不存在 req 的临时仓库
      当 运行 validate --specs --json
      那么 该流转表判 ERROR 且消息含 "dangling verify pointer"

    场景: 验证列合法指针与空格子通过
      假如 一个 @flow 验证列指向同仓可跑规则且含空格子的临时仓库
      当 运行 validate --specs --json
      那么 该 capability 通过且无状态流转 ERROR

    场景: 验证列非法语法被拒绝
      假如 一个 @flow 验证列单元格不是 req 指针的临时仓库
      当 运行 validate --specs --json
      那么 该流转表判 ERROR 且消息含 "verify pointer syntax"

    场景: 状态机带验证列被拒绝
      假如 一个挂 @state 且含验证列的流转表临时仓库
      当 运行 validate --specs --json
      那么 该流转表判 ERROR 且消息含 "unsupported column headers"

  @req:r205
  规则: 同规则场景名唯一性与引用场景名解析
    同一 `规则:` 下存在两个同名嵌套 `场景:` MUST 判 ERROR，消息含 duplicate scenario name，MUST NOT 静默覆盖（`rN#<场景名>` 是 Studio 主键，重名会让两张图静默合并）。
    `@req:<id>#<场景名>` 的场景名解析 MUST 走共享 `parseReqRef`：场景名含空白时 MUST 以双引号包裹，未加引号的空白场景名 MUST 判语法非法并落 N1。

    场景: 同规则同名场景被判 ERROR
      假如 一个同规则内含两个同名场景的临时仓库
      当 运行 validate --specs --json
      那么 该 capability 判 ERROR 且消息含 "duplicate scenario name"
