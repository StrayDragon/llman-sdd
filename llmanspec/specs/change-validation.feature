# language: zh-CN
# purpose: 定义 change/proposal frontmatter 合法字段与必填标题门、依赖引用解析、tasks 收口伪任务告警与 change id 全局唯一性门禁。

功能: change-validation

  @req:r63
  规则: validate 完整性 WARNING(已绑定 change)
    stage=full 的已绑定 change 若 live specs 未 landed 且 `needs_specs_change` 不为 false,MUST 报带 skill 引导的
    WARNING(path `proposal.md`):指引在绑定分支编辑并提交 live specs(`llman-sdd-specs`)、MUST NOT 建议对已绑定
    change 重跑 change start、推进实现 MUST 表述为 `llman-sdd show <id>` 的 specs-landed 门通过(`llman-sdd-change`),MUST
    NOT 以 readyToImplement=true 作为实现入门条件(readyToImplement 是验收/归档完成信号);`design.md` 与 `tasks.md` 均属可选规划工件,仅有 `tasks.md` 而无 `design.md` MUST NOT 报 ERROR;默认分支上存在
    `llmanspec/specs/` 未提交脏改动时,validate MUST 报 WARNING 指引切到绑定分支再编辑(工作区级,每次调用至多一次);两条 WARNING
    缺省不阻断,`--strict` 按既有升级语义处理。

    场景: 完整性 WARNING 与脏 specs 警告
      假如 一个 stage=full 已绑定但 specs 未 landed 的临时仓库
      当 对该 change 运行 validate --json
      那么 输出含 specs not landed WARNING 且带 llman-sdd-specs 引导
      而且 不建议重跑 change start
      而且 引导以 specs-landed 门为实现入门且不含 "readyToImplement=true"
      当 切回默认分支并弄脏 llmanspec/specs 后再次运行 validate
      那么 输出含工作区级脏 specs WARNING


    场景: 完整性 WARNING 在 strict 下升级
      假如 一个 stage=full 已绑定但 specs 未 landed 的临时仓库
      当 对该 change 运行 validate --json --strict
      那么 specs not landed 条目级别为 ERROR 且退出码非零

  @req:r64
  规则: proposal frontmatter 合法字段集
    proposal frontmatter 合法字段 MUST 为 depends_on/blocks/branch/base_branch/base_sha/needs_specs_change/title
    七个;合法集外字段(如 status/priority/author)MUST 报 ERROR 且错误消息 MUST 列出该字段名与合法字段集;title 的必填与占位约束见 @req:r99;stage MUST 由磁盘工件与绑定实时推断,MUST NOT 引入任何 frontmatter 字段影响 stage。

    场景: frontmatter 非法字段被拒
      假如 一个 proposal frontmatter 含未知字段 "status" 的临时仓库
      当 对该 change 运行 validate --output human
      那么 输出含未知字段 "status" 与合法字段集提示
      当 把 frontmatter 改写为七个合法字段后再次运行 validate
      那么 退出码为 0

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
    proposal frontmatter 的 `depends_on` 与 `blocks` 每项 MUST 命中当前活跃 change（叶子目录名，已收口 change 在 `change archive` 时自动自下游剪枝，零 Git 历史反向依赖），未命中 MUST 报 ERROR（消息含 `references unknown change: <id>`）并在非 JSON 模式下附中文 `[hint] fix:` 指引；frontmatter 块 MUST 以单一口径切分（首行 `---`，闭合为独占一行的 `---`，其后为换行或文件结束），依赖、绑定与 `needs_specs_change` 的读取 MUST 共用该口径；`needs_specs_change` MUST 仅从 frontmatter 读取，正文同名文本 MUST NOT 影响判定。

    场景: 未知依赖与活跃依赖解析
      假如 一个含活跃 change "other" 的临时仓库
      当 对 depends_on 为 "ghost" 的 change 运行 validate --json
      那么 输出含 "references unknown change: ghost" 的 ERROR
      当 对 depends_on 为 "other" 的 change 运行 validate --json
      那么 该 change 无依赖相关 issue


    场景: 正文同名文本不影响 needs_specs_change
      假如 一个 stage=full 已绑定但 specs 未 landed 且正文含 "needs_specs_change: false" 的临时仓库
      当 对该 change 运行 validate --json
      那么 输出含 specs not landed WARNING 且带 llman-sdd-specs 引导

  @req:r87
  规则: change id 全局唯一性门禁
    validate MUST 枚举当前实例根全部活跃 change id（叶子目录名，含嵌套子目录），任一 id 重复出现 MUST 报 ERROR（消息含 `duplicate change id: <id>`）；唯一活跃存在 MUST NOT 产出 issue。

    场景: 重复活跃 change id 报错
      假如 一个含两处嵌套同名活跃 change "demo" 的临时仓库
      当 运行 validate --changes --json
      那么 输出含 "duplicate change id: demo" 的 ERROR
      假如 一个仅含活跃 change "demo" 的临时仓库
      当 运行 validate --changes --json
      那么 输出不含 "duplicate change id"

  @req:r99
  规则: proposal title 必填门
    活跃 change 的 proposal frontmatter MUST 携带非空 `title` 字段(一句话概念式人类可读标题,不复读 change id):缺字段或值为空串时
    validate MUST 报 ERROR 且错误消息 MUST 引导补写;CLI 生成的 proposal 骨架 MUST 预填非空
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

  @req:r212
  规则: 同级并发 change 规格改动交集预检
    校验活跃 change 时，若存在两个及以上已绑定活跃本地分支且互相不存在直接或传递 `depends_on` 依赖关系的同级并发 change，且两者相对各自 `base_branch` 在 `llmanspec/specs/` 下改动了相同的 `.feature` 文件，validate MUST 对受影响 change 报 `WARNING`（消息含 `concurrent spec overlap`、对端 change id 及重叠文件路径，并附中文 `[hint] fix:` 指引补充依赖改栈式或拆分能力文件）；存在直接或传递 `depends_on` 关系的串行栈式 change MUST NOT 触发本告警；`--strict` 下按既有 WARNING 升级语义阻断。

    @decision_table
    场景大纲: 同级并发规格冲突预检决策表
      例子:
        | 活跃已绑定change关系 | specs改动文件交集 | 预检结论            | 处置指引                               |
        | 存在直接或传递依赖   | 非空              | 放行（串行栈式）    | 按拓扑序归档并自动restack              |
        | 存在直接或传递依赖   | 为空              | 放行                | 正常推进                               |
        | 同级并发（互无依赖） | 为空              | 放行                | 可安全并行worktree开发                 |
        | 同级并发（互无依赖） | 非空              | WARNING（strict阻断） | 建议补depends_on改栈式或拆分能力.feature |

    场景: 同级无依赖分支改同一规格触发并发重叠 WARNING 且有依赖时放行
      假如 一个含两个同级已绑定活跃分支且均改动同一 specs 文件的临时仓库
      当 运行 validate --changes --json
      那么 输出含 concurrent spec overlap 的 WARNING
      当 在其中一个 change 的 depends_on 声明依赖另一 change 后再次运行 validate --changes --json
      那么 不再报 concurrent spec overlap 告警
