# language: zh-CN
# purpose: 定义编程式 spec 追加/反查、spec 助手注册表按根、未绑定需求检索、绑定计量口径与 transitions 内省契约。

功能: spec-authoring

  @req:r41
  规则: spec add-req 追加规则
    `spec add-req <capability> <req_id> --title <T> --statement <S>`(别名 add-requirement)MUST 校验 req_id
    全局唯一(重复 MUST 报错;statement 为自由文本,不校验规范语义词),然后向目标 spec 追加一个 `@req:<id>` + 规则块并写盘——块关键字
    MUST 取自目标 spec 方言在官方 gherkin 词表(@cucumber/gherkin dialects)中的合法关键字(zh-CN spec 为 `规则:`,方言按统一口径判定:
    文件 `# language:` 头注释优先,无头内容经语言兜底链自动发现,仍不可判时兜底英文);title 进块标题,statement 拆行进块描述。写入目标
    MUST 按单一口径解析:扁平
    `llmanspec/specs/<capability>.feature` 存在则写之(与目录式并存时扁平优先);否则按 discover 分配后的 spec id 精确命中的已发现 spec entry(含目录式主文件与撞名消歧后的路径 id)写之,不做模糊解析;均未命中 MUST 报错。

    场景: authoring 追加解析注册表闭环
      假如 一个含单一 capability spec 的临时 specs 目录
      当 运行 spec add-req 与 spec add-scenario
      那么 spec 可被解析且 resolve-req 反查一致


    场景: add-req 追加原生规则块
      假如 一个含单一 capability spec 的临时 specs 目录
      当 以 statement 运行 spec add-req
      那么 目标 spec 含 `规则:` 块与 `@req:` 句柄且可被解析
      而且 重复 req 报错且 spec 文件零副作用


    场景: add-req 目录式布局自动发现
      假如 一个目录式布局的临时 specs 目录
      当 运行 spec add-req 指向该 capability 与指向不存在的 capability
      那么 规则块追加进目录式主文件且无扁平文件被创建
      而且 不存在的 capability 报错且零副作用

  @req:r42
  规则: spec add-scenario 追加验收场景
    `spec add-scenario <capability> <req_id> <scenario_id> --when <W> --then <T> [--given <G>]` MUST
    在目标 req 存在时向该规则块插入一个嵌套场景(given 缺省为空;场景与步骤关键字 MUST 取自目标 spec 方言在官方
    gherkin 词表(@cucumber/gherkin dialects)中的合法关键字,zh-CN spec 为 `场景:`/`假如`/`当`/`那么`);目标 req 不存在
    MUST 报错且零副作用。

    场景: add-scenario 追加与缺失零副作用
      假如 一个含单一 capability spec 的临时 specs 目录
      当 运行 spec add-scenario 指向存在的 req 与不存在的 req
      那么 存在的 req 追加嵌套场景且 given 缺省为空
      而且 不存在的 req 报错且文件零副作用


    场景: add-scenario 目录式布局自动发现
      假如 一个目录式布局的临时 specs 目录
      当 运行 spec add-scenario 指向该 capability 存在的 req
      那么 验收场景追加进目录式主文件且无扁平文件被创建

  @req:r43
  规则: resolve-req 反查与注册表去重
    `spec resolve-req <req_id>` MUST 输出该 req 的 capability 与 statement,未命中 MUST
    报错;`project dedupe-req-ids` MUST 扫描主库(非归档 specs)冲突 rN(同文件内多条规则共用或跨文件)并重映射,重映射取号
    MUST 消费与全局取号同一的数字 id 分配器(工作区已用号集合上的 max+1 序列:首个重映射取当前最大已用号加一,后续每占用
    一个递增一,MUST NOT 取最小空闲号;如已用号含 r5 时冲突重映射序列为 r6,r7),重映射语义为按出现顺序首现保留,替换 MUST
    精确匹配 `@req:<id>` 标签边界(不得误伤前缀相近的 id);`--dry-run` MUST 仅输出映射计划且零副作用。
    `spec unbound` 未绑定需求检索(同属 spec 命令组,命令契约见 spec-authoring r89):与 resolve-req 共用共享判定
    (ruleHasRunnableScenario,见 spec-grammar r9)与注册表句柄,检索面不新增独立定义。

    场景: resolve-req 输出 statement 与未命中报错
      假如 一个含单一 capability spec 的临时 specs 目录
      当 运行 spec add-req 后对该 req 运行 spec resolve-req
      那么 输出含该 capability 与完整 statement
      当 对不存在的 req 运行 spec resolve-req
      那么 报错且退出码非零


    场景: dedupe dry-run 零副作用
      假如 一个两个 spec 含相同 rN 的临时 specs 目录
      当 运行 project dedupe-req-ids --dry-run
      那么 输出含重映射计划且两个 spec 文件零副作用


    场景: dedupe 重映射冲突
      假如 一个两个 spec 含相同 rN 的临时 specs 目录
      当 运行 project dedupe-req-ids
      那么 后一个文件的 rN 被重映射为 max+1 序列号

    场景: dedupe 重映射同文件冲突
      假如 一个同文件内两条规则挂相同 rN 的临时 specs 目录
      当 运行 project dedupe-req-ids
      那么 文件内首处 rN 保留且后一处被重映射为 max+1 序列号

    场景: dedupe 重映射取 max+1 序列而非最小空闲号
      假如 一个两个 spec 含相同 r1 且注册表已用 r5 的临时 specs 目录
      当 运行 project dedupe-req-ids
      那么 冲突 r1 被重映射为 r6 而非最小空闲号

    场景: dedupe 重映射不误伤前缀相近句柄
      假如 一个两个 spec 含相同 r1 且其一文件含 @req:r10 的临时 specs 目录
      当 运行 project dedupe-req-ids
      那么 r10 句柄原样保留且冲突 r1 被重映射

  @req:r22
  规则: spec 助手与 migrate 引导壳
    `spec new <cap>` MUST 生成通过单轨校验的骨架(locale 按 config);骨架 MUST NOT 创建仓库根 `src/` 目录,且 MUST NOT 写入
    `# scope:` 或 `# capability:` 头注释(头部仅 `# language:`/`# purpose:`);`spec next-req-id` MUST 扫描全局 rN 注册表输出最大已用号加一(空注册表输出 r1)且 MUST NOT 复用树内已
    退役的空缺号段(`spec new` 取号共用同一语义;数字 id 分发统一为 max+1 单点分配器原语,分发与 already-in-use 检验
    MUST 同源且 MUST 零持久化状态(不写计数器/tombstone/缓存文件,重扫描即真相),`project dedupe-req-ids` 重映射与
    change_id.template 的 llman_sdd_unique_id 同受此约束;本条取代「与前代
    smallest free 有意分叉、不得合并」旧红线,退役号不复用的理由继承 issue #5 与 align-next-req-id-max-plus-one 的 design);`project migrate` 裸调用 MUST 输出总览,`--kind` MUST NOT 存在(未知选项,退出码 2)。迁移总览与 playbook 见 init-templates r100。

    场景: spec 助手产物与 migrate 三态
      假如 一个已初始化且含 r1 规则的临时仓库
      当 运行 spec new 与 next-req-id 与 project migrate 三态
      那么 skeleton 产物过单轨校验且 next-req-id 输出最大已用号加一
      而且 migrate 裸调用输出总览
      而且 --kind 为未知选项且退出码为 2

    场景: 空缺号段不被复用
      假如 一个已初始化且含 r1 与 r5 规则的临时仓库
      当 运行 spec next-req-id
      那么 输出 r6 而非复用空缺号 r2


    场景: spec new 不产生仓库根 src
      假如 一个已初始化且含 r1 规则的临时仓库
      当 运行 spec new
      那么 骨架通过单轨校验且头部无 # scope: 行
      而且 仓库根无 src/ 目录

  @req:r55
  规则: spec 助手兼容 flag
    `spec new` MUST 支持 `--force`(覆盖已存在 .feature,无 force 时已存在 MUST 报错);`spec next-req-id` MUST 支持
    `--json`(输出 {reqId})。

    场景: skeleton force 与 next-req-id json
      假如 一个已存在 spec 的临时工作区
      当 运行 spec new --force 与 spec next-req-id --json
      那么 覆盖成功且 JSON 形状正确

  @req:r89
  规则: spec unbound 未绑定需求检索
    `spec unbound [--limit N]` MUST 输出未绑定需求(无 runnable 嵌套场景的规则,与 review unbound 信号、validate 聚合 INFO 同口径),缺省 --limit 1,`--limit 0` 输出全部,`--limit N` 输出前 N 条;排序 MUST 确定性(按 capability 文件扫描序与文件内规则出现序)。limit 语义对缺省 TOON/--output human/json/compact-json 所有输出模式 MUST 一致生效。每条 MUST 含 requirement 句柄、标题、描述、capability id 与 capability 主文件的仓库根相对路径;输出 MUST 含 total/returned/remaining 与提示字段(提示引导 `--limit 0` 列出全部);非数字或负数的 `--limit` 值 MUST 以退出码 2 报 usage 错误;无未绑定需求时 MUST 输出 total 为 0 且退出码为 0。

    场景: 缺省返回一条并提示剩余
      假如 一个含未绑定需求的临时 specs 目录
      当 运行 spec unbound
      那么 unbound 输出含 "returned: 1"
      而且 unbound 输出含 "remaining: 2"
      而且 unbound 输出含 "用 --limit 0 列出全部"
      而且 退出码为 0


    场景: --limit 0 返回全部且排序确定
      假如 一个含未绑定需求的临时 specs 目录
      当 运行 spec unbound --limit 0 --json
      那么 unbound JSON 的 total 为 3 且 requirements 为 3 条
      而且 unbound JSON 的 reqId 序列恰为 "r2,r3,r4"
      而且 退出码为 0


    场景: human 输出给出剩余数与提示
      假如 一个含未绑定需求的临时 specs 目录
      当 运行 spec unbound --output human
      那么 unbound 输出含 "1 shown of 3 total"
      而且 unbound 输出含 "用 --limit 0 列出全部"
      而且 退出码为 0


    场景: 全 @skip 场景的规则计入未绑定
      假如 一个含未绑定需求的临时 specs 目录
      当 运行 spec unbound --limit 0 --json
      那么 unbound JSON 的 reqId 序列恰为 "r2,r3,r4"
      而且 退出码为 0


    场景: 无未绑定需求时 total 为 0
      假如 一个全部绑定需求的临时 specs 目录
      当 运行 spec unbound --limit 0 --json
      那么 unbound JSON 的 remaining 与 hint 为空且 total 为 0
      而且 退出码为 0

  @req:r90
  规则: 绑定计量字段与术语口径
    `list --specs` 与 `show <spec> --json` 的 morphology 计量字段 MUST 以 requirement 系命名:`requirementBoundCount`(有至少一个 runnable 嵌套场景的规则数)与 `requirementUnboundCount`(无 runnable 嵌套场景的规则数);「未绑定」全局唯一定义见 spec-grammar r9 的 ruleHasRunnableScenario(含 0 步骤但带数据行的图方言 例子: 也算绑定,这只表示规格形状写全,不表示这些行被测试执行),与 review unbound 信号、validate 聚合 INFO、spec unbound 检索 MUST 同口径;历史字段名 ruleEnforcedCount/rulePendingCount MUST 不再产出(human 形态词汇随之人读口径收敛)。

    场景: morphology 计量字段命名对账
      假如 工作目录是仓库根
      当 执行命令 "bun tests/bdd/assert/morphology-names.ts"
      那么 退出码为 0

  @req:r94
  规则: spec 助手注册表按根
    spec 助手的 rN 注册表(next-req-id/add-req/skeleton/resolve-req)MUST 以当前实例根(cwd 或 --directory 解析)为扫描根,各根注册表独立、跨根不保证唯一;max+1 取号语义不变。

    场景: 子根取号只扫子根注册表
      假如 一个子根含 r5 规则的临时仓库
      当 运行 spec next-req-id 于子根
      那么 输出 r6 而非根部空缺号

  @req:r105
  规则: spec transitions 只读内省输出契约
    llman-sdd spec transitions MUST 为零参数只读子命令:输出图方言校验的判定细节,内容 MUST 含 locale 锁定列族(zh-Hans 为 当前/触发/目标 与 当前步骤/分支/下一步、流程图可选 验证、节点表 引用;无英文别名)、显式白名单 tag `@flow/@state/@nodes/@decision_table`(无嗅探、无后门跳过 tag)、E1–E4/N1–N6/D/A 门禁清单;内容常量 MUST 由 core 单一事实源导出,输出为人读格式。输出 MUST 在列族之前说明：本命令只打印图怎么校验，不导出任何一张表的边；validate 通过只说明表格结构合法，不说明代码按表执行。MUST NOT 输出旧词 @transitions/@states/@no-transitions/@ignore/@decision/from/event/to/guard/子机/网关/细化/初始状态,MUST NOT 把英文列名列为合法别名。

    场景: spec-transitions-introspection
      假如 一个可用的工作区
      当 运行 spec transitions
      那么 退出码为 0 且输出含 当前 触发 目标、@flow @state @nodes @decision_table 及四道门禁标识
      而且 输出不含 @transitions 与 @states 与 @ignore 与 from 与 初始状态
      而且 输出说明本命令不导出边且结构合法不等于代码按表执行

  @req:r225
  规则: 锚点生成、幂等注入与场景重命名同步契约
    `spec` 写侧助手 MUST 与 `validate --anchors` 及 `studio drift` 共用 `packages/core/src/spec/` 下的唯一锚点语法与扫描内核，提供从编写、注入到场景重命名改写的闭环工具：
    1. **新建场景即时输出锚点**：`llman-sdd spec add-scenario` 新增可选 `--emit-anchor` 旗标；追加场景成功后 MUST 输出可直接粘贴的规范锚点片段（无空格场景名输出 `@llmanspec:req:rN#<场景名>`，含空格场景名自动双引号包裹为 `@llmanspec:req:rN#"<场景名>"`）。
    2. **幂等注入与片段输出**：新增 `llman-sdd spec anchor add <req> [--scene <标题>] [--file <path>]`；校验目标 `req`（及可选 `scene`）存在于当前实例规格后，未传 `--file` 时仅输出规范注释片段；传入 `--file` 时按文件扩展名选择注释前缀幂等写入（目标文件已含相同锚点时零改动放行；`.json` 等无注释格式 MUST 拒绝；目标 MUST 位于工作区内，符号链接 MUST 解析到真实路径后再校验；写入 MUST 经临时文件 + rename 原子落盘并保留原文件权限位；`.md`/`.astro` MUST 在 YAML frontmatter 之后插入，`<?xml?>`/`<?php` 等 prologue 之后插入，带 shebang 的 PHP 文件 MUST 在 `<?php` 之后插入，frontmatter 未闭合时 MUST 拒绝；`.md` 围栏/行内代码示例不参与幂等判定；`spec add-scenario --emit-anchor` 与 `spec anchor add --scene` 对含双引号或换行的场景名 MUST 前置拒绝，MUST NOT 先写规格再失败）。
    3. **场景重命名原子同步**：新增 `llman-sdd spec anchor sync --since <ref> [--dry-run] [--map <old=new>]`，对比 `<ref>` 与当前工作树规格 diff 中同 `@req` 下的场景标题变化，将全仓命中旧标题的代码锚点改写为新标题；嵌套实例根 MUST 以仓库根为基准解析历史规格路径。同 `@req` 下恰为单删单增时自动配对改写；存在显式 `--map` 时该 `req` MUST 仅按映射改写，无 `reqId` 的 `--map` MUST 仅作用于旧场景确已删除的 `req`，重复、跨形态重复或空映射 MUST 以用法错误拒绝；未映射旧场景不改写并提示 `removed`；多删多增产生配对歧义时 MUST 标为 `ambiguous` 跳过并提示使用 `--map`；传入 `--dry-run` 时 MUST 零写盘并输出待改清单；同行多个锚点 MUST 一次性替换，MUST NOT 因顺序改写产生二次命中。

    @flow
    场景大纲: 代码锚点全生命周期闭环主流程
      例子:
        | 当前步骤 | 分支 | 下一步 | 执行方 | 验证 |
        | [开始] | 新建或修改规格 | 产出或注入锚点 | CLI | @req:r225 |
        | 产出或注入锚点 | 锚点已落码 | 共享锚点扫描内核 | Core | @req:r225 |
        | 产出或注入锚点 | 场景标题重命名 | spec anchor sync 配对改写 | CLI | @req:r225 |
        | spec anchor sync 配对改写 | dry-run 或完成改写 | 共享锚点扫描内核 | Core | @req:r225 |
        | 共享锚点扫描内核 | 全仓门禁校验 | validate --anchors 判定 | CLI | @req:r224 |
        | 共享锚点扫描内核 | 变更切片对账 | studio drift 切片输出 | CLI | @req:r149 |
        | validate --anchors 判定 | 通过或仅 WARNING | [结束:校验放行] | CLI | @req:r224 |
        | validate --anchors 判定 | strict 下存在悬空或畸形 | [结束:门禁阻断] | CLI | @req:r224 |
        | studio drift 切片输出 | 输出最小影响切片 | [结束:校验放行] | CLI | @req:r149 |

    @nodes
    场景大纲: 代码锚点全生命周期节点说明
      例子:
        | 节点 | 类型 | 引用 | 执行方 | 人类说明 |
        | [开始] | | | CLI | 开发者或 Agent 维护规格与源码锚点绑定 |
        | 产出或注入锚点 | 判断 | | CLI | 经 spec add-scenario --emit-anchor 或 spec anchor add 生成或幂等写入锚点 |
        | spec anchor sync 配对改写 | | | CLI | 依据同 req 规格 diff 或显式 --map 原子改写旧场景标题锚点（判定见 @req:r225 决策表） |
        | 共享锚点扫描内核 | 判断 | | Core | 共享锚点语法与扫描内核（零 I/O、按扩展名识别注释、字符串感知与唯一需求引用解析） |
        | validate --anchors 判定 | 判断 | | CLI | 全仓比对 req 注册表与场景索引并按 strict 决定退出码（判定见 @req:r224 决策表） |
        | studio drift 切片输出 | | | CLI | 按 git diff hunk 交集打包最小规格影响切片（契约见 @req:r149） |
        | [结束:校验放行] | | | CLI | 锚点有效、默认 WARNING 放行或切片生成完成 |
        | [结束:门禁阻断] | | | CLI | strict 模式下存在畸形或悬空锚点，返回非零退出码 |

    @decision_table
    场景大纲: spec anchor sync 场景重命名配对决策表
      例子:
        | 同 req 下规格 diff 形态 | 显式 --map 覆盖 | 写入模式 | 同步动作 |
        | 1 删 1 增 | 否 | --dry-run | 输出自动配对待改清单，零写盘 |
        | 1 删 1 增 | 否 | 实写 | 原子改写全仓旧标题锚点为新标题 |
        | 多删多增 | 否 | * | 标为 ambiguous 跳过并提示使用 --map，零误改 |
        | 1 删多增 | 否 | * | 标为 ambiguous 跳过并提示使用 --map，零误改 |
        | 多删 1 增 | 否 | * | 标为 ambiguous 跳过并提示使用 --map，零误改 |
        | 仅删场景（无新增） | 否 | * | 标为 removed 不改写，交由 validate --anchors 告警 |
        | 任意形态 | 是 | --dry-run | 仅按 --map 映射输出待改清单，零写盘；未映射旧场景提示 removed |
        | 任意形态 | 是 | 实写 | 仅按 --map 映射原子改写匹配锚点；未映射旧场景不改写并提示 removed |
        | 任意形态 | 是 | 重复或空映射 | 用法错误，退出码 2 |
