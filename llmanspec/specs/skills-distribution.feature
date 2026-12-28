# language: zh-CN
# purpose: 定义仓库自带 skills 新鲜度、版本戳与 init --check、模板指引对齐、托管块治理、Studio/specs/review 技能套件基线同步契约与 review 注释卫生审查侧面。

功能: skills-distribution

  @req:r66
  规则: 主动分层图对齐与可执行场景判据
    `llman-sdd-specs` 撰写引导 MUST 将「主动以分层 `@state`/`@flow` 图谱对齐（顶层主图 + `@nodes` `引用` 子图下钻 + 经人类确认粒度后再实施）」置于显要位置，并保留「可执行场景优先判据」：项目配置了可执行 BDD 时，可自动化判定行为优先写成嵌套 `场景:`（GWT），抽象边界保留为裸 `规则:`；同时避免在模板中保留历史标签或已移除命令的墓碑式描述，并明确要求凡涉及 `@state`/`@flow`/`@decision_table`/`@nodes` 图谱新增或修改，Agent 在向人类汇报/结束语前 MUST 附变动 `.feature` 链接；人类已运行 `llman-sdd studio serve --open` 并给出 `<base>` 时 MUST 追加目标图 Studio 深链，人类未提供 `<base>` 时 MUST 附 `llman-sdd studio serve --open` 启动提示，Agent MUST NOT 自行启动或复用 Studio Hub。图谱标签口径 MUST 由 `BUILTIN_GLOSSARY` 生成单元注入并与 `llman-sdd spec transitions` 一致，模板 MUST NOT 手写第二份标签表。判据 MUST 在内置 zh-Hans 模板中存在。

    场景: 配对判据入渲染产物
      假如 本仓库的等价 config(zh-Hans 与 bdd 配置)
      当 渲染 specs skill 与核心模板
      那么 产物含「可执行场景优先」判据与分层图对齐指引
      而且 zh-Hans 产物含该判据

    @flow
    场景大纲: 主动分层图对齐与自由变更协作流
      例子:
        | 当前步骤         | 分支                       | 下一步           | 执行方 |
        | 启动任务或批量规划 | 运行 theorem list 全局核对 | 项目定理前置核对 | Agent  |
        | 项目定理前置核对 | 与硬定理冲突               | [结束:冲突停机交人类] | Agent |
        | 项目定理前置核对 | 无冲突                     | 判定复杂度与载体 | Agent  |
        | 判定复杂度与载体 | 常规小改动                 | 编码与常规测试   | Agent  |
        | 判定复杂度与载体 | 复杂状态或业务主流程       | 分层图谱对齐     | Agent  |
        | 判定复杂度与载体 | 跨会话或依赖规划           | 自由变更工作区   | Agent  |
        | 分层图谱对齐     | 人类确认主干与下钻粒度     | 编码与常规测试   | 人类   |
        | 自由变更工作区   | 完成探索并绑定分支         | 编码与常规测试   | Agent  |
        | 编码与常规测试   | 按配置自判验收门禁通过     | 独立裁判核验     | Agent  |
        | 独立裁判核验     | 核验通过                   | [结束:交付完成]  | Agent  |
        | 独立裁判核验     | 等待人类独立审查           | [结束:等待人类审查] | 人类 |
        | 独立裁判核验     | 停机升级人类               | [结束:冲突停机交人类] | 人类 |

    @nodes
    场景大纲: 主动分层图对齐与自由变更节点说明
      例子:
        | 节点             | 类型 | 引用                                  | 执行方 | 人类说明 |
        | 启动任务或批量规划 | 动作 |                                       | Agent  | 接收单次需求或规划一批带依赖的 change，写代码前先核对全量项目定理 |
        | 项目定理前置核对 | 判断 |                                       | Agent  | 运行紧凑 `theorem list` 扫全仓红线（覆盖路径之外的语义约束），命中则用 `theorem show` 核对细则 |
        | 判定复杂度与载体 | 判断 |                                       | Agent  | 常规小改直奔编码测试；复杂状态/主流程走分层图谱；跨会话/多任务走自由变更工作区 |
        | 分层图谱对齐     | 动作 |                                       | 人类   | Agent 绘出 5–9 节点顶层 `@state`/`@flow` 主图与 `@nodes` `引用` 子图清单，在 Studio 经人类确认主干与下钻粒度 |
        | 自由变更工作区   | 动作 |                                       | Agent  | `changes/<id>/` 为非标准变化量工作区，自由使用短笔记、交互式 HTML、草图或原型对齐意图 |
        | 编码与常规测试   | 动作 |                                       | Agent  | 按确认边界编码并以常规测试验收，编辑与验证严格串行，并响应 CLI `[hint]` 提示 |
        | 独立裁判核验     | 动作 | @req:r201#独立裁判环境预检与多侧面审查流 | Agent  | 点入查看独立只读裁判子流程：首要核查项目定理（含语义违背）、真实门禁与收敛控制 |

  @req:r70
  规则: 模板指引语义对齐
    模板 skills(含嵌套 playbooks/references)与 units(内置 zh-Hans)中对 CLI 的行为性指引 MUST 与实际值域与行为一致:review 人审检查点 MUST 用无旗标调用(--capability 值域仅限 spec id)、已删除的兼容旗标 MUST NOT 再被推荐、change archive 收口 MUST 表述为自动提交 `archive(sdd)` 且要求干净工作区、定位规格 MUST 用 `list --specs` 再直读 `.feature` 且 MUST NOT 推荐 `index` 或 `context`、引用不存在的 JSON 字段 MUST NOT 出现;change 模板 MUST 声明 tasks.md 为可选且只列实现与验证任务,收口(change archive)是流水线步骤 MUST NOT 列为任务;托管 AGENTS 与 5 个领域技能模板的验收门禁引导 MUST 先读 `llmanspec/config.yaml` 的 `specs:` 段按配置自判,不得无条件要求 `--check --strict`:配置了非空 `specs.check_command` 或 `specs.check_dangling_bdd_command` 时 MUST 保留 `--check --strict` 强门禁与真实 harness 证据,两者均未配置时 MUST 引导 `validate --all --strict`、启用 `specs.anchors.enabled` 时的 `validate --anchors --strict` 并结合项目自身测试输出;review 模板 MUST 含 `review-agent-env-preflight` 预检(禁止选手自审、无子代理环境按 `review.handoff_mode` 停机交接、有子代理环境按多侧面派发独立只读裁判)与按配置自判的真实门禁证据约束(MUST NOT 采信实现者报告,不符为 CRITICAL),且 MUST 要求裁判直接读取 `llmanspec/config.yaml` 的 `specs.verify_prompt`,不得把易变命令文本静态烘入模板。对账 MUST 以自动门禁纳入 bun test 套件(随 qa 运行),以禁用模式与必含标记声明(模式 MUST 覆盖已移除命令 checkpoint/change delta/feature_delta/solidify/project import 与已删除旗标及修饰符),违例 MUST 逐条报出来源模板与违例原因,缺失必含标记 MUST 同样报出模板与缺失标记;对账面为 packages/core/templates/** 模板源头。模板源头 MUST 自洽:围栏代码块之外的行加粗标记 MUST 成对(`**` 计数为偶数);模板中以 `# language:` 头声明的示例块 MUST 能被本仓 spec 解析器解析;`UNIT_FILES` 的每个单元 MUST 至少被一处模板 `unit("<id>")` 引用;生成单元的标签集合 MUST 与 `BUILTIN_GLOSSARY` 及 `DIALECT_TAGS` 一致,有固定列族的标签列名 MUST 与 `TRANSITIONS_INTROSPECTION` 一致,形态与边界为编辑口径;模板中的 `@tag` MUST 属于 `DIALECT_TAGS` 加 `@req`,`@llmanspec` 漂移锚点命名空间除外;托管块与受控子目录 AGENTS 渲染 MUST 加载单元注册表。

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
    `init --check` MUST 读取技能面下 `llman-sdd-*` 条目的 frontmatter `metadata.version`，技能面位置与 r208 一致（优先 git toplevel 的 `.agents/skills`，读不到可读技能时回退实例根），且 MUST NOT 写入文件。候选集内应装技能包齐备（候选集按仓库根实例 modules 派生，见 config-modules @req:r234；无 modules 段时为全部五包）、且全部已装 llman-sdd-* 技能版本的主次版本（major.minor）等于当前 CLI 版本的主次版本时退出码 MUST 为 0。技能主次版本落后于 CLI、技能之间主次版本不一致、缺少任一应装技能包、没有 llman-sdd 技能或读不出版本时退出码 MUST 非零；技能主次版本超前于 CLI 时 MUST 非零并指引升级 CLI 或 `init --update` 降级。非零输出 MUST 包含 `llman-sdd init --update`（超前时 MUST 同时指引升级 CLI）。`--check` 与 `--update` 同给 MUST 报错且退出码非零。

    场景: 版本匹配的技能通过检查
      假如 一个已由 init 生成技能的临时工作区
      当 运行 init --check
      那么 init check 退出码为 0 且工作区未被改写

    场景: 补丁版本不同但主次相同通过检查
      假如 一个已由 init 生成技能且补丁版本不同但主次版本相同的临时工作区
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

    场景: 超前技能包被拒绝
      假如 一个已由 init 生成技能且版本被改成高于内置版本的临时工作区
      当 运行 init --check
      那么 init check 退出码非零且报出技能版本超前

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
    CLI 命令加载项目配置时 MUST 至多输出一条版本 `[NOTE]` 与一条技能面 `[WARNING]`（每进程各至多一次）。技能面位置 MUST 优先取 git toplevel 的 `.agents/skills`，读不到可读技能时回退实例根；不在 git 仓库内时取实例根；子根实例 MUST 共享顶层技能面而不是自建。已初始化实例（`llmanspec/AGENTS.md` 含 `LLMANSPEC:START` 托管块）的技能面没有可读的 `llman-sdd-*` `metadata.version` 时 MUST 输出 `[WARNING]` 指引 `llman-sdd init --update`；未初始化的裸 `llmanspec/` MUST 静默。技能主次版本落后于 CLI 时 MUST 输出 `[NOTE]` 指引 `llman-sdd init --check` 与 `llman-sdd init --update`；主次版本相同 MUST 静默；主次版本超前于 CLI 时 MUST 输出 `[WARNING]` 指引升级 CLI 或 `init --update` 降级；技能面同时存在多个主次版本时 MUST 输出 `[WARNING]` 指引 `llman-sdd init --update`。MUST NOT 读取 `llmanspec/.sdd-state.json` 与 `llmanspec/.context/sdd-state.json`。

    场景: 技能版本旧于内置触发提示
      假如 一个 config 合法且技能版本为 0.10.0 的临时工作区
      当 运行触发配置加载的 change new --from 派生
      那么 stderr 含 NOTE 与 init --check 指引

    场景: 技能版本等于内置时静默
      假如 一个 config 合法且技能版本等于内置技能版本的临时工作区
      当 运行触发配置加载的 change new --from 派生
      那么 stderr 不含 NOTE

    场景: 技能版本超前触发 WARNING
      假如 一个 config 合法且技能版本高于内置技能版本的临时工作区
      当 运行触发配置加载的 change new --from 派生
      那么 stderr 含 WARNING 与升级 CLI 指引

    场景: 技能版本混合触发 WARNING
      假如 一个 config 合法且技能版本混合的临时工作区
      当 运行触发配置加载的 change new --from 派生
      那么 stderr 含 WARNING 与 init --update 指引

    场景: 技能面缺失触发 WARNING
      假如 一个 config 合法且无任何 llman-sdd 技能的临时工作区
      当 运行触发配置加载的 change new --from 派生
      那么 stderr 含 WARNING 与 init --update 指引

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
    技能面从注入到落后、缺失、超前与再同步的迁移，以及单次命令内的版本判断分支，MUST 以 Studio 可解析的 0 步 `@state` 与 `@flow` 场景大纲落盘于本规格。

    @state
    场景大纲: 技能面生命周期
      例子:
        | 当前 | 触发 | 目标 |
        | 未注入 | repo-root 实例运行 init | 已注入 |
        | 已注入 | CLI 版本递增（主次变化） | 落后 |
        | 落后 | init --update | 已注入 |
        | 已注入 | 技能目录被删除 | 缺失 |
        | 缺失 | init --update | 已注入 |
        | 已注入 | CLI 版本回退（技能超前） | 超前 |
        | 超前 | 升级 CLI 或 init --update 降级 | 已注入 |
        | 已注入 | 主次版本一致且无异常 | [结束:技能面就绪] |
        | 落后 | 暂不更新 | [结束:继续旧技能] |
        | 缺失 | 接受降级运行 | [结束:无技能运行] |
        | 超前 | 暂不处理 | [结束:阻断提示] |

    @flow
    场景大纲: 单次命令的版本判断分支
      例子:
        | 当前步骤 | 分支 | 下一步 |
        | 定位技能面 | 未初始化实例 | 静默 |
        | 定位技能面 | 已初始化但无可读技能 | 输出 WARNING 并指引 init --update |
        | 定位技能面 | 版本可读 | 与 CLI 主次版本比较 |
        | 与 CLI 主次版本比较 | 落后 | 输出 NOTE 并指引 init --check |
        | 与 CLI 主次版本比较 | 相同 | 静默 |
        | 与 CLI 主次版本比较 | 超前 | 输出 WARNING 并指引升级 CLI |
        | 输出 WARNING 并指引 init --update | 人类或 Agent 执行 | init --update 重写技能面 |
        | 输出 NOTE 并指引 init --check | 人类或 Agent 执行 | init --update 重写技能面 |
        | init --update 重写技能面 | 完成 | [结束:已注入] |
        | 输出 WARNING 并指引升级 CLI | 人类升级 CLI 或 init --update 降级 | 重新检查版本 |
        | 重新检查版本 | 重新定位 | 定位技能面 |
        | 静默 | 继续命令 | [结束:放行] |

    @nodes
    场景大纲: 版本判断节点
      例子:
        | 节点 | 类型 | 执行方 | 人类说明 |
        | 定位技能面 | 动作 | CLI | 优先取 git toplevel 的 .agents/skills；读不到可读技能时回退实例根；不在仓库内时取实例根 |
        | 与 CLI 主次版本比较 | 判断 | CLI | 主次版本相同放行；落后提示更新；超前提示升级 CLI |
        | 输出 WARNING 并指引 init --update | 动作 | CLI | 仅已初始化实例（AGENTS 托管块存在）且技能面无可读版本时触发，每进程至多一次 |
        | 输出 NOTE 并指引 init --check | 动作 | CLI | 技能主次版本落后于 CLI 时每进程至多一次 |
        | 输出 WARNING 并指引升级 CLI | 动作 | CLI | 技能主次版本超前于 CLI 时每进程至多一次 |

  @req:r138
  规则: Studio CLI 协商技能指引与基线同步
    内置 zh-Hans 模板中的 `llman-sdd-studio`（含 `playbooks/collab.md`）MUST 包含 Studio CLI 协商指引，提示 Agent 收到 Studio 草稿 ID 时优先通过 `llman-sdd studio diff`、`llman-sdd studio validate`、`llman-sdd studio comment reply` 与 `llman-sdd studio revise` 核验与回复，并重申不得在默认分支直接改写 `llmanspec/specs/`；同时明确凡涉及图谱标签改动时的收尾可观测规则（`<base>` 由人类运行的 `llman-sdd studio serve --open` 提供，Agent 只在结束语给出拼接后的可点击目标图 Studio 链接，MUST NOT 自行拉起 Hub）；改动模板后 MUST 同步刷新仓库 `.agents/skills/` 与 `tests/golden/` 基线以通过 `check:skills-template-render`。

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
  规则: 项目定理最高优先级协议、概念说明、CLI `[hint]` 关注与治理下沉托管块
    内置 zh-Hans 模板的 `llmanspec-agents-stub.md`（落盘至 `llmanspec/AGENTS.md` 托管块，每会话仅加载一次）MUST 在首行保留极简一句概念定位（说明 `llman-sdd`、`llmanspec/` 与 `llman-sdd-*` 技能），并在 theorems 可选配置启用时将人类维护的项目定理（`llmanspec/theorems/`）只读查阅、写代码/批量规划前先运行 `llman-sdd theorem list` 核对全量索引与冲突停机协议置于 Primacy 最高优先级首节（未启用时该节不渲染，见 config-modules @req:r232/@req:r236），中段以任务分流表与受控目录路由承载主动分层 `@state`/`@flow`/`@decision_table` 对齐、自由 `llmanspec/changes/<id>/` 工作区约定并统一指向 `llmanspec/**/AGENTS.md` 避免跨层复读，尾段 Recency 区沉淀收尾门禁与 **「必须完整阅读并遵循带 `[hint]`、`[NOTE]`、`[WARNING]` 前缀的 CLI 输出指引」** 约定；5 个内置领域技能顶层 `SKILL.md` 保持精简高信噪比，完整通过 ethics 治理门、模板命令面校验门与 golden 一致性门禁。

    场景: llmanspec AGENTS 托管块与全部渲染技能均满足治理门禁
      假如 本仓库的等价 config(zh-Hans 与 bdd 配置)
      当 渲染全部 skills 与 llmanspec AGENTS 模板
      那么 llmanspec AGENTS 含人类定理只读冲突停机升级与 CLI 输出关注约束且全部顶层技能通过 ethics 门禁

  @req:r175
  规则: specs 图方言选型参考与基线同步
    内置 zh-Hans 模板中的 `llman-sdd-specs`（含 `references/graph-dsl.md`）MUST 引导按五类形态选型（状态机 `@state`、流程图 `@flow`、决策表 `@decision_table`、节点属性 `@nodes`、嵌套列 `引用`），写明四 tag 白名单、0 步骤约定、`引用` 与 `验证` 语义、zh-Hans 中文列名、已合入 CLI 命令面（`studio validate --specs`、`spec transitions`、`validate --specs --strict`、`studio serve`）、图大纲与可执行测试边界、`studio validate --specs` 与 `validate --specs --strict` 图大纲结论一致以及图谱改动结束语附 Studio 目标图直达地址规则。顶层 `SKILL.md` MUST 通过 ethics 治理门与 golden 基线一致性比对。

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
        | 加载顶层正交技能 | 常规任务 | 执行并关注 CLI 信号 |
        | 加载顶层正交技能 | 命中专项场景 | 按需读取子手册 |
        | 按需读取子手册 | 完成 | 执行并关注 CLI 信号 |
        | 执行并关注 CLI 信号 | 输出 [hint]/[NOTE]/[WARNING] | 按提示推进或修复 |
        | 按提示推进或修复 | 完成 | [结束:完成] |
        | 执行并关注 CLI 信号 | 无阻塞 | [结束:完成] |

    @flow
    场景大纲: 独立裁判环境预检与多侧面审查流
      例子:
        | 当前步骤 | 分支 | 下一步 |
        | 检查子代理工具能力 | 不支持子代理 | 输出独立审查提示词并停机 |
        | 检查子代理工具能力 | 支持子代理 | 多侧面独立只读审查 |
        | 多侧面独立只读审查 | 汇总中立发现 | 判定是否存在 CRITICAL |
        | 判定是否存在 CRITICAL | 无 NEW CRITICAL | [结束:核验通过] |
        | 判定是否存在 CRITICAL | 存在 CRITICAL 且未达轮次上限 | 打回修复并复审返工改动 |
        | 判定是否存在 CRITICAL | 达轮次上限仍未收敛 | [结束:停机升级人类] |
        | 打回修复并复审返工改动 | 全新裁判复审 Delta 与门禁 | 判定是否存在 CRITICAL |
        | 输出独立审查提示词并停机 | 交由人类决定 | [结束:等待人类独立审查] |

    @nodes
    场景大纲: 独立裁判环境预检与多侧面审查节点
      例子:
        | 节点 | 类型 | 执行方 | 人类说明 |
        | 检查子代理工具能力 | 判断 | Agent | 判断当前环境是否具备派发独立子代理的能力 |
        | 输出独立审查提示词并停机 | 动作 | Agent | 禁止选手自审，按 review.handoff_mode（ask/inline/file）交接独立审查 Prompt |
        | 多侧面独立只读审查 | 动作 | Agent | 首要运行 theorem list --full 与 theorem check 穿透核查项目定理（含语义违背），并行核验真实门禁、边界回归与注释卫生（仅投喂客观工件指针） |
        | 判定是否存在 CRITICAL | 判断 | Agent | 区分 NEW 与 PRE_EXISTING 归属，无问题明示 NO_ISSUES；达 2–3 轮上限仍未收敛时停机交人类裁决 |
        | 打回修复并复审返工改动 | 动作 | Agent | 选手修复后重跑真实门禁，派发全新裁判仅复审返工 Delta 与门禁复跑结果 |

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
