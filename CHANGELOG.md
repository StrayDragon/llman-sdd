# Changelog

本项目遵循语义化版本（SemVer）。breaking 变更随大版本/次版本标注迁移说明。

## 0.15.1 (2026-12-29)

补丁：引导面模板重构与 `modules:` 全组合裁剪修复、新能力引导补齐与口径统一、动态提示感知 `modules:` 及 CLI stderr 告警全量中文化。升级后运行 `llman-sdd init --update`；跨版本手册：`llman-sdd project migrate prompt --from-version 0.15.0 --to-version 0.15.1`；AI Coding Agent 一键升级提示词见 [migrations/v0.15.0-v0.15.1/UPGRADE_PROMPT.md](migrations/v0.15.0-v0.15.1/UPGRADE_PROMPT.md)。

- **引导面（`[[引导面]]`）模板与 `modules:` 全组合裁剪修复**：修复 `graph-dsl.md` 最小示例漏 `@state`；修复 16 种 `modules` 组合渲染时的残句、悬空标点、跳号与模块泄漏；新增 `units/gate-evidence.md` 消除 12 处门禁文案复读；新增 16 组合渲染卫生门禁与 3 级命令对账测试。
- **新能力引导补齐与口径统一**：补齐 `spec anchor add/sync`、`studio state list`、`studio mcp --print-config`、`graph --check`/`--scope all`、`project dedupe-req-ids` 引导；明确 `llman-sdd-review` 同树哈希凭证复用、`--force-check` 与禁 `--defer-spec-check` 口径；统一 `Agent 严禁` 中文表达与受控目录分类。
- **动态提示感知 `modules:` 与 CLI stderr 告警全量中文化**：`init`、`change new`、`change start`、`studio prompt`、`validate` 动态提示按 `modules` 开关裁剪；统一将旧 `bdd:`/`check_transitions`、技能版本漂移、默认分支脏 specs、新建实例、缺少 `locale`、只读子目录、`uncomment` 修补及 Studio 静态资产/MCP 告警收敛为中文 `[WARNING]`/`[NOTE]`。

## 0.15.0 (2026-12-28)

次版本：`llmanspec/config.yaml` 新增 `modules:` 可选模块配置开关（四类管理面任意子集、validate 分级执行、根 `AGENTS.md` 瘦指针块）、Studio 全局单实例 Hub 与工作区注册表、托管引导面按配置自适应验收门禁与幂等 init。升级后运行 `llman-sdd init --update`；跨版本手册：`llman-sdd project migrate prompt --from-version 0.14.0 --to-version 0.15.0`；AI Coding Agent 一键升级提示词见 [migrations/v0.14.0-v0.15.0/UPGRADE_PROMPT.md](migrations/v0.14.0-v0.15.0/UPGRADE_PROMPT.md)。

- **可选模块配置开关（`config-modules`）**：`modules:` 顶层段四个布尔项（`specs` / `changes` / `glossary` / `theorems`）声明项目实际使用的管理面子集，缺省全启用、存量项目零改动；`init` 只为已启用项建目录、写子目录托管块（theorems/glossary 仅 upsert `AGENTS.md`）并按派生规则安装技能（`specs→specs+studio`、`changes→change+autopilot`、`review` 恒装），仓库根 `AGENTS.md` 写入仅含指引与已启用清单的瘦指针块、全量托管块单份存于 `llmanspec/AGENTS.md`（子根只写自身实例根）；聚合 `validate`（`--all`/缺省扫描/`--all-roots`/`--check` 附加门）按配置分级跳过并以 `surfaces`/`skipped` 加性字段如实上报，关闭项存量仅打一行 WARNING 不改写且不影响退出码；显式读/检查作用域照磁盘存量执行并打 NOTE，写命令对关闭项硬拒绝并指引改 `modules` 配置；`modules.specs: false` 使 `specs.*` 段（harness、anchors）失效并整组停用 `studio` 命令组（非工作区目录的全局首页启动不受影响）。
- **Studio 全局单实例 Hub 与工作区注册表**：`studio serve` 改为全仓单实例常驻 Hub，最近工作区持久化于 `~/.llman-sdd/studio-workspaces.json`；已有活 Hub 时 `serve --open` 按启动目录智能路由（工作区深链或全局首页）并退出 0，工作区切换器支持双栏与键盘操作；非工作区目录启动进入全局首页并可枚举全部已注册项目的目标。
- **托管引导面按配置自适应门禁与幂等 init**：托管块与技能正文按 `llmanspec/config.yaml` 的 `specs:` 段自判验收证据（配置了 `specs.check_command` / `specs.check_dangling_bdd_command` 时保留 `--check --strict` 真实输出，否则以 `--all --strict` 与项目自身测试为证据）；`init --update` 托管块刷新幂等，无变更时工作区零 diff。
- **Studio 浮层与锚定竞态修复**：模态浮层补焦点陷阱与键盘隔离；统一浮层锚定原语并修复 Escape 关闭竞态；修复左下角画布设置弹层在窄视口下的边界裁切。

## 0.14.0 (2026-12-18)

次版本：CLI 人类可读输出与交互提示全量中文化（Breaking）、全仓代码锚点校验与场景重命名同步、规格检查验收凭证复用、内置术语表与图谱卫生参考。升级后运行 `llman-sdd init --update`；跨版本手册：`llman-sdd project migrate prompt --from-version 0.13.2 --to-version 0.14.0`；AI Coding Agent 一键升级提示词见 [migrations/v0.13.2-v0.14.0/UPGRADE_PROMPT.md](migrations/v0.13.2-v0.14.0/UPGRADE_PROMPT.md)。

- **规格 (spec) 检查验收凭证复用与 CI 延后（#16）**：`validate --check` 与 `change archive` 支持只读 Git 工作区指纹与自适应 TTL 本地验收凭证复用（`.llman-sdd/attestations.json`，自动写入 `.llman-sdd/.gitignore`）；新增 `--force-check`（强制全量重跑并刷新凭证）、`--defer-spec-check`（仅本地允许，CI 环境以退出码 2 拒绝）与可选配置 `specs.attestation_ignore`；同一次调用中命中复用的 `check` 与 `dangling` 合并压缩为 1 行带时区绝对时间戳与可点击路径的中文自然语言 `[INFO]` 日志。
- **CLI 人类可读输出与交互提示全量中文化（Breaking，仅影响抓取 `--output human` 英文文本的脚本）**：遵循 `@req:r218`，统一 `validate` / `change` / `show` / `list` / `review` / `spec` / `config` / `init` / `project` / `studio` / `theorem` / `glossary` 的人类可读输出、交互提示与错误文案为中文，受控目录/子命令采用 `中文 (英文)` 首次标注口径（如 `规格 (spec)`、`变更 (change)`、`项目定理 (theorem)`、`术语表 (glossary)`）；JSON/TOON 字段键名、状态码、日志前缀与 `--help` 保持英文。
- **全仓代码锚点校验与场景重命名同步（#27）**：`llman-sdd validate --anchors` 复用与 `studio drift` 同源的跨语言扫描内核，校验全仓 `@llmanspec:req:rN[#<场景名>]` 锚点对应的需求与场景索引，诊断 `malformed` / `missing_req` / `missing_scene`；默认 `WARNING` 放行、`--strict` 非零退出。`specs.anchors` 配置（`enabled` / `roots` / `ignore`）支持在 `validate --check` 中自动纳入；新增 `spec add-scenario --emit-anchor`、`spec anchor add` 幂等注入与 `spec anchor sync --since <ref>` 场景重命名原子改写。
- **内置术语表与 `@req` 软锚点校验（#24）**：新增内置术语表（`llman-sdd glossary list/show --include-builtin`）与引导面注入；`glossary check` 新增 `anchors` 中 `@req:rN` 软锚点解析，指向不存在需求时输出 `WARNING`（不阻断默认门禁）。
- **依赖图 `changes_deferred` 作用域与环检测（#10 部分落地）**：`llman-sdd graph` 支持 `--scope active|deferred|all` 覆盖 `llmanspec/changes/` 与 `llmanspec/changes_deferred/` 及跨作用域 `depends_on` 边，并新增 `--check` 检测依赖环（有环时输出环路径并以非零退出码结束，未传 `--check` 时打印 `[WARNING]`）。
- **Studio 工作台图谱与交互打磨**：主视图移除复合图概念并统一为可原地展开的组与叶子级递归筛选；宏连线与状态机/流程图回边自动避障路由、同侧多端口摊开与沿路径确定性标签定位（Hanan 网格 A* 改为二叉最小堆并稳定边悬浮回调减少重绘）；新增图谱 Tab 三态高亮与 Alt 邻接聚焦、强化面板内搜索命中高亮态，并移除 TextFold 折展与卡片三级切换。
- **图谱卫生参考与 review 核验（#26）**：`llman-sdd-specs` 新增 `references/graph-hygiene.md`（建图准入判据、反模式、存量处置与可选 D/R/B/A/C 盘点表），`llman-sdd-review` 补充 load-bearing 图谱卫生核验项。

## 0.13.2 (2026-12-09)

补丁：修复 macOS 定理加锁误报与零定理项目 strict 门禁误报。升级后运行 `llman-sdd init --update`；跨版本手册：`llman-sdd project migrate prompt --from-version 0.13.1 --to-version 0.13.2`；AI Coding Agent 一键升级提示词见 [migrations/v0.13.1-v0.13.2/UPGRADE_PROMPT.md](migrations/v0.13.1-v0.13.2/UPGRADE_PROMPT.md)。

