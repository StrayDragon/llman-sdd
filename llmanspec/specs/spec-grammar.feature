# language: zh-CN
# purpose: 定义 .feature 单轨解析的语言兜底链、头注释契约、标签分层语义、场景大纲展开与全局 rN 注册表。

功能: spec-grammar

  @req:r7
  规则: 解析语言兜底链
    .feature 解析 MUST 以 en 匹配器起步(`# language:` 头自动生效),失败后 MUST 回退 zh-CN 匹配器再试,仍失败才报错。config locale
    MUST 先按 init-templates r18 归一为内置默认 zh-Hans(未知取值同样归一),归一值 zh-Hans MUST 映射为 gherkin 语言代码
    zh-CN;`spec new` 生成的 `# language:` 头 MUST 经该映射派生(不得另行硬编码),故 `spec new` 恒产出 zh-CN 方言骨架。

    场景: 语言兜底链与 locale 映射
      假如 一个无语言头使用中文关键字的 feature 内容
      当 依次以 en 与 zh-CN 匹配器解析该内容
      那么 en 起步失败回退 zh-CN 解析成功
      而且 纯 en 内容以 en 匹配器起步成功
      而且 双匹配器均失败才报错
      而且 locale 归一为 zh-Hans 后映射为 zh-CN


    场景: skeleton 语言头经映射派生
      假如 一个 locale 为 zh-Hans 的已初始化临时仓库
      当 运行 spec new demo-cap
      那么 生成的 spec 首行为 "# language: zh-CN" 且规则体使用中文
      当 在 locale 为 fr 的已初始化临时仓库运行 spec new demo-cap
      那么 生成的 spec 首行为 "# language: zh-CN"（未知 locale 归一为 zh-Hans）

  @req:r8
  规则: 头注释契约
    每个 capability .feature 的头注释区(连续 `#` 行,至首个非 `#` 行止)MUST 含 `# purpose:` 且非空;其构成
    CapabilityDoc 头部的唯一结构化字段 `purpose`,缺失或空 MUST 报错。`# language:` 仍按 Gherkin 方言头处理。历史或未知的头注释行(含 `# capability:`、`# scope:`、`# reviewed-through:`)MUST
    按普通注释解析:不进 CapabilityHeader、不报错、不参与任何校验。

    场景: 缺 purpose 头注释报错
      假如 一个缺失 purpose 头注释的 feature 内容
      当 解析该 feature
      那么 错误报告缺失 purpose 头注释

    场景: 历史头注释行按普通注释解析
      假如 一个头注释区含 `# capability:` 与 `# scope:` 与 `# reviewed-through:` 行的 feature 内容
      当 解析该 feature
      那么 解析成功且 CapabilityHeader 仅含 purpose
      而且 不产生任何 issue

  @req:r101
  规则: spec id 全局分配与消歧
    在单个 `llmanspec/specs/` 实例内,discover 全部 `.feature` 后 MUST 为每文件分配 spec id(与 CLI 参数 `show`/`validate`/`spec add-req` 的 capability 同名)。设 `rel` 为相对 specs 根的
    路径、`stem` 为文件名去 `.feature`、`parts` 为 `rel` 按 `/` 分段。偏好 id `preferred` MUST 按:单段 `rel` 时 `preferred=stem`;恰好两段且 `parts[0]===stem` 时
    `preferred=stem`;否则 `preferred` 为 `rel` 去 `.feature`。若某 `preferred` 在实例内仅出现一次,该文件 spec id MUST 等于 `preferred`;若某 `preferred` 被多个文件共用,这些文件 spec id MUST 各等于其 `rel` 去
    `.feature`。分配完成后若两文件 spec id 相同 MUST 报错。扁平与目录式 `.feature` 可混搭;消费方 MUST 通过 discover+assign 读取 spec id,MUST NOT 再读 `# capability:` 头。

    场景: 扁平与目录主文件短 id
      假如 一个含扁平 cli 与目录式 auth/auth 的 specs 目录
      当 分配全部 spec id
      那么 cli 与 auth 的 spec id 分别为 cli 与 auth

    场景: preferred 撞名时改用相对路径 id
      假如 一个含 cli.feature 与 legacy/cli.feature 的 specs 目录
      当 分配全部 spec id
      那么 两文件 spec id 分别为 cli 与 legacy/cli

    场景: 功能标题必须等于 spec id
      假如 一个功能标题与分配 spec id 不一致的 specs 目录
      当 对 specId分配 运行 specs 校验
      那么 涉事 capability 被判 FAIL 且含功能标题不一致 ERROR

  @req:r9
  规则: 原生分层解析语义
    .feature MUST 按 功能→规则→场景 原生分层解析:`规则:` 块的标题与描述(自由文本)+ `@req:<id>` 句柄(块头标签)进 RuleIR,
    块内嵌套 `场景:` 进该规则的 scenarios(步骤原样);不在任何 `规则:` 内的顶层 `场景:` 为功能级示例(Gherkin 原生允许,无规则句柄、
    不参与规则统计;官方解析器下首个 `规则:` 之后的顶层场景会被并入该规则,即其功能级归属);规则描述 MUST/SHALL 词不强制。
    历史标签 `@human/@rule/@executable/@manual` 惰性——解析不赋予语义、不报错,且不再提供迁移命令。
    历史标签与任意未知 tag 同权:`ScenarioIR.tags`/`RuleIR.tags` MUST 原样保留它们,解析器 MUST NOT 对历史角色 tag 做特殊前缀过滤。
    「绑定/未绑定」判定(与 review unbound 信号、validate 聚合 INFO、list/show morphology 及 spec unbound 检索同口径)由
    spec/ir 导出的 ruleHasRunnableScenario 统一承载:bound = 规则含至少一个 runnable 嵌套场景(非 @skip/@experimental,且 stepCount>0 或该场景挂图方言 tag 且 例子: 至少一行数据),
    unbound = 无;消费方 MUST NOT 散落该口径,单一口径定义见 spec-authoring r90。
    图方言 0 步且带数据行算 bound MUST 仅表示规格形状写全,MUST NOT 被解释为这些行已被测试执行。

    场景: 中文 feature 解析为 IR
      假如 一个使用中文关键字的 feature 内容
      当 解析该 feature
      那么 IR 含带描述与嵌套场景的规则块且 req 句柄为 r9
      而且 该规则块内嵌套场景步骤按关键字保留


    场景: 历史标签惰性与原生结构
      假如 一个含 `规则:` 块与嵌套场景、且带历史 @human/@executable 标签的 feature 内容
      当 解析该 feature
      那么 解析不报标签语义错误
      而且 规则块与其嵌套场景按结构进入 IR
      而且 历史角色标签原样透传到 tags

  @req:r10
  规则: 全局 rN 注册表
    跨全部 specs 的 @req:rN MUST 构成全局唯一注册表;重复 id(同一文件内多条规则共用或跨文件,按携带该 id 的规则条数 > 1 判定)MUST 被报告且报告 MUST 含每个出现位置(文件与文件内规则)。
    `@req:` 句柄的 id MUST 匹配唯一常量 `REQ_ID_RE = /^r\d+$/`;`demo-r1`、`rTODO` 等非 `rN` 形态 MUST NOT 被当作合法句柄,按普通未知 tag 透传。

    场景: 重复 req id 被发现
      假如 两个 spec 文件都含 @req:r99 标签
      当 构建全局注册表
      那么 报告包含重复对 r99

    场景: 同文件内重复 req id 被发现
      假如 一个 spec 文件的两条规则都挂 @req:r99 标签
      当 构建全局注册表
      那么 报告包含重复对 r99 且两个出现位于同一文件

  @req:r65
  规则: 迁移保留规则场景自身步骤
    原生迁移渲染规则块时,legacy 规则场景(@req + @rule/@human)自身解析出的验收步骤 MUST 合成为该规则块内的自动嵌套 `场景: 验收示例`(紧跟描述行之后、既有归属验收之前),步骤关键字与文本 MUST 原样保留,不得静默丢弃;该自动嵌套场景 MUST 计入迁移摘要的 scenario 计数。带 @skip 的规则场景,其自动嵌套场景 MUST 继承 @skip。

    场景: 描述与步骤同体的规则场景迁移保留步骤
      假如 一个「描述与验收步骤同体」的 zh-CN legacy feature 内容
      当 迁移该 feature 为原生格式
      那么 迁移产物为含自动嵌套场景的规则块且步骤关键字序列原样保留
      而且 迁移产物以官方解析器解析无错误
      而且 摘要计数含该自动嵌套场景

    场景: 带 @skip 的同体规则场景迁移继承跳过
      假如 一个带 @skip 的「描述与验收步骤同体」legacy feature 内容
      当 迁移该 feature 为原生格式
      那么 自动嵌套场景带 @skip 标签

  @req:r88
  规则: 迁移输出方言一致并强制解析自检
    原生迁移的产物 MUST 与源 feature 的解析方言一致(方言按统一口径判定:文件 `# language:` 头注释优先,无头内容经语言兜底链自动发现,仍不可判时兜底英文),规则/场景块关键字 MUST 取自该方言在官方 gherkin 词表(@cucumber/gherkin dialects)中的合法关键字,且 MUST 确定性选取:过滤 `* ` 星号步后优先首个本地文字(非 ASCII)同义词、否则取首个——zh-CN 源输出 `规则:`/`场景:`、en 源输出 `Rule:`/`Scenario:` 不得漂移;自动嵌套验收场景标题维持本地化(验收示例 / Acceptance example),preamble 原样保留。迁移完成前 MUST 以官方解析器对产物做解析自检,自检失败 MUST 返回错误而非产出内容,不得产出不可解析的内容。该方言判定 MUST 只取决于源 feature 内容与其 `# language:` 头,MUST NOT 受工作区 config locale 归一(init-templates r18)影响:en 源迁移产物 MUST 保持 en 关键字。

    场景: en 方言 legacy 迁移保持方言一致
      假如 一个 `# language: en` 的「描述与步骤同体」legacy feature 内容
      当 迁移该 feature 为原生格式
      那么 迁移产物使用 en 关键字且以 en 解析器解析无错误
      而且 自动嵌套验收场景标题为 Acceptance example

    场景: zh-CN 方言迁移输出保持中文关键字
      假如 一个 zh-CN 的两体 legacy feature 内容(规则场景与归属验收分离)
      当 迁移该 feature 为原生格式
      那么 迁移产物仍使用中文关键字且解析无错误

    场景: 官方词表跨方言迁移
      假如 一个 `# language: fr` 的 legacy feature 内容
      当 迁移该 feature 为原生格式
      那么 迁移产物使用官方 fr 词表关键字且解析无错误

  @req:r103
  规则: 原生 Gherkin 场景大纲与例子表解析及行展开
    parseCapability MUST 将原生 Gherkin 场景大纲(Scenario Outline)及其例子(Examples)表解析入 ScenarioIR.examples(含 headers 与 rows,不引入任何额外 Tag 字段);空例子表(0 数据行)的场景大纲 MUST 判定为非 runnable;BDD runner MUST 按例子表逐行替换步骤与 DocString 中的 <col> 占位符并作为独立用例执行。


    场景: 场景大纲与例子表进入 IR 且空表不计入 runnable
      假如 一个含带例子表的场景大纲与空例子表场景大纲的中文 feature 内容
      当 解析该包含场景大纲的 feature
      那么 ScenarioIR 保留 examples 表头与行数据且空例子表场景 runnable 为 false
