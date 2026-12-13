# language: zh-CN
# purpose: 定义 list/show/graph 报告命令的输出合同、排序与紧凑 JSON、change id 前缀解析、依赖边双风格与扫描深度旋钮。

功能: cli-output

  @req:r20
  规则: list 合同
    `list --json` MUST 输出 changes 数组,元素字段 MUST 为
    name/path/stage/completedTasks/totalTasks/lastModified/idleDays/status;status 枚举 MUST 为
    no-tasks(无任务)、complete(全部完成)、in-progress(进行中);`--output human` MUST 以列布局呈现阶段、任务计数、相对时间与 idle
    天数;`list` 缺省(无输出 flag)MUST 输出 TOON(IR 与 `--json` 同载荷),并 MUST 支持
    `--output <toon|json|compact-json|human>`;元素 `title` MUST 与 `show` 同源同口径(见 r21)。

    场景: 输出结构合法
      假如 本仓库的真实 llmanspec 工作区
      当 运行 list --json 与 graph
      那么 list JSON 元素含 name 与 status 且 status 属于合法枚举
      而且 graph 首行为 flowchart TD


    场景: list 遗留 scope 旗标为 unknown option
      假如 本仓库的真实 llmanspec 工作区
      当 运行 list --changes
      那么 报 unknown option 且退出码非零
      而且 list --specs 仍可用

  @req:r21
  规则: show 与 graph 合同
    `show <change> --output json` 字段集 MUST 覆盖
    id/path/title/stage/artifacts/readyToImplement/specsLanded/needsSpecsChange/attached/gateChecks/matchedViaPrefix;
    结果导向门禁中 `design.md` 与 `tasks.md` 均为可选:缺席时 `stage-complete` 与 `tasks-done` 自动豁免通过,`tasks.md` 存在且含未勾项时 `tasks-done` 不通过;`show <spec>`
    MUST 直出头注释与 gherkin 原文;`graph --format mermaid` MUST 以 `flowchart TD` 开头,节点名 MUST 将 `-` 转为
    `_`,依赖边 MUST 来自活跃 change 的 frontmatter depends_on。`show` 与 `list` 元素的 `title` MUST 取 proposal
    frontmatter `title`(非空时优先),否则回退 proposal 正文 H1。

    场景: show 与 graph 输出契约
      假如 一个含活跃 change 与活跃依赖的临时仓库
      当 运行 show --output json 与 show spec 原文与 graph --format mermaid
      那么 show JSON 字段集完整覆盖 change 合同字段
      而且 show spec 直出头注释与 gherkin 原文
      而且 graph 以 flowchart TD 开头且节点下划线化并含依赖边

  @req:r61
  规则: change id 前缀解析
    `show`、`validate <item>` 与 `change start/attach/diff/finalize/archive` 的 change id 解析 MUST 按前代 r112
    优先级链:exact match 优先于前缀;唯一前缀命中 MUST 解析到该 change,且人读输出 MUST 向 stderr 打
    `'input' -> 'resolved' (prefix match)` 提示;多个前缀命中 MUST 报错并列出全部候选,退出码非零;无匹配 MUST 报 change not
    found;解析 MUST 大小写敏感;JSON 的 matchedViaPrefix MUST 如实上报(exact 为 false,前缀命中为 true);spec id 的精确匹配 MUST
    优先于同前缀 change id(不被劫持);共享解析器不含归档兜底(前代的 archived 回退与 did-you-mean 有意不移植)。`graph` 种子 MUST
    支持前缀解析,但走其自有口径:精确 > 活跃唯一前缀 > 归档唯一前缀,多命中/无命中按 graph not found 报错——归档兜底为 graph 特有。

    场景: 唯一前缀解析生效
      假如 一个含 c2805-update-todo 与 c2806-fix-bug 两个 change 的临时仓库
      当 运行 show c2805
      那么 解析到 c2805-update-todo 且 stderr 含 prefix match 提示

  @req:r30
  规则: graph 依赖边解析双风格
    graph 的 frontmatter depends_on 解析 MUST 同时支持流式(`depends_on: [a, b]`)与块式(`depends_on:` 逐行 `- ` 列表)两种
    YAML 风格,两种风格解析出的节点与依赖边集合 MUST 一致;`change new` 生成的空流式 `depends_on: []` MUST 兼容;畸形 frontmatter MUST
    按无依赖处理且 MUST NOT 中断 graph 输出。

    场景: 流式依赖边被解析
      假如 一个含流式 depends_on 指向活跃 change 的临时工作区
      当 运行 graph
      那么 活跃依赖边被解析且两节点均出现


    场景: 块式依赖与畸形 frontmatter 不中断
      假如 一个含块式 depends_on 与畸形 frontmatter 的临时工作区
      当 运行 graph
      那么 块式依赖边被解析且畸形条目不中断输出

  @req:r51
  规则: list 排序与紧凑 JSON
    `list` MUST 支持 `--sort recent|name`(缺省 recent,按 mtime 降序)与 `--compact-json`(单行紧凑 JSON,须与 `--json`
    同用)。

    场景: list 排序与紧凑输出
      假如 一个含多个 change 的临时工作区
      当 运行 list --json --compact-json --sort name
      那么 单行 JSON 输出且顺序为字典序

  @req:r52
  规则: show 文本输出与自由格式 proposal 兼容
    `show <change>` 仅 `--output human` MUST 输出中文人类可读文本(含 `阶段：`、`路径：`、proposal 全文与 `门禁：n/m 通过`
    尾节);`show` 缺省(无 --output)MUST 输出 TOON(change/spec IR 与 json 同载荷),并 MUST 支持
    `--output <toon|json|compact-json|human>`;`--output compact-json` MUST 输出可 `JSON.parse` 的单行
    JSON(不得回落人读文本);无论 `--output human`、缺省 TOON 还是 `--output json|compact-json`,MUST NOT 对自由格式 `proposal.md` 强制要求 `## Why`/`## What Changes` 节标题,以便与自由工作区契约一致。

    场景: show 文本与 JSON 兼容自由格式 proposal
      假如 一个缺 What Changes 段的 change 工作区
      当 运行 show
      那么 文本模式不设门且输出 Stage
      当 运行 show --output json
      那么 --output json 正常输出该 change 载荷且退出码为 0

  @req:r53
  规则: show spec 检视与 output 修饰
    `show <spec>` 文本模式 MUST 忽略 `-r/--requirement`、`--output compact|meta-only|no-scenarios|reqs-only`
    而渲染全量源码+规格结构统计(前代语义,修饰仅作用于 JSON);`--output json[,meta-only|no-scenarios|reqs-only]` MUST
    按前代结构输出(items/requirements/scenarios/morphology)。

    场景: spec 检视与 output 修饰
      假如 一个含多条规则的 spec 工作区
      当 运行 show --output human -r 1 与 show --output human,meta-only
      那么 文本模式 -r 与 meta-only 均为全量渲染


    场景: show 拒绝已删除的 output token
      假如 一个含活跃 change 的临时仓库
      当 运行 show 该 change --output 且附加已删除的前代修饰 token
      那么 报 invalid --output token 且退出码非零

  @req:r54
  规则: graph 范围与深度
    `graph` MUST 支持 `--scope <active|deferred|all>`（单值或逗号组合均可，缺省 `active` 向后兼容，不支持的 scope 报错）、`--depth <N>`（缺省 1）、`--output <code|human>`（缺省 `code`，见 r217）、`--check`（依赖环检测）与位置参数 `[change]`（种子）；`--format` MUST 仅接受 `mermaid`（缺省 `mermaid`），其他值 MUST 报 `unsupported --format: <v> (mermaid only)` 且以退出码 2 退出。
    `--scope` 覆盖 `llmanspec/changes/`（`active`）与 `llmanspec/changes_deferred/`（`deferred`）及二者间的 `depends_on` 边（均受 `--max-scan-depth` 约束）；`--output code` 渲染延后节点时 MUST 附 `[延后]` 标签与 `:::deferred` 虚线灰框样式（`classDef deferred`），多连通分量 `subgraph` 标题 MUST 区分 `活跃` / `延后` / `混合`。
    `--depth` MUST 同时约束种子与无种子全图模式：无种子时以所选 scope 内节点为根，`--depth 0` MUST 仅输出 scope 内节点（不拉入外部或缺失依赖 target），`--depth 1`（缺省）MUST 输出 scope 内节点及其直接依赖 target，`--depth N(≥2)` MUST 沿 depends_on 递归展开 N 层；种子模式 MUST 保持既有的依赖+反向 BFS 展开语义（缺省 1）；`--depth` 不得在任一模式被静默忽略。
    当所选 scope 或种子子图内存在 `depends_on` 依赖环时：传入 `--check` MUST 输出具体环路径（如 `a -> b -> a`）并以非零退出码结束，无环时以 0 退出；未传 `--check` 时 MUST 正常输出图并在 stderr 打印 `[WARNING]` 提示存在依赖环。

    场景: scope 与种子子图
      假如 一个含活跃依赖链的临时工作区
      当 运行 graph 指定种子节点
      那么 仅种子邻域节点出现


    场景: 非 mermaid 输出格式被拒
      假如 一个含活跃 change 的临时工作区
      当 运行 graph --format json
      那么 报 unsupported --format 且退出码为 2


    场景: 全图模式受 --depth 约束
      假如 一个含活跃 change A 依赖 change B、B 依赖 change C 的临时工作区
      当 运行 graph --depth 0
      那么 节点集为活跃 scope 内节点且不含依赖 target
      当 运行 graph --depth 1 与 graph 缺省
      那么 两层输出节点集一致且含直接依赖 target、不含二级依赖
      当 运行 graph --depth 2
      那么 节点集含二级依赖且超出一层范围


    场景: deferred 与 all 作用域覆盖延后变更及跨目录依赖
      假如 一个含活跃与延后跨目录依赖的临时工作区
      当 依次运行 graph --scope deferred 与 graph --scope all 与 graph --scope all --output human
      那么 deferred 与 all 正确渲染延后节点样式且 human 模式保留延后标识


    场景: graph --check 检测依赖环并区分默认警告
      假如 一个含 depends_on 依赖环的临时工作区
      当 依次运行 graph 与 graph --check
      那么 默认模式正常出图并在 stderr 告警且 --check 输出环路径并以非零退出

  @req:r58
  规则: proposal 扫描深度全局旋钮
    sdd 命令面 MUST 提供全局 `--max-scan-depth <N>`(下限 1,缺省 8),约束 `llmanspec/changes/` 下 proposal.md
    的递归扫描深度,并对所有扫描 changes/ 的命令(list/show/validate --all/review/graph)统一生效;低于下限 MUST 报错。review 与 graph
    在扫描 changes/ 时 MUST 实际读取并遵守该全局值(不得忽略)。

    场景: 扫描深度旋钮
      假如 一个嵌套 change 的临时仓库
      当 运行 list --max-scan-depth 1
      那么 嵌套 change 不出现


    场景: 深度 1 下 review 与 graph 均不发现深层 change
      假如 一个嵌套 change 的临时仓库且该嵌套位于 2 层深度
      当 运行 review --max-scan-depth 1 与 graph --max-scan-depth 1
      那么 review 信号不含该深层 change 且 graph 输出不含该深层 change 节点
      当 运行 review --max-scan-depth 8 与 graph --max-scan-depth 8
      那么 review 信号含该深层 change 且 graph 输出含该深层 change 节点

  @req:r217
  规则: graph --output code|human 终端渲染模式
    `graph` MUST 提供独立的 `--output <code|human>` 选项（不共享报告命令的 `--output <toon|json|compact-json|human>`，避免改变 r76 报告输出旗标面），缺省值为 `code`；传入 `code` 或省略 `--output` 时 MUST 维持既有行为直接输出原始 Mermaid 源码，确保脚本与管道零破坏。
    传入 `--output human` 时，MUST 基于 `packages/core/` 纯内存、零 DOM、全同步渲染引擎（`beautiful-mermaid`）将 `graphMermaid` 产出的 Mermaid 流程图渲染为终端可读的 ASCII/Unicode 框线图，完整覆盖单连通分量、多连通分量（`subgraph`，含 `活跃`/`延后`/`混合`）、含延后节点（`[延后]`）、含缺失依赖节点（`missing`）与空图场景（对 `classDef`/`:::deferred`/`:::missing` 等样式指令做无损预处理，确保稳定渲染不抛错且保留节点与依赖边信息），并满足 `core-zero-io` 与 `cli-dual-runtime`（Bun 与 Node 双运行时一致）。
    传入除 `code`、`human` 以外的 `--output` 值时，MUST 输出清晰错误并以退出码 `2` 退出。

    场景: graph 支持 --output code 与 human 且非法值退出码为 2
      假如 一个含活跃 change 的临时工作区
      当 依次运行 graph --output code、graph --output human 与 graph --output json
      那么 code 模式输出 Mermaid 源码、human 模式输出终端框线图且非法值退出码为 2