- **macOS 定理加锁**：`theorem lock`/`unlock` 与 `--print-commands` 不再向 `chflags` 传入 `--`。macOS `chflags` 不支持该选项，会把 `--` 当作文件路径并以退出码 1 结束，但 flag 实际已生效，导致 CLI 误报失败；命令改为位置参数形式。
- **零定理项目门禁**：`theorem check --strict` 在缺少或空 `llmanspec/theorems/` 时视为健康零定理态（`S0_ABSENT`/`S1_EMPTY`）并退出 0，仅在目录含定理文件时要求至少一条 `active` 定理；新增 `--require-theorems` 供需要强制非空定理集的项目显式启用。
- **测试**：补充 macOS 原生命令逐字断言，以及无定理目录、空定理目录与仅含 deprecated 定理的 BDD 场景。

## 0.13.1 (2026-12-09)

补丁：Studio 命令面收口。升级后运行 `llman-sdd init --update`；跨版本手册：`llman-sdd project migrate prompt --from-version 0.13.0 --to-version 0.13.1`；AI Coding Agent 一键升级提示词见 [migrations/v0.13.0-v0.13.1/UPGRADE_PROMPT.md](migrations/v0.13.0-v0.13.1/UPGRADE_PROMPT.md)。

- **Studio 命令面（Breaking）**：`studio open` 退役，统一为 `llman-sdd studio serve [--open]`；`serve` 恒前台常驻、缺省不打开浏览器，启动前探测 `~/.llman-sdd/studio-hub.json` 与 `/api/health`，已有活 Hub 时打印现有入口 URL 与 `studio stop` 提示并退出 1；删除 `--no-open`、`--foreground` 与自动后台拉起。引导面同步改为「人类启动、Agent 只拼深链」，Agent 不得自行拉起 Hub。

## 0.13.0 (2026-12-08)

次版本：引导面重构、变更生命周期收敛、受控目录与终端可视化。升级后运行 `llman-sdd init --update`；跨版本手册：`llman-sdd project migrate prompt --from-version 0.12.2 --to-version 0.13.0`；AI Coding Agent 一键升级提示词见 [migrations/v0.12-v0.13/UPGRADE_PROMPT.md](migrations/v0.12-v0.13/UPGRADE_PROMPT.md)。

- **引导面（`[[引导面]]`）全量重构**：按「首因/近因」重排 `llmanspec/AGENTS.md` 托管块（概念 → 最高优先级定理 → 任务分流与资产路由 → 收尾门禁）；5 个技能的 `description` 改为正交的负向边界触发；剧本与参考（`graph-dsl`、`collab`、`drift`、`onboard`、`draft`、`archive`、`doctor`）与真实 CLI 对齐。新增模板命令门禁：模板内全部 `llman-sdd ...` 示例须能在真实 Commander 命令树中解析。
- **受控子目录 `AGENTS.md`**：`init` / `init --update` 为 `specs/`、`changes/` 常驻注入托管 `AGENTS.md`，并在 `changes_deferred/`、`glossary/`、`theorems/` 目录存在时同步注入，由一致性注册门禁校验。
- **`llmanspec/changes_deferred/`**：标准化的延后变更目录，只移动目录、不改原稿；恢复时移回 `changes/` 后再整理。已合并迁移 `studio-share-link-enhancements` 等延后提案。
- **项目术语表**：新增 `llmanspec/glossary/` 与 `llman-sdd glossary {init,list,show,check}` 命令组，引导面支持 `[[术语]]` 对齐（含 `not` 边界）。
- **变更生命周期（Breaking）**：`change start` 自动栈式分叉（新增 `--no-stack`、`--dry-run`，菱形多前驱报错并提示 `--base`/`--no-stack`）；新增 `change restack [id] [--onto <branch>] [--dry-run]`；`change archive` 改为合入、删盘、写结构化 Git trailers、剪枝下游 `depends_on`/`blocks` 并自动重栈（新增 `--no-restack`、`--keep-branch`、`--delete-branch`；默认 `squash` 保留已合入分支，`ff` 默认删分支），冲突原子回滚；退役 `changes/archive/`、`freeze`/`thaw`、`project migrate frozen-cards-unfence` 与 `graph --scope archived|all`（仅保留 `active`）；`validate` 对同级活跃分支并发修改重叠规格给出预警；修复已绑定分支误走 attach 与重栈旧分叉边界。
- **`graph --output human`**：终端框线图渲染（默认仍为 Mermaid）。
- **校验门禁与输出**：`validate --check` 纳入定理 `verify`（`LLMAN_SDD_HARNESS_ACTIVE=1` 时跳过）与 `glossary check`；`validate <change-id> --check` 在 `needs_specs_change` 不为 `false` 时运行 `specs.check_command` 与 `specs.check_dangling_bdd_command`；`theorem list` 默认改为紧凑索引（Breaking，`--full` 输出完整字段）；`show <id>` 不再要求 `## Why` / `## What Changes`；CLI `[hint]` 与定理提示语统一为 `zh-Hans` 口径。
- **Studio**：`studio open --no-open`（不带 `--foreground`）改为分离后台启动 Hub、打印 URL 并退出 0，交互式 `open`/`serve` 仍前台；修复展开容器宏连线、图例 Solo（Alt+左键）与 `kind=doc` / `kind=forest` 深链聚焦；`.llman-sdd/` 自动写入 `.gitignore`；非回环绑定启用会话令牌（`LLMAN_SDD_STUDIO_AUTH_TOKEN` 或随机令牌经 `?auth=` 注入）并放行通配地址（`0.0.0.0`/`::`）Host/Origin；退役 RAG 代理。
- **其他**：定理 `theorem add` 空路径 EISDIR 修复；技能版本单轴（`metadata.version` 即渲染它的 CLI 版本，`init --check` 按 major.minor 判等）；版本戳 `llmanspec/.sdd-state.json` 与 `llmanspec/.context/sdd-state.json` 退役（升级手册提示手动删除）。

> **分发变更**：v0.13.0 起停止发布 GitHub Releases 单文件二进制，仅通过 npm 包 `@llman-sdd/cli` 分发；npm/Bun 包安装需 PATH 具备 `Bun >= 1.4.0`，源码直跑兼容 Bun `>= 1.4.0` 与 Node `>= 24.0.0`。

### 此前「未发布」条目（已并入 0.13.0）

- **回收未发布的技能版本双轴试验（单轴为最新行为）**：上一轮把技能版本拆成独立轴（`SKILLS_VERSION` + `requires_cli`）的改动从未对外发布，本项将其回收，0.12.2 用户的技能版本行为不变。当前行为：技能包随 CLI 分发，`SKILL.md` 的 `metadata.version` 即渲染它的 CLI 版本，无 `requires_cli` 声明；`init --check` 按主次版本（major.minor）判等（补丁漂移放行），主次落后/超前、技能间不一致、缺包或读不出版本均非零并提示 `llman-sdd init --update`（超前额外提示升级 CLI）；未发布的 `init --force` 一并移除；提示面收敛为落后 `[NOTE]`、同代静默、超前与混合 `[WARNING]`。
- **版本戳退役**：`init` 与 `init --update` 不再创建、读取或改写 `llmanspec/.sdd-state.json` 与 `llmanspec/.context/sdd-state.json`；升级手册改为提示手动删除这两个文件并保留 `llmanspec/.context/` 目录。

## 0.12.2 (2026-12-04)

文档与提示词同步的补丁版本：

- **托管块模板重排**：`packages/core/templates/zh-Hans/llmanspec-agents-stub.md` 移除 H1 与占位注释，新增「概念解释」段并统一术语；`llmanspec/AGENTS.md` 托管块随 `init --update` 同步。
- **文档收敛**：README 去除过期版本锚点与旧称，迁移入口统一指向 `migrations/`；清理过期 release-notes 与研究文档，冻结过期 change 目录。
- **测试断言同步**：`tests/unit/init.test.ts` 与 `tests/bdd/steps/init.ts` 按新托管块更新 zh-Hans 渲染标记与段数校验，修复 `qa` 的 7 个失败。
- **发布流水线**：暂时停用 macOS 与 Windows 二进制构建，仅保留 Linux x64/arm64。

> npm/Bun 包安装仍需 PATH 具备 `Bun >= 1.4.0`；源码直跑兼容 Bun `>= 1.4.0` 与 Node `>= 24.0.0`。

## 0.12.1 (2026-12-03)

修复 `v0.12.0` 发布流水线在 Windows 与 macOS x64 二进制冒烟门禁中的阻塞问题：

- **Windows 单文件二进制入口守卫修复**：`apps/cli/scripts/build-binary.ts` 编译期注入 `LLMAN_SDD_DEV_BUILD_COMPILED=1` 并由 `apps/cli/src/main.ts` 入口守卫识别，绕过 Bun 1.4.5 `Bun.build({ compile: { target: 'bun-windows-x64' } })` 将 `import.meta.main` 置为 `false` 导致产物静默退出 0 的问题（源码/npm 直跑与 `r107` 模块导入守卫语义保持不变）。
- **`review --export-html` 工作目录路径解析**：输出路径改为 `resolve(ctx.cwd, options.exportHtml)`，对齐其他命令的 `ctx.cwd` 口径并消除 Windows 编译产物写入裸相对路径时的 `EBADFD` 错误。
- **Rosetta 2 冒烟测试超时放宽**：`tests/integration/binary.test.ts` 单测超时放宽至 `45_000` ms（`studio serve` 就绪等待放宽至 `20_000` ms），避免 `darwin-x64` 产物在 ARM64 macOS runner 上经 Rosetta 2 启动时触发 5000ms 默认超时。

