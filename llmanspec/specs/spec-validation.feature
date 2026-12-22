# language: zh-CN
# purpose: 定义 specs 校验引擎的判定聚合、报告行格式、校验目标与模式旗标、check_command 与 dangling BDD 检查退出码语义。

功能: spec-validation

  @req:r11
  规则: 判定聚合与报告行格式
    校验 MUST 按 capability 聚合判定:任一 ERROR 即 `失败 spec/<capability>`,否则 `通过 spec/<capability>`;报告 MUST 以
    `合计：N 通过，M 失败（共 K 项）` 收尾;存在失败项时进程退出码 MUST 非零。

    场景: 报告行聚合与退出码
      假如 一个含种子缺陷 spec 的临时仓库
      当 在该仓库运行 validate --specs --output human
      那么 stdout 符合正则 "失败 spec/[a-z-]+"
      而且 stdout 符合正则 "通过 spec/"
      而且 stdout 符合正则 "合计：\d+ 通过，\d+ 失败（共 \d+ 项）"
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
    配置了非空 `specs.check_command`(含经旧 `bdd.check_command` 兼容提升的等价配置)时,`validate` 的目标集含 spec 或指向 `needs_specs_change` 不为 false 的 change(`validate <change-id> --check`)即 MUST 缺省跳过该 harness 执行(仅结构/状态门),`--check`
    MUST 显式执行已配置的 `check_command` 与 `check_dangling_bdd_command`(反向语义见 @req:r181);二者均未配置时显式 `--check` MUST 追加 INFO 提示未配置 harness 命令并跳过测试 harness,MUST NOT 执行任何 harness 命令,CLI MUST 在机器输出模式之外的默认/human 模式输出中文提示:单根 validate 说明本次仍执行结构门、定理与术语表检查以及已启用时的全仓代码锚点校验,`--all-roots` 按实例根说明该根仍执行结构门及已启用时的全仓代码锚点校验;结构或附加校验失败时仍 MUST 非零退出;环境变量
    `LLMAN_SDD_HARNESS_ACTIVE=1` 存在时 MUST NOT 执行并 MUST 为每个 spec 条目追加 INFO(嵌套调用守卫),harness 子进程 MUST
    继承该变量;review 的校验 sweep 与 show 的 validate 门 MUST NOT 执行 harness;finalize/archive 的预合并验收由
    change-archive r81 与 r182 规定,本条不再禁止收口执行;`specs.framework` 派生的缺省命令 MUST NOT 被执行;CLI help 与模板文案 MUST 与该语义一致。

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


    场景: 未配置 check_command 时 check 跳过测试 harness 并提示
      假如 一个含有效 specs 的临时仓库
      当 运行 validate --specs --check --json --include-info
      那么 输出含 "--check 跳过测试 harness" 的 INFO
      而且 退出码为 0

    场景: 未配置 check_command 时显式 check 输出人类可读提示
      假如 一个含有效 specs 的临时仓库
      当 运行 validate --specs --check
      那么 stderr 含 "[NOTE] 未配置 specs.check_command" 的人类可读提示且退出码为 0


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
    合计收尾与 下一步 引导),下一步 引导 MUST 仅出现在 human 模式,stderr 错误摘要(`Error: 校验失败`、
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
      那么 stdout 含 合计 收尾且不含 "下一步"
      当 运行 validate --specs --output json
      那么 stdout 为含 items、summary 与 version 的 JSON 且不含 "下一步"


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

  @req:r181
  规则: validate --check 执行 check_dangling_bdd_command
    配置了非空 specs.check_dangling_bdd_command 时,validate 的目标集含 spec 且显式 --check MUST 在项目根执行该命令(占位符展开与 batch-once 同 r48);退出码 0 MUST 产出 INFO(消息含 dangling bdd check passed),非零或无法启动 MUST 产出 ERROR(消息含 dangling bdd check failed、退出码与展开后的命令)并使该 capability FAIL。与 check_command 独立:可只配其一或两者都配;两者都配时 --check MUST 都执行,正向失败 MUST NOT 短路反向。两条都未配置时显式 --check 的 INFO 跳过测试 harness 语义同 r13。LLMAN_SDD_HARNESS_ACTIVE=1 时 MUST NOT 执行反向命令。缺省 validate MUST NOT 执行之。

    场景: 仅 check_dangling_bdd_command 时 check 执行反向且不报未配置 harness 提示
      假如 一个含两个 capability 且仅 check_dangling_bdd_command 无占位符并写反向标记文件的临时仓库
      当 运行 validate --specs --check --json --include-info
      那么 反向标记文件恰有 1 行
      而且 输出不含 "未配置 specs.check_command"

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

  @req:r223
  规则: spec 检查只读工作区哈希、自适应验收凭证复用与 CI 延后可观测契约
    `validate --check` 与 `change archive` 执行 `specs.check_command` / `specs.check_dangling_bdd_command` 前 MUST 经纯域决策器统一判定：
    1. **只读工作区指纹（零 `.git/` 写入）**：对 Git 仓库以 `git ls-tree -r --full-tree -z HEAD` 为基准，叠加 `git status --porcelain=v1 -z -uall` 返回的变更文件内存 Git blob SHA1（含文件模式位），在内存剔除内置默认排除（`llmanspec/changes/**`、`llmanspec/changes_deferred/**`）与可选 `specs.attestation_ignore` 后归约为 `workspaceHash`。非 Git 仓库或无 `HEAD` 时不启用凭证机制，直接走原有执行逻辑；遇到 submodule、合并冲突、非 sha1 仓或读取异常时 MUST Fail-Closed 并输出明确 `[INFO]` 原因后全量执行。
    2. **自适应免配置 TTL 与单文件自清理**：凭证落盘至当前工作树 `.llman-sdd/attestations.json`（写入时幂等确保 `.llman-sdd/.gitignore` 含 `*`），按 `(instanceRelPath, kind, expandedCommand, ignorePatterns)` 分槽覆写、上限 16 条并在每次写入时自动剔除过期与溢出旧项；有效窗口由上次实测耗时自适应计算 `ttlMs = min(2h, max(15m, round(durationMs * 1.7)))`（从完成时刻 `finishedAtMs` 起算），通过后才写凭证，失败不写凭证。
    3. **显式旗标、CI 守卫与可观测性**：提供 `--force-check`（忽略凭证强制执行并刷新）与 `--defer-spec-check`（仅本地允许，保留结构/定理/术语门禁、仅延后耗时 spec 命令并输出可观测 `[INFO]`）；CI 环境下传 `--defer-spec-check` MUST 以退出码 2 拒绝，旗标互斥冲突（如 `--force-check` 与 `--defer-spec-check` 或 `--no-check` 同传）MUST 以退出码 2 拒绝；CI 同一次 RunId 内允许复用当次已跑通的凭证。每次复用、延后或回退全量执行 MUST 在 stderr 输出含原因、树哈希与凭证路径的明确 `[INFO]`。

    @decision_table
    场景大纲: spec 检查执行与凭证复用决策表
      例子:
        | 运行环境 | 旗标模式 | 嵌套调用 | 凭证状态 | 决策动作 |
        | CI | --defer-spec-check | * | * | 拒绝执行并退出码2 |
        | * | 旗标互斥冲突 | * | * | 拒绝执行并退出码2 |
        | * | --no-check | * | * | 跳过整包门禁并公告 |
        | 本地 | --defer-spec-check | 否 | * | 延后至CI并输出可观测INFO |
        | * | 默认或--check | 是 | * | 按嵌套守卫跳过或中止且不写凭证 |
        | * | --force-check | 否 | * | 忽略凭证强制执行并刷新凭证 |
        | 本地 | 默认或--check | 否 | 命中且未过期 | 复用本地凭证并输出树哈希与路径 |
        | CI | 默认或--check | 否 | 命中同RunId | 复用本次CI凭证并输出树哈希与路径 |
        | * | 默认或--check | 否 | 非Git或无法判定或未命中 | Fail-Closed说明原因并全量执行 |

    @flow
    场景大纲: spec 检查与只读树哈希验收凭证主流程
      例子:
        | 当前步骤 | 分支 | 下一步 | 执行方 |
        | 入口守卫校验 | 参数冲突或CI传defer | [结束:门禁中止] | CLI |
        | 入口守卫校验 | 嵌套调用 | [结束:门禁中止] | CLI |
        | 入口守卫校验 | 传--no-check | [结束:门禁通过] | CLI |
        | 入口守卫校验 | 本地传--defer-spec-check | 输出延后审计INFO | CLI |
        | 输出延后审计INFO | 留给CI终审 | [结束:门禁通过] | CLI |
        | 入口守卫校验 | 进入正常检查 | 计算只读工作区指纹 | CLI |
        | 计算只读工作区指纹 | 非Git或强制重跑或无法判定 | 执行spec命令 | CLI |
        | 计算只读工作区指纹 | 取得有效指纹 | 核验验收凭证 | Core |
        | 核验验收凭证 | 槽位与指纹命中且有效 | 输出复用审计INFO | CLI |
        | 输出复用审计INFO | 0秒复用放行 | [结束:门禁通过] | CLI |
        | 核验验收凭证 | 未命中或过期或损坏 | 执行spec命令 | CLI |
        | 执行spec命令 | 命令退出码非零 | [结束:门禁中止] | CLI |
        | 执行spec命令 | 命令通过 | 落盘并自清理凭证 | CLI |
        | 落盘并自清理凭证 | 写入完成或非Git跳过 | [结束:门禁通过] | CLI |

    @nodes
    场景大纲: spec 检查凭证流程节点说明
      例子:
        | 节点 | 类型 | 引用 | 执行方 | 人类说明 |
        | 入口守卫校验 | 判断 | | CLI | 校验互斥旗标、CI禁defer、嵌套环境变量与--no-check |
        | 计算只读工作区指纹 | 判断 | | CLI | 基于git ls-tree与status计算内存blob哈希，非Git或异常Fail-Closed |
        | 核验验收凭证 | 判断 | | Core | 比对槽位指纹、workspaceHash、自适应TTL与CI RunId |
        | 输出延后审计INFO | | | CLI | 输出显式--defer-spec-check延后原因与待CI终审提示 |
        | 输出复用审计INFO | | | CLI | 输出复用的8位树哈希、上次耗时、自适应窗口与凭证文件路径 |
        | 执行spec命令 | 判断 | | CLI | 在项目根执行check_command或check_dangling_bdd_command |
        | 落盘并自清理凭证 | | | CLI | 幂等写.llman-sdd/.gitignore并原子更新16条定容attestations.json |
        | [结束:门禁通过] | | | CLI | 校验通过或显式延后放行，允许继续归档或返回0 |
        | [结束:门禁中止] | | | CLI | 参数非法、嵌套中止或命令失败，不写凭证且归档零写入 |

  @req:r224
  规则: 全仓 @llmanspec:req: 锚点校验与 validate --anchors 契约
    全仓代码锚点校验 MUST 复用 `packages/core/src/spec/` 下的唯一跨语言扫描与解析内核（与 `studio drift` 同源，零 I/O），覆盖 `@llmanspec:req:rN`、`@llmanspec:req:rN#<场景名>` 与 `@llmanspec:req:rN#"带空格 场景"`（按文件扩展名识别单行注释、块注释与 Python 三引号 docstring；字符串字面量、跨行模板字符串、JS 正则字面量（含控制语句 `)` 后与标识符后）、Rust lifetime、Shell heredoc、YAML 块标量、`.md` 围栏/行内代码示例与反引号文档示例不计为注释；HTML 类文件的 `<script>` 内按脚本注释语法扫描，多行 HTML 注释中的 `<script>` 文本 MUST NOT 切换脚本态；`.astro` frontmatter 内按脚本注释扫描；无扩展名脚本按 shebang 识别，`Makefile`/`Dockerfile` 等按文件名识别；`.json` 等无注释格式跳过）。
    1. **触发与默认兼容**：缺省 `llman-sdd validate` MUST NOT 改变现有行为；显式传入 `llman-sdd validate --anchors` 时 MUST 扫描配置的 `roots`（默认仓库根；经 `git ls-files --cached --others --exclude-standard` 枚举跟踪与未跟踪未忽略文件，非 git 仓库回退目录遍历并 MUST 告警；`ignore` 按工作区相对路径前缀匹配；跳过 `llmanspec/`、`.git/`、`node_modules/`、`.venv/`、构建产物等目录）；`llmanspec/config.yaml` 中 `specs.anchors.enabled: true` 时，`llman-sdd validate --check` MUST 自动纳入全仓锚点校验，`--all-roots --check` 时 MUST 对每个已开启 anchors 的实例根分别校验，并以根标签为键的对象汇总到 `anchors` 字段。该门禁与 `specs.check_dangling_bdd_command` 独立；`--anchors` 仅支持全仓扫描，与条目名及 `--all`/`--changes`/`--specs`/`--all-roots`/`--check`/`--force-check`/`--defer-spec-check`/`--stage`/`--type` 互斥，冲突时 MUST 以用法错误退出（退出码 2）。
    2. **可解析性诊断与输出**：按当前实例根的 req 注册表与场景/图块索引校验每条命中锚点：语法畸形（`malformed`，以 `r` + 数字或 `@req:`/`req:` 双前缀开头但未通过严格解析的 token；`rN` 占位与散文不计）、`req` 不存在（`missing_req`）或 `#场景名` 不存在（`missing_scene`）均 MUST 记为告警项；`--json` 输出 MUST 包含 `file`、`line`、`req`、`scene` 与 `reason`（MUST NOT 携带整行源码）；已开启 `specs.anchors` 的 `--check` 结构化输出 MUST 含 `anchors` 字段并复用同一诊断结构。
    3. **级别与退出码（契合 `stable-anchor-references`）**：默认以 `WARNING` 级别报告且退出码为 0（不阻断常规迭代）；传入 `--strict` 时 MUST 升级为非零退出码阻断。

    @decision_table
    场景大纲: 全仓锚点校验判定与退出码决策表
      例子:
        | 触发入口 | 锚点诊断状态 | strict 旗标 | 判定级别与退出码 |
        | 默认 validate（未传 --anchors） | * | * | 跳过全仓锚点扫描，维持既有退出码 |
        | validate --check（specs.anchors.enabled 未开启） | * | * | 跳过全仓锚点扫描，仅跑既有门禁 |
        | validate --anchors 或已开启 specs.anchors 的 --check | valid | * | 通过，不产生告警，退出码 0 |
        | validate --anchors 或已开启 specs.anchors 的 --check | malformed | 否 | 记录 WARNING（含 file/line/reason），退出码 0 |
        | validate --anchors 或已开启 specs.anchors 的 --check | missing_req | 否 | 记录 WARNING（含 file/line/req/reason），退出码 0 |
        | validate --anchors 或已开启 specs.anchors 的 --check | missing_scene | 否 | 记录 WARNING（含 file/line/req/scene/reason），退出码 0 |
        | validate --anchors 或已开启 specs.anchors 的 --check | malformed 或 missing_req 或 missing_scene | 是 | 升级阻断（ERROR/strict），退出码非零 |
        | validate --anchors 与条目名或任何限定扫描范围的旗标组合 | * | * | 用法错误，退出码 2 |
