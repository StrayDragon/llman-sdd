# 设计：动态模块面配置、validate 分级与根 AGENTS 指针注入

> 行为合同以 `llmanspec/specs/config-modules.feature` 为真源；本文只记选型理由与接线层次，数字与线名以规格与源码为准。

## 1. 配置形态与解析

- 顶层新增 `modules:` 段，四面布尔：`specs` / `changes` / `glossary` / `theorems`。裸布尔而非 `{enabled}` 对象：解析器隔离字段形状，后续可平滑升级。
- 解析器为 core 纯函数（零 IO、零墙钟，守 `core-zero-io` 定理）：输入 `SddConfig | null`，输出已启用面集；单点注册表（SSOT）声明每面：目录、子目录托管块 id、validate 作用域、技能派生、依赖派生。
- 派生关系：`changes_deferred := changes`；`studio := specs`；harness 与 anchors 与 `specs.*` 段 `:= specs`；`specs-landed` 门 `:= changes && specs`；技能 `autopilot := changes`、`review` 恒装（跨面裁判）。
- 缺省全开；未知面键宽松剥离并经加载期一次性 WARNING  surfaces（复用 legacy bdd 告警先例）。

## 2. 优先级与冲突语义

| 情形 | 语义 |
| --- | --- |
| 聚合入口（`validate --all`、缺省扫描、`--check` 附加门）遇已禁用面 | 跳过执行；人读 NOTE 一行汇总，机器输出 `surfaces`/`skipped` 如实上报 |
| 显式作用域（`validate --specs`、`theorem check`、`list --specs`、单 item）遇已禁用面 | 照磁盘存量执行 + 一行 NOTE（显式优先；避免 CI 写死作用域被静默放行成假绿） |
| 已禁用面仍有存量文件 | 聚合时一行 `[WARNING]` 提示漂移（`--strict` 不升级），不删目录、不删存量托管块 |
| 写命令（spec 写操作、change 生命周期、glossary init、studio 写路径）遇已禁用面 | 硬拒绝至非零退出，指引修改 `config.yaml` 的 `modules:` 段 |
| `modules.specs: false` 与 `specs.*` 子段并存 | modules 优先，子段忽略，加载期一次性 WARNING 列明忽略键 |
| specs 禁用、changes 启用 | `specs-landed`、sibling overlap、`closeOutGate` 落地门、收口 harness 自动豁免（等价 `needs_specs_change: false` 全局化） |
| specs 禁用、glossary 启用 | glossary 软锚点 `@req` 检查跳过 dangling 判定（无注册表），其余结构检查照常 |
| 多根（`--all-roots` 与 init sweep） | 每根按自身 config 解析、逐根生效；技能候选集以实例所属仓库根配置为准，子根不另行注入（沿 r93） |

## 3. validate 分级接线

- CLI 层：聚合范围计算先过面集过滤；`--check` 附加门（theorem verify/glossary check/harness/anchors）逐门按面开关，NOTE 与机器字段列明执行/跳过。
- core 层：`validateChange` 与收口门、收口 harness 决策入参补 `specsEnabled` 布尔（CLI 注入，core 不读墙钟/进程状态）；glossary 校验入参 `reqExists` 在 specs 禁用时为 undefined。
- 单 item 自动消歧：specs 禁用时跳过 spec 命中直走 change，并 NOTE 说明。

## 4. init 塑造与根指针

- `runInit`：已启用面才建目录与 `.gitkeep`；子目录 AGENTS 同步增 `skipped-disabled` 状态；已禁用面的存量目录与托管块不触碰。
- theorems/glossary：启用且目录不存在时创建目录并 upsert `AGENTS.md`（不生成定理/术语数据文件）；theorems 保持 `tolerateReadOnly`——失败 WARNING 跳过该文件、其余步骤照常（r216 强锁行不变）；glossary 沿其现行严格策略。
- 根 `AGENTS.md` 瘦指针块：仅仓库根实例写，复用 marker 更新（标记外保留、缺失前置、文件不存在则创建）；块体 = 一句指引 + 已启用面清单（由解析器派生），全量托管块仍单份存于 `llmanspec/AGENTS.md`；现行 `stripRootAgents` 剥离逻辑退役，存量根块首次 `--update` 原位替换为瘦指针。
- `init --check` 期望集改为技能候选集（按面过滤后的应装包）；缺失提示列明应装集。

## 5. 技能分发与内容片段

- 选择层：`skillCandidates(config)` 按面集过滤（函数签名已预留 config 入参，现为未用参）；候选外 `llman-sdd-*` 目录沿现行命名空间清理退场。
- 内容层：`buildTemplateVars` 注入各面变量，模板条件块包裹面专属句（定理 primacy 与预检、[[术语]] 协议、specs-landed、门禁复跑命令族、Studio 引用）；项目 glossary 面关闭不影响内置术语查询句。
- review/autopilot 的 ethics frontmatter 改为无条件通用句（"按已启用模块复跑对应门禁"），命令细节下沉正文条件块——全开渲染的唯一字节变更，重刷 golden 基线。
- 无 theorem/glossary 专属技能包：两面靠根指针、子目录 AGENTS 与 review 片段承载。

## 6. 兼容与验收基线

- 存量项目零配置变化：无 `modules:` 段即全开；未知字段维持宽松；全开时 init/validate/技能渲染与现基线逐字节一致（除 §5 frontmatter 预告项）。
- 规格修订面：config-schema（r5 顶层字段域、r37 概览要素）、init-templates（r19 根块与条件创建、r93 子根、r216 决策表新增禁用行）、skills-distribution（r122 期望集、r163 定理节条件化）；新能力规格见 `config-modules.feature`。
- 验证按成本逐级：定向单测（解析器/条件渲染片段）→ 定向 BDD → `validate --specs --check --strict` → 收口（含 `bun run qa` 与 golden 门）。
