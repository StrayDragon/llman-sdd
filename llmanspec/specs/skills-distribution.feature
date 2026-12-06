# language: zh-CN
# purpose: 定义仓库自带 skills 新鲜度、版本戳与 init --check、模板指引对齐、托管块治理、Studio/specs/review 技能套件基线同步契约与 review 注释卫生审查侧面。

功能: skills-distribution

  @req:r66
  规则: spec 撰写配对引导判据
    skills 撰写引导(单轨 feature 撰写节与 tag 语法节)MUST 含「可执行场景优先」判据并附带使用示例:凡 GWT(假如/当/那么)可表达、
    绑定步骤代码的自动化判定行为 MUST 落成 `场景:`(原生 gherkin 鼓励形态);仅当需求无法程序化表达(抽象目标、架构决策、
    治理/人工约束)或暂不转写时,才以 `规则:` 块承载需求并在 proposal/design 记录理由;无法配可执行场景的裸 `规则:`
    由聚合计数与 specs-compact 承担压降。历史标签(@executable/@rule/@human/@manual)不再教学。判据与示例 MUST 在内置 zh-Hans
    模板中存在。

    场景: 配对判据入渲染产物
      假如 本仓库的等价 config(zh-Hans 与 bdd 配置)
      当 渲染 specs skill 与核心模板
      那么 产物含「可执行场景优先」判据小节标识与使用示例
      而且 zh-Hans 产物含该判据

  @req:r70
  规则: 模板指引语义对齐
    模板 skills(含嵌套 playbooks/references)与 units(内置 zh-Hans)中对 CLI 的行为性指引 MUST 与实际值域与行为一致:review 人审检查点 MUST 用无旗标调用(--capability 值域仅限 spec id)、已删除的兼容旗标 MUST NOT 再被推荐、change archive 收口 MUST 表述为自动提交 `archive(sdd)` 且要求干净工作区、定位规格 MUST 用 `list --specs` 再直读 `.feature` 且 MUST NOT 推荐 `index` 或 `context`、引用不存在的 JSON 字段 MUST NOT 出现;change 模板 MUST 声明 tasks.md 为可选且只列实现与验证任务,收口(change archive)是流水线步骤 MUST NOT 列为任务;review 模板 MUST 含 `review-agent-env-preflight` 预检(禁止选手自审、无子代理环境按 `review.handoff_mode` 停机交接、有子代理环境按多侧面派发独立只读裁判)与真实 harness 证据约束(`--check --strict`,MUST NOT 采信实现者报告,不符为 CRITICAL)。对账 MUST 以自动门禁纳入 bun test 套件(随 qa 运行),以禁用模式与必含标记声明(模式 MUST 覆盖已移除命令 checkpoint/change delta/feature_delta/solidify/project import 与已删除旗标及修饰符),违例 MUST 逐条报出来源模板与违例原因,缺失必含标记 MUST 同样报出模板与缺失标记;对账面为 packages/core/templates/** 模板源头。模板源头 MUST 自洽:围栏代码块之外的行加粗标记 MUST 成对(`**` 计数为偶数);模板中以 `# language:` 头声明的示例块 MUST 能被本仓 spec 解析器解析;`UNIT_FILES` 的每个单元 MUST 至少被一处模板 `unit("<id>")` 引用。

    场景: 指引语义对齐门禁通过
      假如 工作目录是仓库根
      当 执行命令 "bun test tests/unit/template-guidance-parity.test.ts"
      那么 退出码为 0

  @req:r71
  规则: authoring helpers 撰写引导
    `llman-sdd-specs` 撰写引导 MUST 将 spec authoring helpers 声明为结构化新增首选(next-req-id 全局 id 分配、add-req/add-scenario 追加规则与验收、new 新建 capability、resolve-req 反查),手改 .feature MUST 保留为逃生门;引导 MUST 声明 capability 即 discover 分配后的 spec id、等于 `功能:` 标题,MUST NOT 要求或生成 `# capability:` 头;引导 MUST 在内置 zh-Hans 模板中存在。

    场景: authoring helpers 引导入渲染产物
      假如 本仓库的等价 config(zh-Hans 与 bdd 配置)
      当 渲染 specs skill 与核心模板
      那么 zh-Hans 产物含 authoring helpers 引导标识

  @req:r80
  规则: 仓库自带 skills 新鲜度
    本仓库已提交的 `.agents/skills` 中 `llman-sdd-` 前缀产物 MUST 与 golden 基线 zh-Hans 集(tests/golden/baseline/skills)版本号归一化后一致,非该前缀的目录 MUST NOT 参与比对;比对 MUST 随 check:skills-template-render(qa)运行,比对前 MUST 断言仓库 llmanspec/config.yaml 的 locale 与 specs.check_command(或经兼容提升等价的旧 bdd 配置)与 golden 等价 config 一致;失败 MUST 报出差异文件名并区分缺失、多余与内容不同,且 MUST 提示运行 `init --update`。

    场景: 仓库自带 skills 与基线一致
      假如 工作目录是仓库根
      当 比对仓库自带 skills 与 golden 基线
      那么 自带 skills 比对无差异


    场景: 自带 skills 过期被报出
      假如 仓库自带 skills 的临时副本中 "llman-sdd-specs/SKILL.md" 被改动
      当 比对该副本与 golden 基线
      那么 比对报出 "llman-sdd-specs/SKILL.md" 为内容不同
      而且 仓库工作区未被改动

  @req:r97
  规则: 模板自然写作与移除 STC 机械文风门
    内置 zh-Hans 模板 MUST 以表达清晰、自然、中立客观、少黑话为原则;不再保留 `check:stc`、`scripts/check-stc.ts`、`scripts/stc-baseline.json` 与机械强度词禁用表。语义与命令面正确性由 `template-guidance-parity`、`template-cli-parity` 与 golden 渲染门独立守护。

    场景: 模板门禁不再依赖 check-stc
      假如 工作目录是仓库根
      当 检查 qa 门禁聚合配置
      那么 scripts/qa.ts 与 package.json 不含 check:stc 且 scripts/check-stc.ts 不存在

  @req:r122
  规则: init --check 核对技能版本
    `init --check` MUST 读取技能面下 `llman-sdd-*` 条目的 frontmatter `metadata.version` 与 `metadata.requires_cli`，技能面位置与 r208 一致（优先 git toplevel 的 `.agents/skills`，读不到可读技能时回退实例根），且 MUST NOT 写入文件。内置技能包齐备、全部技能版本等于 CLI 内置技能版本、且当前 CLI 满足每个技能的 `requires_cli` 时退出码 MUST 为 0。技能版本落后于内置版本、技能之间版本不一致、缺少任一内置技能包、任一技能 `requires_cli` 不满足当前 CLI、没有 llman-sdd 技能或读不出版本时退出码 MUST 非零。技能版本超前于内置版本但 CLI 满足 `requires_cli` 时退出码 MUST 为 0（允许独立安装更新的技能包）。非零输出 MUST 包含 `llman-sdd init --update`；不兼容时 MUST 改为指引升级 CLI 或安装匹配的技能包；技能面含超前版本、`--update` 无法修复时 MUST 改为指引 `--force` 降级或手工对齐。`--check` 与 `--update` 同给 MUST 报错且退出码非零。

    场景: 版本匹配的技能通过检查
      假如 一个已由 init 生成技能的临时工作区
      当 运行 init --check
      那么 init check 退出码为 0 且工作区未被改写

    场景: 技能版本落后要求更新
      假如 一个已由 init 生成技能且全部技能版本被改成 0.0.1 的临时工作区
      当 运行 init --check
      那么 init check 退出码非零且输出包含 init --update

    场景: 技能版本不一致被拒绝
      假如 一个已由 init 生成技能且其中一个版本被改成 0.0.1 的临时工作区
      当 运行 init --check
      那么 init check 退出码非零且报出版本不一致

    场景: 混合且含超前版本时指引 --force
      假如 一个已由 init 生成技能且其中一个版本高于内置版本的临时工作区
      当 运行 init --check
      那么 init check 退出码非零且报出版本不一致并指引 --force

    场景: 超前技能包通过检查
      假如 一个已由 init 生成技能且版本被改成高于内置版本的临时工作区
      当 运行 init --check
      那么 init check 退出码为 0

    场景: 不兼容技能包被拒绝
      假如 一个已由 init 生成技能且 requires_cli 被改成要求更高 CLI 的临时工作区
      当 运行 init --check
      那么 init check 退出码非零且输出指引升级 CLI

    场景: 缺少内置技能包被拒绝
      假如 一个已由 init 生成技能且删除了一个内置技能包的临时工作区
      当 运行 init --check
      那么 init check 退出码非零且报出缺失技能包

    场景: 子根共享顶层技能面时检查通过
      假如 一个根实例已注入技能且含子根实例的临时仓库
      当 在子根运行 init --check
      那么 init check 退出码为 0

    场景: check 与 update 互斥
      假如 一个无任何 llmanspec 实例的空目录
      当 运行 init --check --update
      那么 init check 与 update 同给时退出码非零

  @req:r208
  规则: 版本提示以技能面 frontmatter 为准
    CLI 命令加载项目配置时 MUST 至多输出一条版本 `[NOTE]` 与一条技能面 `[WARNING]`（每进程各至多一次）。技能面位置 MUST 优先取 git toplevel 的 `.agents/skills`，读不到可读技能时回退实例根；不在 git 仓库内时取实例根；子根实例 MUST 共享顶层技能面而不是自建。已初始化实例（`llmanspec/AGENTS.md` 含 `LLMANSPEC:START` 托管块）的技能面没有可读的 `llman-sdd-*` `metadata.version` 时 MUST 输出 `[WARNING]` 指引 `llman-sdd init --update`；未初始化的裸 `llmanspec/` MUST 静默。技能版本严格旧于 CLI 内置技能版本时 MUST 输出 `[NOTE]` 指引 `llman-sdd init --check` 与 `llman-sdd init --update`；等于或新于内置版本时 MUST 静默；任一技能 `metadata.requires_cli` 不满足当前 CLI 时 MUST 输出 `[WARNING]` 指引升级 CLI 或安装匹配的技能包。MUST NOT 读取 `llmanspec/.sdd-state.json` 与 `llmanspec/.context/sdd-state.json`。

    场景: 技能版本旧于内置触发提示
      假如 一个 config 合法且技能版本为 0.10.0 的临时工作区
      当 运行触发配置加载的 change new --from 派生
      那么 stderr 含 NOTE 与 init --check 指引

    场景: 技能版本等于内置时静默
      假如 一个 config 合法且技能版本等于内置技能版本的临时工作区
      当 运行触发配置加载的 change new --from 派生
      那么 stderr 不含 NOTE

    场景: 技能版本超前时静默
      假如 一个 config 合法且技能版本高于内置技能版本的临时工作区
      当 运行触发配置加载的 change new --from 派生
      那么 stderr 不含 NOTE

    场景: 技能面缺失触发 WARNING
      假如 一个 config 合法且无任何 llman-sdd 技能的临时工作区
      当 运行触发配置加载的 change new --from 派生
      那么 stderr 含 WARNING 与 init --update 指引

    场景: CLI 不满足技能范围触发 WARNING
      假如 一个 config 合法且技能 requires_cli 要求更高 CLI 的临时工作区
      当 运行触发配置加载的 change new --from 派生
      那么 stderr 含 WARNING 与升级 CLI 指引

    场景: 子根共享顶层技能面时静默
      假如 一个根实例已注入技能且含子根实例的临时仓库
      当 在子根运行触发配置加载的 change new --from 派生
      那么 stderr 不含 WARNING

    场景: 未初始化的裸 llmanspec 静默
      假如 一个仅有 config 而无托管块的临时工作区
      当 运行触发配置加载的 change new --from 派生
      那么 stderr 不含 WARNING

  @req:r123
  规则: 版本戳退役与清理
    `init` 与 `init --update` MUST NOT 创建、读取或改写 `llmanspec/.sdd-state.json` 与 `llmanspec/.context/sdd-state.json`；`init --update` 的子根 sweep MUST NOT 删除这两个文件。升级手册 MUST 提示手动删除这两个文件并保留 `llmanspec/.context/` 目录。

    场景: 新建实例不写版本戳
      假如 一个无任何 llmanspec 实例的空目录
      当 运行 init
      那么 新旧版本戳路径都不存在

    场景: 升级手册提示删除版本戳
      假如 一个已安装本 CLI 的临时仓库
      当 运行 project migrate prompt --from-version 0.12.0 --to-version 0.13.0
      那么 输出含删除两个版本戳路径的步骤

  @req:r209
  规则: 技能面版本判断生命周期
    技能面从注入到落后、缺失、不兼容与再同步的迁移，以及单次命令内的版本判断分支，MUST 以 Studio 可解析的 0 步 `@state` 与 `@flow` 场景大纲落盘于本规格。

    @state
    场景大纲: 技能面生命周期
      例子:
        | 当前 | 触发 | 目标 |
        | 未注入 | repo-root 实例运行 init | 已注入 |
        | 已注入 | CLI 内置技能版本递增 | 落后 |
        | 落后 | init --update | 已注入 |
        | 已注入 | 技能目录被删除 | 缺失 |
        | 缺失 | init --update | 已注入 |
        | 已注入 | 技能包要求更高的 CLI | 不兼容 |
        | 不兼容 | 升级 CLI | 已注入 |
        | 已注入 | 版本一致且无异常 | [结束:技能面就绪] |
        | 落后 | 暂不更新 | [结束:继续旧技能] |
        | 缺失 | 接受降级运行 | [结束:无技能运行] |
        | 不兼容 | 暂不升级 CLI | [结束:阻断提示] |

    @flow
    场景大纲: 单次命令的版本判断分支
      例子:
        | 当前步骤 | 分支 | 下一步 |
        | 定位技能面 | 未初始化实例 | 静默 |
        | 定位技能面 | 已初始化但无可读技能 | 输出 WARNING 并指引 init --update |
        | 定位技能面 | 版本可读 | 校验 requires_cli |
        | 校验 requires_cli | CLI 不满足 | 输出 WARNING 并指引升级 CLI |
        | 校验 requires_cli | CLI 满足 | 与内置技能版本比较 |
        | 与内置技能版本比较 | 落后 | 输出 NOTE 并指引 init --check |
        | 与内置技能版本比较 | 相等或超前 | 静默 |
        | 输出 WARNING 并指引 init --update | 人类或 Agent 执行 | init --update 重写技能面 |
        | 输出 NOTE 并指引 init --check | 人类或 Agent 执行 | init --update 重写技能面 |
        | init --update 重写技能面 | 完成 | [结束:已注入] |
        | 输出 WARNING 并指引升级 CLI | 人类升级 CLI | 重新检查版本 |
        | 重新检查版本 | 重新定位 | 定位技能面 |
        | 静默 | 继续命令 | [结束:放行] |

    @nodes
    场景大纲: 版本判断节点
      例子:
        | 节点 | 类型 | 执行方 | 人类说明 |
        | 定位技能面 | 动作 | CLI | 优先取 git toplevel 的 .agents/skills；读不到可读技能时回退实例根；不在仓库内时取实例根 |
        | 校验 requires_cli | 判断 | CLI | 技能声明的 CLI 范围必须包含当前 CLI |
        | 与内置技能版本比较 | 判断 | CLI | 落后提示更新，相等与超前静默 |
        | 输出 WARNING 并指引 init --update | 动作 | CLI | 仅已初始化实例（AGENTS 托管块存在）且技能面无可读版本时触发，每进程至多一次 |
        | 输出 NOTE 并指引 init --check | 动作 | CLI | 技能版本严格旧于内置版本时每进程至多一次 |

  @req:r210
  规则: init --update 不静默降级超前技能包
    技能面最高版本高于 CLI 内置技能版本时，`init --update` MUST NOT 重写技能目录、MUST NOT 删除不在内置集合中的 `llman-sdd-*` 条目，除非显式传入 `--force`；跳过时 MUST 输出提示说明保留了超前技能包。`init`（非 `--update`）MUST 照常写入内置技能。

    场景: 超前技能包在 update 时被保留
      假如 一个已由 init 生成技能且版本被改成高于内置版本的临时工作区
      当 在工作区运行 init --update
      那么 技能版本仍为超前版本且输出含保留提示

    场景: --force 显式降级超前技能包
      假如 一个已由 init 生成技能且版本被改成高于内置版本的临时工作区
      当 在工作区运行 init --update --force
      那么 技能版本回到内置版本

  @req:r138
  规则: Studio CLI 协商技能指引与基线同步
    内置 zh-Hans 模板中的 `llman-sdd-studio`（含 `playbooks/collab.md`）MUST 包含 Studio CLI 协商指引，提示 Agent 收到 Studio 草稿 ID 时优先通过 `llman-sdd studio diff`、`llman-sdd studio validate`、`llman-sdd studio comment reply` 与 `llman-sdd studio revise` 核验与回复，并重申不得在默认分支直接改写 `llmanspec/specs/`；改动模板后 MUST 同步刷新仓库 `.agents/skills/` 与 `tests/golden/` 基线以通过 `check:skills-template-render`。

    场景: studio 渲染产物含 Studio CLI 协商指引
      假如 本仓库的等价 config(zh-Hans 与 bdd 配置)
      当 渲染全部 skills
      那么 studio 技能含 Studio CLI 协商指引且符合命令面门禁

  @req:r152
  规则: Studio Drift 漂移分流子手册与基线同步
    内置 zh-Hans 模板中的 `llman-sdd-studio/playbooks/drift.md`（经 `init` / `init --update` 渲染到 `.agents/skills/llman-sdd-studio/playbooks/drift.md`）MUST 引导编码 Agent 按 4 类直改代码分流法则（纯内部重构放行、合规细化提建议、破坏既有真理修代码、业务意图变化经 `--write-state` 推反向建议）消费 `llman-sdd studio drift` 最小切片包；顶层 `llman-sdd-studio/SKILL.md` MUST 通过 ethics 治理门与 golden 基线一致性比对。

    场景: studio drift 子手册渲染含四类分流法则且通过门禁
      假如 本仓库的等价 config(zh-Hans 与 bdd 配置)
      当 渲染全部 skills
      那么 studio drift 子手册包含四类直改代码分流法则与 studio drift 命令指引且顶层通过 ethics 门禁

  @req:r160
  规则: Studio 接入与协商子手册套件与基线同步
    内置 zh-Hans 模板中的 `llman-sdd-studio` MUST 提供两份按需子手册 `playbooks/onboard.md`（新项目接入与陌生仓库反向提炼图谱）与 `playbooks/collab.md`（消费 Studio Prompt/深链、结构化不可达回执、图规格体检与写保护三出口），随 `init` / `init --update` 渲染至 `.agents/skills/llman-sdd-studio/playbooks/`。两份子手册 MUST 仅引用真实存在的 Studio CLI 命令面，且顶层 `SKILL.md` 严格通过 ethics 治理门与 golden 基线一致性比对。

    场景: studio onboard 与 collab 子手册渲染含真实 CLI 指引并通过门禁
      假如 本仓库的等价 config(zh-Hans 与 bdd 配置)
      当 渲染全部 skills
      那么 studio onboard 与 collab 子手册含反向提炼与协商回执指引且顶层通过 ethics 门禁

  @req:r163
  规则: 人类定理只读协议、CLI 输出关注与治理下沉托管块
    内置 zh-Hans 模板的 `llmanspec-agents-stub.md`（落盘至 `llmanspec/AGENTS.md` 托管块，每会话仅加载一次）MUST 承载人类定理（`llmanspec/theorems/`）只读查阅与冲突停机升级协议、全局治理底线、中立客观不谄媚协作原则，以及 **「必须完整阅读并响应 `llman-sdd` 子命令输出（含 `next:`/`hint`/stderr `[NOTE]`）」** 约定；5 个内置领域技能顶层 `SKILL.md` 保持精简正交，完整通过 ethics 治理门与 golden 一致性门禁。

    场景: llmanspec AGENTS 托管块与全部渲染技能均满足治理门禁
      假如 本仓库的等价 config(zh-Hans 与 bdd 配置)
      当 渲染全部 skills 与 llmanspec AGENTS 模板
      那么 llmanspec AGENTS 含人类定理只读冲突停机升级与 CLI 输出关注约束且全部顶层技能通过 ethics 门禁

  @req:r175
  规则: specs 图方言选型参考与基线同步
    内置 zh-Hans 模板中的 `llman-sdd-specs`（含 `references/graph-dsl.md`）MUST 引导按五类形态选型（状态机 `@state`、流程图 `@flow`、决策表 `@decision_table`、节点属性 `@nodes`、嵌套列 `引用`），写明四 tag 白名单、0 步骤约定、`引用` 与 `验证` 语义、zh-Hans 中文列名、已合入 CLI 命令面（`studio validate --specs`、`spec transitions`、`validate --specs --strict`、`studio open`）以及图大纲与可执行测试边界。顶层 `SKILL.md` MUST 通过 ethics 治理门与 golden 基线一致性比对。

    场景: specs 技能与图方言参考含选型矩阵与真实命令面且通过门禁
      假如 本仓库的等价 config(zh-Hans 与 bdd 配置)
      当 渲染全部 skills
      那么 specs 技能与图方言参考包含选型矩阵与 studio validate --specs 指引且顶层通过 ethics 门禁

  @req:r183
  规则: specs 体检子手册与就地改绑定指引
    内置 zh-Hans 模板中的 `llman-sdd-specs/playbooks/doctor.md` MUST 引导在用户项目中诊断规格健康，含独立 Features/Gherkin 章处理反向胶水，要求先观察配置、测试入口与源码再下诊断；已配置 `check_dangling_bdd_command` 时反向证据来自 `validate --check`，未配置时只观察并列候选、停下等人裁。`llman-sdd-specs/SKILL.md` MUST 要求改场景标题或 GWT 时就地改绑定字面、禁止平行注册与为过测试倒改规格。

    场景: specs doctor 子手册含 Gherkin 章与人裁决且 specs 含就地改绑定指引
      假如 本仓库的等价 config(zh-Hans 与 bdd 配置)
      当 渲染全部 skills
      那么 specs doctor 子手册含 Features/Gherkin 章节与人裁决步骤且 specs 技能含就地改绑定与 check_dangling_bdd_command 指引

  @req:r201
  规则: 技能渐进式加载与独立裁判预检行为图谱
    0.12 技能体系的渐进式加载与下游无感升级流、以及独立裁判环境预检（`review-agent-env-preflight`）与多侧面审查流 MUST 以 Studio 可解析的 0 步 `@flow` 与 `@nodes` 场景大纲落盘于本规格。

    @flow
    场景大纲: 技能渐进式加载与下游无感升级流
      例子:
        | 当前步骤 | 分支 | 下一步 |
        | 检测 CLI 版本漂移 | 版本一致 | 加载顶层正交技能 |
        | 检测 CLI 版本漂移 | 版本不一致 | 提示运行 init --update |
        | 提示运行 init --update | 人类或 Agent 执行 | 原子同步技能子树与托管块 |
        | 原子同步技能子树与托管块 | 完成 | 加载顶层正交技能 |
        | 加载顶层正交技能 | 常规任务 | 执行并关注 CLI 输出 |
        | 加载顶层正交技能 | 命中专项场景 | 按需读取子手册 |
        | 按需读取子手册 | 完成 | 执行并关注 CLI 输出 |
        | 执行并关注 CLI 输出 | CLI 输出 next 或 fix | 按提示推进或修复 |
        | 执行并关注 CLI 输出 | 无阻塞 | [结束:完成] |

    @flow
    场景大纲: 独立裁判环境预检与多侧面审查流
      例子:
        | 当前步骤 | 分支 | 下一步 |
        | 检查子代理工具能力 | 不支持子代理 | 输出独立审查提示词并停机 |
        | 检查子代理工具能力 | 支持子代理 | 按多侧面派发独立只读裁判 |
        | 按多侧面派发独立只读裁判 | 汇总中立结果 | 判定是否存在 CRITICAL |
        | 判定是否存在 CRITICAL | 存在 CRITICAL | 打回选手修复并重跑门禁 |
        | 判定是否存在 CRITICAL | 无 CRITICAL | [结束:核验通过] |
        | 输出独立审查提示词并停机 | 交由人类决定 | [结束:等待人类独立审查] |

    @nodes
    场景大纲: 独立裁判环境预检与多侧面审查节点
      例子:
        | 节点 | 类型 | 执行方 | 人类说明 |
        | 检查子代理工具能力 | 判断 | Agent | 判断当前环境是否具备派发独立子代理的能力 |
        | 输出独立审查提示词并停机 | 动作 | Agent | 禁止选手自审，按 review.handoff_mode（ask/inline/file）交接独立审查 Prompt |
        | 按多侧面派发独立只读裁判 | 动作 | Agent | 按合约与定理/工程与测试/边界回归多侧面派发全新只读裁判（仅投喂 diff + specs + theorems） |
        | 判定是否存在 CRITICAL | 判断 | Agent | 汇总中立结论，存在 CRITICAL 必须打回 |
        | 打回选手修复并重跑门禁 | 动作 | Agent | 修复后重跑 validate --check 并派发全新裁判复审 |

  @req:r207
  规则: review 注释卫生侧面与托管块注释纪律
    内置 zh-Hans 模板的 `llman-sdd-review` MUST 在第二阶段多侧面表中提供第 4 独立只读侧面「注释卫生与根因审查」,聚焦审计 diff 中被保留的注释:
    新增 `~keep` 是否确为无法改变的外部平台/协议/供应商怪癖(无外部根因证明 MUST 判 WARNING 并要求重构)、lint/类型抑制是否压制真实正确性/安全缺陷(MUST 判 CRITICAL)、
    约束型注释是否应编码为类型/运行时断言/测试/人类定理后删除、`@llmanspec:` 锚点是否仍指向有效需求与场景,以及启用配置时只读复跑 `uncomment --check`;
    该侧面 MUST 给出 CRITICAL/WARNING/SUGGESTION 判据。内置 zh-Hans 模板的 `llmanspec-agents-stub.md` MUST 在协作原则中克制补充注释纪律提示
    (不写叙事注释、不滥用 `~keep` 与 lint 抑制、业务约束优先编码为类型/测试/定理),且 MUST NOT 新增独立大段。

    场景: review 技能渲染含注释卫生侧面与判据
      假如 本仓库的等价 config(zh-Hans 与 bdd 配置)
      当 渲染全部 skills
      那么 review 技能含注释卫生与根因审查侧面及 keep 标记与 uncomment 复跑与 CRITICAL 判据

    场景: 托管块含注释纪律提示
      假如 本仓库的等价 config(zh-Hans 与 bdd 配置)
      当 渲染全部 skills 与 llmanspec AGENTS 模板
      那么 llmanspec AGENTS 托管块含注释纪律提示且未新增独立大段