## 0.12.0 (2026-12-03)

**Breaking（技能体系重构、图方言断代、统一需求引用坐标与人类定理体系重写）**。
迁移指南见 [migrations/v0.11-v0.12/README.md](migrations/v0.11-v0.12/README.md)，AI Coding Agent 一键升级提示词见 [migrations/v0.11-v0.12/UPGRADE_PROMPT.md](migrations/v0.11-v0.12/UPGRADE_PROMPT.md)，机器可读跨版本手册运行 `llman-sdd project migrate prompt --from-version 0.11.0 --to-version 0.12.0`。

> **依赖与运行时说明**：`packages/core` 与 `apps/studio` 当前精确锁定 `"xstate": "6.0.0-beta.7"`（npm 尚无 XState v6 正式版，截至发版准备最新为 `6.0.0-beta.8`），以精确锁版本与双运行时/单测门禁约束波动；独立二进制零运行时依赖，npm/Bun 包安装因入口为 `#!/usr/bin/env bun` 需 PATH 具备 `Bun >= 1.4.0`，源码直跑兼容 `Bun >= 1.4.0` 与 `Node >= 24.0.0` 双运行时。

- **Studio Web 工作台、CLI 双向协商与 MCP 桥接**：
  - 新增本地回环 Studio Web 工作台（`llman-sdd studio open` / `serve` / `stop`，基于 Hono + `@hono/node-server` + React + `@xyflow/react` + XState v6）：支持主视图排他领域分组、世界线历史与分支对比（`对比 vs <baseBranch>`）、多级嵌套下钻（`nestStack` 面包屑与父层邻居门户）、变更作用域切换（`本次变更` / `+ 关联规格` / `全部规格`）、右键属性面板与只读人类定理预览抽屉。
  - Deep-Link `/p/:wsKey/*` 支持透明 HTTP `GET` 内容协商：浏览器返回 SPA 并内嵌 `#studio-focus-context`，Agent HTTP 客户端默认返回精简 Markdown，`?format=json` 返回结构化 JSON。
  - 补全 CLI 协商与 MCP 子命令：`studio state list/prune`、`studio diff`、`studio validate`（支持 `--specs` 且无草稿时自动从 specs 校验）、`studio prompt`、`studio comment reply`、`studio revise`、`studio apply`（非默认分支保护与无损 AST 回写）、`studio drift`（0-Token 离线 Runtime Trace 对账与 `@llmanspec:` 最小切片包）与 `studio mcp`。
  - **双分发渠道静态资产闭环**：单文件二进制编译期嵌入 `apps/studio/dist/`；`@llman-sdd/cli` npm 包同步打包 `apps/cli/studio-dist/`（消除 npm 安装用户白屏），并在极端缺资产场景下输出可操作的诊断提示页而非静默空白。
- **图方言断代重构（Breaking）**：
  - **白名单标签与纯中文列名**：仅识别 `@state`（`当前 | 触发 | 目标`）、`@flow`（`当前步骤 | 分支 | 下一步`，支持可选 `验证` 列引用 `@req:`）、`@nodes`（`节点 | 类型 | 引用 | 执行方 | 人类说明 | 完成标准`）与 `@decision_table`；移除 `@transitions`、`@states`、`@no-transitions`、`@ignore`、`@decision` 与特征词嗅探，无白名单 tag 的例子表不再抽图。
  - **禁止英文/旧别名与占位步骤**：`from/event/to/guard`、`初始状态/事件/目标状态/守卫`、`状态/子机/网关` 直接报 ERROR；全部图方言 `场景大纲:` 强制 **0 步骤**（删除 `假如/当/那么` 占位步骤行）。
  - `llman-sdd spec transitions` 同步更新白名单标签、列名与 E1–E4 / F3–F4 / N1–N6 / D1–D2 / A1 门禁说明。
- **统一需求引用坐标（Breaking）**：
  - 全仓收敛唯一 `REQ_ID_RE = /^r\d+$/`；Studio 主键 `machineKey` 收口为 `rN#<场景名>`（新建草稿为 `draft:<capability>#<场景名>`），同规则下同名场景判 ERROR；新建草稿落盘自动分配 `r<max+1>`（废除 `rTODO`）。
  - 源码漂移注释统一为 `@llmanspec:req:rN` / `@llmanspec:req:rN#<场景名>`（带空格场景名写成 `@llmanspec:req:rN#"带空格 场景"`），废弃 `@llmanspec:machine:` 与裸 `@llmanspec:rN`。
  - 彻底移除 `@nodes` 的 `落地锚点`（`bind`）列，A1 告警简化为无 `引用` 叶子节点缺少 `人类说明` 时报 WARNING。
- **人类定理体系（Human Theorems，对 0.12 开发期早期 Markdown 定理用户为 Breaking）**：
  - 从「Markdown + `.theorems.lock.json` + `chmod 0444`」重写为「单文件单定理 YAML（`llmanspec/theorems/**/<id>.yaml`）+ Zod Schema + 跨平台 OS 原生强锁（Linux `chattr +i` / macOS `chflags schg` / Windows `icacls`）」。
  - 新增 `llman-sdd theorem` 只读命令（`list [--for/--changed]` / `show` / `check` / `status` / `doctor`）与仅限人类 TTY 交互的写命令（`add` / `edit` / `remove` / `lock` / `unlock` / `migrate`），删除 `theorem hook`。
  - `llman-sdd validate --check` 与 `llman-sdd change archive` 自动纳入 `theorem check` 守卫（`v0.11.0` 存量仓若未使用旧版 `llmanspec/theorems/*.md` 可跳过迁移）。
- **5 个纯粹领域技能包与目录式生成器（Breaking：需运行 `llman-sdd init --update`）**：
  - 原 21 个平铺顶层技能收敛为 5 个正交领域技能包：
    `llman-sdd-specs`（含 `references/graph-dsl.md`、`playbooks/{doctor,compact}.md`）、
    `llman-sdd-studio`（含 `playbooks/{onboard,collab,drift}.md`）、
    `llman-sdd-change`（含 `playbooks/{draft,archive}.md`）、
    `llman-sdd-review`、`llman-sdd-autopilot`（仅手动触发）。
  - 剥离通用工程技能（`explore`/`arch-review`/`research`/`wayfinder`）以交由用户自由组合外部技能；
    `validate` 与 `graph` 纯下沉 CLI；`quick` 随零仪式日常流自然消解。
  - 生成器与单文件二进制内嵌模板支持技能目录内嵌套 `playbooks/`、`references/` 渲染；
    下游执行 `llman-sdd init --update` 原子清理过期的旧 `llman-sdd-*` 目录与过期子文件，
    完整保留非 `llman-sdd-` 前缀的用户自定义技能并输出迁移摘要。
  - 人类定理只读协议、全局治理底线、中立客观协作原则与「必看 `llman-sdd` 子命令输出」约定
    下沉至 `llmanspec/AGENTS.md` 托管块（每会话仅加载一次），裁撤冗余 `units/` 复制膨胀。
- **结果导向门禁松绑与配置扩展**：
  - `show <change>` 的 `stage-complete` 与 `tasks-done` 门禁不再强制要求 `design.md` 与 `tasks.md`：
    缺席时自动豁免通过，存在 `tasks.md` 且仍有未勾项时继续阻塞。
  - `llmanspec/config.yaml` 新增 `specs.check_dangling_bdd_command`（由 `validate --check` 与 `change archive` 执行项目自备的反向悬空步骤门禁）以及 `review.handoff_mode`（`ask` 默认 / `inline` / `file`）与 `review.handoff_file`，同步更新 `artifacts/schema/configs/en/llmanspec-config.schema.json`。
- **独立裁判审查与 `.uncomment.toml` 幂等保护**：
  - `llman-sdd-review` 强制「选手与裁判分离」，包含 4 个独立只读侧面（合约与定理 / 工程与门禁 / 边界回归 / **注释卫生与根因审查**）；无子代理的单会话环境禁止自审并按 `review.handoff_mode` 停机交接。
  - `llman-sdd init` / `init --update` 若检测到仓库根目录已存在 `.uncomment.toml`（或 `.uncommentrc.toml` / `uncomment.toml`），自动幂等确保 `[global].preserve_patterns` 含 `"@llmanspec:"` 与 `"LLMANSPEC:"`，`[global].exclude` 含 `"llmanspec/**"`、`".llman-sdd/**"`、`".agents/skills/llman-sdd-*/**"`（不存在时不主动新建）。
- **移除 STC 机械文风门禁**：
  - 移除 `check:stc`、`scripts/check-stc.ts`、`scripts/stc-baseline.json` 与模板强度词禁用表；语义与命令面一致性继续由 `template-guidance-parity`、`template-command-parity` 与 golden 渲染门禁守护。
- **CLI 事件驱动动态提示（Just-in-Time Hints）与失败引导**：
  - 纯核心新增 `packages/core/src/hints/jitHints.ts`（零 IO），在非 JSON 模式下向 stderr 输出精炼单行 `next:` / `fix:` 提示；`--json` 与 `--compact-json` 保持 stdout 100% 纯净。
  - 找不到 id 时最多提供 5 条候选建议（前缀 / 子串 / 编辑距离），纯父分组裸调消除多余空 `Error:` 行。
