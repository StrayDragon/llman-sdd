# language: zh-CN
# purpose: 定义模板渲染语义、locale 兜底与优先级链、init 产物面与目标路径、逐根策略、新建实例告警、既有 uncomment 配置幂等修补与 project migrate 迁移手册。

功能: init-templates

  @req:r17
  规则: 模板渲染语义
    模板变量 MUST 全部为字符串注入,未定义变量 MUST 渲染为空(Lenient);`unit(id)` MUST 递归展开对应单元内容(同环境同变量),嵌套深度 MUST 以 32
    为上限,缺失 id MUST 报错;渲染产物 MUST 去除尾随空白,落盘时 MUST 以单一换行结尾。托管块与受控子目录 AGENTS 渲染 MUST 加载与 skills 相同的单元注册表,缺失单元 MUST 报错。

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
    `init` MUST 产出 llmanspec/config.yaml(含 $schema 头行与 locale 缺省),并仅为已启用的可选模块配置项创建其目录(specs/changes 缺省启用,见 config-modules @req:r232),并以托管块方式写 llmanspec/AGENTS.md 及各就绪已启用受控子目录的 `AGENTS.md`(见 r216,已有内容保留);specs 启用时 `llmanspec/specs/.gitkeep` MUST 仅在 specs 目录为空时创建(含首次 init 与空目录 update),已有内容的 specs 目录执行 `init --update` MUST NOT 重建或写入 `.gitkeep`,重复 `init --update` MUST 保持目录内容不变;仓库根实例 MUST 以瘦指针托管块写入根 AGENTS.md(见 config-modules @req:r233),标记外正文保留、文件缺席时创建、存量旧全量块原位替换为瘦指针;`init --update` MUST 将按 modules 候选集派生的内置领域技能包(全开时为 5 个:`llman-sdd-specs`/`llman-sdd-studio`/`llman-sdd-change`/`llman-sdd-review`/`llman-sdd-autopilot`,见 config-modules @req:r234)渲染到 `.agents/skills/<name>/SKILL.md` 及对应嵌套 `playbooks/*.md` / `references/*.md`,且 MUST 仅清理 `llman-sdd-` 前缀内候选集外的目录及已保留技能目录内的过期子文件,并输出迁移摘要;每个顶层 `SKILL.md` MUST 通过 ethics 治理门(5 个 ethics 键齐全)。渲染产物与 golden 基线(tests/golden/baseline/)的版本号归一化比对 MUST 覆盖内置 zh-Hans locale 全部子树文件,且 MUST 随 bun test 套件运行;比对失败 MUST 报出差异文件名并区分缺失、多余与内容不同。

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

  @req:r93
  规则: init 逐根与 agent 面 skills 策略
    init MUST 保持逐根构造(init [path] 定根、路径根相对、无嵌套守卫,根间重叠不做交叉校验);子根 init 写 llmanspec/AGENTS.md 及就绪已启用受控子目录 `AGENTS.md` 托管块与自身实例根的瘦指针块,MUST NOT 写仓库根 AGENTS.md。`.agents/skills` 仅当目标为仓库根实例时注入:子根 init 缺省 MUST NOT 注入 skills 且 MUST NOT 清理 skills 命名空间,--skills 旗标显式开启子根注入。`init --update` 在任意实例根上运行 MUST 复用根发现算子刷新全部发现根的 llmanspec/AGENTS.md 与已就绪已启用受控子目录 `AGENTS.md` 托管块及各实例根瘦指针块(per-workspace,不限于仓库根目标;仓库根指针仅由仓库根实例写入,sweep 不触仓库根文件),skills 渲染与 llman-sdd-* 命名空间清理仍仅作用于仓库根实例。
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

  @req:r100
  规则: project migrate 按版本组织的迁移手册与存量头剥离
    迁移注册表 MUST 按单版本组织(每版本声明自己的迁移条目,条目含标题、逐步命令与自检清单),`project migrate` 裸调用 MUST 在既有总览之上追加已知迁移版本清单(含获取方式提示);
    `project migrate prompt --from-version <v> --to-version <v>` MUST 输出面向 agent 的英文迁移手册:按 `(from, to]` 左开右闭的数值比较聚合范围内全部已登记版本并升序输出,逐版本 `## <version>` 头,版本内逐条目标题、编号步骤与逐项自检清单,版本间以水平分割线分隔,同一范围的输出 MUST 逐字节确定;
    版本 MUST 为 `x.y.z` 三段数字,非法格式或 `from >= to` MUST 报错;范围合法但无登记条目 MUST 输出无登记迁移提示且退出码为 0。
    `strip-legacy-headers`、`--kind` 与 `--version-expr` MUST NOT 存在。

    场景: 迁移手册按版本范围聚合输出
      假如 一个已安装本 CLI 的临时仓库
      当 运行 project migrate prompt --from-version 0.7.5 --to-version 0.9.0
      那么 输出依次含 0.8.0 与 0.9.0 版本头及各条目的编号步骤与自检清单
      而且 版本间以水平分割线分隔

    场景: 范围左开右闭排除下界版本
      假如 一个已安装本 CLI 的临时仓库
      当 运行 project migrate prompt --from-version 0.8.0 --to-version 0.9.0
      那么 输出含 0.9.0 版本头且不含治理元数据退役条目

    场景: 空范围输出无迁移提示
      假如 一个已安装本 CLI 的临时仓库
      当 运行 project migrate prompt --from-version 0.8.0 --to-version 0.8.2
      那么 输出含无登记迁移提示且退出码为 0

    场景: 非法版本与逆序范围报错
      假如 一个已安装本 CLI 的临时仓库
      当 运行 prompt 携带非法版本格式与携带 from 大于 to 两例
      那么 均报错且非法格式例的错误信息含 x.y.z 格式提示

  @req:r206
  规则: init 幂等修补既有 uncomment 配置
    `init` 与 `init --update` MUST 仅在仓库根目录已存在 uncomment 配置时执行修补,按 `.uncomment.toml` > `.uncommentrc.toml` > `uncomment.toml`
    优先级仅取最高优先级单个文件,三者均不存在时 MUST 静默跳过且 MUST NOT 新建文件;修补 MUST 先以 TOML 解析校验既有内容,语法损坏或
    `[global]` 非表、`preserve_patterns` / `exclude` 非字符串数组时 MUST NOT 覆写并 MUST 输出明确 WARNING;
    合法内容 MUST 以保格式外科修补确保 `[global].preserve_patterns` 含 `@llmanspec:` 与 `LLMANSPEC:`、`[global].exclude` 含
    `llmanspec/**`、`.llman-sdd/**`、`.agents/skills/llman-sdd-*/**`,并 MUST 保留 `#:schema` 头、用户注释、其他表与数组排版;已含全部必选项时
    MUST 零字节变动;写回后 MUST 二次解析断言产出合法且含全部必选项;`init` 与 `init --update` 仅在发生变更或存在告警时输出一行简短提示。

    场景: 无配置文件时静默跳过
      假如 一个 uncomment 配置为 无文件 的临时工作区
      当 在临时工作区运行 init 与 init --update
      那么 不新建任何 uncomment 配置文件且无 uncomment 相关提示

    场景: 多份配置时仅修补最高优先级
      假如 一个 uncomment 配置为 三份文件 的临时工作区
      当 在临时工作区运行 init --update
      那么 仅最高优先级文件被补齐保护条目且低优先级文件逐字节不变

    场景: 缺失 global 表时追加
      假如 一个 uncomment 配置为 缺 global 表 的临时工作区
      当 在临时工作区运行 init --update
      那么 追加 global 表且含全部必选保护条目

    场景: 已有部分条目时保格式补齐
      假如 一个 uncomment 配置为 部分条目 的临时工作区
      当 在临时工作区运行 init --update
      那么 补齐缺失保护条目且保留 schema 头与用户注释与其他表

    场景: 重复执行零字节变动
      假如 一个 uncomment 配置为 全部条目 的临时工作区
      当 在临时工作区连续两次运行 init --update
      那么 配置文件内容逐字节不变且无变更提示

    场景: 损坏 TOML 不覆写并告警
      假如 一个 uncomment 配置为 损坏 TOML 的临时工作区
      当 在临时工作区运行 init --update
      那么 配置文件逐字节保持原样且 stderr 含 WARNING

    场景: 非法字段类型不覆写并告警
      假如 一个 uncomment 配置为 非法类型 的临时工作区
      当 在临时工作区运行 init --update
      那么 配置文件逐字节保持原样且 stderr 含 WARNING

  @req:r216
  规则: 受控子目录 AGENTS.md 注册表与幂等注入门禁
    `packages/core/` MUST 维护单一受控子目录注册表（SSOT，涵盖 `specs`、`changes`、`changes_deferred`、`glossary`、`theorems`），集中声明每个受控子目录的模板路径、触发模式（默认随 `init` 创建或仅在目录已存在/专属子命令初始化时注入）与托管块渲染逻辑。
    其中 `llmanspec/changes_deferred/` 作为延后变更的受控存放目录，不参与 `list`/`graph`/`validate --changes` 活跃队列扫描；其引导模板 MUST 明确「直接移动目录即表达延后语义，不要为标注延后原因而改写原提案正文，待移回 `llmanspec/changes/` 重启时再统一修订」。
    全部受控子目录 `AGENTS.md` MUST 采用 `<!-- LLMANSPEC:START/END -->` 托管块幂等写入与刷新，保留用户在标记外补充的正文，并保持面向外部用户项目的通用性（零墓碑措辞、零本仓专属硬编码、仅绑定包目录或稳定 CLI 入口）。
    当 `llmanspec/theorems/` 处于只读或强锁保护导致 `AGENTS.md` 无法写入时，`init` / `init --update` MUST 输出清晰 `WARNING` 并优雅跳过，严禁触碰定理 `.yaml` 文件或阻断其余目录刷新。
    测试套件 MUST 提供注册表与模板奇偶一致门禁：注册表内每一受控子目录 MUST 具备对应内置 `zh-Hans` 模板、通过托管块幂等渲染校验与非墓碑/稳定锚点检查，防止未来新增 `llmanspec/` 受控子目录时遗漏注入面。受控子目录模板 MUST 支持 `unit()` 注入，渲染 MUST 加载单元注册表。

    @decision_table
    场景大纲: 受控子目录 AGENTS.md 注入与保护决策表
      例子:
        | 目录类别 | 目录物理状态 | 托管块写入处置 |
        | 默认受控目录（specs/changes） | 对应可选配置已启用且目录不存在 | init 自动创建目录并以 LLMANSPEC 托管块写入 AGENTS.md |
        | 默认受控目录（specs/changes） | 对应可选配置已启用且目录已存在可写 | 幂等刷新 LLMANSPEC 托管块并保留块外正文 |
        | 可选受控目录（changes_deferred/glossary/theorems） | 目录不存在 | init 静默跳过不空建目录（glossary/theorems 可选配置启用时的建制除外，见 config-modules @req:r236），待目录创建或专属初始化时再注入 |
        | 可选受控目录（changes_deferred/glossary/theorems） | 目录已存在且可写 | init --update 或专属初始化以 LLMANSPEC 托管块幂等刷新 |
        | 可选受控目录（changes_deferred/glossary/theorems） | 目录只读或强锁 | 输出 WARNING 并优雅跳过，不触碰定理文件也不阻断其余目录 |
        | 任意受控目录 | 对应可选配置在 modules 中关闭 | 跳过不创建、不刷新、不删除存量 |
        | glossary/theorems 目录 | 对应可选配置已启用且目录不存在 | 建目录并写入托管块（见 config-modules @req:r236） |
