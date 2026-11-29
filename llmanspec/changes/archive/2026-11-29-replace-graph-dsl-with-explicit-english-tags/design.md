# Design: 图 DSL 显式英文 tag 与去伪步骤

## 决策（已拍板）

| 项 | 选择 | 不选 |
| --- | --- | --- |
| 控制面 tag | 白名单 `@flow` `@state` `@nodes` `@decision_table` | 中文 tag；后门 `@ignore`；旧词 `@transitions`/`@states`/`@no-transitions`/`@decision` |
| 表头 | locale 锁定唯一列族；zh-Hans 只认中文 | 中英别名混用；`from/event/to`；`初始状态/事件/目标状态`；按文件语言另开一套 |
| 伪步骤 | 方言大纲 0 步骤；有 Given/When/Then 占位符 → E1 ERROR | 别名兼容空壳步骤 |
| 发现 | 只认场景 tag，不嗅探表头 | 三族 ≥2 嗅探；无 tag 靠表头形状纳入 |
| 多表 | 同规则兄弟场景各挂各 tag | Examples 块级 tag（本仓 IR 会丢） |
| `*` 通配 | 不做 | delay `add-graph-star-source-wildcard` |

## 表面 → 内部

内部枚举：`flow | state | nodes | decision_table`。tag 字符串与枚举同形（去 `@`）。无 tag 不纳入；不设跳过后门。
列名合法集由 `config.yaml` locale（r18 归一，本产品为 `zh-Hans`）锁定，与文件 `# language:` 无关。错误表头 ERROR，消息含 `unsupported column headers` + 期望列名；不 WARNING、不别名归一。

| 角色 | zh-Hans 唯一表面 | 内部字段 |
| --- | --- | --- |
| source（状态机） | 当前 | source |
| label（状态机） | 触发 | label |
| target（状态机） | 目标 | target |
| source（流程图） | 当前步骤 | source |
| label（流程图） | 分支 | label |
| target（流程图） | 下一步 | target |
| 条件 | 条件 | condition |
| 动作 | 动作 | action |
| 执行方 | 执行方 | actor |
| 边类型 | 边类型 | edgeKind |
| 元信息 | 元信息 | meta |
| 节点名 | 节点 | node |
| 节点类型 | 类型 | nodeKind |
| 嵌套指针 | 引用 | nestKey |
| 人类说明 | 人类说明 | summary |
| 落地锚点 | 落地锚点 | bind |
| 完成标准 | 完成标准 | done |

边类型值：`正常 | 异常 | 回退 | 超时`。
节点类型值：`常规 | 判断 | 并行 | 汇聚 | 终态 | 异常终态`。
执行方：`人类 | Agent | 系统 | 外部`。
拒绝的表面（ERROR，不是别名）：`from/event/to/guard`、`current/trigger/target`、`初始状态/事件/目标状态/守卫`、`state/submachine/gateway`、`状态/子机/网关`。

IR（Studio）：`nestKey` 替换 `subMachineKey`；`nodeKind` 替换 `isGateway`；边增加 `condition?` `action?` `actor?` `edgeKind?` `meta?`；节点增加 `summary?` `bind?` `done?` `actor?`。代码与活跃 spec **不得**再出现旧词兼容分支。

## 伪节点与 N6

保留名（单元格精确匹配，含命名出口）：

- `[开始]`：E3 初态；不得当普通业务名另用
- `[结束]` / `[结束:<名>]`：正常终态
- `[终止]` / `[终止:<名>]`：异常终态

N6：宿主 `引用` 指向的子图若声明了命名出口，父节点出边的触发/分支集合 MUST 覆盖全部出口名（`通过` 对应 `[结束:通过]`）。缺漏 ERROR。子图只有匿名 `[结束]` 时不强制命名对齐。

## 绑定口径

`ruleHasRunnableScenario`：存在非 skip 嵌套场景且（`stepCount > 0` **或** 该场景带方言 tag 且 `例子:` 至少一行数据）。与 review / validate INFO / list / spec unbound 同口径（改 r9，r90 引用跟上）。

## 写回

继续文本 span patch。create/modify 方言块：场景头 tag + `场景大纲:` + `例子:` 表，**不**写 Given/When/Then。无语义改动原样返回。IR 未建模的列不得出现在被改写的表上——所以列必须进 IR。

## 迁移

无旧语法兼容。`migrations/v0.11-v0.12/README.md` 写对照表与 `validate --specs --strict`。`MIGRATIONS` 登记 0.12.0。独立迁移提示词在实施通过后写（路径在 tasks 标明），范例须经新校验器实测。

## 非目标

- 自定义 Gherkin 关键字（`流程:`）
- Examples 级 tag 分发
- 起点 `*`
- 把决策表画进状态图画布（仍是决策树投影）
