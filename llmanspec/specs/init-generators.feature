# language: zh-CN
# purpose: 定义模板渲染语义、locale 兜底链、init 产物面与 skills 命名空间治理,验收基准为渲染基线归一化 diff。

功能: init-generators

  @req:r17
  规则: 模板渲染语义
    模板变量 MUST 全部为字符串注入,未定义变量 MUST 渲染为空(Lenient);`unit(id)` MUST 递归展开对应单元内容(同环境同变量),嵌套深度 MUST 以 32
    为上限,缺失 id MUST 报错;渲染产物 MUST 去除尾随空白,落盘时 MUST 以单一换行结尾。

    场景: 模板渲染语义可执行验收
      假如 模板引擎与样例单元表
      当 渲染样例模板并经 init 落盘临时工作区
      那么 未定义变量渲染为空且字符串变量注入一致
      而且 unit 递归展开且缺失 id 与嵌套超限均报错
      而且 渲染产物无尾随空白且落盘产物以单一换行结尾

  @req:r18
  规则: locale 兜底链
    locale MUST 先归一化:zh 前缀(zh/zh-cn/zh-hans)、en 前缀、空值与未知取值一律归一为内置默认 `zh-Hans`(项目 config 显式
    `locale: en` 亦归一为 zh-Hans);回退链 MUST 为 [归一化值, 语言主部, zh-Hans] 去重序列,链尾 MUST 为内置默认 zh-Hans;
    单元资源 MUST 按 unit 级独立回退(首个命中 locale 生效)。

    场景: locale 兜底链可执行验收
      假如 locale 输入集与双语资源桩
      当 计算 locale 归一化、回退链与资源回退
      那么 zh 与 en 前缀、空值与未知取值均归一为 zh-Hans
      而且 回退链为去重的归一化值语言主部与 zh-Hans 序列
      而且 资源按 unit 级独立回退且首个命中 locale 生效

  @req:r19
  规则: init 产物面与命名空间治理
    `init` MUST 产出 llmanspec/config.yaml(含 $schema 头行与 locale 缺省)、specs/.gitkeep、
    changes/archive/.gitkeep,并以托管块方式写 llmanspec/AGENTS.md(已有内容保留);根 AGENTS.md MUST NOT 写入托管块,`init --update` 遇到已有 LLMANSPEC 标记段时 MUST 删除该段并保留标记外正文,删完只剩空白时 MUST 删除该文件;`init --update` MUST 将 5 个内置领域技能包(`llman-sdd-specs`/`llman-sdd-studio`/`llman-sdd-change`/`llman-sdd-review`/`llman-sdd-autopilot`)渲染到 `.agents/skills/<name>/SKILL.md` 及对应嵌套 `playbooks/*.md` / `references/*.md`,且 MUST 仅清理 `llman-sdd-` 前缀内候选集外的目录及已保留技能目录内的过期子文件,并输出迁移摘要;每个顶层 `SKILL.md` MUST 通过 ethics 治理门(5 个 ethics 键齐全)。渲染产物与 golden 基线(tests/golden/baseline/)的版本号归一化比对 MUST 覆盖内置 zh-Hans locale 全部子树文件,且 MUST 随 bun test 套件运行;比对失败 MUST 报出差异文件名并区分缺失、多余与内容不同。

    场景: 渲染与基线归一化一致
      假如 本仓库的等价 config(zh-Hans 与 bdd 配置)
      当 渲染全部 skills
      那么 与 golden 基线归一化版本号后 diff 为空
      而且 每个 SKILL.md 通过 ethics 治理门

    场景: 手动技能带发现阶段标识
      假如 一个无任何 llmanspec 实例的空目录
      当 运行 init
      那么 手动技能的描述以仅手动起句且带禁用自动调用与 openai.yaml

  @req:r49
  规则: init 目标路径
    `init [path]` MUST 支持位置参数指定目标目录(相对或绝对,不存在 MUST 自动创建),全部产物(llmanspec/、llmanspec/AGENTS.md、
    .agents/skills/)MUST 落在该目录下;缺省 MUST 为当前目录。

    场景: init 子目录目标
      假如 一个空的临时工作区
      当 运行 init 指向不存在的子目录
      那么 产物面完整落在该子目录下

  @req:r50
  规则: init locale 选项别名与生效 locale 优先级链
    `init` MUST 接受 `--lang <locale>` 作为 `--locale` 的别名(渲染语义完全等效);两者同给 MUST 报错。
    渲染生效 locale MUST 按 `工作区 config 显式 locale 键 > CLI 选项 > 内置默认 'zh-Hans'` 解析;config.yaml 缺失时 MUST 生成 config
    并取 `CLI 选项 > 内置默认` 写入 locale;每个 workspace 实例 MUST 独立解析生效 locale,实例间不继承。
    既有 config.yaml 无显式 `locale` 键时,init 与 `init --update` MUST 输出 WARNING 指明实际回退值与修复路径(补键或显式传选项)。

    场景: lang 别名等效
      假如 一个空的临时工作区
      当 运行 init --lang zh-Hans
      那么 config locale 为 zh-Hans 且同给两个别名报错

    场景: update 时工作区 config locale 压制 CLI 选项
      假如 一个 locale 为 zh-Hans 的已初始化工作区
      当 运行 init --update --locale en
      那么 llmanspec/AGENTS.md 托管块仍为 zh-Hans 渲染且 config locale 保持 zh-Hans

    场景: config 缺 locale 键时 CLI 选项生效并告警
      假如 一个 config.yaml 无 locale 键的已初始化工作区
      当 运行 init --update --locale zh-Hans
      那么 llmanspec/AGENTS.md 托管块为 zh-Hans 渲染且 stderr 含缺键 WARNING

    场景: config 缺 locale 键且无选项时回退内置并告警
      假如 一个 config.yaml 无 locale 键的已初始化工作区
      当 运行 init --update
      那么 llmanspec/AGENTS.md 托管块为 zh-Hans 渲染且 stderr 含缺键 WARNING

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
  @req:r93
  规则: init 逐根与 agent 面 skills 策略
    init MUST 保持逐根构造(init [path] 定根、路径根相对、无嵌套守卫,根间重叠不做交叉校验);子根 init 写 llmanspec/AGENTS.md 托管块,MUST NOT 写根 AGENTS.md 托管块。`.agents/skills` 仅当目标为仓库根实例时注入:子根 init 缺省 MUST NOT 注入 skills 且 MUST NOT 清理 skills 命名空间,--skills 旗标显式开启子根注入。`init --update` 在任意实例根上运行 MUST 复用根发现算子刷新全部发现根的 llmanspec/AGENTS.md 托管块,并剥离各根 AGENTS.md 上已有的 LLMANSPEC 标记段(per-workspace,不限于仓库根目标),skills 渲染与 llman-sdd-* 命名空间清理仍仅作用于仓库根实例。
    托管块 marker 更新契约:START 与 END 双标记齐且有序时 MUST 原位替换块体(标记外既有内容保留);END 先于 START MUST 报错;标记缺失时 MUST 将整块前置插入。

    场景: 子根 init 缺省不注入 skills
      假如 一个 git 仓库的临时目录
      当 运行 init packages/tui 与 init packages/tui --skills
      那么 子根 llmanspec 托管块写入且缺省无 .agents/skills 且 --skills 后注入

    场景: 子根 update 刷新全部发现根托管块
      假如 一个含根实例与子根实例的 git 仓库且两实例托管块均被篡改
      当 在子根运行 init --update
      那么 根实例与子根实例的 llmanspec 托管块均恢复为当前模板渲染且子根仍无 .agents/skills

    场景: 托管块 marker 更新契约
      假如 含双标记的 AGENTS.md 内容样例集(块体可替换、END 先于 START、标记缺失)
      当 逐样例执行块体更新
      那么 双标记有序样例块体被替换且标记外内容保留、逆序样例报错、缺失样例整块前置插入

  @req:r97
  规则: 模板自然写作与移除 STC 机械文风门
    内置 zh-Hans 模板 MUST 以表达清晰、自然、中立客观、少黑话为原则;不再保留 `check:stc`、`scripts/check-stc.ts`、`scripts/stc-baseline.json` 与机械强度词禁用表。语义与命令面正确性由 `template-guidance-parity`、`template-cli-parity` 与 golden 渲染门独立守护。

    场景: 模板门禁不再依赖 check-stc
      假如 工作目录是仓库根
      当 检查 qa 门禁聚合配置
      那么 scripts/qa.ts 与 package.json 不含 check:stc 且 scripts/check-stc.ts 不存在
  @req:r106
  规则: init 新建实例告警
    目标根不存在有效 llmanspec 实例而其祖先存在有效实例时,init MUST 输出 WARNING 指明将新建独立实例与最近既有实例的位置;祖先也不存在有效实例时 MUST NOT 告警。实例根判定 MUST 复用根发现算子的有效性判据(config.yaml 或 specs/ 子目录)。

    场景: 新建实例触发告警
      假如 一个根实例已初始化的 git 仓库
      当 在其空子目录运行 init packages/tui
      那么 packages/tui 成为新实例且 stderr 含指向根实例位置的 WARNING

    场景: 空白项目不告警
      假如 一个无任何 llmanspec 实例的空目录
      当 运行 init
      那么 stderr 无新建实例 WARNING 且实例正常创建

  @req:r122
  规则: init --check 核对技能版本
    `init --check` MUST 读取 `.agents/skills/llman-sdd-*/SKILL.md` 的 metadata.version,且 MUST NOT 写入文件。主版本号与次版本号都等于当前 CLI 时退出码 MUST 为 0。没有 llman-sdd 技能、读不出版本、或主/次版本不同时退出码 MUST 非零,且输出 MUST 包含 `llman-sdd init --update`。补丁号可以不同。`--check` 与 `--update` 同给 MUST 报错且退出码非零。

    场景: 版本匹配的技能通过检查
      假如 一个已由 init 生成技能的临时工作区
      当 运行 init --check
      那么 init check 退出码为 0 且工作区未被改写

    场景: 主次版本不同要求更新
      假如 一个已由 init 生成技能且其中一个版本被改成 0.0.1 的临时工作区
      当 运行 init --check
      那么 init check 退出码非零且输出包含 init --update

    场景: check 与 update 互斥
      假如 一个无任何 llmanspec 实例的空目录
      当 运行 init --check --update
      那么 init check 与 update 同给时退出码非零

  @req:r123
  规则: 版本戳路径
    `init` 与 `init --update` MUST 把 CLI 版本写到 `llmanspec/.sdd-state.json`，且 MUST NOT 创建或改写 `llmanspec/.context/sdd-state.json`。读取 MUST 先读新路径；新路径不存在时 MUST 读旧路径。新路径存在但损坏时 MUST 视为没有记录，不得改读旧路径。旧文件 MUST NOT 被删除。

    场景: 新建实例只写新路径
      假如 一个无任何 llmanspec 实例的空目录
      当 运行 init
      那么 版本戳写在新路径且旧路径不存在

    场景: 旧路径只读回退且更新保留旧文件
      假如 一个已由 init 生成技能的临时工作区
      假如 版本戳被挪到旧路径
      当 再运行 init --update
      那么 新路径写入版本且旧路径文件仍在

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
        | 节点 | 类型 | 执行方 | 人类说明 | 落地锚点 |
        | 检查子代理工具能力 | 判断 | Agent | 判断当前环境是否具备派发独立子代理的能力 | packages/core/templates/zh-Hans/skills/llman-sdd-review/SKILL.md |
        | 输出独立审查提示词并停机 | 动作 | Agent | 禁止选手自审，按 review.handoff_mode（ask/inline/file）交接独立审查 Prompt | packages/core/templates/zh-Hans/skills/llman-sdd-review/SKILL.md |
        | 按多侧面派发独立只读裁判 | 动作 | Agent | 按合约与定理/工程与测试/边界回归多侧面派发全新只读裁判（仅投喂 diff + specs + theorems） | packages/core/templates/zh-Hans/skills/llman-sdd-review/SKILL.md |
        | 判定是否存在 CRITICAL | 判断 | Agent | 汇总中立结论，存在 CRITICAL 必须打回 | packages/core/templates/zh-Hans/skills/llman-sdd-review/SKILL.md |
        | 打回选手修复并重跑门禁 | 动作 | Agent | 修复后重跑 validate --check 并派发全新裁判复审 | packages/core/templates/zh-Hans/skills/llman-sdd-review/SKILL.md |
