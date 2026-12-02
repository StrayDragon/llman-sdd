# language: zh-CN
# purpose: 定义 Studio Web 自举交互工作台、Hono 本地单实例 Hub、Zod 端到端契约、透明 HTTP GET 内容协商、非破坏多叉世界线、6 条设计真言、XState 推演与单二进制共同分发契约。

功能: studio-web

  @req:r143
  规则: 自举 Studio Web 主状态流转
    Studio Web 自身作为首个自举状态机规范样例，6 大主态流转 MUST 通过 E1–E4 图门禁校验（无不可达孤岛、无确定性冲突、无死锁陷阱），并在 `--demo` 模式下作为默认内置模型载入。

    @state
    场景大纲: Studio Web 主态流转
      例子:
        | 当前           | 触发           | 条件     | 目标           |
        | 启动与工作区就绪 | 打开主视图或深链 |          | 主视图与导航态 |
        | 主视图与导航态 | 切换工作区或标签 |          | 启动与工作区就绪 |
        | 主视图与导航态 | 进入规格编辑   |          | 画布直编与草稿态 |
        | 画布直编与草稿态 | 启动单步推演   |          | 推演试跑态     |
        | 推演试跑态     | 退出推演       |          | 画布直编与草稿态 |
        | 画布直编与草稿态 | 打开世界线与对比 |          | 世界线与验收闭环 |
        | 世界线与验收闭环 | 回到画布继续微调 |          | 画布直编与草稿态 |
        | 世界线与验收闭环 | 校验通过保存变更 | 门禁全绿 | 写保护与保存变更 |
        | 写保护与保存变更 | 确认生效返回   |          | 主视图与导航态 |

  @req:r144
  规则: 本地单实例 Hub、Zod 端到端契约与回环安全
    前置依赖 @req:r128 的核心状态机 IR 协议与 @req:r11 的全仓规格校验约束；后置协同输出面向 @req:r134 CLI 协商命令与 @req:r141 MCP 工具链的统一本地草稿与内容协商入口。
    `llman-sdd studio` MUST 提供基于纯 Web 标准 `Hono` 与 `@hono/node-server` 的本地回环服务（`studio open` / `studio serve --foreground` / `studio stop`），仅监听 `127.0.0.1` 且零 `Bun.*` 专属调用以遵守双运行时纪律。
    前后端 REST、SSE 与 Hub 元数据 MUST 共享 `packages/core/src/studio/contracts.ts` 的 Zod v4 契约 SSOT；非法写请求 MUST 返回 HTTP 400 并附字段路径。
    服务 MUST 提供 `/api/health` 探活与 `~/.llman-sdd/studio-hub.json` 僵尸锁自愈；写接口 MUST 校验回环 `Host`/`Origin` 与会话 `X-Studio-Token`；`/api/bootstrap` 仅下发轻量索引并由 `/api/specs/:capId` 按需懒加载正文；`PUT /api/states/:id` MUST 经 `If-Match`（`revision`）防多标签与并发 Agent 覆写并返回 `409`，且严禁直写 `llmanspec/specs/`。

    场景: 本地 Hono 回环服务校验 Zod 契约、并发乐观锁、回环安全与懒加载
      假如 一个包含真实规格与本地草稿的临时仓库并启动随机端口 Studio 服务
      当 依次请求健康检查、索引与懒加载接口、非法 Zod 载荷、缺令牌写请求及过期版本号更新
      那么 健康检查与索引懒加载返回合法 Zod 契约数据
      而且 非法载荷返回 400、缺令牌写请求被拒绝、过期版本号返回 409 且 specs 目录零修改

  @req:r145
  规则: 透明 HTTP GET 内容协商与 TextFold 双层折展代理
    Canonical Deep-Link `/p/:wsKey/*` MUST 支持透明 HTTP `GET` 内容协商：浏览器请求（`Accept: text/html` 或 `?format=html`）返回 Studio SPA 并内嵌 `<script type="application/json" id="studio-focus-context">`；非浏览器 HTTP 客户端默认返回精简 `text/markdown` 规格与聚焦摘要及路由提示，`?format=json` 返回结构化 JSON。
    `POST /api/textfold/fold` MUST 优先命中本地 `sha256` 缓存，未配置外部 TextFold 服务或服务不可达时静默降级至本地确定性 AST 5 级折展（零外部依赖）。

    场景: 同链内容协商区分浏览器与 Agent 且 TextFold 离线确定性降级
      假如 一个已启动的随机端口 Studio 本地服务
      当 以不同 Accept 与 format 参数访问深链并调用 TextFold 折展接口
      那么 非浏览器请求默认返回 Markdown、format=json 返回合法 JSON、HTML 响应内嵌 studio-focus-context
      而且 未配置外部服务时 TextFold 返回本地 AST 5 级折展并命中缓存

  @req:r146
  规则: 非破坏多叉世界线、全量锚点评论与 0-LLM 决策树投影
    `packages/core/src/studio/` MUST 向后兼容扩展 5 类统一 `SemanticAnchor`（`machine`/`state`/`edge`/`forest`/`macro-edge`/`doc`）、评论完整 CRUD（编辑/重开/删除）、非破坏多叉世界线（`TimelineEntry.parentId` 与 `actor`，提交仅追加不截断既有分叉）、规则与决策表文档草稿 `docDrafts`、手拖连线弧度 `edgeBends`、并发 `revision`、净 Diff 边语义签名消元，以及 0-LLM 确定性决策表到决策树 IR 编译。决策表 MUST 仅从挂 `@decision_table` 的场景抽取，MUST NOT 把无 tag 的剩余例子表当决策表。

    场景: 非破坏世界线分叉保留历史、评论全生命周期与 0-LLM 决策树编译
      假如 一份包含状态机、规则文档与决策表的 Studio 会话数据
      当 从历史节点创建人类与 Agent 平行分叉、编辑重开删除评论并编译决策表
      那么 世界线同时保留两个平行分叉且净 Diff 对冲假边噪音
      而且 评论 CRUD 与 0-LLM 决策树节点结构全部准确无误

  @req:r147
  规则: Studio Web 6 条设计真言与单二进制共同分发
    Studio Web 生产实现 MUST 遵守 6 条设计真言：触点同侧展开（右上角世界线由右侧滑出且小地图左让）、顶栏浮层单槽互斥（实时对比条优先于诊断条与小贴士）、默认连线零穿卡（避障通道路由）、连线与标签互斥且支持按住标签手拖微调、领域分组按工作区排他隔离、以及产品级视觉与文案洁癖（统一单色线框 SVG 严禁彩色 Emoji 滥用，UI 严禁出现预留/占位/Demo 模拟按钮）。
    `apps/studio` 经 `rsbuild build` 产出静态 `apps/studio/dist/`；`apps/cli/scripts/build-binary.ts` MUST 将静态产物编译期嵌入单可执行文件，运行时静态托管优先读内存嵌表并在源码或 npm 态自动回退磁盘目录。

    场景: 避障互斥边路由零穿卡零叠字且静态产物构建与双路径托管就绪
      假如 Studio 前端避障互斥路由器、设计洁癖检查与构建产出目录
      当 对多行跨列与双向边执行路由计算并校验静态构建产物不含开发态占位文案
      那么 所有默认路由零穿卡零标签重叠且构建产物可被本地服务正确托管

  @req:r148
  规则: 单步推演编译与变更依赖实时图
    `apps/studio` MUST 在前端基于 `xstate` v5 将 `StudioMachineIR` 编译为可执行本地 actor 并通过原生 `inspect` 捕获微步轨迹（`xstate` 不得污染 `packages/core`）；实时「变更依赖」视图 MUST 消费 `graphMermaid` 并保留 `obsidianmd/pele` 用于 Mermaid 渲染。

    场景: 状态机编译为 XState actor 按条件开关单步推演
      假如 自举 Studio Web 状态机 IR 与条件开关映射
      当 调用前端 XState 编译器创建 actor 并分别在条件为假与为真时触发转移
      那么 条件为假时转移被拦截且条件为真时正确流转并记录微步轨迹

  @req:r151
  规则: 逻辑漂移校准与反向红绿对账裁决交互
    当 Studio Web 检测到 `source: 'drift-trace'` 的 `pending` 修订建议时，MUST 使用正式术语「逻辑漂移校准」，严禁在生产界面合入任何 `[DEMO-SIM]` 模拟触发器；MUST 遵守 6 条设计真言，在顶栏单槽互斥区提示未登记转移数量，在左侧 1:1 可交互画布以绿色虚线边叠加展示 Trace 观测转移，并记入右侧世界线抽屉。
    人类 MUST 能显式执行二选一裁决：「真理胜出」打开可视化预编辑「生成调整 Prompt」大窗（附 Trace 证据与精确对象锚点，零盲复制）；「追认新意图」将建议原子采纳进草稿与世界线、触发防抖保存并运行图方言 Linter，最终经底栏「保存变更」分支护栏补录规格。

    场景: 逻辑漂移校准在画布叠加虚线绿边并完成真理胜出与追认新意图双出口
      假如 一份包含 drift-trace 待审建议的 Studio 会话文档
      当 分别生成逻辑漂移画布叠加、真理胜出修正 Prompt 与执行追认新意图采纳
      那么 漂移叠加包含新增状态与虚线绿边、真理胜出 Prompt 含 Trace 证据与锚点
      而且 追认新意图原子写入草稿与 agent 世界线节点且标记建议已采纳

  @req:r154
  规则: 工作区隔离 /api/views 视图路由、多 Tab 管理与动态快速引导页
    Studio 本地回环服务 MUST 提供按 `llmanspec/` 实例严格隔离的 `GET /api/views` 与 `PUT /api/views`（经共享 Zod 契约校验、同目录临时文件原子 `rename` 写 `.llman-sdd/studio/views.json` 并经 SSE 广播 `views-updated`，严禁直写 `llmanspec/specs/`）。
    Studio Web 默认 MUST 仅开启 1 个置顶「主视图」Tab（单色 SVG 图标，无彩色 Emoji），支持拖拽换序与右键置顶/关闭/恢复默认；点 `+` 或无打开 Tab 时 MUST 进入按当前工作区动态聚合真实规格与 `#tag (count)` 的「快速引导页」（零跨仓串味），且过滤命中 0 节点时 MUST 展示清晰空态恢复卡而非白屏。

    场景: /api/views 按实例隔离原子读写并保持 specs 目录零改写
      假如 一个已启动的随机端口 Studio 本地服务
      当 先读取默认视图配置再经 PUT /api/views 写入自定义领域 Tab 与人工虚线并重读
      那么 默认视图仅含主视图且自定义视图原子落盘、非法载荷返回 400 且 specs 零修改

  @req:r155
  规则: 排他领域分组空间守卫、Shift+拖框批量操作、交叉桥高亮与外部契约门户预览
    主视图与自定义森林 Tab MUST 执行排他空间守卫 `enforceExclusiveGroupSpaces`，保证任意领域分组包围盒绝不误包任何非成员节点；画布 MUST 支持 `Shift+拖框` 批量操作条（打包分组 / 新建 Tab 视图 / 打 Tag）、自定义 Tab 的「+ 显示外部 1 跳接口」与「交叉桥」高亮、以及宏观写入红线（结构增删改名仅进草稿与协商 Prompt/`proposal.md`，绝不直改 `llmanspec/specs/*.feature`）。
    进入状态机或流程图 Tab 后，外围 MUST 渲染自动提取的上游约束与下游契约门户及跨界虚线，点击门户 MUST 就近展示 `evidence` 预览并提供「新 Tab 打开」与「回到全景」双动作。

    场景: 排他分组空间守卫零误包、交叉桥高亮与外部契约门户证据提取准确
      假如 包含领域分组、跨组契约边与非成员节点的宏观森林布局
      当 执行排他空间守卫、交叉桥计算与外部契约门户证据解析
      那么 任意分组包围盒零误包非成员节点且交叉桥与外部门户证据列表完整准确

  @req:r156
  规则: 真实浏览器 E2E 视觉不变量门禁
    Studio Web MUST 提供真实浏览器门禁 `bun run qa-studio-e2e`，且 `bun run qa` MUST 聚合该单门：进程内以端口 0 且不写 Hub 文件的方式启动本地服务，加载临时 git 夹具仓中复制的全部真实规格，在 `1440×900` 与 `1280×800` 两档视口下采集 DOM/SVG 几何与可见文本。
    采集结果 MUST 交由与浏览器无关的纯几何判定器裁决 6 条设计真言（抽屉同侧且不压小地图、顶栏中轴可见浮条数不超过 1、连线零穿非端点卡片、边标签两两零重叠、分组包围盒零误包非成员、可见文案零彩色 Emoji 与零开发态占位词），并锁定拖拽节点零页面异常、小地图含节点预览、原生右键被禁用与跨工作区切换刷新零丢失等回归；任一违规 MUST 以非零退出码失败并保存现场截图。

    场景: 纯几何判定器对违规布局逐条报错且对干净布局零误报
      假如 一组同时违反 6 条设计真言的浏览器几何快照与一组干净快照
      当 分别交由 Studio E2E 纯几何判定器裁决
      那么 违规快照逐条命中 6 类违规且干净快照零违规
      而且 package.json 提供 qa-studio-e2e 单门且 qa 聚合该门

  @req:r157
  规则: 交互式引导向导、注册表快捷键速查、多选排版只写冷表、只读快照导出与缩略对比度基线
    Studio Web MUST 在 `画布` 设置面板提供按需重播的 6 步交互式引导向导（默认不弹窗阻断常规用户），并在非输入态支持 `?` 唤起由注册表驱动、按当前视图方言过滤且仅列出已接线项的快捷键速查卡（同步支持宏观 `G`/`T` 与方向键微调）。
    画布多选排版（左/中/右/顶/中/底对齐、水平/垂直等距分布与网格整理）MUST 仅更新冷表坐标且零污染语义 Diff；视觉分享 MUST 仅提供适配双亮色皮肤的只读 SVG/PNG 快照导出；`linear` 与 `washi` 两套亮色皮肤的默认连线与强边框相对画布背景对比度 MUST 不低于 3.0:1，确保 50%–75% 缩略视角清晰可读。

    场景: 快捷键注册表按视图过滤、多选对齐分布准确且双皮肤对比度满足非文本基线
      假如 Studio 快捷键注册表、多选节点坐标集合与双皮肤颜色令牌
      当 按视图过滤快捷键、执行多选对齐与等距分布并计算双皮肤边框连线对比度
      那么 仅返回已接线快捷键、多选坐标精确对齐分布且双皮肤默认连线与强边框对比度均不低于 3.0

  @req:r159
  规则: Studio 面板内搜索（⌘F）、/api/search 深度全文召回与可选回环 RAG 代理降级
    Studio 本地回环服务 MUST 提供按工作区隔离的 `POST /api/search` 与 `POST /api/p/:wsKey/search`：默认以 Tier 0 本地 BM25 零依赖召回；显式配置外部 RAG serve 时 MUST 强制回环 SSRF 守卫（非回环地址返回 400），外部超时或不可达时 MUST 无感降级回 `local-bm25` 并标记降级原因，零内置大模型 Key 耦合。
    Studio Web MUST 在画布与文档视图统一支持 `⌘F` 面板内搜索（就近浮条不占用顶栏单槽，支持 `i / N` 计数、`Enter`/`Shift+Enter` 定位及 L2/L3 嵌套子图穿透），并在 `⌘K` 与 `+ 新标签页` 展示带召回来源标识（`RAG 语义` / `本地全文`）与命中片段的深度检索结果。

    场景: /api/search 执行工作区隔离 BM25 召回、拦截非回环 RAG 地址并在 RAG 不可达时无感降级
      假如 一个已启动的随机端口 Studio 本地服务
      当 先以中文关键词请求 /api/search，再传入非回环与不可达回环 RAG 地址
      那么 本地 BM25 返回带片段的排序命中、非回环 RAG 地址返回 400 且不可达回环 RAG 无感降级回 local-bm25

  @req:r162
  规则: Studio 人类定理只读加载、深度检索召回与右锚预览抽屉
    Studio 本地回环服务 MUST 在 `/api/bootstrap` 返回当前工作区 `llmanspec/theorems/**` 的只读 YAML 定理列表（含 `id`/`title`/`statement`/`rationale`/`severity`/`status`/`scope`/`tags`/`verify`/`filePath`/`lockStrength`）与整体防护状态摘要（`theoremProtectionSummary`，覆盖 `S0_ABSENT`–`S8_UNSUPPORTED_FS`），并在 `/api/search` 将定理正文、`scope`、`tags` 与 `verify.command` 纳入本地 BM25 索引（`targetKind: 'theorem'`）；服务 MUST NOT 暴露任何修改、加解锁或覆盖定理文件的写入端点。
    Studio Web MUST 提供与世界线抽屉互斥的右锚只读「人类定理」预览抽屉（遵守真言 1 同侧展开且小地图左让），展示 OS 锁防护状态、条目筛选、`severity`/`status`/`statement`/`rationale`/`scope`/`verify` 与人类命令行交互编辑提示（`llman-sdd theorem edit <id>`）。

    场景: /api/bootstrap 返回只读结构化人类定理与锁态且 /api/search 可召回定理条目
      假如 一个含结构化 YAML 人类定理的随机端口 Studio 本地服务
      当 请求 /api/bootstrap 与以定理关键词请求 /api/search
      那么 bootstrap 包含该定理结构字段与防护状态摘要且 search 返回 targetKind 为 theorem 的命中结果

  @req:r165
  规则: 图上勾选合并、白话冲突条与自动世界线快照
    当本页载入后已有画布写入且目标文件哈希相对 `baseHashes` 前进、且域 IR 与磁盘有语义差时，Studio Web MUST 进入同步态：为该状态机最多拍一格世界线（格子文案「刚才在画布上的版本」；当前 IR 与已存在的同步快照 head 语义等价时 MUST 复用该格，MUST NOT 重复追加），在底栏操作区上方向上展开白话冲突条（带注意图标，不占用顶栏单槽），当前图保持可交互并叠加「你在本画布的调整」与「文件里新来的」，相关节点与边 MUST 高亮闪烁。
    本页尚未改图时的过期处理见 @req:r185，MUST NOT 使用本规则的默认留画布。
    生产可见文案 MUST 使用「这份规格在别处被改过了。你在画布上的修改还在。」「你在本画布的调整」「文件里新来的」「两条都留」「做完了」，严禁出现 `BASE` / `LOCAL` / `REMOTE` / `baseHash` / `409` / `SSE`。批量入口可用短词「本画布 / 文件」（完整「先留我刚改的 / 先用文件里的」作 title）。
    「本画布 / 文件」MUST 只预填勾选；「做完了」才提交 `sync-apply`、跑方言 Linter，并在结果与磁盘语义等价时刷新该文件 `baseHashes` 为当前磁盘哈希。真正写回 `.feature` 仍走底栏「保存变更」。多 Tab `409` 提示 MUST 为「另一扇窗口刚保存了这份草稿」，不得与文件过期混用同一句。冲突条可见时顶栏中轴可见浮条数 MUST `<= 1`。

    场景: 文件过期进入同步态时拍世界线、操作栏上方白话冲突条且 409 文案不混用
      假如 一份含画布草稿与已前进磁盘哈希的 Studio 会话
      当 进入同步态并分别读取冲突条文案、世界线快照格与多 Tab 修订冲突提示
      那么 世界线含「刚才在画布上的版本」、冲突条含规定白话且不含技术术语
      而且 多 Tab 提示为「另一扇窗口刚保存了这份草稿」且顶栏中轴浮条不超过 1

  @req:r166
  规则: 活动小标记、评论请谁看与 Prompt 只带勾选看法
    Studio Web MUST 在右上角工作区胶囊旁展示「还有人在改 · N」（N 为未读条目数，0 则整颗隐藏）；点开浮层列出白话条目并可跳到锚点。计入条目（丢弃本端回声）包括：其他窗口或工作区保存规格、`author: 'agent'` 的开放评论、`source: 'drift-trace'` 的 pending 建议。会话打开与草稿刷新时 MUST 立即从当前草稿折叠评论与建议，不得只等后续推送。冲突条展开时活动 MUST 只留小标记，不升格为第二条横幅。
    就近评论浮窗 MUST 提供可选「请谁看」（`human` / `agent` / 自由短标签，缺省等于现有 `author`）。「生成调整 Prompt」MUST 提供「只带我勾的看法」；未勾选时行为与今天一致（全部未解决评论）。生产按钮 MUST NOT 出现 `@agent` 字面。

    场景: 活动小标记折叠已有评论与他处保存、评论请谁看默认等于作者、Prompt 可只带勾选看法
      假如 一份含他处保存事件、Agent 开放评论与 drift-trace 建议的 Studio 会话
      当 折叠活动条目、为评论设置请谁看并分别生成全部与勾选子集 Prompt
      那么 活动条目为白话且 N>0 才显示标记、缺省请谁看等于作者
      而且 未勾选 Prompt 含全部未解决看法、勾选后只含被勾条目且按钮无 @agent

  @req:r172
  规则: 嵌套下钻上下文与父层邻居门户
    嵌套视图的父层 MUST 由当前 `nestStack` 路径与 Tab 根机求解，MUST NOT 使用单一 `parentMachineId`。宿主状态是父机中 `nestKey` 等于当前机的状态；门户 MUST 投影该宿主的入边/出边邻居并标注触发与可选条件。返回上层 MUST 选中并居中宿主；点击父层邻居门户 MUST 返回上层并选中该邻居。同一引用目标被多个宿主引用时，两条 nest 路径的面包屑与父层邻居 MUST 各自正确。非嵌套时 MUST 保持既有跨规格门户，嵌套时 MUST NOT 与跨规格门户叠加。

    场景: DAG 共享嵌套图两条 nest 路径的父层邻居与面包屑各自正确
      假如 一份同一嵌套图被两个宿主引用的 DAG 状态机集合
      当 分别沿两条 nest 路径计算父层上下文
      那么 两条路径的面包屑与宿主状态互不相同且邻居来自各自父机

  @req:r173
  规则: 子树聚合与 Prompt 分层
    Studio Web MUST 提供对当前机子树的纯函数聚合：机器集合（`visited` 防环）、任一层是否有未保存语义改动、分层语义 Diff 文本（子层标题为 `# [子层: …]`）。含环的非法数据 MUST 终止且 MUST NOT 死循环。Prompt 工作台 MUST 包含全部子层净改动并分层标注。复合节点就地预览默认关闭。

    场景: 子树环数据终止且 DAG 子树 Diff 分层
      假如 一份含 A 引用 B、B 引用 A 的环数据与一份合法子树草稿
      当 分别计算环的子树机器集合与合法子树的分层 Diff 文本
      那么 环计算终止且每机至多出现一次
      而且 合法子树 Diff 含分层标题

  @req:r174
  规则: 深链 nest 路径与 focus 选中
    Canonical 深链 MUST 向后兼容增加查询参数 `nest`（逗号分隔机器 key，含 Tab 根机）与 `focus`（`forest|macro-edge|state|edge` 加对象 id）。无 `nest`/`focus` 的既有 `kind`/`target` 深链 MUST 行为不变。服务端 `text/markdown` 与 `json` 协商输出 MUST 带 nest 路径与聚焦对象摘要，JSON MUST 通过 `studioFocusContextSchema` 校验。浏览器打开 MUST 按 nest 还原下钻并选中 focus 对象；`focus=macro-edge:<id>` MUST 选中该边且评论锚点为 `macro-edge`。

    场景: 深链 parse 向后兼容且 nest 与 macro-edge focus 可还原
      假如 一组无 nest 的既有深链查询与一组含 nest 及 macro-edge focus 的查询
      当 分别解析并再序列化
      那么 无 nest 的结果与既有 kind 和 target 一致
      而且 含 nest 的结果保留路径与 macro-edge 聚焦

  @req:r176
  规则: 嵌套贴框导航与 nest 视口记忆
    嵌套时 MUST 画外层节点组框，包住父层门户与内层状态机边界；「返回上层」与多级面包屑 MUST 贴在该外框左上角，MUST NOT 贴在内层边界框，MUST NOT 作为画布顶栏悬浮条。复合节点下钻缺省文案 MUST 为「进入子状态机」；目标机 `graphKind` 为 `flow` 时 MUST 为「进入子流程」。视口记忆 key MUST 含 machineKey 与 nest 路径：某路径首次进入 MUST 无记忆从而 fitView 居中；用户平移缩放后 MUST 按该路径记住。
    贴框面包屑 MUST 含 Tab 根机与 nestStack 每一层：当前层高亮并标 L<n>，祖先层可点跳回该层；「返回上层」只表示上一层，MUST NOT 把父层名拼进该按钮。

    场景: 下钻文案按方言缺省且视口 key 含 nest 路径
      假如 一台状态机与一台流程图嵌套图
      当 分别计算下钻文案与带 nest 的视口 key
      那么 状态机文案为进入子状态机、流程图文案为进入子流程
      而且 两条不同 nest 路径的视口 key 不相同

    场景: 三层 nest 面包屑含根机与两层嵌套且当前层为最后一项
      假如 一条 Tab 根加两层 nestStack 的路径
      当 计算贴框面包屑项
      那么 项数为 3 且首项为根机、末项为当前层
      而且 仅末项标记为当前层

    场景: 外层节点组框包住内框与有门户时的左侧占位
      假如 内层边界框与左右门户占位
      当 计算嵌套外框矩形
      那么 外框左缘在内框左侧之外且上缘在内框上方

  @req:r179
  规则: 属性面板由右键查看属性触发且可拖
    右键节点或连线后选择「查看属性」时，属性面板 MUST 贴在该图元屏幕矩形旁弹出，MUST 钳在视口内，MUST NOT 平移画布镜头，MUST NOT 占用顶栏浮层单槽。左键选中图元 MUST NOT 直接弹出面板。面板标题栏 MUST 可拖动以调整位置；切换查看的图元时 MUST 重新锚定。

    场景: 查看属性时面板落在图元右侧且不越出视口
      假如 一个视口与节点屏幕矩形
      当 计算属性面板锚点
      那么 面板贴在节点右侧且完全落在视口内

  @req:r185
  规则: 单人下哈希过期按本页是否改图决定采用文件或冲突条
    单机单人：agent 走规格四步改磁盘，人用 Studio 查阅与微调。多机协作不在本规则。
    目标文件哈希相对 `baseHashes` 前进时，Studio Web MUST 只按「本页载入后是否已有画布写入」与「域 IR 相对磁盘是否有语义差」分流，MUST NOT 再维持「已留草稿」或页面/进程会话旗标。
    本页尚未改图且无语义差：MUST 只刷新该文件 `baseHashes`，MUST NOT 展开冲突条。
    本页尚未改图且有语义差：MUST 保证当前 IR 有一格等价快照（「刚才在画布上的版本」；已存在的同步快照 head 已等价时 MUST 复用该格，MUST NOT 重复追加），将 `current` 域 IR 采用为磁盘重解析（状态、类型、摘要、边；布局坐标不跟），可用短提示「已用仓库里的规格，上次草稿在世界线」，MUST NOT 展开逐条勾选冲突条。
    本页已改图且有语义差：MUST 走 @req:r165。
    本页已改图且无语义差：MUST 只刷新哈希。
    全选文件侧后域 IR MUST 与磁盘语义等价，否则 MUST NOT 刷新该文件哈希。生产可见文案严禁出现 BASE / LOCAL / REMOTE / baseHash / 409 / SSE。

    @decision_table
    场景大纲: 哈希过期谁赢
      例子:
        | 本页改过图 | 有语义差 | 做法             |
        | 否         | 否       | 静默刷哈希       |
        | 否         | 是       | 拍世界线并采用文件 |
        | 是         | 否       | 静默刷哈希       |
        | 是         | 是       | 冲突条默认留画布 |

    @flow
    场景大纲: 单人四步与 Studio 微调
      例子:
        | 当前步骤 | 分支           | 下一步 | 验证       |
        | 打开Studio | 无语义差       | 查阅规格 | @req:r185 |
        | 打开Studio | 有语义差       | 已用文件 | @req:r185 |
        | 查阅规格 | 开始改图       | 画布设计 |           |
        | 已用文件 | 开始改图       | 画布设计 |           |
        | 画布设计 | 生成Prompt     | Agent四步 |         |
        | Agent四步 | 磁盘更新且未改图 | 已用文件 | @req:r185 |
        | Agent四步 | 磁盘更新且已改图 | 冲突条 | @req:r165 |
        | 冲突条 | 做完了         | 画布设计 | @req:r164 |

    场景: 本页未改图且有语义差则采用文件且不展开逐条冲突
      假如 一份上次留下的画布草稿与已前进磁盘哈希且本页尚未改图并有语义差
      当 载入 Studio 并处理过期哈希
      那么 世界线含刚才在画布上的版本且 current 与磁盘语义等价
      而且 不展开逐条勾选冲突条

    场景: 本页未改图且无语义差则静默刷哈希
      假如 一份画布与磁盘域 IR 一致但 baseHashes 已过期且本页尚未改图
      当 载入 Studio 并处理过期哈希
      那么 不展开冲突条且该文件 baseHashes 已刷新

  @req:r186
  规则: 世界线与活动时间用本地日期且默认折叠七日外
    Studio Web 展示世界线条目、冲突快照格与活动时间时 MUST 使用浏览器用时区，字符串 MUST 同时含本地日历日期、时刻与时区或 UTC 偏移，MUST NOT 只截取 ISO 字符串 T 之后的时分秒。世界线列表默认 MUST 展开用时区下含今天在内共 7 个本地日历日的格子；更早且仍保留的格子 MUST 收入可展开的「更早」分组。

    场景: 世界线时间含本地日期且七日外默认折叠
      假如 一组含今日、八日前世界线格子的时间戳及浏览器用时区
      当 格式化展示并按七日窗口分组
      那么 每条展示含日期与时区或偏移且不是只截 ISO 时分秒
      而且 八日前进入更早分组、近七日展开

  @req:r193
  规则: 复合能力 L0/L1 主视图展开、复合图例过滤与全量 capability L2 文档切换栏
    主视图 MUST 将 composite 能力渲染为独立复合类型卡片并展示构成徽章，底栏图例 MUST 提供独立「复合」过滤项且计数与画布卡片 1:1 对应；复合卡片 MUST 支持单卡按需展开与底栏全局展收，展开态采用 ReactFlow 父子分组使拖动同步跟随，容器主体保持半透明以完整呈现内部引用连线，展开态仅保存于本地浏览器会话；进入任意 capability（含单图与复合）的画布或文档 Tab 后，左上角 Tab 栏正下方 MUST 提供统一切换条并以竖线分隔常驻「文档规则」入口，支持原地切换且不与小贴士重叠。

    场景: 复合能力展开布局产出左到右内部引用连线且独立复合图例过滤精确匹配
      假如 一份包含复合能力与单状态机能力的 SpecIndexItem 列表
      当 计算复合能力的展开容器布局并按复合图例过滤
      那么 展开布局将顶层项排在左列、被嵌套子图排在右列并生成内部引用连线
      而且 仅勾选复合图例时只保留复合能力卡片且构成徽章完整列出各类计数

  @req:r196
  规则: 属性面板本地草稿与聚合提交
    属性面板文本字段 MUST 使用本地草稿：`onChange` 只更新本地值与脏字段集合，MUST NOT 逐键调用 `updateStateMeta`/`updateEdgeMeta`。提交 MUST 发生在 blur 或 600ms 空闲防抖后；一次提交 MUST 聚合当前图元全部脏字段为一格世界线，同一连续输入窗口只产生一格。离散选择（类型、执行方、边类型）MUST 立即提交。面板关闭、切 Tab、切工作区、切世界线前 MUST flush 未提交草稿。提交时若脏字段全部为 annotation，MUST 传 `annotation: true`；含非注释字段 MUST 传 `annotation: false`。提交 MUST 作用于最新 IR，不得用旧快照覆盖其他字段；同字段外部更新时本地提交胜出并给出白话提示。无实际变化时 MUST 跳过提交。

    场景: 连续输入只在 blur 后落一格
      假如 一个属性面板节点备注字段的连续输入序列
      当 多次 onChange 后 blur
      那么 世界线只新增一格且快照为最终输入值

    场景: 防抖空闲提交并标记注释
      假如 一个属性面板节点备注字段的输入在 600ms 内无后续输入
      当 防抖窗口到期
      那么 提交一格 annotation 为 true 且不逐键提交

    场景: 切 Tab 前 flush 不丢草稿
      假如 一个含未提交属性草稿的面板
      当 切换到另一个 Tab
      那么 草稿在切换前提交一格且新 Tab 可见最终值

    场景: 离散选择立即提交
      假如 一个属性面板节点类型选择
      当 选择新的节点类型
      那么 立即提交一格且 annotation 为 false

  @req:r197
  规则: 世界线切 head 显式二次确认
    世界线卡片 MUST NOT 以整卡点击直接切换 head；仅显式「切到此节点」按钮可发起切换。点击按钮 MUST 在按钮旁弹出应用内二次确认浮层；浮层 MUST 智能避让视口边缘（优先右侧，空间不足依次左侧、下方、上方并 clamp），MUST 展示目标条目 id、标签、actor、本地时间、branchRef、父条目、当前 head 标签、与当前画布的语义 Diff 计数与「切换后画布回到该节点，后续修改会从这里分叉」提示。确认 MUST 调用 `switchWorldlineHead` 并清除对比态；取消、Esc、点外部 MUST 零改动。目标即当前 head 时 MUST 不显示切换按钮。浮层 MUST NOT 使用 `window.prompt()`，可见文案 MUST 遵守 r165 的白话术语禁令。

    场景: 卡片点击不切换且显式按钮弹确认
      假如 一份含非 head 世界线条目的 Studio 会话
      当 点击卡片正文再点击「切到此节点」
      那么 卡片点击后 head 不变且确认浮层出现

    场景: 浮层贴按钮并避让视口边缘
      假如 一个靠近视口四角的切换按钮与确认浮层尺寸
      当 计算浮层锚点
      那么 浮层贴按钮且完整落在视口内

    场景: 确认后切 head 并清对比，取消零改动
      假如 一份处于对比态且含非 head 条目的 Studio 会话
      当 分别确认与取消切换
      那么 确认后 head 指向目标且对比态清除
      而且 取消后 head 与对比态均不变

  @req:r198
  规则: 世界线加载与保存回收
    Studio Web MUST 在 bootstrap 载入草稿后与每次保存草稿前调用 `pruneStudioTimelines(doc, nowIso, timeZone, 30)`；纯域 helper MUST 逐状态机调用 `pruneTimelineEntries` 并保留 BASE、当前 head 祖先链与 30 日窗口内条目。服务端写盘 MUST 在写入前执行同一回收作为兜底。回收 MUST NOT 截断用户新提交；MUST NOT 改动 `llmanspec/specs/`。UI 世界线计数与抽屉 MUST 反映回收后条目。

    场景: 加载时回收过期分叉并保留 head 祖先
      假如 一份含早于三十日的 head 祖先与无链分叉的 Studio 草稿
      当 载入 Studio 并执行 pruneStudioTimelines
      那么 无链过期分叉已删且 head 祖先仍在

    场景: 保存时回收且新提交保留
      假如 一份含过期分叉与刚提交格子的 Studio 草稿
      当 保存前执行 pruneStudioTimelines
      那么 过期分叉已删且新提交保留

    场景: 服务端写盘兜底回收
      假如 一份含过期分叉的 Studio 草稿经服务端写盘
      当 服务端写入前执行回收
      那么 写盘结果不含过期分叉且 specs 零修改

  @req:r199
  规则: 变更分支作用域只读探测与纯域 .feature 细粒度差
    `packages/core/src/studio/contracts.ts` MUST 定义 `studioTouchedSpecSchema` 与 `studioChangeScopeSchema` 并挂入 `bootstrapResponseSchema` 的只读字段 `changeScope`。
    Studio 本地回环服务 `/api/bootstrap` MUST 复用核心既有 `base_branch` 解析序（绑定 change `base_branch` → `branch.<name>.base` / 本地 upstream → `init.defaultBranch` → `main` → `master` → `origin/HEAD`），只读聚合已提交分支差（`merge-base`）与工作区未提交 `.feature` 改动，兼容 worktree 且零写入 `llmanspec/specs/`。
    纯域函数 `computeFeatureChangeDiff(baseRaw, currentRaw)` MUST 零 I/O 确定性提取 `touchedReqIds` / `reqStatuses`（`added`/`modified`/`deleted`）与 `touchedGraphIds` / `graphStatuses`（覆盖 `@state`/`@flow`/`@decision_table`）。

    @decision_table
    场景大纲: 变更视图激活判定
      例子:
        | 分支类型 | 有已提交规格差 | 有未提交规格差 | 作用域激活 | 默认主视图模式 |
        | 默认分支 | 否             | 否             | 否         | 全部规格       |
        | 默认分支 | 否             | 是             | 是         | 本次变更       |
        | 特性分支 | 否             | 否             | 是         | 全部规格       |
        | 特性分支 | 是             | 否             | 是         | 本次变更       |
        | 特性分支 | 否             | 是             | 是         | 本次变更       |
        | 特性分支 | 是             | 是             | 是         | 本次变更       |

    场景: 纯域计算 .feature 新增修改删除规则与图谱锚点
      假如 一份基准版本与当前版本的 .feature 规格文本，包含新增规则、修改状态机规则与删除规则
      当 调用纯域函数 computeFeatureChangeDiff 计算差异
      那么 返回准确的 touchedReqIds 与 reqStatuses 且标记受影响图谱锚点

    场景: /api/bootstrap 在特性分支与未提交改动下返回只读 changeScope 且零写入 specs
      假如 一个包含特性分支已提交与工作区未提交 .feature 改动的临时仓库并启动随机端口 Studio 服务
      当 请求 /api/bootstrap
      那么 changeScope.active 为真、包含分支与基准信息及受影响能力清单且 specs 目录零修改

  @req:r200
  规则: Studio Web 变更作用域胶囊、画布聚焦与能力内语义高亮
    主视图 Tab 激活且 `changeScope.active` 为真时，左上 Tab 栏正下方 MUST 渲染变更作用域胶囊（与 @req:r193 能力切换条同位互斥，MUST NOT 占用顶栏中轴单槽）：存在改动时提供「本次变更 (N) / 全部规格 (M)」分段切换并默认聚焦「本次变更」，附分支对比与直达改动清单浮层；尚无改动时停留在「全部规格」并提示「当前分支尚无规格变动」；默认分支且无未提交改动时整颗胶囊隐藏。
    「本次变更」画布 MUST 仅渲染受影响 capability 及其所属领域分组（隐藏空分组）并走排他分组与避障路由；当受影响 capability 数量不超过 4 且含被改动子图时 MUST 默认展开复合能力 L1 容器；MUST 按规则级证据（`evidence` 中 `sourceReqId`/`targetReqId` 命中 `touchedReqIds`）区分「+ 关联规格 (K)」与「+ 关联能力 (M)」开关（均默认关闭），开启后以低强调虚线卡片与「关联」角标展示对应上下游规格；切回「全部规格」保留低饱和语义色点与轻量 Badge（`新增`/`已改`/`未提交`/`已删`），严禁彩色 Emoji。
    钻入 capability 后，@req:r193 能力内切换条的受影响子图与文档项 MUST 显示语义色点；当进入相对基准分支存在修改的 `@state`/`@flow` 画布时，能力内切换条 MUST 提供「对比 vs `<baseBranch>`」入口，复用世界线 1:1 红绿叠加引擎并在顶栏中轴单槽展示分支对比条（严守顶栏单槽互斥）；文档规则页在存在 `touchedReqIds` 时 MUST 扩展「本次变更 (k) | 全部 | 仅文档」过滤（从变更视角进入默认聚焦并支持一键展开其余未改动规则）；`⌘K` 与 `+ 新标签页` 顶部置顶「本次变更」分组；深链访问变更集外规格 MUST 放行不白屏。复合能力展开容器 MUST 采用与画布协调的低饱和中性虚线边框。

    场景: 变更视图过滤受影响能力、自动展开少量复合能力并按需包含关联规格
      假如 一份包含复合能力与跨能力依赖边的 SpecIndexItem 列表及 changeScope 载荷
      当 分别以本次变更模式、开启关联规格与全部规格模式计算主视图投影
      那么 本次变更模式仅保留受影响能力并自动展开含改动子图的复合能力
      而且 开启关联规格后补充直接相连的未改动上下游能力且全部规格模式保留全量卡片

    场景: 能力内文档视图按 touchedReqIds 过滤并一键展开未改动规则
      假如 一份包含改动与未改动规则的 capability 文档规格及 touchedReqIds
      当 在变更视角下进入文档视图并随后点击展开其余未改动规则
      那么 初始仅展示 touchedReqIds 对应规则并标记剩余数量且展开后显示全部规则
