# language: zh-CN
# purpose: 定义 Studio 本地单实例 Hub、Zod 端到端契约、透明 HTTP GET 内容协商、工作区视图路由、深度搜索接口与变更作用域探测契约。

功能: studio-hub

  @req:r144
  规则: 单实例 Hub、Zod 端到端契约与三态令牌安全
    前置依赖 @req:r128 的核心状态机 IR 协议与 @req:r11 的全仓规格校验约束；后置协同输出面向 @req:r134 CLI 协商命令与 @req:r141 MCP 工具链的统一本地草稿与内容协商入口。
    `llman-sdd studio` MUST 提供基于纯 Web 标准 `Hono` 与 `@hono/node-server` 的本地服务（`studio serve [--open]` / `studio stop`），缺省监听 `127.0.0.1`，显式传入非回环 `--host`（如 `0.0.0.0`）时 MUST 放行绑定，且零 `Bun.*` 专属调用以遵守双运行时纪律。`serve` MUST 恒前台常驻且缺省不打开浏览器，仅在显式 `--open` 时打开浏览器；启动前 MUST 探测 `~/.llman-sdd/studio-hub.json` 与 `/api/health`，已有活 Hub 且未传 `--open` 时 MUST 打印现有入口 URL 与 `studio stop` 提示并以退出码 1 结束，MUST NOT 静默换端口启动第二个实例（显式 `--open` 时的全局单实例复用路由见 @req:r226）。
    写请求令牌 MUST 按三态决策：环境变量 `LLMAN_SDD_STUDIO_AUTH_TOKEN` 非空时无条件以该固定值启用令牌检查；未设且绑定回环 host 时关闭令牌检查；未设且绑定非回环 host 时 MUST 随机生成令牌、启用检查，并在 stdout 打印唯一一行含 `?auth=` 入口 URL 供用户直接复制（令牌不得写入日志文件）。启用检查时写接口 MUST 逐请求校验 `X-Studio-Token`，免令牌领取通道为 `/api/bootstrap` 与入口 URL `?auth=` 查询参数（仅启用检查时下发）；浏览器端 MUST 消费 URL 令牌后立即经 `history.replaceState` 从地址栏抹除并存 sessionStorage，同一标签页会话内零重复输入。
    前后端 REST、SSE 与 Hub 元数据 MUST 共享 `packages/core/src/studio/contracts.ts` 的 Zod v4 契约 SSOT；非法写请求 MUST 返回 HTTP 400 并附字段路径。
    服务 MUST 提供 `/api/health` 探活与 `~/.llman-sdd/studio-hub.json` 僵尸锁自愈；写接口 MUST 校验 `Host`/`Origin`（回环绑定时限回环地址，具名非回环绑定时放行绑定 host，通配绑定 `0.0.0.0`/`::` 时放行任意可达地址）与启用检查时的会话 `X-Studio-Token`；`/api/bootstrap` 仅下发轻量索引并由 `/api/specs/:capId` 按需懒加载正文；`PUT /api/states/:id` MUST 经 `If-Match`（`revision`）防多标签与并发 Agent 覆写并返回 `409`，且严禁直写 `llmanspec/specs/`。

    场景: 本地 Hono 回环服务校验 Zod 契约、并发乐观锁、回环安全与懒加载
      假如 一个包含真实规格与本地草稿的临时仓库并启动随机端口 Studio 服务
      当 依次请求健康检查、索引与懒加载接口、非法 Zod 载荷及过期版本号更新
      那么 健康检查与索引懒加载返回合法 Zod 契约数据
      而且 非法载荷返回 400、过期版本号返回 409 且 specs 目录零修改

    场景: 非回环绑定按三态令牌决策启用检查并 stdout 打印含令牌入口 URL
      假如 以非回环 host 启动 Studio 服务且未设 LLMAN_SDD_STUDIO_AUTH_TOKEN
      当 携带 Host 为绑定地址的缺令牌写请求与 bootstrap 领取后重放
      那么 缺令牌写请求返回 403、bootstrap 下发随机令牌且携带该令牌的写请求通过

    场景: 已有活 Hub 时重复启动被拒绝并提示 studio stop
      假如 一个已有活 Hub 注册的临时工作区
      当 再次运行 studio serve
      那么 退出码为 1 且 stderr 含 already running、studio stop 与现有入口 URL

  @req:r145
  规则: 透明 HTTP GET 内容协商
    Canonical Deep-Link `/p/:wsKey/*` MUST 支持透明 HTTP `GET` 内容协商：浏览器请求（`Accept: text/html` 或 `?format=html`）返回 Studio SPA 并内嵌 `<script type="application/json" id="studio-focus-context">`；非浏览器 HTTP 客户端默认返回精简 `text/markdown` 规格与聚焦摘要及路由提示，`?format=json` 返回结构化 JSON。

    场景: 同链内容协商区分浏览器与 Agent
      假如 一个已启动的随机端口 Studio 本地服务
      当 以不同 Accept 与 format 参数访问深链
      那么 非浏览器请求默认返回 Markdown、format=json 返回合法 JSON、HTML 响应内嵌 studio-focus-context

  @req:r154
  规则: 工作区隔离 /api/views 视图路由、多 Tab 管理与动态快速引导页
    Studio 本地回环服务 MUST 提供按 `llmanspec/` 实例严格隔离的 `GET /api/views` 与 `PUT /api/views`（经共享 Zod 契约校验、同目录临时文件原子 `rename` 写 `.llman-sdd/studio/views.json` 并经 SSE 广播 `views-updated`，严禁直写 `llmanspec/specs/`）。
    Studio Web 默认 MUST 仅开启 1 个置顶「主视图」Tab（单色 SVG 图标，无彩色 Emoji），支持拖拽换序与右键置顶/关闭/恢复默认；点 `+` 或无打开 Tab 时 MUST 进入按当前工作区动态聚合真实规格与 `#tag (count)` 的「快速引导页」（零跨仓串味），且过滤命中 0 节点时 MUST 展示清晰空态恢复卡而非白屏。

    场景: /api/views 按实例隔离原子读写并保持 specs 目录零改写
      假如 一个已启动的随机端口 Studio 本地服务
      当 先读取默认视图配置再经 PUT /api/views 写入自定义领域 Tab 与人工虚线并重读
      那么 默认视图仅含主视图且自定义视图原子落盘、非法载荷返回 400 且 specs 零修改

  @req:r159
  规则: Studio 面板内搜索（⌘F）与 /api/search 本地深度全文召回
    Studio 本地回环服务 MUST 提供按工作区隔离的 `POST /api/search` 与 `POST /api/p/:wsKey/search`：以 Tier 0 本地 BM25 零依赖召回，零外部服务依赖、零内置大模型 Key 耦合。
    Studio Web MUST 在画布与文档视图统一支持 `⌘F` 面板内搜索（就近浮条不占用顶栏单槽，支持 `i / N` 计数、`Enter`/`Shift+Enter` 定位及 L2/L3 嵌套子图穿透），在主视图卡片与图谱 Tab 节点/转移边标签提供区别于普通选中态的专属搜索高亮（高对比描边与外环光晕区分当前定位项与其他命中项、标题/标签内关键词高亮，并在存在命中时对非命中元素做轻度降噪），并在 `⌘K` 与 `+ 新标签页` 展示带召回来源标识（`本地全文`）与命中片段的深度检索结果。

    场景: /api/search 执行工作区隔离 BM25 召回并拒绝未知字段
      假如 一个已启动的随机端口 Studio 本地服务
      当 先以中文关键词请求 /api/search，再传入含未知 `endpoint` 字段的载荷
      那么 本地 BM25 返回带片段的排序命中且含未知 `endpoint` 字段的载荷返回 400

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

  @req:r226
  规则: 全局单实例 Hub 路由、最近工作区注册表与双栏工作区切换器
    前置依赖 @req:r144 的本地单实例 Hub 契约与 @req:r143 的 Studio Web 主态流转。
    Studio Hub MUST 维护与进程锁独立的极简最近工作区注册表 `~/.llman-sdd/studio-workspaces.json`（仅持久化规范化仓库根路径 `path` 与最近访问时间 `lastOpenedAt`，以同目录临时文件原子 `rename` 落盘，按 Git 主仓根或实例根去重），且仅在 Studio 链路（`studio serve [--open]` 与 Studio Web 工作区切换/添加）自动写入。
    `llman-sdd studio serve [--open]` 启动前 MUST 判定目标目录是否命中有效 `llmanspec/` 工作区：命中时注册并默认进入 `/p/<wsKey>/`；未命中（且未启用 `--demo`）时 MUST 以全局无活跃工作区模式启动并默认进入全局工作区首页 `/`，MUST NOT 强行挂载空伪工作区。
    已有活 Hub 运行时再次执行 `llman-sdd studio serve --open` MUST 维持全局单实例复用：目标目录为有效工作区时 MUST 向活 Hub 幂等注册并打开 `/p/<wsKey>/`；目标目录非工作区时 MUST 直接打开全局工作区首页 `/`；两种情况均以退出码 0 结束并输出简体中文复用提示。
    Hub 服务端 MUST 提供按项目分组的工作区索引（`GET /api/workspaces`）、按需实时枚举指定项目全量 `worktree / branch / sub-llmanspec` 实例（`GET /api/projects/:projectId/targets`）、从最近列表移除失效或不需要的项目（`DELETE /api/projects/:projectId`，严禁触碰磁盘目录）、`workspaces-updated` SSE 实时广播以及重启后 `/p/:wsKey` 冷链按注册表懒挂载自愈。
    Studio Web MUST 将 `/` 固定为全局工作区首页，并将顶栏工作区胶囊展开态升级为双栏 Master-Detail 浮层（顶行全宽搜索栏、带项目名的文字左栏含全局首页入口、右栏实时展示选中项目下的 `branch / worktree / sub-llmanspec` 列表与内联添加本地工作区表单，严禁彩色 Emoji 与 `window.prompt()`）。

    @decision_table
    场景大纲: studio serve 启动与活 Hub 复用路由判定
      例子:
        | 已有活 Hub | 传入 --open | 目标目录为工作区 | 启动新进程 | 打开目标页 | 退出码 |
        | 否         | 否          | 是               | 是         | 不打开     | 常驻   |
        | 否         | 否          | 否               | 是         | 不打开     | 常驻   |
        | 否         | 是          | 是               | 是         | 工作区深链 | 常驻   |
        | 否         | 是          | 否               | 是         | 全局首页   | 常驻   |
        | 是         | 否          | 是               | 否         | 不打开     | 1      |
        | 是         | 否          | 否               | 否         | 不打开     | 1      |
        | 是         | 是          | 是               | 否         | 工作区深链 | 0      |
        | 是         | 是          | 否               | 否         | 全局首页   | 0      |

    场景: 非工作区启动进入全局首页且已有活 Hub 下 serve --open 按目录智能路由复用
      假如 一个以非工作区目录启动并运行的随机端口 Studio 全局 Hub 与一个包含真实规格的临时仓库
      当 在非工作区目录与真实仓库目录分别以 --open 复用活 Hub 并查询工作区与项目目标列表
      那么 两次复用均以退出码 0 结束、分别路由至全局首页与工作区深链且注册表持久化与项目目标枚举正确