- **本仓工程自举演进（内部维护）**：
  - 退役 `justfile` 并收敛至 `bun run qa`（默认静默，`QA_VERBOSE=1` 展开）；以 `lefthook` + 自研文件卫生脚本替代 `prek`；接入 `uncomment` AST 注释门禁（`check:comments`）；`llmanspec/specs/*.feature` 按 7 个 DDD 有界上下文重组为 27 个 capability（`@req:r204`）。

## 0.11.0 (2026-11-23)

**Breaking（需迁移）**。升级路径见 `migrations/v0.10-v0.11/README.md`，agent 手册见
`llman-sdd project migrate prompt --from-version 0.10.0 --to-version 0.11.0`。
被删掉的命令与旗标没有别名。

- 技能发现：删除 `extra_skills` 与 `config skills`。`init --update` 写入全部内置
  `llman-sdd-*` 技能，无此前缀的自定义技能保留；剥掉根 `AGENTS.md` 里已有的
  `LLMANSPEC` 标记段（标记外正文保留），新建项目不再写根 `AGENTS.md`。
  `llmanspec/AGENTS.md` 托管块仍刷新。新增 `init --check`：已安装技能的主版本号与
  次版本号必须和当前 CLI 相同，否则非零退出并提示再跑 `init --update`。
- 命令面：`change finalize` 并入 `change archive`（另要求干净工作区，没有 `--force`）。
  `archive freeze` / `archive thaw` 升为顶层 `freeze` / `thaw`。`change attach` 并入
  `change start`（默认分支创建 `sdd/<id>`，其他本地分支绑定当前检出）。`spec skeleton`
  改名为 `spec new`。删除 `spec migrate-native`、`project migrate strip-legacy-headers`、
  `project migrate --kind` 与 `--version-expr`。
- 索引与检索：删除 `index` 与 `context`。`LLMAN_SDD_INDEX_*` 不再读取。定位规格用
  `list --specs` 再直读 `.feature`。版本戳改到 `llmanspec/.sdd-state.json`；旧路径
  `llmanspec/.context/sdd-state.json` 只读回退，`init --update` 不删除旧文件，也不删除
  `llmanspec/.context/pageindex/`。
- 构建期注入：三个 `bun build` define 改为 `LLMAN_SDD_DEV_BUILD_VERSION`、
  `LLMAN_SDD_DEV_BUILD_EMBEDDED_TEMPLATES`、`LLMAN_SDD_DEV_BUILD_EMBEDDED_7ZZ_WASM_B64`。
  源码里的 `process.env.<NAME>` 必须与 define 键逐字相同。`LLMAN_SDD_HARNESS_ACTIVE`
  仍是运行时嵌套守卫。
- 冻结平铺卡：`project migrate frozen-cards-unfence` 把存量 `---` 围栏卡归一为单文档
  YAML。未迁移的卡仍可读取；跑完后 `title` / `depends_on` 与依赖边不变。

