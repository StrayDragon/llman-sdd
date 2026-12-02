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
    changes/archive/.gitkeep,并以托管块方式写 llmanspec/AGENTS.md(已有内容保留);根 AGENTS.md MUST NOT 写入托管块,`init --update` 遇到已有 LLMANSPEC 标记段时 MUST 删除该段并保留标记外正文,删完只剩空白时 MUST 删除该文件;`init --update` MUST 渲染全部内置
    skills 到 `.agents/skills/<stem>/SKILL.md`,且 MUST 仅清理 `llman-sdd-`
    前缀内候选集外的目录;每个渲染产物 MUST 通过 ethics 治理门(5 个 ethics 键齐全)。渲染产物与 golden
    基线(tests/golden/baseline/)的版本号归一化比对 MUST 覆盖内置 zh-Hans locale,且 MUST 随 bun test 套件运行;比对失败
    MUST 报出差异文件名并区分缺失、多余与内容不同。

    场景: 渲染与基线归一化一致
      假如 本仓库的等价 config(zh-Hans 与 bdd 配置)
      当 渲染全部 skills
      那么 与 golden 基线归一化版本号后 diff 为空
      而且 每个 SKILL.md 通过 ethics 治理门

    场景: 手动技能带发现阶段标识
      假如 一个无任何 llmanspec 实例的空目录
      当 运行 init
      那么 四个手动技能的描述以仅手动起句且带禁用自动调用与 openai.yaml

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
      当 渲染 propose skill 与 validation-hints 单元
      那么 产物含「可执行场景优先」判据小节标识与使用示例
      而且 zh-Hans 产物含该判据

  @req:r70
  规则: 模板指引语义对齐
    模板 skills 与 units(内置 zh-Hans)中对 CLI 的行为性指引 MUST 与实际值域与行为一致:review 人审检查点 MUST
    用无旗标调用(--capability 值域仅限 spec id)、已删除的兼容旗标 MUST NOT 再被推荐、change archive 收口 MUST 表述为自动提交 `archive(sdd)` 且要求干净工作区、定位规格 MUST 用 `list --specs` 再直读 `.feature` 且 MUST NOT 推荐 `index` 或 `context`、引用不存在的 JSON 字段 MUST NOT
    出现;propose「写 tasks.md」一节与 apply「勾选」一节 MUST 含约束句——tasks.md 只列实现与验证任务,收口(change archive)是流水线步骤 MUST NOT 列为任务;apply 模板 MUST 含门禁证据约束句——harness 证据 MUST 来自真实 harness(声称 harness 合格 MUST
    已用显式 `--check`,缺省结构门的通过不是 harness 通过、harness 失败 MUST 先查根因)、编辑与验证 MUST 串行(MUST NOT 同批并行工具调用)、
    前后对比类判据 MUST 在 change 分支上测量、重构类 task MUST 对比测试用例数,并 MUST 含验证阶梯(unit → 定向 BDD → `validate --check` →
    change archive)引导;verify 模板 MUST 含审查者亲自复跑门禁(经 `--check --strict` 取得真实 harness 证据,MUST NOT 采信实现者报告,不符为
    CRITICAL,harness 证据 MUST 经 `--check`)与前后对比测量位置核对;propose「写 tasks.md」一节 MUST 要求前后对比类完成判据注明在 change 分支上测量;对账 MUST 以自动门禁纳入 bun
    test 套件(随 qa 运行),以禁用模式与必含标记声明(模式 MUST 覆盖已移除命令 checkpoint/change
    delta/feature_delta/solidify/project import 与已删除旗标及修饰符),违例 MUST 逐条报出来源模板与违例原因,缺失必含标记 MUST
    同样报出模板与缺失标记;对账面为 packages/core/templates/** 模板源头,渲染产物与 golden
    基线为下游,模板字面对账不在下游重复设门(仓库自带产物的新鲜度比对是独立门禁,见 r80)。apply 与 verify 模板(zh-Hans)MUST 声明 opt-in
    harness 语义:`validate` 缺省不执行 harness、声称全量 harness 证据 MUST 经显式 `--check`、缺省结构门的通过不是 harness 通过、收口会执行已配置的
    `specs.check_command` 因此收口前不必再跑一遍该命令。模板源头 MUST 自洽:围栏代码块之外的行加粗标记 MUST 成对(`**` 计数为
   偶数),违例 MUST 报出来源模板与行号;模板中以 `# language:` 头声明的示例块 MUST 能被本仓 spec 解析器解析,违例 MUST 报出来源模板与解析错误;
   `UNIT_FILES` 的每个单元 MUST 至少被一处模板 `unit("<id>")` 引用,未被引用的单元 MUST 报出。三面 MUST 以自动门禁纳入 bun
   test 套件(随 qa 运行),违例 MUST 逐条报出,且 MUST 以可独立调用的辅助函数覆盖人工植入的缺陷样本(奇数 `**`、不可解析示例、未引用单元)。

    场景: 指引语义对齐门禁通过
      假如 工作目录是仓库根
      当 执行命令 "bun test tests/unit/template-guidance-parity.test.ts"
      那么 退出码为 0

  @req:r71
  规则: authoring helpers 撰写引导
    propose 撰写引导 MUST 将 spec authoring helpers 声明为结构化新增首选(next-req-id 全局 id 分配、add-req/add-scenario
    追加规则与验收、skeleton 新建 capability、resolve-req 反查),手改 .feature MUST 保留为逃生门;feature-contract 与 skeleton 引导 MUST 声明 capability 即 discover 分配后的 spec id、等于 `功能:` 标题,MUST NOT 要求或生成 `# capability:` 头;引导 MUST 对使用者可见:算出的指引文本
    MUST 声明该约定,MUST NOT 依赖不会被 init 落盘到使用者仓库的单元文本;引导 MUST 在内置 zh-Hans 模板中存在。

    场景: authoring helpers 引导入渲染产物
      假如 本仓库的等价 config(zh-Hans 与 bdd 配置)
      当 渲染 propose skill 与 validation-hints 单元
      那么 zh-Hans 产物含 authoring helpers 引导标识

  @req:r80
  规则: 仓库自带 skills 新鲜度
    本仓库已提交的 `.agents/skills` 中 `llman-sdd-` 前缀产物 MUST 与 golden 基线 zh-Hans
    集(tests/golden/baseline/skills)版本号归一化后一致,非该前缀的目录 MUST NOT 参与比对;比对 MUST 随
    check:skills-template-render(qa)运行,比对前 MUST 断言仓库 llmanspec/config.yaml 的 locale 与 specs.check_command(或经兼容提升等价的旧 bdd 配置)与
    golden 等价 config 一致;失败 MUST 报出差异文件名并区分缺失、多余与内容不同,且 MUST 提示运行 `init --update`。

    场景: 仓库自带 skills 与基线一致
      假如 工作目录是仓库根
      当 比对仓库自带 skills 与 golden 基线
      那么 自带 skills 比对无差异


    场景: 自带 skills 过期被报出
      假如 仓库自带 skills 的临时副本中 "llman-sdd-quick/SKILL.md" 被改动
      当 比对该副本与 golden 基线
      那么 比对报出 "llman-sdd-quick/SKILL.md" 为内容不同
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
  规则: 模板强度词汇表唯一与 check-stc 文风门
    模板 skills 与 units 的指令强度词汇在同一语言内 MUST 唯一:zh-Hans 模板正文要求级只用 必须/不得、推荐级只用 宜/不宜、允许级只用 可/不必、能力级只用 能/不能,禁止以 MUST、SHALL、不要、禁止、勿、务必、应、建议 表达强度;引用 spec 合约原文的语句(如 specs 的 MUST/SHALL 逐条落实)保留被引对象词汇,豁免段以白名单正则维护于 template-guidance-parity 断言。zh-Hans 模板文风 MUST 经 check:stc 门禁守护:scripts/check-stc.ts 对 packages/core/templates/zh-Hans 逐文件执行 stc check --profile for-instruction-writing --json,errors 计数 MUST 不高于 scripts/stc-baseline.json 的 per-file 上限,基线只许随 change 下调;该门 MUST 随 qa 运行。语义正确性仍由 template-guidance-parity 与 golden 渲染门独立守护,check:stc 不得替代二者;误报经 stc-disable-next-line 行注释豁免并附理由。

    场景: check-stc 门禁与 MUST 边界断言通过
      假如 工作目录是仓库根
      当 执行命令 "bun run check:stc"
      那么 退出码为 0
      而且 模板文风门随 qa 聚合运行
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
    内置 zh-Hans 模板中的 `llman-sdd-explore` 与 `llman-sdd-propose` MUST 包含 Studio CLI 协商指引，提示 Agent 收到 Studio 草稿 ID 时优先通过 `llman-sdd studio diff`、`llman-sdd studio validate`、`llman-sdd studio comment reply` 与 `llman-sdd studio revise` 核验与回复，并重申不得在默认分支直接改写 `llmanspec/specs/`；改动模板后 MUST 同步刷新仓库 `.agents/skills/` 与 `tests/golden/` 基线以通过 `check:skills-template-render`。

    场景: explore 与 propose 渲染产物含 Studio CLI 协商指引
      假如 本仓库的等价 config(zh-Hans 与 bdd 配置)
      当 渲染全部 skills
      那么 explore 与 propose 技能均含 Studio CLI 协商指引且符合模板强度词与命令面门禁

  @req:r152
  规则: llman-sdd-studio-drift 技能模板与基线同步
    内置 zh-Hans 模板 MUST 新增 `llman-sdd-studio-drift` 技能（经 `init` / `init --update` 渲染到 `.agents/skills/llman-sdd-studio-drift/SKILL.md`），引导编码 Agent 按 4 类直改代码分流法则（纯内部重构放行、合规细化提建议、破坏既有真理修代码、业务意图变化经 `--write-state` 推反向建议）消费 `llman-sdd studio drift` 最小切片包；MUST 通过 ethics 治理门、模板强度词门禁（r97）、check:stc 文风门与 golden 基线一致性比对。

    场景: studio-drift 技能模板渲染含四类分流法则且通过门禁
      假如 本仓库的等价 config(zh-Hans 与 bdd 配置)
      当 渲染全部 skills
      那么 studio-drift 技能包含四类直改代码分流法则与 studio drift 命令指引且通过 ethics 门禁

  @req:r160
  规则: Studio 接入与协商精简技能套件与基线同步
    内置 zh-Hans 模板 MUST 新增两份精炼技能 `llman-sdd-studio-onboard`（新项目接入与陌生仓库反向提炼图谱）与 `llman-sdd-studio-collab`（消费 Studio Prompt/深链、结构化不可达回执、图规格体检与写保护三出口），随 `init` / `init --update` 渲染至 `.agents/skills/`。
    两份模板 MUST 仅引用真实存在的 Studio CLI 命令面（不得虚构子命令），严格通过 ethics 治理门、模板强度词门禁（r97）、check:stc（基线 0）与 golden 基线一致性比对。

    场景: studio-onboard 与 studio-collab 技能渲染含真实 CLI 指引并通过门禁
      假如 本仓库的等价 config(zh-Hans 与 bdd 配置)
      当 渲染全部 skills
      那么 studio-onboard 与 studio-collab 技能含反向提炼与协商回执指引且通过 ethics 门禁

  @req:r163
  规则: 人类定理全域只读注入、冲突升级协议与核心技能轻量化精简
    内置 zh-Hans 模板的根 `AGENTS.md` 托管块、`llmanspec-agents-stub.md` 与全部内置技能模板（经共享协议单元统一注入，不得遗漏 `quick`/`draft`/`ff`/`graph`/`validate`/`specs-*` 等任意技能）MUST 注入人类定理（`llmanspec/theorems/`）只读查阅与冲突停机升级协议：要求 Agent 会话先以 `llman-sdd theorem list` 查阅并严守硬不变量，严禁擅自修改、删除或绕过定理文件；遇需求或实现与人类定理冲突时 MUST 立即停工并向人类报告冲突详情等待裁决。
    核心 4 份技能模板（`llman-sdd-propose`、`llman-sdd-apply`、`llman-sdd-verify`、`llman-sdd-archive`）MUST 保持精简聚焦（不复读共享单元与教材式套话），同时完整保留 r70/r66/r138/r19 全部契约标记并通过 check:stc 与 golden 一致性门禁。

    场景: 根 AGENTS 与全部渲染技能均含人类定理只读与冲突升级约束且通过门禁
      假如 本仓库的等价 config(zh-Hans 与 bdd 配置)
      当 渲染全部 skills、根 AGENTS 模板与 llmanspec AGENTS 模板
      那么 根 AGENTS、llmanspec AGENTS 与全部内置技能均含 llmanspec/theorems 只读与冲突停机升级约束且通过 ethics 门禁

  @req:r175
  规则: llman-sdd-specs-structure 技能模板与基线同步
    内置 zh-Hans 模板 MUST 新增 `llman-sdd-specs-structure` 技能（经 `init` / `init --update` 渲染到 `.agents/skills/llman-sdd-specs-structure/SKILL.md`），在规格大段规则文字需要在 Studio 看见行为逻辑时引导按判定表选型（状态机 `@state`、流程图 `@flow`、决策表 `@decision_table`、节点属性 `@nodes`、嵌套列 `引用`）。技能 MUST 写明白名单：仅这四个 tag 纳入图、无 tag 不抽图、方言大纲 0 步骤且 MUST NOT 写 Given/When/Then、`引用` 单元格为 `@req:<id>` 嵌套指针、`验证` 是 `@flow` 边上指向已有 `@req` 的追溯（不是嵌套、也不是证明那一行被测过）。技能 MUST 只写 zh-Hans 中文列名（`当前|触发|目标`、`当前步骤|分支|下一步`），MUST 要求见到 `from|event|to` 或 `初始状态|事件|目标状态` 时直接改写成中文列名，MUST NOT 写中英别名混用或「两种都能用」。MUST 只引用已合入 CLI（`studio validate --specs`、`spec transitions`、`validate --specs --strict`、`studio open`），MUST NOT 引用不存在的子命令。技能 MUST 用白话写清：图大纲是给人与 Studio 看的表；`validate --specs` 通过只说明表格结构合法，不说明代码按表执行；0 步图大纲不是 BDD 场景，MUST NOT 要求它们带可被 `bun test tests/bdd` 执行的步骤；有图 tag 且表里有数据行算「绑定」只表示规格形状写全，不表示这些行被测试跑过。技能 MUST 写清：`@state` 与 `@decision_table` 若要约束代码，由项目测试调用生产函数；本工具不提供读边列表的库；`@flow` 与 `@nodes` 不得假装逐行打生产函数。MUST 通过 ethics 治理门、模板强度词门禁、check:stc 与 golden 基线一致性比对。

    场景: specs-structure 技能模板渲染含判定表与真实命令面且通过门禁
      假如 本仓库的等价 config(zh-Hans 与 bdd 配置)
      当 渲染全部 skills
      那么 specs-structure 技能包含选型判定表与 studio validate --specs 指引且通过 ethics 门禁
  @req:r183
  规则: 规格体检技能与就地改绑定指引
    内置 zh-Hans 模板 MUST 新增通用技能 llman-sdd-specs-doctor(经 init / init --update 渲染到 .agents/skills/llman-sdd-specs-doctor/SKILL.md),用于在用户项目中诊断规格健康。技能 MUST 含独立 Features/Gherkin 章处理反向胶水;agent MUST 先观察 llmanspec/config.yaml、测试入口与源码再下诊断。已配置 check_dangling_bdd_command 时反向证据 MUST 来自 validate --check;未配置时 MUST 只观察并列候选、停下等人裁(补规格或删胶水再追实现)。MUST NOT 引入新 CLI,MUST NOT 把用户 runner 写成封闭枚举。正向 MUST 交给 check_command;SDD 绑定 MUST 仍只来自 spec unbound。propose 与 apply 模板 MUST 要求改场景标题或 GWT 时就地改绑定字面、禁止平行注册、禁止为过测试倒改规格,且已配置 check_dangling_bdd_command 时改完跑 validate --check。MUST 通过 ethics 治理门、模板强度词门禁、check:stc 与 golden 基线一致性比对。

    场景: specs-doctor 含 Gherkin 章与人裁决且不发明命令
      假如 本仓库的等价 config(zh-Hans 与 bdd 配置)
      当 渲染全部 skills
      那么 specs-doctor 技能含 Features/Gherkin 章节与人裁决步骤且通过 ethics 门禁

    场景: propose 与 apply 含就地改绑定约束
      假如 本仓库的等价 config(zh-Hans 与 bdd 配置)
      当 渲染全部 skills
      那么 propose 与 apply 技能含就地改绑定与 check_dangling_bdd_command 指引
