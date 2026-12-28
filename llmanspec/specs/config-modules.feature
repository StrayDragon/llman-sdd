# language: zh-CN
# purpose: 定义 llmanspec/config.yaml modules 可选模块配置的字段域、解析与派生、validate 按可选配置分级执行、init 按可选配置塑造、根 AGENTS 瘦指针块、技能按可选配置分发与写命令门禁合同。

功能: config-modules

  @req:r227
  规则: modules 字段域与解析缺省
    顶层可选段 `modules` 的合法键 MUST 仅为 `specs`、`changes`、`glossary`、`theorems` 四个布尔可选模块配置项;段缺失、配置缺失或单个配置项未声明时该项 MUST 按启用解析;非布尔配置值 MUST 在配置加载期报错;未知配置键 MUST 宽松剥离(不进解析结果)并经加载期通道输出每进程至多一次 WARNING;`modules.specs` 为假时 `specs.*` 子段 MUST 被忽略且加载期 WARNING MUST 列明被忽略键(复用 legacy 段告警先例)。空 `modules:` 段 MUST 等价全开。

    场景: 缺省全开与单个可选模块配置关闭
      假如 一个无 modules 段的合法 config
      当 加载该 config 并解析可选配置集
      那么 四项均为启用

    场景: 非布尔配置值被拒绝
      假如 一个 modules.specs 为字符串的合法其余字段 config
      当 加载该 config
      那么 报错且错误明细指向 modules.specs

  @req:r228
  规则: 可选模块配置注册表与派生处置
    四个可选模块配置项 MUST 由单一注册表声明其目录、子目录托管块、validate 作用域与技能派生,解析 MUST 为纯函数(零 IO)。派生配置不单独配置:`changes_deferred` 随 changes、`studio` 与 harness/anchors/`specs.*` 随 specs、`specs-landed` 门随 changes 与 specs、`autopilot` 技能随 changes;`review` 技能恒装不属于任何可选模块配置。内置术语查询 MUST NOT 受项目 glossary 可选配置开关影响。

    @decision_table
    场景大纲: 可选模块配置派生决策表
      例子:
        | specs 配置 | changes 配置 | 派生处置 |
        | false | * | studio 整组停用,specs.* 段与 harness/anchors 失效,specs-landed 门不适用 |
        | true | false | changes_deferred 停用,autopilot 不装,change 写命令拒绝 |
        | true | true | 派生配置照常,studio 可用、延后目录可达、autopilot 可装 |

  @req:r229
  规则: validate 聚合分级
    聚合入口(`validate --all`、缺省扫描、`--all-roots` 逐根) MUST 仅对已启用的可选配置项执行结构门;`--check` 的 theorem verify、glossary check、spec harness 与 anchors 附加门 MUST 按各配置项开关分级跳过;汇总 MUST 同步输出可选配置状态清单(人读为一行 NOTE,机器形态增 `surfaces` 与 `skipped` 加性字段);已启用配置项目录缺席时 MUST 沿既有空集通过口径,不新造失败。

    @flow
    场景大纲: 聚合校验可选配置分流流
      例子:
        | 当前步骤 | 分支 | 下一步 |
        | [开始] | 命令进入校验 | 解析可选配置 |
        | 解析可选配置 | 聚合入口按可选配置过滤 | 按可选配置分流 |
        | 按可选配置分流 | 对应配置已启用 | 执行对应校验门 |
        | 按可选配置分流 | 对应配置已关闭 | 登记跳过项 |
        | 执行对应校验门 | 结构门与已启用附加门执行 | 汇总报告 |
        | 登记跳过项 | 写入 surfaces 与 skipped | 汇总报告 |
        | 汇总报告 | 输出终局 | [结束] |

    @nodes
    场景大纲: 聚合校验可选配置分流节点
      例子:
        | 节点 | 类型 | 引用 | 执行方 | 人类说明 |
        | 解析可选配置 | 动作 | | CLI | 按实例根配置解析已启用的可选模块配置项,多根逐根独立解析 |
        | 按可选配置分流 | 判断 | | CLI | 入口种类与配置开关共同决定执行、跳过或拒绝，矩阵见 @req:r230 |
        | 汇总报告 | 动作 | | CLI | 人读一行 NOTE 与机器 surfaces/skipped 同源同值 |

    场景: 聚合校验跳过已关闭可选配置的附加门
      假如 一个 modules.theorems 与 modules.specs 均为假的实例根
      当 运行 validate --all --check
      那么 报告的 skipped 含 theorems 与 specs 且未运行 harness 与 theorem verify
      而且 changes 与 glossary 对应配置项已启用时照常执行

  @req:r230
  规则: 入口优先级与处置矩阵
    处置 MUST 按入口种类与可选配置开关分流:聚合入口遵循配置,显式读/检查入口照磁盘存量执行,写命令对已关闭的可选配置项硬拒绝。单 item 自动消歧在 specs 配置关闭时 MUST 跳过 spec 命中直达 change 路径并打一行 NOTE。

    @decision_table
    场景大纲: 处置决策表
      例子:
        | 入口种类 | 可选配置状态 | 处置 |
        | 聚合入口 | 已启用 | 执行该配置项校验 |
        | 聚合入口 | 已关闭 | 跳过并登记 skipped |
        | 显式读检查 | 已启用 | 执行 |
        | 显式读检查 | 已关闭 | 照存量执行并打一行 NOTE |
        | 写命令 | 已启用 | 执行 |
        | 写命令 | 已关闭 | 拒绝至非零退出并指引改 modules 配置 |

  @req:r231
  规则: 可选配置关闭时存量文件漂移提示
    可选配置关闭后其对应目录仍留有数据文件(`.feature`、proposal、术语或定理 YAML)时,聚合校验 MUST 打恰一行 `[WARNING]` 指明配置项名与文件计数,MUST NOT 删除或改写存量,MUST NOT 因此改变退出码(`--strict` 亦不升级);目录缺席或无数据文件时 MUST NOT 产生该提示。

    场景: 存量漂移仅一行警告
      假如 一个 modules.specs 为假且 llmanspec/specs/ 仍有 .feature 文件的实例根
      当 运行 validate --all
      那么 stderr 恰一行 WARNING 指明 specs 存量且退出码照常
      而且 存量文件字节不变

  @req:r232
  规则: init 按可选模块配置塑造
    `init` 与 `init --update` MUST 仅为已启用的可选模块配置项创建目录与子目录托管块;已关闭的配置项 MUST 保持原状(不创建、不删除、不刷新托管块);specs 配置启用时 `.gitkeep` 口径(仅空目录)不变,关闭时 MUST NOT 创建。子根实例 MUST 仅刷新自身已启用配置项与托管块,仓库根指针的写入条件见 @req:r233。

    @flow
    场景大纲: init 按可选配置塑造流
      例子:
        | 当前步骤 | 分支 | 下一步 |
        | [开始] | init 启动 | 读取可选配置集 |
        | 读取可选配置集 | 逐项判定 | 塑造该配置项 |
        | 塑造该配置项 | 已启用且目录不存在 | 建目录并写托管块 |
        | 塑造该配置项 | 已启用且目录已存在 | 幂等刷新托管块 |
        | 塑造该配置项 | 已关闭 | 保留原状跳过 |
        | 建目录并写托管块 | 进入下一配置项判定 | 下一配置项判定 |
        | 幂等刷新托管块 | 进入下一配置项判定 | 下一配置项判定 |
        | 保留原状跳过 | 进入下一配置项判定 | 下一配置项判定 |
        | 下一配置项判定 | 还有未处置配置项 | 塑造该配置项 |
        | 下一配置项判定 | 全部配置项处置完毕 | 写技能候选集 |
        | 写技能候选集 | 收尾 | [结束] |

  @req:r233
  规则: 根 AGENTS 瘦指针块
    仓库根实例 MUST 在项目根 `AGENTS.md` 以 `LLMANSPEC` 标记写入瘦指针块:块体仅含一句指引(先读 `llmanspec/AGENTS.md` 托管块)与已启用可选模块配置清单一行,全量托管块 MUST 单份存于 `llmanspec/AGENTS.md`;标记外正文 MUST 保留,文件缺席时 MUST 创建,存量旧全量块 MUST 原位替换为瘦指针;子根实例 MUST NOT 写仓库根 `AGENTS.md`(仅写自身实例根指针,`init --update` 的逐根 sweep 不触仓库根)。

    @state
    场景大纲: 根指针块落盘状态
      例子:
        | 当前 | 触发 | 目标 | 条件 |
        | 根文件待处置 | init 落盘 | 瘦指针块 | 仓库根实例;根文件缺席(创建仅含指针块) |
        | 根文件待处置 | init 落盘 | 无标记正文 | 仓库根实例;根文件存在但无标记 |
        | 无标记正文 | 写入指针块 | 瘦指针块 |  |
        | 根文件待处置 | init --update | 旧全量托管块 | 仓库根实例;存量旧全量块 |
        | 旧全量托管块 | 替换块体 | 瘦指针块 |  |
        | 瘦指针块 | 再次 init --update | 指针已刷新 |  |
        | 指针已刷新 | 收尾 | [结束:指针就绪] |  |
        | 根文件待处置 | 子根 init | [结束:不写仓库根] | 子根仅写自身实例根 |

    场景: 子根不写仓库根指针
      假如 一个含仓库根实例与子根实例的 git 仓库
      当 在子根运行 init
      那么 仓库根 AGENTS.md 不被创建或改写
      而且 子根自身实例根的指针块按其可选模块配置集写就

  @req:r234
  规则: 技能候选按可选模块配置分发
    内置技能包 MUST 按可选配置集派生候选:`specs` 配置派生 specs 与 studio 技能,`changes` 配置派生 change 与 autopilot 技能,`review` 恒在候选内;`init --update` MUST 仅清理候选集外的 `llman-sdd-` 目录(沿既有命名空间治理);`init --check` 的齐备判定 MUST 以候选集为期望集,缺失输出 MUST 列明应装集;theorems 与 glossary 可选配置 MUST NOT 产生专属技能包。

    @decision_table
    场景大纲: 技能候选决策表
      例子:
        | specs 配置 | changes 配置 | 应装技能包集合 |
        | false | false | 仅 review |
        | false | true | change、review、autopilot |
        | true | false | specs、studio、review |
        | true | true | specs、studio、change、review、autopilot |

    场景: 关闭可选配置项目的技能检查不误报缺包
      假如 一个 modules.specs 为假且已按候选集装好技能的临时工作区
      当 运行 init --check
      那么 退出码为 0 且不报 studio 技能缺失

  @req:r235
  规则: studio 整组门与读命令放行
    specs 可选配置关闭时 studio 组命令(serve/validate/apply/drift 与 MCP 写路径)MUST 整组拒绝并指引改 modules 配置;specs 配置启用而 changes 配置关闭时 studio 面向 change 的范围能力 MUST 跳过该切片而非报错。读命令(`list`/`show`/`graph`、theorem 与 glossary 的 list/show/check)在对应可选配置已关闭时 MUST 按 r230 照存量执行并打一行 NOTE,MUST NOT 泄露内部叶子路径。

    场景: specs 配置关闭时 studio 整组拒绝
      假如 一个 modules.specs 为假的实例根
      当 运行 studio validate --specs
      那么 退出码非零且报错指引 modules 配置
      而且 未启动任何常驻服务

  @req:r236
  规则: theorems 与 glossary 建制 upsert 处置
    theorems/glossary 可选配置启用且目录不存在时 init MUST 创建目录并仅 upsert 其 `AGENTS.md` 托管块,MUST NOT 生成定理或术语数据文件;theorems 写入失败(只读/强锁)时 MUST WARNING 跳过该文件且其余 init 步骤照常,glossary 写入失败 MUST 使整条命令失败;两项配置关闭时 MUST 不创建目录。specs/changes 配置启用时的建制沿 r232 与既有 `.gitkeep` 口径。

    @decision_table
    场景大纲: 建制 upsert 决策表
      例子:
        | 可选配置与状态 | 目录状态 | 写入结果 | 处置 |
        | theorems 启用 | 不存在 | 成功 | 建目录并写入托管块 |
        | theorems 启用 | 已存在 | 成功 | 幂等刷新托管块 |
        | theorems 启用 | 已存在 | 只读或强锁失败 | WARNING 跳过该文件,其余 init 照常 |
        | glossary 启用 | 不存在 | 成功 | 建目录并写入托管块 |
        | glossary 启用 | 已存在 | 失败 | 整条 init 命令失败 |
        | specs 或 changes 配置启用 | 不存在 | 成功 | 建目录并写入托管块 |
        | 任意配置关闭 | 不存在 | - | 保持缺席不创建 |
        | 任意配置关闭 | 已存在 | - | 保留原状不触碰 |