change `freeze-gitignore-filter`（closes [#9](https://github.com/StrayDragon/llman-sdd/issues/9)）：
`archive freeze` 不再整目录无过滤吸入冷备——打包前按 git 式层叠 `.gitignore` 求值，
只把未被忽略的文件清单传入 7z，change 目录内遗留的构建产物（`target/`、
`node_modules/` 等）不再膨胀归档体积（实测案例：68 MB 冷备 → 约 1.5 MB 正文体量）。

- `review-freeze` r120（新条款）：忽略链 = 用户 `--ignore-file`（新增可重复旗标，
  gitignore 格式，最高优先，不存在即报错）→ 候选目录树内嵌套 `.gitignore`（最深
  优先，`/` 锚定按所在层求值）→ 祖先链上溯项目根（自实例根探测 `.git`，无 git 根
  回退实例根）；判定遵循 gitignore 语义（目录尾斜杠、`!` 取反、`**`），被忽略目录
  整棵剪枝，`.git` 恒不入包。
- 防护与可观测：候选过滤后零文件时在任何写变更之前报错（不写卡、不删目录）；
  人读输出追加 `Excluded N ignored file(s) via gitignore chain` 摘要行；无任何忽略
  源时保持既有全量打包行为，thaw/`--list` 合同不变。
- 连带修复：`7z l` 列表解析在 solid 压缩块内 Compressed 列为空时按空白切分会整行
  丢行（潜伏缺陷），改为按表头列位切片，多文件清单归档条目完整可列。
- 依赖：`packages/core` 新增 `ignore`（gitignore 语义匹配，纯函数）。

## 0.10.0 (2026-10-19)

change `simplify-cli-core-and-skills`：模板树单线化为中文、收口门禁收紧、命令面退出码
收敛，并给只读命令接入实例根发现；随后多根模型三部曲（`subproject-namespace-scope` /
`specs-landed-per-root` / `start-worktree-per-root`）把实例根语义贯通到观测、收口与分支
创建。**Breaking（需迁移，五条破坏面）**：升级路径见
`migrations/v0.9-v0.10/README.md`，agent 手册见
`llman-sdd project migrate prompt --from-version 0.9.0 --to-version 0.10.0`。

- `init-generators` / `config-schema`（破坏面一）：删除内置 en 模板树（29 个文件），
  内置语言包只剩 `zh-Hans`；空值、`zh`/`en` 前缀与未知 locale 一律归一为 `zh-Hans`，
  `locale` 缺省值由 `en` 改 `zh-Hans`，`spec skeleton` 骨架方言恒为 zh-CN。存量
  `locale: en` 项目升级后渲染结果变为中文；模板资源缺失由静默跳过改为显式报错。
- `change-lifecycle`（破坏面二）：`change finalize` / `change archive` 合并前新增收口门
  （要求 `specsLanded || !needsSpecsChange`，`tasks.md` 存在时要求全勾），失败零写入；
  合约未改的 change 不再能收口。
- `cli`（破坏面三）：参数解析失败（缺必需参数、多余参数、非法枚举值、非法组合）统一
  退出 2；五个纯父分组（`change`/`spec`/`project`/`archive`/`index`）缺必需子命令报用法
  错误退出 2，`config` 保留默认 action；根裸调用等同 `--help`，帮助走 stdout、退出 0。
- `validation` / `cli`（破坏面四）：`list`/`show`/`graph`/`review`/`config`/`index`/
  `context` 接入实例根发现，`--directory` 对全部命令可用；未找到实例根报
  `no llmanspec root at or above <path>`，不再静默返回空或泄漏 `ENOENT`。
- `context-index`（破坏面五）：`--backend` 补 trim 与 lowercase、接受 `page-index` 别名、
  空值与空 env 归 pageindex；`rag` 仍报弃用错。

多根模型（subproject namespace，三部曲）：

- `scope-boundaries`（新增 capability，r113–r117）：一个操作单元 = 一个 `llmanspec/`
  目录（`config.yaml` 或 `specs/` 判定有效实例）；逐根唯一性域；跨根同号可观测不阻断
  （`validate --all-roots` 聚合观测段，人读尾附 `--directory` 指引，退出码中立）；根
  限定仅经 `--directory`，`#`/`:` 复合标识符一律按 not found 拒绝；写面默认限当前实例
  根（`init --update` 与显式路径参数豁免）。
- `cli` r109 / `change-lifecycle` r118（迁移 4/6 破坏面延伸）：`--directory` 真正生效于
  `validate`/`show` 双输出面与聚合，相对写法（含相对祖先与单段名）与绝对等价；写入命令
  （`change`/`archive`）归位最近实例根，无实例目录报域错误、不再就地新建 `llmanspec/`；
  `show <id>` 缺省面保持前代 changes 宽容行为；worktree 缺实例目录时编号清点静默跳过。
- `change-lifecycle` r119 + r68：specs-landed 收口门按 change 所属实例根判定（实例相对
  前缀、严格本实例、仿冒路径不计数；show 红态 hint 统一含实例前缀）；`change start
  --worktree` 在子根实例上绑定落新 worktree 的同一子根实例；worktree 内 finalize 的归档
  重定向携带实例偏移（`ioAt` 全部调用点闭合）。
- 杂项：`validate --all-roots` 零根域错误统一消息族（`no llmanspec root at or under:
  <path>`）；六处链式内联 `--directory` 声明收敛共享 helper（选项序零漂移）；归档条目
  id 文法边缘（`YYYY-MM-DD-.yaml`）不再误解析；`harvestIo` 吞错收窄恢复
  `cannot list` 告警通道。

非破坏性：core 去重（`depends_on` 单点解析、active-change 遍历与 `.feature` 发现收敛、
IO port 与常量收敛、破 `config`↔`templates` 模块环）；CLI 抽出 `createProgram` 工厂、
注入 `CliContext`、`process.cwd()` 归零；`show`/`list` 回显 frontmatter `title`；`review`
的在途 change 未勾任务由 critical 降为 warning；模板单一事实来源（ethics 单一来源、新增
`index-fallback` 单元、合并 `git-native-flow`）。升级后在绑定分支运行 `init --update` 并
提交 `.agents/skills/**`。

## 0.9.0 (2026-10-16)

流转校验 tag 定界化与 init locale/更新语义统一。行为变更（非硬破坏）：流转校验缺省启用、
`init --update` 扫描 per-workspace 化。升级路径见 `migrations/v0.8-v0.9/README.md`。

- `validation`：流转表发现改为场景级 tag 定界（`@transitions` 强制纳管、`@no-transitions`
  全量豁免、双 tag 判 ERROR），无 tag 保留特征词嗅探且始终启用、不再依赖配置；E4 消息
  按实际违反项表述（无终态陷阱改报 `cannot return to the initial state`）。
- `config-schema`：移除 `specs.check_transitions`，遗留键加载期宽松剥离并输出 WARNING
  指引改用 tag；JSON Schema artifact 同步删除该字段。
- `peripheral-commands`：新增只读子命令 `spec transitions`，内省特征词别名、发现判据、
  tag 语义与 E1–E4 门禁清单（core 单一事实源常量）。
- `init-generators`：渲染 locale 优先级链统一为「config 显式键 > CLI 选项 > 内置 en」，
  既有 config 缺键输出 WARNING；`init --update` 任意实例根均刷新 workspace 全部发现根
  托管块（per-workspace，skills 仍仅仓库根）；新建实例告警；托管块 marker 更新契约成文。
- `peripheral-commands`：`project migrate prompt` 改用 `--from-version`/`--to-version` 范围
  查询（`0.8.2->0.9.0` 这类真实升级范围不再报 unknown migration）：迁移注册表按版本组织，
  手册聚合范围内全部已登记版本（版本头 + 编号步骤 + 自检清单 + 版本间分割线）；
  `--version-expr` 软废弃（stderr WARNING，同给新旗标报冲突）；空范围输出无迁移提示且
  退出码 0。
- `change-lifecycle`：`change next-id` 静默跳过 prunable worktree 与缺席的 `llmanspec/`
  目录，消除 ENOENT 噪音告警（fixed #8）。

## 0.8.2 (2026-10-14)

试验性状态流转校验（`specs.check_transitions`），无 breaking。默认关闭；本仓 dogfood
开启。升级：安装 0.8.2 后按需设 `specs.check_transitions: true`。

- `config-schema`：`specs.check_transitions` 布尔开关与 JSON Schema 同步。
- `spec-parsing`：原生 Gherkin `场景大纲` / `例子` IR 与本仓 BDD runner 行展开。
- `validation`：自动发现 from/event/to 类例子表，XState 四道 ERROR 门禁（确定性、可达、死锁、占位符绑定）；`validate` / `review` 随配置启用。
- `change-lifecycle`：`@req:r34` 自举 stage 单调迁移场景大纲；CLI 表面零新增子命令。

## 0.8.1 (2026-10-14)

skill 指引修正，无 breaking。升级：安装 0.8.1 后对项目跑 `llman-sdd init --update` 刷新
skills 与托管块（升级 prompt 见 `docs/release-notes/v0.8.0-to-0.8.1.md`）。

- apply skill（zh/en）验证指引动态化：执行“本仓已声明的验证手段”（唯一工具锚点为
  `specs.check_command`，未声明则询问用户），移除 `just`/`cargo` 等具体工具示例——原示例
  与非 Rust/just 项目不符，`just lint`/`just fmt` 在参照仓亦不存在。
- apply skill（zh/en）新增 SDD 管辖范围条款：SDD 流程（change 分支、proposal、specs 编辑门）
  只约束 `llmanspec/**` 合约面及其产物对齐；仓库其余文件按项目常规工程流程直改直提交。
- propose skill（zh/en）：移除已废弃的 `valid_scope` 预检句（0.8.0 起无此概念）；校验步骤
  改普通 `validate`——`--strict` 会把未勾 task 警告升级为失败，留作收口后完成判定。

## 0.8.0 (2026-10-14)

change `drop-review-stamp-and-scope`：手工治理元数据整族退役，spec 头契约收缩为
`# capability:` + `# purpose:`（breaking；迁移见 `migrations/v0.7-v0.8/README.md`，
一键 `spec migrate-scope`）。

- 移除 `# scope:` / `# reviewed-through:` 头：parser 不再识别（存量行降级惰性注释），
  validate 去 scope 存在性门禁与跨根单一归属检查，`spec skeleton` 不再生成。
- 移除 staleness/STALE 警告链与 `review` 的 `stale` 信号：`validate --json` 去
  `staleness` 键，review 信号集收缩为 `{unbound, locked, validate}`，
  `warningCount = unbound` 计数（主动 divergence，替代前代字节对齐口径的相应面）。
- 新增 `project migrate` 迁移中枢:prompt 子命令按 `--version-expr '0.7.5->0.8.0'` 输出
  agent 可执行/可自查的迁移手册;strip-legacy-headers 子命令幂等剥除两类历史头行
  (`--dry-run` 支持);裸调用总览追加已知版本对清单。
- apply/verify skill 去 review-stamp unit；报告字段清理（`validScope` 等）；
  core 导出面收缩；`LLMANSPEC_BASE_REF` 不再读取。

## 0.7.5 (2026-10-11)

本批次包含两个 change（均在仓内走完整 SDD 流程）与一批 quick 修复，按维护者决策以
patch 号发布：冻结平铺卡 YAML 化与 proposal `title` 必填门（含字段级 breaking——升级
动作见 `migrations/v0.7.4-v0.7.5/`，含一键 backfill 脚本）；skills 模板情态动词代称
消歧与「必须/必须」病句清理。

### 冻结平铺卡转单文档纯 YAML + proposal title 必填门（fix-frozen-cards-and-title-gate）

- **卡格式（review-freeze r24）**：`archive freeze` 平铺卡去 `---` 围栏，为单文档纯
  YAML（`YAML.parse` 直接可解析）；卡 title 取 proposal frontmatter `title` 非空优先、
  正文 H1 回退；title 值内空白（含 YAML 折叠换行）归一为单空格。
- **title 必填门（validation r99；r64 合法字段集扩为七字段）**：活跃 change 的 proposal
  frontmatter 缺 `title` 或空串 → validate 直接 ERROR（无过渡期）；`changes/archive/`
  免检；`change new` 骨架预填 `title: TODO` 非空占位。
- **graph 双格式兼容（peripheral-commands r54）**：冻结卡 `depends_on` 依赖边解析同时
  接受新纯 YAML 卡与存量围栏卡；存量卡不迁移、存量空 title 卡不补救。
- **迁移**：`migrations/v0.7.4-v0.7.5/README.md` + 幂等 `backfill-title.sh`（H1 优先、
  TODO 兜底、已有非空跳过）；xylitol 克隆实测 6 个活跃 change 一键 backfill 后
  validate 6/6 全绿。版本互斥（0.7.1–0.7.4 拒 `title` 字段 ↔ 0.7.5 必填）收敛路径为
  一次性升级 + backfill。

### skills 模板情态动词代称消歧与「必须/必须」病句清理

- zh 7 处：「MUST/SHALL 行为合约变更」「必须/必须」等代称改为「行为合约（需求语义）
  变更」「改需求语义」「不强制情态词」（propose/quick/draft/research/apply/
  validation-hints）；quick description 病句「要改 必须/必须 就停」消除。
- en 7 处同款（MUST/SHALL behavioral contract → requirement semantics）；
  feature-contract 双语 4 处保留（谈论情态词本身）。`context` 检索 SYSTEM_PROMPT
  同款代称同步。
- 侦察修正：模板渲染引擎无 MUST→必须 活映射——「必须/必须」为历史翻译残留死文本，
  改源文即根修；parity `ZH_MUST_QUOTE_ALLOWLIST` 退役 3 项。

### gate

- full QA green（569 tests、golden 双语、check:stc 0 错误、pending 1/2、schema）；
  xylitol 克隆 `init --update` 14 skills 渲染无「必须/必须」/代称残留。

## 0.7.4 (2026-10-11)

本批次包含两项功能，均先用本工具自身的 SDD 流程完成开发再做发布（自举 dogfooding：先在本仓自身走完整流程实测，再对外发布）：模板中文文风治理、eval 容器凭据注入；另含 eval runner 对公网端点与非 TCP egress 的适配。无 breaking、无 schema 变更。

### 模板中文文风治理（check-stc 门，init-generators r97）

- zh-Hans 模板强度词四级归一（必须/不得/宜/不宜/可/不必），en 对应 RFC 2115 五级；
  行话/模糊量词/直角引号全量清理，STC errors 216 → 0。
- 新增 `check:stc` 门（`scripts/check-stc.ts` + per-file 基线 `scripts/stc-baseline.json`，
  只许下调），接入 justfile qa / package.json / ci.yml / r2 对账四处。
- `template-guidance-parity` 增强度词边界断言（zh 禁裸 MUST/SHALL，引用白名单例外）。

### eval 容器凭据注入与公网适配（eval-playbook r86/r98 延伸）

- 宿主 `~/.pi/agent/auth.json` 经 pi-config 只读 bind 注入容器（缺失容错），
  wrapper 条件拷贝；凭据不入库三层 gitignore 断言。
- `shouldBypassProxy`：公网 https 端点绕过 host-gateway 代理（bigmodel 421
  `Host:` 头兼容），compose overlay 预置 endpoint `/etc/hosts`（egress sidecar
  仅放行 TCP，UDP 53 被 reject 的既有行为下容器免 DNS）。
- `skill_style` 观测断言（恒真）与 groups A/B 文风对照约定（r98）。

### gate

- full QA green（558 tests、golden、pending 1/2、schema、check:stc 0）；
  eval A/B 实测双组 3 trial 全 reward 1.0（glm-5.3-flash）。

## 0.7.3 (2026-10-10)

体验批次：版本感知、re-review 戳治理与 dev-link 单轨化，无 breaking、无 schema 变更。

### 项目 scaffold 版本感知（version-awareness）

- `init` / `init --update` 写 `llmanspec/.context/sdd-state.json`（cli_version 戳，随
  `.context/` 既有忽略策略）。
- 读配置的命令（validate / review / change / spec / project…）在项目 scaffold 版本
  **严格小于** 当前 CLI 版本时向 stderr 输出一次 `[NOTE]` 漂移提示，指引
  `llman-sdd init --update`；state 缺失/损坏静默跳过，无 env/flag 旁路。
- apply / verify skill 注入 `version-drift` 与 `review-stamp` 两个 unit（见下）。

### re-review 戳治理：`# reviewed-through:` 头

- spec 头部新增第五个结构字段 `# reviewed-through: <change-id>`（parser/ir 一等解析），
  语义 = 截至该 change 本 capability 管辖行为经复核不变；取代自由 `# re-review(...)`
  注释累积（历史叙事归 `changes/archive/<id>/`）。
- staleness 消费：scope 触及且 spec 未改时，若分支上带 `c<num>` 标记的 commit 全部引用
  该 id，则 STALE 降级 OK 并附说明 note；否则维持原判定。validate 与 review 两路生效。
- apply / verify skill 注入 `review-stamp` unit：复核不变只改头一行，禁止追加自由注释。

### dev-link 单轨化与脏树标识

- `just link` 不再 cp ELF 到 `~/.local/bin`（双轨漂移教训）：PATH symlink 直指
  `src/main.ts`，改码即时生效；二进制只由 release 工作流产出。新增 `just link-check`
  三方对账（repo describe / PATH 解析 / local-bin 存量）。
- `--version` 与漂移比较基线分离：worktree 脏时展示 `X.Y.Z+dirty.N`（best-effort，
  每进程缓存），一眼区分开发树与 release 构建。

### 行为变更清单

- `--version` 在脏树显示 `+dirty.N` 后缀（脚本做精确匹配时先 strip；干净树字节不变）。
- 读配置命令新增至多一条 stderr `[NOTE]`（capture 契约不变：stdout 仍纯净）。
- `# reviewed-through:` 为纯增量头；不写则 staleness 行为与 0.7.2 完全一致。

## 0.7.2 (2026-10-08)

issue #7 落地批次：分叉源保真与收口体验，无 breaking（`--base` 收窄为仅本地分支属死路
修复，见行为变更清单）。

### attach 分叉源运行时推导与偏离警告（r95）

- `change attach` 缺省记录的 `base_branch` 按 `--base` > `branch.<name>.base`（git-spice
  等栈式工具约定键，值须为存在的本地分支）> 本地 upstream（`branch.<name>.remote = "."`）
  > 默认分支 推导；信号皆不可推导时维持现状（记默认分支，普通用户零变化）。
- 推导结果偏离默认分支时向 stderr 输出 `[WARNING]`（含解析到的分支、信号来源与
  `--base` 覆盖提示，非交互模式同样输出）；`change start` 的 `--base`/`--worktree`
  路径记录非默认分叉源时输出同一警告（r68 记录语义不变）。
- remote-tracking upstream（`origin/<同名>` 等 push 目标）不作为分叉源；merge-base
  跨分支盲扫有意不做（rebase/同点分叉会猜错，违背「无法推导维持现状」）。

### finalize/archive 就地收口（r96）

- 合并目标等于绑定分支本身时跳过自合并（恒为 no-op 的 "Already up to date."），经
  warnings 通道输出 `in-place close-out` 提示行；归档改名与 `archive(sdd)` 收口提交
  照常落在绑定分支——共享 PR 分支上开发并就地收口成为一等公民，main 纹丝不动。
- 目标优先序（`--into` > `base_branch` > 默认分支）与合并语义不变；`--force` 等
  逃生门路径仍先落到目标分支再跳过合并。

### 默认分支解析新增 init.defaultBranch 候选（r16）

- 解析序：`init.defaultBranch`（值本地存在才采信，可有效越过既有 main——r16 为解析
  序而非 tie-breaker）→ main → master → origin/HEAD → origin/*；未配置或值不存在时
  行为与旧版完全一致。

### 行为变更清单

- `--base`（start/attach 同语义）仅接受本地分支：`origin/x` 等 remote-tracking 形态
  改为门处报错并提示使用本地分支名。此前该形态门通过但 finalize 阶段 `git switch`
  硬失败（"a branch is expected"），端到端本就跑不通——死路修复，非功能收窄。
- 无 schema 变更、无配置变更、无迁移路径；`LLMAN_SDD_HARNESS_ACTIVE`、finalize/archive
  预合并验收语义不变。

## 0.7.1 (2026-10-08)

0.7.0 后的体验与工程批次，无 breaking（无迁移指引；flag 面收窄与缺省语义变更见下，
均为 0.7.0 同开发周期内引入、未给他处造成破坏）。

### validate harness 改为显式 opt-in（流程成本分隔）

- `validate` **缺省不再执行**配置的 `specs.check_command` harness，只做结构/状态门
  （本仓实测从 20.8s 降至 0.19s）；全量 harness 经显式 `--check` 执行。
- `validate --no-check` 旗标**移除**（与缺省同义、纯冗余），调用现为 unknown option。
  `change finalize`/`archive` 的 `--no-check`（跳过预合并验收）语义不同，**保留**。
- 收口兜底不变：`change finalize`/`archive` 预合并仍强制真实 harness，每次收口至少
  一次全量验收；CI 直跑 `bun test tests/` 不受影响。
- 配套：AGENTS.md 证据口径与「验证阶梯」（单元 → 定向 BDD → `--check` → 收口）纪律；
  apply/verify/propose/explore skill 模板同步 opt-in 语义并刷新 `.agents/skills`。
- 行为变更清单：`validate --no-check` 不再可用；`validate` 缺省不再产出 harness 证据
  （需 `--check` 或经 finalize 取得）。

### 平台与工程加固

- 路径处理平台兼容：`parentOf`/archive 名采用 `node:path`（修复 win32 嵌套目录写入
  ENOENT 的根因）；git/feature/zip 三处 POSIX 契约点加防腐注释。新增
  `tests/unit/io-paths.test.ts`（含 win32 专属用例）与 CI `windows-check` job（真实
  windows runner 实测，此前发布矩阵含 Windows 却从未在 CI 验证）。
- 长操作阶段进度提示：`context` LLM 检索/`init`/`archive freeze·thaw` 在 stderr 输出
  随项目 locale 的短提示（防「看上去卡住」，capture 契约合规）。
- `perf-baseline` 修复并新增 `--check` 量级回归门（`just perf` / `just check-perf`，
  不进 qa）；存量 oxlint warning 清零；`just coverage` 接入 unit 覆盖率报告。
- 移除从未实现的 `PromptDriver` 死端口（core 纯度契约条款回调）；`eval` 首次运行自动
  从 example 生成 `groups.yaml`（跨机自适应，少一步手工拷贝）。

## 0.7.0 (2026-09-29)

**行为变更**：`spec next-req-id`（与共用实现的 `spec skeleton`）取号语义由「最小空闲号」
改为「最大已用号 + 1」（空注册表输出 r1），与 `change next-id` 对齐；已删除 capability
的退役号段不再被复用，归档历史引用消除别名歧义（#5）。编号连续的仓库输出不变；有退役
号段的仓库将跳过空缺继续向上取号，依赖旧行为的脚本需知悉。升级指引见
`migrations/v0.6-v0.7/README.md`。

### 子项目（workspace 子包）多根支持（新能力，#6）

统一根模型：一切操作以「一个 `llmanspec/` 目录」为单位，子包携带自己的 llmanspec 即又一
实例，与根走完全相同代码路径；单根仓库行为逐字节一致（无 roots 维度、零漂移）。

- 自动发现：git 根起约定扫描全部有效根（`config.yaml` 或 `specs/` 判定），深度受
  `--max-scan-depth` 约束，排除 `node_modules`/`target`/`.git`。
- `validate --specs` 双粒度：逐根（缺省 cwd 语义升格为「最近实例根」解析，另 `--directory`
  固定起点）与聚合（`--all-roots` 对每根执行结构校验与该根 config 的 `check_command`
  batch-once，TOON/JSON 按根分组外包 `roots[]`，退出码任一根红即红；缺省不聚合）。
- 路径单一归属：specs `# scope:` 以实例根为相对基准；根 specs scope 进其他根实例目录报
  validate ERROR（祖先根豁免）。staleness 按根计算。
- spec 助手注册表按根：`next-req-id` / `skeleton` / `add-req` / `add-scenario` /
  `resolve-req` 以实例根为扫描根（max+1 语义不变），支持 `--directory`；跨根不保证唯一。
- init 与 agent 面：子根 init 照写双托管块但**缺省不注入** `.agents/skills`（`--skills`
  显式开启）；`init --update` 复用发现算子刷新全部发现根的托管块，skills 渲染与
  `llman-sdd-*` 命名空间清理仍仅作用于仓库根实例。

## 0.6.0 (2026-09-28)

**Breaking（需迁移）**：`llmanspec/config.yaml` 的 spec 验证配置段由 `bdd:` 改名为 `specs:`，
`bdd.run_command` 更名为 `specs.check_command`；`list --specs` / `show <spec> --json` 的
morphology 字段 `ruleEnforcedCount` / `rulePendingCount` 分别改名为
`requirementBoundCount` / `requirementUnboundCount`。旧 `bdd:` 段在**兼容期**仍被识别并
自动提升为新 `specs:` 语义（加载时输出一次迁移 WARNING），兼容层计划在未来版本移除；
升级指引见 `migrations/v0.5-v0.6/README.md`。

### spec 验证收敛（breaking）

- 配置段 `bdd:` → `specs:`，字段 `run_command` → `check_command`（`framework` /
  `verify_prompt` 同名随迁）；语义从「BDD 测试」收敛为「整个 spec 验证」。旧配置自动
  兼容提升 + 一次性迁移 WARNING。
- close-out（finalize/archive）：配置了 `specs.check_command` 时对凡改动 specs 的
  change 收口前必跑（不再要求存在已绑定场景）；未配置时跳过并输出 WARNING 引导（非阻断）。

### 术语与判定统一（breaking 字段改名）

- 「绑定/未绑定」全局唯一定义为「是否含可运行（非 `@skip/@experimental`）嵌套场景」，
  review 的 `pending` 信号更名为 `unbound`；`list --specs` / `show` morphology 字段改名
  `requirementBoundCount` / `requirementUnboundCount`（旧字段名不再产出）。

### 新能力

- 新增 `llman-sdd spec unbound [--limit N]`：检索未绑定需求（含 capability、文件路径、
  句柄与描述），缺省返回 1 条 + 剩余数 + `--limit 0` 提示，供 agent 自省待实现项。
- 模板变量 `bdd_*` → `specs_*`；`init --update` 会刷新项目 `.agents/skills`。

## 0.5.1 (2026-09-28)

0.5.0 缺陷修复批次（issue #2 / #3 / #4），无 breaking，无需迁移，CLI 命令面不变；
en/zh-CN 关键字输出与 0.5.0 逐字节一致。

### `spec migrate-native` 修复

- **保留规则场景自身步骤**（issue #2）：0.4 时代「顶层 `场景:` 内同时含描述
  bullets 与 GWT 步骤」的 legacy 文件，迁移时步骤被静默丢弃（真实仓库实测净丢
  约 3090 行且 validate 全绿不可检测）。现合成为规则块内自动嵌套
  `场景: 验收示例`，步骤关键字与文本原样保留；legacy 场景带 `@skip` 时继承。
- **输出方言一致并强制解析自检**（issue #3）：en 等非 zh-CN 方言源文件迁移
  产物不再出现「en 前言 + zh-CN 规则关键字」混合方言（官方解析器两种方言都
  无法解析）；迁移产物 MUST 经官方解析器自检，失败返回 `ok:false` 不落盘
  （dry-run 同样报错），不再静默产出不可解析文件。
- **关键字词表收敛至官方 gherkin 方言表**（`@cucumber/gherkin` dialects，80
  方言）：修复 en locale 的 `spec skeleton` 产出中文步骤关键字的混合方言缺陷；
  fr 等官方方言获得正确语言头与关键字。en/zh-CN 合约关键字逐字锁定，
  输出与 0.5.0 逐字节一致。
- 源文件方言判定统一口径（`# language:` 头 → 官方匹配器兜底链 → en 兜底），
  migrate 与 authoring 命令共用同一判定。

### 同文件 `@req` 碰撞检出（issue #4）

- 0.5.0 的两道防撞门（`validate --specs --strict` ERROR 门、
  `project dedupe-req-ids --dry-run`）对**同一 `.feature` 文件内**多条规则挂
  同一 reqId 均漏报。现按「携带该 reqId 的规则条数 > 1」判重（同文件/跨文件
  均算），ERROR 门覆盖同文件碰撞；`RegistryDuplicate` 新增 `occurrences`
  字段（文件 + 规则序号 + 规则标题逐出现定位）。
- `project dedupe-req-ids` remap 计划覆盖同文件第 2+ 次出现（**首现保留，
  其余重取号**）；apply 由整串 `replaceAll` 改为出现次序定点替换，修复
  `@req:r1` 误伤 `@req:r10` 的前缀碰撞。

### 注意

存量仓库若存在同文件重复 `@req` tag（0.5.0 下 validate 全绿），升级后
`validate --specs --strict` 将报 ERROR——这是预期修复而非回归；用
`project dedupe-req-ids --dry-run` 查看重取号计划后 apply 即可。

## 0.5.0 (2026-09-27)

**breaking**：`.feature` 规范格式收束为 Gherkin **原生分层**（change 系列
`drop-orphan-concept` → `native-gherkin-format` → `readable-rule-statements` →
`dedup-human-executable-rules` + 注释对齐批次）。

- **唯一样式** = `规则:` 块（`@req:<id>` 为唯一需求句柄，挂块头标签；描述为自由
  文本需求）+ 块内**嵌套** `场景:`（可执行 GWT，默认首选）；顶层 `场景:` 为
  功能级示例（无句柄、不告警）。
- **孤儿概念废除**：validate 不再对顶层验收场景报孤儿 WARNING；review 的
  `unbound` 信号移除（信号集收窄为 `pending / stale / locked / validate`）；
  顶层场景并入 morphology 的 `featureScenarioCount`（原 `orphanAcceptanceCount`）；
  迁移工具对无归属验收按文件末尾自然排序，不再前置。
- **历史标签惰性**：`@executable`/`@rule`/`@human`/`@manual` 不再承载语义
  （解析不报错、不教学；旧文件经迁移工具剥离）。`@manual` 移除语义（v0.3）延续。
- **规则描述不再强制 MUST/SHALL 词**；不再有互斥/豁免/悬空链接等旧机制。
  裸规则（无嵌套场景）= 聚合 INFO（`--include-info` 可见）+ review pending 计量，
  交 specs-compact 压降，不做治理豁免。

### 迁移说明（详见 `migrations/v0.4-v0.5/README.md`）

- 旧标签轨 `.feature` **必须**先迁移：`llman-sdd spec migrate-native --dry-run
  <specs-dir>` 预览 → `llman-sdd spec migrate-native --yes <specs-dir>` 执行
  （或 `bash migrations/v0.4-v0.5/migrate-spec-format.sh`）。规则→`规则:` 块、
  验收按 `@req` 嵌套、剥除旧标签、无归属验收转为功能级示例。
- 新增结构门（validate ERROR）：`spec must define at least one rule`、
  `rule must carry an @req:<req_id> tag`、全局重复 `req_id`。
- 作者命令原生化：`spec add-req` 追加 `规则:` 块（不再校验 MUST 词）；
  `spec add-scenario` 向规则块插入嵌套 `场景:`；`spec skeleton` 输出原生骨架。
- 输出口径（`--json`/TOON/退出码）与生命周期命令（`change *`/`init`/`graph`/
  `project *`）不变；`@req` 句柄机制（registry / next-req-id / resolve-req /
  dedupe / 条款引用）完整保留。

### 其它

- change 归档存储：50 个历史归档冻结为平铺卡 + 7z 冷备（仓库内部，下游无感知）。
- `--max-scan-depth` 缺省与边界收口（graph/review 实际生效）。
- skill 模板指引对齐批次（readyToImplement 语义归位、authoring helpers 覆盖率、
  双 locale golden 基线入守、模块依赖对账门禁 r72、门禁证据约束 r70/r80）。
- BDD 验收基线：全部规则配对可执行验收（pending 基线 0），新增 rewardkit 校验
  与测试框架、eval playbook 基座、模板 token 压缩。

## 0.4.0 (2026-09-24)

**breaking**：报告型命令（`review` / `validate` / `list` / `show` / `config skills` /
`index check`）的**缺省输出从人读文本变更为 TOON**（Token-Oriented Object Notation，
机器与 LLM 友好的紧凑编码）。变更链：`add-render-layer`（渲染层地基）→
`filter-info-issues-by-default`（INFO 级 issue 缺省过滤）→ `toon-default-output`。

其他：core 公共导出面收窄（仅内部使用的导出转私有）——无引用的死导出
（`changeExists` / `ArchiveChangeResult` / `isLegalChangeId`）删除；CLI/tests 无
外部引用的 `loadTree` / `buildDocs` / `embeddedWasmBinary` / `statusHuman` /
`relativeTime` / `skeletonContent` / `allReqIds` / `UNIT_FILES` /
`DEFAULT_SKILL_FILES` / `OPTIONAL_SKILL_FILES` / `MAX_TOOL_ROUNDS` /
`MissingUnitError` / `revParseHead` 不再经 `@llman-sdd/core` 入口 re-export
（源模块内部导出保留）。

阶段性 QA 重构（行为面仅两处已批准的文案级变化）：

- **spec id 双口径归一**：spec 条目 id 派生统一到 core 新增的
  `specIdOf(entry)`（strip 口径：`# capability:` header 优先，否则去 `.feature`
  后缀的 fileName）。此前 review/context-index tree/specs 报表/validate 走裸
  `fileName` 口径，CLI 命令走 strip 口径。唯一可见变化：capability header
  缺失（本就 ERROR 路径）时，错误消息与报告中的 id 从 `t.feature` 形态变为
  `t` 形态（如 `FAIL spec/t`、`spec \`t\`: missing ...`、review 信号与
  tree.json 的 `spec_id`）。
- proposal frontmatter 块提取统一：三处内联 `/^---\n([\s\S]*?)\n---/u` 正则
  （graph deps / show needsSpecsChange / changeCheck depends_on·blocks 门）收敛到
  `change/frontmatter.ts` 新增的 `extractFrontmatter`（与原正则逐字节等价，
  经 characterization 测试钉板，含 CRLF / 无闭合 / 闭合后尾随文本 / 块内含
  `---` 行 / 空文件等病态输入，全部消费点零行为差异）；`splitFrontmatter`
  写侧契约不变，`writeBinding` 输出字节稳定。

**skill 模板指引对齐**（change `align-skill-template-guidance` + quick 收尾，含
此前 0.4.0 周期内的模板修正批次）：模板对 CLI 的行为性指引与实现全量对齐——
review 人审检查点去掉 `--capability`（值域仅 spec id）；context unavailable 修复
指引双分支（stale→`index rebuild`；index fresh 但 `LLMAN_SDD_INDEX_CHAT_MODEL`
未设→回退 `list --specs` 直读，禁止 rebuild 循环）；plain `change archive` 与
finalize 同样自动收口提交（`--skip-specs` 为 v1 no-op，不再推荐）；`readyToImplement`
语义归位（apply 入门 = specs-landed 门；其为 true 是 verify/finalize 前的完成信号，
聚合全部 gateChecks 含 tasks-done）；propose 撰写引导纳入 `spec` authoring helpers
（next-req-id / add-req / add-scenario / skeleton / resolve-req）结构化新增首选；
wayfinder 补 `disable-model-invocation`。双 locale 同语义；新增语义对齐门禁
`tests/unit/template-guidance-parity.test.ts`（禁用模式 + 必含标记，
init-generators r70/r71 配 @executable 验收）。

**core 模块依赖治理**(change `add-module-dependency-gate` + quick 批次):新增 r72 模块
依赖对账门禁(`tests/unit/module-dependency-parity.test.ts`:跨模块导入边集 vs 声明允许表,
违例与表漂移双向报出);collect 域知识(collectChanges/stageFor 等)自 report/ 搬至
change/collect,断开全部 4 组模块环(允许表收窄:change→[git]、validation 去 report);
golden 基线扩展双 locale(zh `skills/` 不动,en 平行 `skills-en/`),en 模板漂移不再能
全绿滑过。行为面零变化(288 测试 + 双 locale golden 钉板)。

### 迁移说明（详见 `migrations/v0.3-v0.4/README.md`）

- agent/LLM 消费：直接吃 TOON（省 ~40% token，`[N]{fields}` 结构护栏），或加
  `--include-info` 恢复 INFO 级 issue 全量
- 依赖旧人读文本的脚本：追加 `--output human`（唯一 v1 文本形态入口）
- 需要稳定机器面的脚本：`--json` / `--compact-json` 别名保留，输出结构与退出码
  保持 v1 字节不变（v1 parity 收窄为别名面）
- 生命周期命令（`change *` / `init` / `spec *` / `graph` / `project *`）不受影响

**breaking**（change `align-report-cli-surface`）：报告命令输出面与删除面收口。

- 报告型命令（`list` / `show` / `validate` / `review` / `index check` /
  `config skills`）输出旗标统一为共享注册的三个旗标 `--output
  <toon|json|compact-json|human>`、`--json`、`--compact-json`（缺省 TOON 见上）。
  `list --changes`、全局 `--no-interactive`、`--skip-specs`、`show --output`
  的 `deltas` 修饰 token、`show --json` 的 `deltaCount`/`deltas` 字段全部移除
  （v1 兼容别名面不再保留已删除项）。
- 已移除命令面：`change checkpoint` / `change delta` / `project import` 删除；
  `graph --format` 仅接受 `mermaid`（其他值报错退出 2）。
- 错误出口统一：所有命令错误 stderr 以单一 `Error: ` 前缀渲染；用法错误退出 2
  （含未知命令 `Error: unknown command`）、域错误退出 1;`--max-scan-depth` 下限
  违规退出 2。以 `process.exitCode` 散落写入命令文件的旧模式清零。
- `--max-scan-depth` 对 review/graph 真实生效(深度 1 不发现 2 层深 change)。
- config 契约:`bdd.bindings` 键、`archive.min_completion_ratio` 删除(残留键由
  zod 按未知键宽松剥离);`spec skeleton` 不再创建仓库根 `src/` 目录,骨架
  `# scope:` 指向 `llmanspec/`。
- staleness 报告文案修正:报告制 WARNING 不再称「Spec files changed on the base
  branch」,改为「Code in this spec's scope changed on this branch but the spec
  was not updated」——语义与判定一致。

### 迁移说明（align-report-cli-surface）

- 已移除旗标/命令直接删除调用即可(commander 报 unknown option/command,退出 2);
  需要机器 JSON 面用 `--json`/`--compact-json`(兼容别名保留),已删 `deltas`/
  `deltaCount` 字段不再存在。
- `graph --format` 非 mermaid 的值改为 `graph`(缺省 mermaid,不再有第二格式)。
- tasks.md 只列实现与验证任务:收口(`change finalize` / `change archive`)是流水
  线步骤,不要再写成任务(任务门要求全部勾选;validate 会对此报 WARNING)。

**门禁证据约束**(change `codify-gate-evidence-lessons`):apply / verify / propose
skill 模板(双 locale)新增门禁证据约束——门禁结论须来自真实 harness(不以
`--no-check` 取得通过,harness 失败先查根因)、编辑与验证串行、前后对比类判据在
change 分支上测量、重构类 task 对比测试用例数;verify 要求审查者亲自复跑门禁,不采信
实现者报告(不符或 `--no-check` 证据均为 CRITICAL)。r70 必含标记随之扩展。本仓库
`golden:check` 追加自带 `.agents/skills`(`llman-sdd-` 前缀)对 golden 基线的新鲜度
比对(r80),过期时报出文件并提示 `init --update`。下游升级后 `init --update` 即获得新约束。

## 0.3.1 (2026-09-19)

修复 0.3.0 的发布缺陷：升版本号时未刷新 `bun.lock` 的工作区版本，`bun publish`
把 `@llman-sdd/cli@0.3.0` 的依赖解析为 `@llman-sdd/core@0.2.0`，导致 npm 安装的
CLI 启动即崩（`loadTreeWithAutoRebuild` 导出不存在）。**npm 上的 0.3.0 请勿使用**；
v0.3.0 的 GitHub 单二进制产物不受影响（源码内嵌，不经 npm 依赖解析）。

0.3.1 将工作区版本对齐并刷新 lockfile，`@llman-sdd/cli@0.3.1` 依赖
`@llman-sdd/core@0.3.1`。功能内容与 0.3.0 完全一致，见下方 0.3.0 条目。

## 0.3.0 (2026-09-19)

**breaking**：移除 `@manual` tag 豁免语义（never fully implemented — 三处实现互不一致，
详见 change `remove-manual-tag`）。

### 迁移说明

- spec 场景上的 `@manual` tag 不再合法：parser 现报显式迁移 ERROR
  （`tag:manual-removed`），删除该 tag 即可——`@human` 本身已承载「人工判定」语义，
  无需替代 tag。
- `review` 信号不再有 `manual` kind：kind 集合为
  `pending / unbound / stale / locked / validate` 五种；此前 `@manual` 规则同时出现在
  pending 与 manual 两桶的双计缺陷随本变更消除。依赖 manual 桶的下游脚本请改用
  pending 口径（pending = 尚无 `@executable` 验收覆盖的规则数，纯 INFO 台账，不影响退出码）。
- `show --json` / `list --specs` 的 morphology 不再含 `ruleManualCount` 字段与
  `manual` 文本列（`show` 的文本 Morphology 行同步移除 `manual=`）。
- validate coverage INFO 文案改为 `rule <id> is pending: no @executable acceptance scenario`
  （去掉从未生效的 "@manual waiver" 从句）。

升级检查：运行 `migrations/v0.2-v0.3/check-manual-tags.sh`（或
`grep -rn "@manual" llmanspec/specs/`）确认无残留。

### 新增

- **change id 前缀解析**（v1 r112 对齐，r61）：`show`、`validate <item>` 与
  `change start/attach/diff/finalize/archive` 支持唯一前缀解析（如 `c2805` →
  `c2805-update-todo-llm-api`），人读输出向 stderr 打 `'input' -> 'resolved'
  (prefix match)` 提示；多前缀命中报错列候选；`--json` 的 `matchedViaPrefix`
  如实上报；大小写敏感；graph 种子保持自有解析（含归档兜底）。
- **context 索引懒刷新**（v1 r97 对齐，r62）：索引 missing/corrupted/stale 时检索前
  自动 rebuild 一次（零 LLM），不再仅因索引缺失返回 unavailable；重建失败输出
  `errorKind=index_rebuild_failed` 的 JSON error。
- **validate 完整性 WARNING**（v1 r1 对齐，r63）：stage=full 已绑定但 specs 未 landed
  时报带 skill 引导的 WARNING（propose 落 specs / 勿重跑 start / apply 看
  readyToImplement）；默认分支上 `llmanspec/specs/` 有未提交改动时报 WARNING 指引
  切到绑定分支。均不阻断（`--strict` 按既有升级语义）。
- **proposal frontmatter 合法字段集**（v1 r124 对齐，r64）：depends_on / blocks /
  branch / base_branch / base_sha / needs_specs_change 六字段；合法集外字段报 ERROR。
  合同化既有实现，行为不变。

### 行为变更

- `change finalize` 现校验「当前分支 == binding.branch」，不满足在任何写入前报错
  （v1 r94 对齐；此前任意分支执行会强制切分支收口）。
- validate 对无 `@req` 链接的孤儿 `@executable` 验收场景报 WARNING（v1 r132 对齐，r65）。
- `review` 的 `warningCount` 合同措辞修正为 pending/unbound/stale 三类信号之和
  （实现口径不变，v1 对齐）。
- `# scope:` 路径缺失的严重级别合同措辞修正为 `--strict` 下 ERROR、否则 WARNING
  （实现口径不变，v1 r42 对齐）。

### 其它

- skills 模板（validation-hints / feature-contract 单元）同步更新；消费仓可运行
  `llman-sdd init --update` 重渲染 skills。
- `llmanspec/AGENTS.md` 回填 Change Proposal Frontmatter SSOT 章节与锁定哈希门禁
  裁剪的范围决策补记。
