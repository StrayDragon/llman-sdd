# language: zh-CN
# purpose: 定义 specs 校验引擎的判定规则域、报告行格式与 BDD 检查退出码语义。

功能: validation

  @req:r11
  规则: 判定聚合与报告行格式
    校验 MUST 按 capability 聚合判定:任一 ERROR 即 `FAIL spec/<capability>`,否则 `OK spec/<capability>`;报告 MUST 以
    `Totals: N passed, M failed (K items)` 收尾;存在 FAIL 时进程退出码 MUST 非零。

    场景: 报告行聚合与退出码
      假如 一个含种子缺陷 spec 的临时仓库
      当 在该仓库运行 validate --specs --output human
      那么 stdout 符合正则 "FAIL spec/[a-z-]+"
      而且 stdout 符合正则 "OK spec/"
      而且 stdout 符合正则 "Totals: \d+ passed, \d+ failed \(\d+ items\)"
      而且 退出码为 1

  @req:r12
  规则: 规则域(种子缺陷判定)
    缺或空 `# purpose:` 头注释 MUST 判 ERROR;分配后的 spec id 与 `功能:` 标题不一致 MUST 判 ERROR;分配完成后重复的 spec id MUST 判 ERROR;每条 `规则:` MUST 携带全局唯一的 @req:<id> 句柄(缺失或重复——同一文件内多条规则
    共用或跨 capability——MUST 判 ERROR);不含任何 `规则:` 的 capability MUST 判 ERROR;顶层 `场景:`(Gherkin 功能级示例,无规则句柄)不告警、不参与规则统计;无 runnable
    嵌套场景的 `规则:`(0 场景或嵌套场景全部带 @skip/@experimental)MUST 输出聚合计数 INFO(按 capability 一条,不逐条爆炸,`--include-info` 可见);规则描述为自由文本
    (MUST/SHALL 词不强制);历史标签 `@human/@rule/@executable/@manual` 解析惰性、不再承载语义,且不再提供迁移命令。全局重复 req_id(同文件内或跨文件,按携带该 id 的规则条数 > 1 判定)MUST 对每个涉事 capability 判 ERROR;
    spec id 的分配(前缀剥除)MUST 路径形态无关:同一 .feature 文件无论以绝对或相对路径装载,分配的 spec id 一致
    (specs 树内相对位置命名),调用方以绝对路径装载时 MUST NOT 退化出全路径 id。

    场景: 种子缺陷被判 FAIL
      假如 一个含缺 @req 与重复 req_id 缺陷的 specs 目录
      当 运行 specs 校验
      那么 FAIL 集合恰为缺 @req 与重复 req_id 涉事的 capability
      而且 退出码非零

    场景: 同文件内重复 req_id 判 ERROR
      假如 一个单 capability 文件内两条规则挂同一 @req 的 specs 目录
      当 运行 specs 校验
      那么 FAIL 集合恰为该 capability
      而且 退出码非零


    场景: 种子缺陷逐类判定
      假如 一个每类种子缺陷各占一个 capability 的临时仓库
      当 运行 validate --specs --json
      那么 缺 purpose 头、功能标题与 spec id 不一致、缺 @req、重复 req_id 与零规则 capability 各 capability 均 valid 为 false 且各含对应 ERROR
      而且 退出码非零

    场景: 绝对路径装载的 id 推导与标题匹配
      假如 一个标题与基名一致的合法 specs 目录
      当 以绝对根路径装载各 .feature 并运行 specs 校验
      那么 各 capability 均 valid 为 true 且无 spec id 失配 ERROR

  @req:r63
  规则: validate 完整性 WARNING(已绑定 change)
    stage=full 的已绑定 change 若 live specs 未 landed 且 `needs_specs_change` 不为 false,MUST 报带 skill 引导的
    WARNING(path `proposal.md`):指引在绑定分支编辑并提交 live specs(llman-sdd-propose)、MUST NOT 建议对已 attach 的
    change 重跑 change start、实施入门 MUST 表述为 `llman-sdd show <id>` 的 specs-landed 门通过(llman-sdd-apply),MUST
    NOT 以 readyToImplement=true 作为 apply 入门条件(readyToImplement 是 verify/finalize 的完成信号);默认分支上存在
    `llmanspec/specs/` 未提交脏改动时,validate MUST 报 WARNING 指引切到绑定分支再编辑(工作区级,每次调用至多一次);两条 WARNING
    缺省不阻断,`--strict` 按既有升级语义处理。

    场景: 完整性 WARNING 与脏 specs 警告
      假如 一个 stage=full 已绑定但 specs 未 landed 的临时仓库
      当 对该 change 运行 validate --json
      那么 输出含 specs not landed WARNING 且带 llman-sdd-propose 引导
      而且 不建议重跑 change start
      而且 引导以 specs-landed 门为 apply 入门且不含 "readyToImplement=true"
      当 切回默认分支并弄脏 llmanspec/specs 后再次运行 validate
      那么 输出含工作区级脏 specs WARNING


    场景: 完整性 WARNING 在 strict 下升级
      假如 一个 stage=full 已绑定但 specs 未 landed 的临时仓库
      当 对该 change 运行 validate --json --strict
      那么 specs not landed 条目级别为 ERROR 且退出码非零

  @req:r64
  规则: proposal frontmatter 合法字段集
    proposal frontmatter 合法字段 MUST 为 depends_on/blocks/branch/base_branch/base_sha/needs_specs_change/title
    七个;合法集外字段(如 status/priority/author)MUST 报 ERROR 且错误消息 MUST 列出该字段名与合法字段集;title 的必填与占位约束见 @req:r99;`changes/archive/` 下的
    proposal MUST 免检;stage MUST 由磁盘工件与绑定实时推断,MUST NOT 引入任何 frontmatter 字段影响 stage。

    场景: frontmatter 非法字段被拒
      假如 一个 proposal frontmatter 含未知字段 "status" 的临时仓库
      当 对该 change 运行 validate --output human
      那么 输出含未知字段 "status" 与合法字段集提示
      当 把 frontmatter 改写为七个合法字段后再次运行 validate
      那么 退出码为 0


    场景: 归档 proposal 免检
      假如 一个 changes/archive 下 proposal 含未知字段 "status" 的临时仓库
      当 运行 validate --changes --json
      那么 输出不含 unknown field 相关 issue

  @req:r32
  规则: INFO 级 issue 缺省过滤
    `validate` 的 issues 输出(文本与 `--json` 同口径)缺省 MUST 仅含 WARNING 及以上级别,INFO 级 issue(如 pending 规则提示)MUST
    NOT 出现;`--include-info` MUST 恢复完整 issues;级别过滤 MUST NOT 影响 valid 判定、summary 计数口径与退出码。

    场景: INFO 过滤与恢复
      假如 一个含 pending 规则的有效 spec 工作区
      当 运行 validate --all --json 与 validate --all --json --include-info
      那么 缺省输出不含 INFO 级 issue 且 include-info 输出含 INFO 级 issue
      而且 两次运行的 valid 判定与退出码一致

  @req:r13
  规则: spec 验证命令执行与 check 旗标
    配置了非空 `specs.check_command`(含经旧 `bdd.check_command` 兼容提升的等价配置)时,`validate` 的目标集含 spec 即 MUST 缺省跳过该 harness 执行(仅结构/状态门),`--check`
    MUST 显式执行已配置的 `check_command` 与 `check_dangling_bdd_command`(反向语义见 @req:r181);二者均未配置时显式 `--check` MUST 追加 INFO 提示其无效且 MUST NOT 执行任何命令;环境变量
    `LLMAN_SDD_HARNESS_ACTIVE=1` 存在时 MUST NOT 执行并 MUST 为每个 spec 条目追加 INFO(嵌套调用守卫),harness 子进程 MUST
    继承该变量;review 的校验 sweep 与 show 的 validate 门 MUST NOT 执行 harness;finalize/archive 的预合并验收由
    change-lifecycle r81 与 r182 规定,本条不再禁止收口执行;`specs.framework` 派生的缺省命令 MUST NOT 被执行;CLI help 与模板文案 MUST 与该语义一致。

    场景: 配置 check_command 时缺省跳过且 check 显式执行
      假如 一个含两个 capability 且 check_command 无占位符并写标记文件的临时仓库
      当 运行 validate --specs
      那么 标记文件不存在
      当 运行 validate --specs --check
      那么 标记文件恰有 1 行
      当 运行 validate --help
      那么 help 文案说明缺省跳过 harness 且 --check 显式执行


    场景: 嵌套调用守卫
      假如 一个含两个 capability 且 check_command 无占位符并写标记文件的临时仓库
      当 在设置 LLMAN_SDD_HARNESS_ACTIVE=1 的环境下运行 validate --specs --check --json --include-info
      那么 标记文件不存在
      而且 输出含 "nested invocation" 的 INFO


    场景: 未配置 check_command 时 check 无效提示
      假如 一个含有效 specs 的临时仓库
      当 运行 validate --specs --check --json --include-info
      那么 输出含 "--check has no effect" 的 INFO
      而且 退出码为 0


    场景: review 与 show 不执行 harness
      假如 一个含两个 capability 且 check_command 无占位符并写标记文件的临时仓库
      当 运行 review 与 show 任一 capability
      那么 标记文件不存在

  @req:r47
  规则: validate 目标与模式 flag
    `validate` MUST 支持位置参数 `[item]`(spec id 或 change id 自动消歧)、`--all`(全部 changes 与 specs)、
    `--changes`/`--specs`(限定域)、`--type change|spec`(强制消歧)、`--stage draft|designed|planned|full`(change
    域按前代产物语义判门:designed 需 design.md、planned 需 design.md+tasks.md、full 另需 tasks.md)、`--strict`(WARNING
    按前代范围升级为 ERROR 并影响退出)与 `--json`/`--compact-json`(输出
    items[].{id,type,valid,issues[].{level,path,message}},summary{items,passed,failed},version
    的既定结构);`--specs` 旧 no-op 标记 MUST 废除,域限定语义由 `--changes`/`--specs` 承担;`validate` MUST 支持
    `--output <toon|json|compact-json|human>` 且缺省输出 TOON(items 与 json 同载荷),`--output human` 输出前代人读报告行(含
    Totals 收尾与 Next steps 引导),Next steps 引导 MUST 仅出现在 human 模式,stderr 错误摘要(`Error: validation failed`、
    阶段强制缺失行)不随输出格式变化。

    场景: validate 目标消歧与阶段门
      假如 一个含 specs 与已绑定 change 的临时仓库
      当 运行 validate --stage full 指向 draft 阶段 change
      那么 退出码非零且按产物报阶段强制缺失(前代语义)


    场景: 输出模式缺省 TOON 且 human与json分流
      假如 一个全部 specs 结构合格的临时仓库
      当 运行 validate --specs
      那么 stdout 为 TOON 且退出码为 0
      当 运行 validate --specs --output human
      那么 stdout 含 Totals 收尾且不含 "Next steps"
      当 运行 validate --specs --output json
      那么 stdout 为含 items、summary 与 version 的 JSON 且不含 "Next steps"


    场景: 同名 spec 与 change 以 --type 消歧
      假如 一个同时存在名为 "dual" 的 spec 与 change 的临时仓库
      当 运行 validate dual --type change --json
      那么 items 仅含 type 为 change 的条目
      当 运行 validate dual --type spec --json
      那么 items 仅含 type 为 spec 的条目

  @req:r48
  规则: specs.check_command 占位符与结果映射
    `specs.check_command`(经旧 `bdd.check_command` 兼容提升等价生效)MUST 支持 `{feature_path}`(capability 主 .feature 文件的仓库根相对路径,扁平或目录式布局)、
    `{feature_dir}`(该文件的父目录)与 `{feature_name}`(capability id)占位符,并 MUST 按待校验 capability 逐项替换后执行;同一次
    validate 内展开后相同的命令串 MUST 至多执行一次(无占位符即整批一次,batch-once);执行 cwd MUST 为项目根;退出码 0 MUST 对该 capability 产出
    INFO,非零 MUST 产出 ERROR(消息含退出码与展开后的命令)并使该 capability FAIL,无法启动 MUST 产出 ERROR;复用缓存结果时 MUST 保持原判定级别。

    场景: 占位符按 capability 逐项执行
      假如 一个含两个 capability 且 check_command 按 feature_name 写标记文件的临时仓库
      当 运行 validate --specs --check
      那么 标记文件行集合等于全部 capability id
      而且 退出码为 0


    场景: 无占位符整批只执行一次
      假如 一个含两个 capability 且 check_command 无占位符并写标记文件的临时仓库
      当 运行 validate --specs --check
      那么 标记文件恰有 1 行


    场景: harness 失败映射为 capability FAIL
      假如 一个含两个 capability 且 check_command 以退出码 3 失败的临时仓库
      当 运行 validate --specs --check --json
      那么 每个 spec 条目 valid 为 false 且含 "spec check failed (exit 3)" 的 ERROR
      而且 退出码非零

  @req:r78
  规则: tasks.md 收口伪任务 WARNING
    校验活跃 change(归档不回溯)的 tasks.md 未勾选任务标题时,去掉 `T<n>[a-z]?:`
    编号前缀后若以收口动词开头(`/^(收口|归档|finalize\b|archive\b)/` 匹配首 token,只看开头),MUST 报 WARNING(path `tasks`),文案
    MUST 含 `finalize is a pipeline step` 且指明收口任务是流水线步骤、应从 tasks.md 移除(finalize/archive
    的任务门要求全部任务已勾);仅以收口为对象但非收口步骤的任务标题(如以「修复 finalize 任务门」开头)MUST NOT 触发;`--strict` 下按既有 WARNING 升级语义处理。

    场景: 收口伪任务触发 WARNING 且不改退出码
      假如 一个已绑定且含未勾选任务「- [ ] T6: 收口——finalize」的临时仓库
      当 对该 change 运行 validate --json
      那么 输出含 path 为 tasks 的 WARNING 且含 "finalize is a pipeline step"
      而且 退出码不因该 WARNING 变化(非 strict)


    场景: 以收口为对象的任务不触发 WARNING
      假如 一个已绑定且含未勾选任务「- [ ] T3: 修复 finalize 任务门」的临时仓库
      当 对该 change 运行 validate --json
      那么 输出不含 "finalize is a pipeline step"

  @req:r73
  规则: frontmatter 依赖引用解析与单一解析口径
    proposal frontmatter 的 `depends_on` 与 `blocks` 每项 MUST 命中活跃 change(叶子目录名)、`changes/archive/`
    下目录名精确为 `<YYYY-MM-DD>-<id>` 的归档条目或 `changes/archive/` 下平铺冻结卡 `<YYYY-MM-DD>-<id>.yaml`(以文件名去 `.yaml`
    后缀并取日期前缀之后部分精确匹配 id),均未命中 MUST 报 ERROR(消息含 `references unknown change: <id>`),命中归档或平铺卡 MUST NOT 产出
    issue;`changes/archive/` 目录是否存在 MUST NOT 影响该判定;frontmatter 块 MUST 以单一口径切分(首行 `---`,闭合为独占一行的
    `---`,其后为换行或文件结束),依赖、绑定与 `needs_specs_change` 的读取 MUST 共用该口径;`needs_specs_change` MUST 仅从
    frontmatter 读取,正文同名文本 MUST NOT 影响判定。

    场景: 未知依赖与平铺卡依赖解析
      假如 一个含归档目录 "2026-01-01-other" 与平铺冻结卡 "2026-01-02-flat.yaml" 的临时仓库
      当 对 depends_on 为 "ghost" 的 change 运行 validate --json
      那么 输出含 "references unknown change: ghost" 的 ERROR
      当 对 depends_on 为 "other" 的 change 运行 validate --json
      那么 该 change 无依赖相关 issue
      当 对 depends_on 为 "flat" 的 change 运行 validate --json
      那么 该 change 无依赖相关 issue


    场景: 正文同名文本不影响 needs_specs_change
      假如 一个 stage=full 已绑定但 specs 未 landed 且正文含 "needs_specs_change: false" 的临时仓库
      当 对该 change 运行 validate --json
      那么 输出含 specs not landed WARNING 且带 llman-sdd-propose 引导

  @req:r87
  规则: change id 全局唯一性门禁
    validate MUST 枚举活跃 change id(叶子目录名)、归档目录 `<YYYY-MM-DD>-<id>` 与平铺冻结卡 `<YYYY-MM-DD>-<id>.yaml` 拆解出的
    id,任一 id 同时以活跃与归档/冻结形态存在或重复出现于归档/冻结集合 MUST 报 ERROR(消息含 `duplicate change id: <id>`);仅活跃存在 MUST NOT
    产出 issue。

    场景: 活跃与冻结 id 冲突报错
      假如 一个含活跃 change "demo" 与归档目录 "2026-01-01-demo" 的临时仓库
      当 运行 validate --changes --json
      那么 输出含 "duplicate change id: demo" 的 ERROR
      假如 一个仅含活跃 change "demo" 的临时仓库
      当 运行 validate --changes --json
      那么 输出不含 "duplicate change id"

  @req:r74
  规则: 用户输出不含内部需求编号
    `validate` 与 `change` 各子命令写到 stdout/stderr 的文案 MUST NOT 含内部需求编号引用(形如 `(r111)`、
    `(sdd-workflow r29 …)`、`spec-format r133`);同一 git 门在不同子命令间 MUST 使用同一文案族(detached HEAD、非绑定分支、默认分支、
    脏工作树),文案 MUST 含子命令名。

    场景: 失败路径输出无内部编号且文案族一致
      假如 一个已完成 start 并在特性分支有新提交的临时仓库
      当 依次触发非法 change_id.pattern、不存在的 attach --base、detached HEAD 与非绑定分支 finalize 四条失败路径
      那么 四次输出均不含内部需求编号
      而且 detached HEAD 与非绑定分支的报错分别含 "refuses a detached HEAD" 与 "must run on the bound branch"
  @req:r91
  规则: 根发现与 validate 双粒度
    多根枚举:llman-sdd MUST 从 git 根(或 `--directory <path>` 指定起点)按约定自动发现全部有效 llmanspec 根(以 config.yaml 或 specs/
    判定,深度受 --max-scan-depth 约束,排除 node_modules/target/.git),git 根自身的 llmanspec 恒为第 0 号根。单根解析:各命令以
    `--directory <path>` 或进程当前工作目录为起点,自起点向上取最近有效实例,该契约与只读命令接入见 cli 域 @req:r109;仅发现单根时
    所有命令输出 MUST 与单根时代逐字节一致。validate --specs 双粒度共用同一算子:逐根(缺省 cwd 语义,--directory <path> 固定发现起点)
    与聚合(--all-roots 对每个发现根执行同一套结构校验与该根 config 的 check_command batch-once,结果按根分组,单根输出形状零漂移);
    聚合退出码 MUST 为任一根红即红,缺省 MUST NOT 自动聚合。聚合报告的观测覆盖面 MUST 含 change id 粒度(叶目录名与归档 dated id),
    MUST NOT 仅限 specs 粒度(逐根结构校验仍为 specs 粒度,change 粒度经下述观测段呈现);聚合报告 MUST 携带跨根同号观测段 `crossRootCollisions[]`,每条为 {namespace: spec|req|change,
    value, roots[]},确定性排序(先 namespace 后 value,roots 按根相对路径序),并在 summary 以 crossRootCollisions 字段给出计数;
    human 形态 MUST 在该段尾附一行指向 `--directory` 的处置指引,machine 形态 MUST NOT 携带该行;观测段 MUST NOT 影响退出码。
    仅发现单根时 MUST NOT 产出该字段(不是空数组),以守住单根逐字节一致铁律。

    场景: 聚合模式按根执行
      假如 一个含根与子根双 llmanspec 的临时仓库
      当 运行 validate --specs --all-roots
      那么 聚合输出按根分组且两根各执行一次

    场景: 聚合退出码任一根红即红
      假如 一个子根 check_command 失败的临时仓库
      当 运行 validate --specs --all-roots --check
      那么 聚合退出码非零

    场景: 嵌套目录下聚合逐根读各自注册表
      假如 一个根与子根含不同 capability 的临时仓库
      当 在子包子目录运行 validate --all-roots --json
      那么 各根分组条目为各自实例根的注册表且无跨根撞号观测

  @req:r99
  规则: proposal title 必填门
    活跃 change 的 proposal frontmatter MUST 携带非空 `title` 字段(一句话概念式人类可读标题,不复读 change id):缺字段或值为空串时
    validate MUST 报 ERROR 且错误消息 MUST 引导补写;`changes/archive/` 下的 proposal 免检;CLI 生成的 proposal 骨架 MUST 预填非空
    title 占位,使新起草的 change 直接通过本门。


    场景: 缺 title 字段被拒
      假如 一个活跃 change 的 proposal frontmatter 无 title 字段的临时仓库
      当 对该 change 运行 validate
      那么 输出含缺 title 的 ERROR 且退出码非零

    场景: 空 title 被拒
      假如 一个活跃 change 的 proposal frontmatter 为 title: 空串的临时仓库
      当 对该 change 运行 validate
      那么 输出含 title 为空的 ERROR

    场景: change new 骨架自带占位过门
      假如 一个经 change new 刚生成骨架的临时仓库
      当 对该骨架 change 运行 validate
      那么 骨架自带的非空 title 占位通过本门（无 title 相关 ERROR）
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
    `@nodes` 大纲 MUST NOT 当边表或决策表；MUST 为 0 步骤且 MUST NOT 写 Given/When/Then（残留占位步骤走 E1 ERROR）；列族为 节点(必填) 与可选 类型/引用/执行方/人类说明/落地锚点/完成标准。
    引用单元格 MUST 为 `@req:<id>` 或 `@req:<id>#<场景名>`，经全局 req 注册表解析，anchor 为 `<cap>/transitions/<req_id>`：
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

    场景: @flow 陷阱态不施 E4
      假如 一个挂 @flow 且含回不到初始状态的环区的流转表临时仓库
      当 运行 validate --specs --json
      那么 该 capability 通过且无状态流转 ERROR

  @req:r161
  规则: 人类定理（Human Theorems）结构化 YAML、跨平台 OS 强锁与纵深门禁
    项目 MAY 在 `llmanspec/theorems/` 下以单文件单定理（`llmanspec/theorems/**/<id>.yaml`，支持可选子目录递归扫描）沉淀少量由人类维护的硬不变量；目录内 MUST NOT 存放 `.theorems.lock.json` 等派生锁文件；缺失该目录时缺省 MUST 保持零报错向后兼容，`check --strict` 则 MUST 要求目录存在且至少含一条合法 `active` 定理。
    每条定理 YAML MUST 经纯域 Zod 契约校验（零 I/O）：必填 `id`（kebab-case、全工作区唯一且与文件基名一致）、`title`、`statement`、`rationale`，可选 `severity`（`hard | advisory`，缺省 `hard`）、`status`（`active | deprecated`，缺省 `active`）、`scope`（glob 数组，供按路径召回）、`tags` 与 `verify`（`{ command, timeout_sec }`，缺省 60 秒超时上限）；检测到旧版 `*.md` 或 `.theorems.lock.json` 时 MUST 报 `S7_LEGACY_CONFLICT` 迁移提示而非静默忽略。
    CLI MUST 严格区分只读面与人类专属写面：只读命令 `theorem list [--for <path>...] [--changed] [--tag <tag>] [--include-deprecated]`、`theorem show <id>`、`theorem check [--strict] [--require-locked] [--run-verify] [--base <ref>] [--deny-changes] [-q|--quiet]` 与 `theorem status`/`doctor`（输出 9 态诊断 `S0_ABSENT`–`S8_UNSUPPORTED_FS`）供 Agent 与人类调用；写命令 `theorem add`/`edit`/`remove`/`lock`/`unlock`/`migrate` MUST 强制 TTY 门禁（非交互终端直接以退出码 1 拒绝且 MUST NOT 提供 `--yes` 绕过），采用「内存/临时副本编辑 → 校验 → Unified Diff 预演与免责声明确认 → 毫秒级解锁/原子覆写/重锁事务」防中断破坏。`theorem check` MAY 支持 `-q|--quiet` 静默门禁模式：健康态（`S0_ABSENT`/`S1_EMPTY`/`S2_LOCKED_STRONG`）零输出且退出码 0；降级锁态（`S3_LOCKED_WEAK`/`S4_UNLOCKED`/`S5_SPLIT_BRAIN`/`S8_UNSUPPORTED_FS`）向 stderr 输出锁提醒且退出码 0；失败时保留完整诊断且退出码非 0；与 `--json`、`--compact-json` 或 `--output json|compact-json` 互斥并以退出码 2 拒绝。
    跨平台 OS 文件强锁 MUST 仅施加于 `.yaml` 文件（不锁目录，避免阻塞新增与 Git/worktree 协同）：Linux 使用 `sudo chattr +i`/`lsattr -d`，macOS 使用 `sudo chflags schg`/`stat -f '%Sf'`，Windows 使用基于 SID 的 `icacls`（Owner 设为 `*S-1-5-18` 且显式拒绝当前用户 `(W,D,WDAC,WO)`）/`takeown`；环境不支持强锁时 MUST 报 `S8_UNSUPPORTED_FS`（仅显式 `--fallback-readonly` 才降级为 `weak` 锁并持续告警），并提供 `--print-commands` 纯原生命令输出。
    `theorem hook` 命令 MUST NOT 存在；定理守卫 MUST 由 `lefthook.yml` 的 `theorem-guard` 调用 `scripts/check-theorem-hook.ts` 承担（拦截未锁提交、非法 YAML 与重复 ID）；`theorem check` MUST 接入 `bun run qa`、CI、`validate --check` 与 `change archive`，其中相对 `merge-base` 触及 `llmanspec/theorems/**` 的变更在 `--deny-changes` 或非交互 `change archive` 中 MUST 被阻断，`--run-verify` MUST 按 `verify.timeout_sec` 强制限时执行。

    场景: theorem hook 命令不存在
      假如 工作目录是仓库根
      当 执行命令 "bun apps/cli/src/main.ts theorem hook install"
      那么 退出码为 2

    场景: 合法单文件 YAML 定理通过校验并支持按 scope 召回与非法文件拦截
      假如 一个包含按子目录组织的结构化 YAML 人类定理的临时仓库
      当 依次运行 theorem check --strict、theorem list --for 匹配路径 --json，再写入文件名与 id 不符或非法 YAML 后运行 theorem check
      那么 合法定理校验退出码为 0 且按 scope 仅召回匹配条目，非法定理被 check 以非零退出码拒绝

    场景: 非交互终端调用人类写入命令被 TTY 门禁拒绝且 --deny-changes 拦截定理改动
      假如 一个含人类定理且在特性分支修改了定理文件的临时仓库
      当 在非 TTY 环境下运行 theorem add，以及在特性分支运行 theorem check --deny-changes
      那么 非 TTY 写命令以退出码 1 拒绝并输出人类升级提示，且 --deny-changes 检出定理改动并以非零退出码阻断

    场景: 特性分支修改定理后追加普通提交，--deny-changes 仍拦截
      假如 一个含人类定理且在特性分支修改定理后又追加一次普通提交的临时仓库
      当 在特性分支运行 theorem check --deny-changes
      那么 --deny-changes 仍以非零退出码阻断并指出被改动的定理文件

    场景: 旧版 Markdown 与 lock 文件触发迁移冲突诊断并可经纯域迁移转换
      假如 一个包含旧版 architecture.md 与 .theorems.lock.json 的临时仓库
      当 运行 theorem status --json 与 theorem check
      那么 status 报告 S7_LEGACY_CONFLICT 并指引执行 theorem migrate 且 check 以非零退出码拒绝

    场景: theorem check --quiet 在无可锁定理时静默
      假如 一个不含 llmanspec/theorems 目录的临时仓库
      当 运行 theorem check --quiet
      那么 退出码为 0 且 stdout 与 stderr 均为空

    场景: theorem check --quiet 在定理未锁时输出锁提醒
      假如 一个含未锁人类定理的临时仓库
      当 运行 theorem check --strict --quiet
      那么 退出码为 0 且 stdout 为空且 stderr 含定理锁状态提醒

    场景: theorem check --quiet 与机器输出互斥
      假如 一个不含 llmanspec/theorems 目录的临时仓库
      当 运行 theorem check --quiet --json
      那么 退出码为 2 且 stderr 含 "--quiet cannot be combined"

    场景: theorem check --quiet 失败时保留完整诊断
      假如 一个含非法 YAML 人类定理的临时仓库
      当 运行 theorem check --strict --quiet
      那么 退出码为 1 且 stdout 含 "ok: false" 且 stderr 含 "theorem check failed"

    @flow
    场景大纲: 人类定理全生命周期与协作主流程
      例子:
        | 当前步骤         | 分支               | 下一步           | 执行方  | 验证      |
        | 工作区定理诊断   | 需要人工新增或修复 | 人类维护定理     | 人类    | @req:r189 |
        | 工作区定理诊断   | 状态健康进入会话   | Agent只读查定理  | Agent   | @req:r161 |
        | 工作区定理诊断   | Git同步遇EPERM     | Git同步遇锁解锁  | 人类    | @req:r161 |
        | 人类维护定理     | 已安全重锁         | 工作区定理诊断   | CLI     | @req:r190 |
        | 人类维护定理     | 取消或待人工恢复   | 工作区定理诊断   | 人类    | @req:r190 |
        | Git同步遇锁解锁  | 完成Git同步并重锁  | 工作区定理诊断   | 人类    | @req:r161 |
        | Agent只读查定理  | 获取相关约束       | 是否与定理冲突   | Agent   | @req:r163 |
        | 是否与定理冲突   | 与硬定理冲突       | 停工并升级问人   | Agent   | @req:r191 |
        | 是否与定理冲突   | 无冲突或附说明     | 按约束继续开发   | Agent   | @req:r191 |
        | 停工并升级问人   | 人类决定调整定理   | 人类维护定理     | 人类    | @req:r190 |
        | 停工并升级问人   | 人类决定修改需求   | Agent只读查定理  | 人类    | @req:r163 |
        | 按约束继续开发   | 提交与合并校验     | 本地与CI纵深门禁 | Git门禁 | @req:r161 |
        | 本地与CI纵深门禁 | 检出未锁或未授权改动 | 停工并升级问人 | Git门禁 | @req:r191 |
        | 本地与CI纵深门禁 | 门禁全绿           | [结束:安全合入]  | Git门禁 | @req:r161 |

    @nodes
    场景大纲: 人类定理主流程节点说明
      例子:
        | 节点             | 类型 | 引用      | 执行方  | 人类说明                                                                 | 落地锚点                                   |
        | 工作区定理诊断   |      | @req:r189 | CLI     | 运行 theorem status/doctor 识别 S0–S8 防护态，点入查看 9 态状态机        | apps/cli/src/theorems/diagnose.ts          |
        | 人类维护定理     |      | @req:r190 | 人类    | 仅人类 TTY 可执行 add/edit/remove/migrate，点入查看副本事务与恢复子流程  | apps/cli/src/theorems/transaction.ts       |
        | Git同步遇锁解锁  |      |           | 人类    | 仅当远端改动了已锁定理或切老分支报 EPERM 时执行 unlock --for-git→操作→lock | apps/cli/src/commands/theorem.ts           |
        | Agent只读查定理  |      |           | Agent   | 执行 theorem list --for/--changed 按 scope 召回相关真理，严禁改写文件    | apps/cli/src/commands/theorem.ts           |
        | 是否与定理冲突   | 判断 |           | Agent   | 对照 @req:r191 决策表判定是否与 severity=hard 定理冲突                   | packages/core/templates/zh-Hans/           |
        | 停工并升级问人   |      |           | Agent   | 立刻停止改动，报告定理 id、原文、冲突点与选项，交由人类裁决              | packages/core/templates/zh-Hans/           |
        | 按约束继续开发   |      |           | Agent   | 遵守全部命中定理继续推进实现与测试，不触碰 llmanspec/theorems/           | packages/core/templates/zh-Hans/           |
        | 本地与CI纵深门禁 | 判断 |           | Git门禁 | 依次执行 lefthook theorem-guard、bun run qa、validate --check 与 change archive 门禁 | scripts/check-theorem-hook.ts              |
        | [结束:安全合入]  |      |           | Git门禁 | 定理未被擅改且全部校验与门禁通过，变更安全合并                           | apps/cli/src/commands/change.ts            |

  @req:r189
  规则: 人类定理文件防护 9 态状态机
    `theorem status` 与 `theorem doctor` MUST 将工作区 `llmanspec/theorems/` 归类为 `S0_ABSENT` 至 `S8_UNSUPPORTED_FS` 九种可观测物理状态之一，并为每种非健康态提供确定性的人类恢复指令；任意异常态 MUST 可经清晰人类动作回到 `已强锁(S2)`，零死锁陷阱。

    @state
    场景大纲: 定理防护 9 态流转
      例子:
        | 当前             | 触发                       | 目标             | 动作                                    |
        | 未启用(S0)       | 首次add创建并加锁          | 已强锁(S2)       | 创建 YAML 并施加 OS 文件强锁            |
        | 未启用(S0)       | 仅建空目录                 | 空目录(S1)       | 提示运行 theorem add                    |
        | 未启用(S0)       | 检测到旧md或lock文件       | 旧版待迁(S7)     | 提示运行 theorem migrate                |
        | 空目录(S1)       | 运行add创建并加锁          | 已强锁(S2)       | 写入单文件 YAML 并强锁                  |
        | 空目录(S1)       | 移除空目录                 | 未启用(S0)       | 恢复向后兼容缺省态                      |
        | 旧版待迁(S7)     | 运行migrate迁移并加锁      | 已强锁(S2)       | 转写单文件 YAML、删旧 md 与 lock 并强锁 |
        | 已强锁(S2)       | 新clone或worktree或unlock  | 未加锁(S4)       | 提示本机尚未施加 OS 强锁                |
        | 已强锁(S2)       | 部分未锁或检出野文件       | 裂脑或野文件(S5) | 标出 untracked 与锁态差异要求人工审计   |
        | 已强锁(S2)       | 删除最后一条定理           | 空目录(S1)       | 更新目录为空态                          |
        | 未加锁(S4)       | 运行lock施加OS强锁         | 已强锁(S2)       | 按平台执行 chattr/chflags/icacls 强锁   |
        | 未加锁(S4)       | 探针不支持OS强锁           | 环境不支持强锁(S8) | 报告底层文件系统或权限原因            |
        | 未加锁(S4)       | 手改破坏YAML或重ID         | 格式损坏(S6)     | 定位错误行列阻断 check                  |
        | 裂脑或野文件(S5) | 人类审计删野文件并lock     | 已强锁(S2)       | 统一恢复全量强锁                        |
        | 格式损坏(S6)     | 运行edit修复并重锁         | 已强锁(S2)       | 副本校验通过后覆写重锁                  |
        | 环境不支持强锁(S8) | 显式fallback降级只读     | 弱只读降级(S3)   | 施加 chmod 0444 或 attrib +R 并持续告警 |
        | 环境不支持强锁(S8) | 切换至支持强锁环境       | 未加锁(S4)       | 重新探测后可施加 OS 强锁                |
        | 弱只读降级(S3)   | 切换至支持环境并lock       | 已强锁(S2)       | 升级为 OS 强锁                          |
        | 弱只读降级(S3)   | 解除降级只读               | 未加锁(S4)       | 回到可写态等待后续处置                  |

    @nodes
    场景大纲: 定理防护 9 态节点说明
      例子:
        | 节点               | 人类说明                                                             | 落地锚点                          |
        | 未启用(S0)         | 无 llmanspec/theorems/ 目录；缺省零报错，check --strict 要求存在     | apps/cli/src/theorems/diagnose.ts |
        | 空目录(S1)         | 目录存在但无合法 .yaml；运行 llman-sdd theorem add 新增首条定理      | apps/cli/src/theorems/diagnose.ts |
        | 已强锁(S2)         | 目标健康态：全部 .yaml 合法且 OS 强锁生效，日常不改定理的 git pull 顺畅 | apps/cli/src/theorems/os-lock.ts  |
        | 弱只读降级(S3)     | 仅显式 --fallback-readonly 触发的弱只读态，同用户可绕需靠 Hook+CI    | apps/cli/src/theorems/os-lock.ts  |
        | 未加锁(S4)         | 刚 clone/worktree/unlock 后可写态；主工作区建议运行 theorem lock     | apps/cli/src/theorems/diagnose.ts |
        | 裂脑或野文件(S5)   | 锁态不一致或出现 untracked 野文件；高度疑似未授权写入，须人类审计    | apps/cli/src/theorems/diagnose.ts |
        | 格式损坏(S6)       | YAML 语法错、Zod 失败、文件名与 id 不符或重 ID；即使强锁也阻断门禁   | packages/core/src/theorems/       |
        | 旧版待迁(S7)       | 残留旧版 *.md 或 .theorems.lock.json；运行 theorem migrate 无损迁移  | apps/cli/src/commands/theorem.ts  |
        | 环境不支持强锁(S8) | tmpfs/WSL1/缺权限容器等不支持强锁；不假装成功，须降级或换环境        | apps/cli/src/theorems/os-lock.ts  |

  @req:r190
  规则: 人类交互写入与事务故障恢复状态机
    `theorem add`/`edit`/`remove`/`migrate` MUST 仅允许人类交互 TTY 执行，并在内存中或临时副本完成编辑、Zod/ID 校验与 Unified Diff 及免责声明预演；在人类最终确认前 MUST NOT 解锁磁盘原文件，将 OS 解锁窗口压缩为毫秒级原子事务，并对提权取消、IO 失败与重锁失败提供确定性回滚或单行原生恢复命令。

    @state
    场景大纲: 人类交互写入事务状态机
      例子:
        | 当前                     | 触发                   | 目标                     | 动作                                   |
        | [开始]                   | 人类触发写命令         | TTY交互门禁检查          | 校验 stdin/stdout TTY                  |
        | TTY交互门禁检查          | 非TTY或Agent脚本调用   | 拒绝并输出升级提示       | 输出人类写入口拒答与冲突升级提示       |
        | TTY交互门禁检查          | 人类交互TTY            | 环境探针与预演           | 运行 probeLockCapability 与 9 态诊断   |
        | 拒绝并输出升级提示       | 退出码1终止            | [结束:取消或待人工恢复]  | 非零退出，磁盘零改动                   |
        | 环境探针与预演           | 不支持强锁且未降级     | 报告S8并打印原生建议     | 展示不支持原因与降级/手工命令选项      |
        | 环境探针与预演           | 探测通过               | 副本编辑与向导录入       | 启动向导或临时副本 $EDITOR             |
        | 报告S8并打印原生建议     | 退出码1终止            | [结束:取消或待人工恢复]  | 非零退出，拒绝静默假锁                 |
        | 副本编辑与向导录入       | 提交草稿               | 纯域YAML与ID校验         | 校验 YAML、Zod、文件名与全局 ID 唯一性 |
        | 纯域YAML与ID校验         | 校验失败继续编辑       | 副本编辑与向导录入       | 保留副本供人类修正，原文件未解锁       |
        | 纯域YAML与ID校验         | 校验失败放弃           | 放弃草稿原锁未动         | 清理临时副本                           |
        | 纯域YAML与ID校验         | 校验通过               | Diff与免责声明确认       | 展示 Unified Diff、引用面与免责声明    |
        | 放弃草稿原锁未动         | 原文件零触碰           | [结束:取消或待人工恢复]  | 安全退出，保持原 S2 强锁               |
        | Diff与免责声明确认       | 人类取消               | 放弃草稿原锁未动         | 清理临时副本                           |
        | Diff与免责声明确认       | 人类确认写入           | 提权解锁并原子覆写       | 提权解锁目标单文件并原子覆写           |
        | 提权解锁并原子覆写       | 提权取消或sudo失败     | 放弃草稿原锁未动         | 原文件保持强锁零破坏                   |
        | 提权解锁并原子覆写       | 写入IO失败             | 回滚自动重锁原文件       | 触发异常回滚重锁并核对原文件完整       |
        | 提权解锁并原子覆写       | 写入成功               | 立即重锁并复核锁态       | 施加 OS 强锁并调用 inspect 复核        |
        | 回滚自动重锁原文件       | 原文件已复锁           | [结束:取消或待人工恢复]  | 退出码 1 并报告写入失败                |
        | 立即重锁并复核锁态       | 重锁复核成功           | [结束:已安全重锁]        | 打印脱离工具可用的原生解锁命令         |
        | 立即重锁并复核锁态       | 重锁失败落入S4         | 高危告警并打印原生锁命令 | 标红已落盘但未加锁，打印单行原生锁命令 |
        | 高危告警并打印原生锁命令 | 待人类手动补锁         | [结束:取消或待人工恢复]  | 退出码 1，指引运行 theorem doctor      |

    @nodes
    场景大纲: 人类交互写入状态机节点说明
      例子:
        | 节点                     | 类型 | 执行方 | 人类说明                                                               | 落地锚点                                      |
        | [开始]                   |      | CLI    | 人类运行 theorem add / edit / remove / migrate                         | apps/cli/src/commands/theorem.ts              |
        | TTY交互门禁检查          | 判断 | CLI    | 校验 stdin.isTTY && stdout.isTTY，无 --yes 绕过，阻断 Agent 脚本写入   | packages/core/src/theorems/transactionMachine.ts |
        | 拒绝并输出升级提示       |      | CLI    | 明确告知 Agent 此为人类写入口，要求停工向人类汇报冲突                  | apps/cli/src/commands/theorem.ts              |
        | 环境探针与预演           | 判断 | CLI    | 跑 probeLockCapability() 与 9 态诊断，提前暴露容器/WSL 限制            | apps/cli/src/theorems/os-lock.ts              |
        | 报告S8并打印原生建议     |      | CLI    | 拒绝静默假锁，展示不支持原因与 --fallback-readonly / --print-commands  | apps/cli/src/theorems/os-lock.ts              |
        | 副本编辑与向导录入       |      | 人类   | 使用 @inquirer/prompts 向导或临时副本 $EDITOR 编辑，原文件全程未解锁   | apps/cli/src/theorems/transaction.ts          |
        | 纯域YAML与ID校验         | 判断 | CLI    | 校验 YAML 语法、Zod 字段、文件名与 id 一致及跨文件 ID 唯一性           | packages/core/src/theorems/                   |
        | 放弃草稿原锁未动         |      | CLI    | 清理临时副本，磁盘原文件全程保持 S2 强锁零破坏                         | apps/cli/src/theorems/transaction.ts          |
        | Diff与免责声明确认       | 判断 | 人类   | 展示 Unified Diff、引用影响面、Git 遇锁说明与原生解锁命令后请人类确认  | apps/cli/src/theorems/transaction.ts          |
        | 提权解锁并原子覆写       | 判断 | CLI    | 毫秒级事务：提权解锁目标单文件并原子覆写（未确认前拓扑不可达）         | packages/core/src/theorems/transactionMachine.ts |
        | 回滚自动重锁原文件       |      | CLI    | 写入失败时强制回滚重锁原文件并核对内容完好                             | packages/core/src/theorems/transactionMachine.ts |
        | 立即重锁并复核锁态       | 判断 | CLI    | 写入后立刻重新加锁并调用 inspect() 二次确认强锁已生效                  | apps/cli/src/theorems/os-lock.ts              |
        | 高危告警并打印原生锁命令 |      | CLI    | 内容已落盘但处于未锁态，退出码 1 并打印单行 sudo chattr/chflags/icacls | apps/cli/src/theorems/transaction.ts          |
        | [结束:已安全重锁]        |      | CLI    | 定理更新落盘且强锁验证通过，同时打印脱离工具可用的原生解锁命令         | packages/core/src/theorems/transactionMachine.ts |
        | [结束:取消或待人工恢复]  |      | 人类   | 操作中止或需人类按指引补锁，建议运行 theorem doctor 核验               | packages/core/src/theorems/transactionMachine.ts |

  @req:r191
  规则: Agent 定理冲突与写入门禁决策表
    系统与 Agent 在面对定理冲突或定理目录变更请求时 MUST 按下表决策，杜绝越权改写与静默绕过。

    @decision_table
    场景大纲: 定理冲突与写入判定
      例子:
        | 触发场景         | 规则级别 | 是否人类TTY | 处理动作                                       |
        | 实现与定理冲突   | hard     | 否          | Agent立刻停工并向人类输出冲突报告等待裁决      |
        | 实现与定理冲突   | advisory | 否          | 允许偏离但须在方案与报告中显式说明理由         |
        | 请求改写定理文件 | hard     | 否          | CLI与OS锁与门禁拒绝写入并提示人类亲自操作      |
        | 请求改写定理文件 | advisory | 否          | CLI与OS锁与门禁拒绝写入并提示人类亲自操作      |
        | 请求改写定理文件 | hard     | 是          | 进入人类副本事务流程经Diff与免责声明确认后重锁 |
        | 请求改写定理文件 | advisory | 是          | 进入人类副本事务流程经Diff与免责声明确认后重锁 |
  @req:r177
  规则: 显式决策表门禁
    挂 `@decision_table` 的例子表 MUST 纳入 D 系列：D1 表至少两列两行数据，否则 ERROR；D2 除缺省行外，条件列取值组合 MUST NOT 指向冲突结果，冲突 ERROR。无 `@decision_table` 的表 MUST NOT 再被抽成决策树。边表 `条件` 列 MAY 写 `@req:rN` 引用决策表规则。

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

  @req:r178
  规则: 叶子节点落地 Lint
    无 `引用` 的叶子节点若同时缺少 `人类说明` 与 `落地锚点`，validate MUST 产出 WARNING（A1），MUST NOT 升 ERROR。

    场景: 叶子缺说明与锚点仅 WARNING
      假如 一个 @nodes 叶子同时缺人类说明与落地锚点的临时仓库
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
  @req:r181
  规则: validate --check 执行 check_dangling_bdd_command
    配置了非空 specs.check_dangling_bdd_command 时,validate 的目标集含 spec 且显式 --check MUST 在项目根执行该命令(占位符展开与 batch-once 同 r48);退出码 0 MUST 产出 INFO(消息含 dangling bdd check passed),非零或无法启动 MUST 产出 ERROR(消息含 dangling bdd check failed、退出码与展开后的命令)并使该 capability FAIL。与 check_command 独立:可只配其一或两者都配;两者都配时 --check MUST 都执行,正向失败 MUST NOT 短路反向。两条都未配置时显式 --check 的 INFO 无效果语义同 r13。LLMAN_SDD_HARNESS_ACTIVE=1 时 MUST NOT 执行反向命令。缺省 validate MUST NOT 执行之。

    场景: 仅 check_dangling_bdd_command 时 check 执行反向且不报无效果
      假如 一个含两个 capability 且仅 check_dangling_bdd_command 无占位符并写反向标记文件的临时仓库
      当 运行 validate --specs --check --json --include-info
      那么 反向标记文件恰有 1 行
      而且 输出不含 "--check has no effect"

    场景: 正向与反向命令并存时 check 都执行
      假如 一个含两个 capability 且 check_command 与 check_dangling_bdd_command 均无占位符并分别写标记文件的临时仓库
      当 运行 validate --specs --check
      那么 标记文件恰有 1 行
      而且 反向标记文件恰有 1 行

    场景: 反向命令失败映射为 ERROR
      假如 一个含两个 capability 且 check_dangling_bdd_command 以退出码 3 失败的临时仓库
      当 运行 validate --specs --check --json
      那么 每个 spec 条目 valid 为 false 且含 "dangling bdd check failed (exit 3)" 的 ERROR
      而且 退出码非零

    场景: 嵌套调用守卫覆盖反向命令
      假如 一个含两个 capability 且 check_dangling_bdd_command 无占位符并写反向标记文件的临时仓库
      当 在设置 LLMAN_SDD_HARNESS_ACTIVE=1 的环境下运行 validate --specs --check --json --include-info
      那么 反向标记文件不存在
      而且 输出含 "nested invocation" 的 INFO

    场景: 缺省 validate 不执行反向命令
      假如 一个含两个 capability 且 check_dangling_bdd_command 无占位符并写反向标记文件的临时仓库
      当 运行 validate --specs
      那么 反向标记文件不存在
