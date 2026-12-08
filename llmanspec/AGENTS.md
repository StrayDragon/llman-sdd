<!-- LLMANSPEC:START -->

<!-- 由 `llman-sdd init [--update]` 自动维护 -->

## 概念解释

- `llman-sdd`：本项目的规格与工程协作 CLI 工具，提供项目定理校验、高层规格、变更规划与可视化 Studio 工作台。
- `llmanspec/`：由 `llman-sdd` 管理的项目约定目录，包含 `theorems/`（人类维护的项目定理）、`specs/`（高层行为与图谱锚点）、`glossary/`（可选的项目专属术语表）、`changes/`（可选的多任务规划工作区）与 `changes_deferred/`（可选的延后变更存放区，直接移动目录即表达延后、勿改原稿正文）。各受控子目录的局部细则统一沉淀在对应的 `llmanspec/**/AGENTS.md`（`specs/AGENTS.md`、`changes/AGENTS.md`、`changes_deferred/AGENTS.md`、`glossary/AGENTS.md`、`theorems/AGENTS.md`），**进入对应目录或涉及其中概念时须主动查阅 `llmanspec/**/AGENTS.md`**（兼容不会自动加载子目录 `AGENTS.md` 的 Agent）。
- `[[术语]]` 显式术语记号：当用户输入或文档中以 `[[词]]` 包裹某个概念或缩写时，视作本项目专属术语，须先通过 `llman-sdd glossary list` / `llman-sdd glossary show <词>` 或直读 `llmanspec/glossary/`（及目录内 `AGENTS.md`）确认项目内定义与边界后再作答，切勿仅凭通用先验臆测；术语表仅收录项目特有概念或自造缩写，YAML 中 `name`/`aliases` 统一使用 `[[术语]]` 字面形态。
- `llman-sdd-*` 技能：按场景加载的领域操作指南（`specs`、`studio`、`change`、`review`、`autopilot`），定义各环节的协作边界与验收流程。

## 最高优先级：项目定理（人类维护，只读）

- `llmanspec/theorems/` 存放由人类最终决策并独占维护的**项目定理（硬不变量）**，是全仓必须遵守的最高红线。**严禁**修改、删除、绕过其中文件，或非交互调用定理写命令。
- **写代码前先核对定理**：在方案规划、批量创建 change 及动笔改码前，先运行 `llman-sdd theorem list` 查阅全量紧凑索引（覆盖路径规则之外的语义约束）；命中相关作用域或语义时，通过 `llman-sdd theorem show <id>` 或直读对应 `.yaml` 确认细则；验证门禁运行 `llman-sdd theorem check`。
- **冲突停机协议**：当规划、需求、规格或实现与 `severity: hard` 定理冲突时，**立即停止**并向人类报告（定理 `id`、原文、冲突点与可选方案），等待人类最终裁决后再继续。

## 协作准则

- **常规改码**：日常改动直接编码并以常规测试验收；业务约束优先编码为类型、测试或项目定理，注释保持克制（不滥用 `~keep` 与 lint 抑制）。
- **复杂状态与业务主流程**：涉及生命周期、并发重试或多分支协作时，主动提议以 `@state`/`@flow` 绘出宏观主图（5–9 个核心节点），复杂节点通过 `@nodes` 的 `引用` 列拆分为子图表达不同粒度，**经人类确认主干与下钻粒度后再写代码**。
- **跨会话与依赖规划**：使用 `llman-sdd-change` 管理多任务依赖与特性分支（经 `change` 流程推进的分支约定使用 `sdd/` 前缀，便于与常规 `feat/`/`fix/` 分支区分）；`changes/<id>/` 为非标准变化量工作区，按问题需要自由选用最合适的表达方式（短笔记、交互式 HTML、草图、原型等）。
- **高层规格与稳定锚点**：`llmanspec/specs/` 聚焦核心流程、状态机与系统边界，变更时按 `llman-sdd-specs` 维护；长期控制面资产（`specs/`、`theorems/`、`glossary/` 与文档锚点）中的引用优先指向包/目录级粗粒度边界、能力 `@req` 锚点或稳定命令入口，避免硬编码易碎的内部实现叶子文件名。

## 验收与输出约定

- **真实证据**：全量验收须显式运行 `llman-sdd validate --check`（缺省只跑结构门），编辑与验证严格串行。
- **独立裁判**：非平凡改动禁止选手自审放行，须通过 `llman-sdd-review` 派发独立只读裁判核验（优先核查项目定理）。
- **遵循 CLI 提示信号**：执行 `llman-sdd` 子命令后，须完整阅读并遵循带 `[hint]`、`[NOTE]`、`[WARNING]` 前缀的输出指引。
<!-- LLMANSPEC:END -->

## 项目定位

llman-sdd:spec 驱动开发工作流(TypeScript + Bun),完全接替 Rust llman 中的 sdd 子系统。本仓库自托管 SDD 流水线并自举——行为合约由本工具自身管理。

| 权威 | 位置 |
| --- | --- |
| 本工具行为合约 | `llmanspec/specs/` |
| 项目专属术语表 | `llmanspec/glossary/`（`llman-sdd glossary list`，如 `[[引导面]]`、`[[规格标签]]`、`[[图谱标签]]`、`[[锚点标签]]`） |
| 前代契约参考(只读) | `../llman.old-rs-impl-sdd/` |
| 活跃 change | `llman-sdd list` |

## AGENTS.md 文风

编写与更新本文件(及根 `AGENTS.md` 自述段)时遵守下表。目标是让约束可执行、少过期。

| 原则 | 做法 |
| --- | --- |
| 加粗克制 | 只有真的需要高度注意的才加粗 |
| 表格优先 | 并列对比、字段、选型用表 |
| 图优先 | 流程、层次、生命周期用 mermaid |
| 有重心 | 每节只守一类约束;细节下钻到目录或 CLI,不在此展开 |
| 数字即基线 | 不写可复现的过程数字;门禁基线与运行时下限除外 |
| 引目录 | 引目录,不引易漂移的具体文件 |
| 少回归 | 不写会随重构过期的接线细节 |
| 不锁哈希 | 不写锁定哈希、提交 SHA 等难维护锚点 |
| 用词平常 | 不用 emoji 与生僻符号 |
| 只写现在 | 写当前形态;不写已删除、已移除、已移动 |
| 不列脚本 | 脚本首行模块注释即描述;此处只写目录组织规律 |

## 技术栈

后续需求直接引用本表,勿重新调研。

| 层 | 选型 | 约束 |
| --- | --- | --- |
| 运行时 | Bun(`.bun-version`) + Node(`.node-version` / engines) | **运行时代码只准 `node:` / Web 标准 API**;Bun 专属 API 仅允许出现在构建/测试脚本。Node 下限以 engines 为准(`>= 24`) |
| 语言 | TypeScript | 仅 typecheck,不参与构建 |
| 布局 | Bun workspaces | `packages/core` 纯域逻辑;`apps/cli` 命令入口 |
| 分发 | npm / Bun 包（TS 直跑）；本地可选 `bun build --compile` | CLI 不经过打包器；Release 只发布 npm 包 |
| Web | `apps/studio/`(rsbuild + React + `@xyflow/react`) | 交互与设计真言以 `llmanspec/specs/studio-workbench.feature` 为核心真源;其余 Studio 面见同目录 `studio-*.feature` |
| 工具链 | oxlint + oxfmt、tsc --noEmit、lefthook | oxfmt 忽略 `llmanspec/` 与 `AGENTS.md`(格式归 llman 管) |
| 测试 | bun:test + `tests/bdd/` Gherkin runner | BDD 选型已终局 |

| 包 | 用途 |
| --- | --- |
| commander | CLI |
| nunjucks | 模板 |
| @cucumber/gherkin | spec 解析(官方 i18n 含 zh-CN「规则」) |
| @toon-format/toon | 机器输出 TOON 编码 |
| zod | 配置契约(v4 内建 toJSONSchema) |
| yaml | 配置读写与注释保留 |

## 范围

后续需求直接引用本节,勿重新调研。命令面以 CLI `--help` 为准,勿凭前代记忆补表面。

| 面 | 当前约定 |
| --- | --- |
| 收口 | `change archive` 合入目标分支、删除 `changes/<id>/`、自动剪枝下游活跃 `depends_on`/`blocks` 并以固定 Git Trailer 模板提交；历史回溯走 Git 记录 |
| 迁移 | `project migrate` 保留入口;手册按版本组织;`prompt` 以版本范围查询聚合输出 |
| worktree | 单 change 单 worktree;`change start --worktree` 与 `change archive` 感知目标 worktree |
| 交互 | 只在 CLI 适配层;core 不发起终端交互。ink 是 TUI 战略方向;向导库与 ink 禁止同进程混用 |
| JSON 别名 | `--json` / `--compact-json` 的结构与退出码对齐前代 |
| 缺省输出 | 报告型命令缺省 TOON;`--output` 切 `toon` / `json` / `compact-json` / `human`。`human` 是前代人读形态入口;其余人读细节不做逐字节对齐 |
| `规则:` 改动 | git 分支对比 + `review` / `change diff` 审视;不经 validate 锁定通道 |
| 托管块 | init 写入 LLMANSPEC 标记,保留 |
| 修饰符 | `show --output` 等以 `llmanspec/specs/` 为准 |
| 规格测试绑定 | BDD 仓以 `specs.check_dangling_bdd_command` 守反向胶水;非 BDD / 重 Studio 仓以 `@llmanspec:req:rN` 标注对齐测试;不维护产品与可执行双份 Gherkin 树 |

原生 Gherkin 是唯一规范样式:

```mermaid
flowchart TB
  cap["能力 .feature"]
  cap --> rule["规则: 需求 @req:id"]
  cap --> top["顶层 场景: 功能级示例"]
  rule --> nested["嵌套 场景: 可执行示例"]
  rule --> bare["无嵌套: 裸规则"]
```

- 需求 = `规则:` 块(`@req:<id>` 挂块头 + 自由文本,无 MUST 词强制)
- 可执行示例 = 块内嵌套 `场景:`(假如/当/那么)
- 裸规则计入聚合与 review pending,交 specs-compact 压降
- 顶层 `场景:` 无句柄、不告警、不参与规则统计
- `spec add-req` 追加 `规则:` 块(req 全局唯一);`spec add-scenario` 向规则块插入嵌套 `场景:`

## specs capability 命名(DDD 有界上下文)

`llmanspec/specs/*.feature` 平铺组织,文件名即 capability id,统一 `<domain>-<subject>` 至少两段小写 kebab-case。域前缀与归属:

| 有界上下文 | 域前缀 | capability |
| --- | --- | --- |
| 规格创作与校验 | `spec` | `spec-grammar` / `spec-authoring` / `spec-validation` / `spec-graph-validation` |
| Change 生命周期 | `change` | `change-branching` / `change-archive` / `change-inspection` / `change-validation` |
| CLI 面 | `cli` | `cli-surface` / `cli-completion` / `cli-output` |
| 初始化与分发 | `init` / `skills` | `init-templates` / `skills-distribution` |
| Studio 协作 | `studio` | `studio-ir` / `studio-worldline` / `studio-collaboration` / `studio-drift` / `studio-hub` / `studio-workbench` / `studio-negotiation` / `studio-mcp` |
| 项目治理 | `theorem` / `glossary` / `config` / `scope` | `theorem-guard` / `glossary-management` / `config-schema` / `scope-boundaries` |
| 质量与运维 | `review` / `eval` / `monorepo` | `review-freeze` / `eval-playbook` / `monorepo-architecture` |

门禁 `@req:r204`(`monorepo-architecture`):至少两段 kebab-case、首段属上表白名单、禁无主题筐名(`validation`/`utils`/`misc`/`common`/`helpers`/`core`);新增 capability 须先登记域前缀。该门禁只约束本仓,不强加外部项目。

## Change Proposal Frontmatter SSOT

`changes/` 下任意深度含 `proposal.md` 的目录都是活跃 change(叶子目录名 = change id;扫描深度由 `--max-scan-depth` 约束)。frontmatter YAML 是变更元信息的唯一权威;生命周期阶段由 CLI 从磁盘工件 + git 绑定实时推断,绝不写入 frontmatter。正文不得复读 frontmatter 字段;H1 宜为人类可读标题,不复读 change id。

| 字段 | 必填 | 谁写入 | 说明 |
| --- | --- | --- | --- |
| `depends_on` | 是(骨架默认 `[]`) | agent | 活跃前置依赖 change id 列表,流式/块式均可（前驱收口时自动剪枝） |
| `title` | 是(骨架默认 `TODO` 占位) | agent | 一句话概念式标题,不得复读 change id;缺失或空串 → validate ERROR;用于收口 commit 主题与 trailer |
| `blocks` | 否 | agent | 反向依赖声明(收口时自动剪枝) |
| `branch` | 否 | CLI(`change start`) | 绑定特性分支 |
| `base_branch` | 否 | CLI | `change archive` 合并目标;缺键回退本地默认分支。不参与 diff 范围(现算 merge-base) |
| `base_sha` | 否 | CLI(`change start`) | 审计用基点,仅审计不参与范围计算 |
| `needs_specs_change` | 否(缺省 true) | agent | false 跳过 specs landing 检查 |

`base_branch` 解析序：新建或 `--worktree` 模式按 `--base` →（未传 `--no-stack`）`depends_on` 唯一已绑定活跃前驱分支 → 默认分支（`init.defaultBranch` → `main` → `master` → `origin/HEAD` → `origin/*`）；已在非默认分支就地绑定时按 `--base` → `branch.<name>.base` → 本地 upstream → 默认分支。

合法集外字段 → validate ERROR,错误消息列出字段名与合法集。

## 工程规则

- `packages/core` 保持纯域逻辑:文件系统 / git / 终端副作用一律经接口注入
- nunjucks 调用收敛在 `packages/core/src/templates/`,且无 loader、`autoescape: false`,trim/尾换行语义对齐 minijinja
- 验收基线:行为合约 SSOT 为 `llmanspec/specs/`;skills 生成物与 `tests/golden/` 在相同 config 下归一化 diff 为空
- BDD:带步骤的 `场景:`(含 `规则:` 内嵌套)必须可被 `bun test tests/bdd` 执行
- specs 写法:zh-CN Gherkin 关键字(功能/场景/规则),与 `locale: zh-Hans` 一致
- 门禁 verbosity:`bun run qa` 默认静默(工具原生安静开关 + 每步一行摘要);`QA_VERBOSE=1 bun run qa` 全量排障。禁止 grep/sed 过滤管道作门禁主路径;输出噪音先修根因。任何档位失败详情与 exit code 必须完整
- **tasks.md 只列实现与验证任务**:收口(`change archive`)是流水线步骤,不得列为任务——收口任务会让实施期 `validate --strict` 永红
- 门禁证据:`validate` 缺省只做结构/状态门。全量 harness 证据须经显式 `validate --check` 或 `change archive` 预合并验收。报告声称 harness 合格时必须已用 `--check`;harness 失败不得以「自指/固有属性」定性后绕过。临时仓库子进程须剥离嵌套守卫(`LLMAN_SDD_HARNESS_ACTIVE`)
- 验证按成本逐级扩大,避免无需全量时每轮白跑 finalize 级验收:

```mermaid
flowchart LR
  L1["L1 定向单测"] --> L2["L2 定向 BDD"]
  L2 --> L3["L3 validate --check"]
  L3 --> L4["L4 change archive"]
```

- 测试子进程与临时目录:起 CLI 与全新顶层上下文走 `tests/helpers/`。临时目录一律 `mkdtempSync(join(tmpdir(), …))`,禁止硬编码 `/tmp`
- 前后对比类验收的基线必须在 change 分支上相对 merge-base 测量;在默认分支上测得的空差不构成证据
- 改动 `packages/core/templates/` 或 CLI 命令/旗标面的 change,须在绑定分支运行 `init --update` 并提交刷新后的 `.agents/skills/` 与 `llmanspec/AGENTS.md` 托管段
- **编辑与验证不得放在同一批并行工具调用中**;验证须在编辑落盘后串行执行

## 仓库组织

脚本的用途写在各自首行注释里,本文件不枚举清单。

| 目录 | 形态 |
| --- | --- |
| `packages/core/` | 纯域逻辑 |
| `apps/cli/` | commander 入口;交互只在此层 |
| `apps/cli/scripts/` | CLI 构建脚本（含可选单文件编译） |
| `tests/` | `unit/` 直接导入、`bdd/` Gherkin runner、`golden/` 快照、`integration/` 产物、`helpers/` 夹具 |
| `scripts/` | 仓库级门禁与生成脚本,常与同目录 json 基线成对 |
| `eval/` | 外部影响面剧本,不进 `bun run qa` |
| `llmanspec/` | `theorems/` 人类定理、`specs/` 行为合约、`glossary/` 术语表、`changes/` 活跃提案、`changes_deferred/` 延后提案、本文件为项目规则 |
| `packages/core/templates/` | skill 模板 |
| 根 `package.json` | 任务入口 `bun run`;门禁入口 `bun run qa`;单门 `qa-*` 脚本须被 `scripts/qa.ts` 聚合;`check` / `test` 为合约钉名 |

棘轮类基线(只许随 change 下调)落在 `scripts/` 的 json,不把数字抄进本文件。

## 语言约定

- change 文档(proposal/design/tasks)用中文;代码、标识符、CLI 输出文案用英文。例外:长操作阶段进度提示随项目 config locale 提供 zh/en 短提示(走 stderr,实现在 `apps/cli/`),以及事件驱动 `[hint]` 动态引导文案使用中文(走 stderr,实现在 `packages/core/src/hints/`)
- commit message:conventional type 前缀(英文)+ 中文描述,如 `feat(sdd): 新增校验引擎`

## 并行开发

工具:worktrunk(`wt`)。项目配置在 `.config/`。心智模型:一个 change 分支 = 一个 worktree = 一个独立 agent 工作区。

```mermaid
flowchart LR
  main["main worktree 保持默认分支"] --> start["change start"]
  start --> sw["wt switch"]
  sw --> impl["Specs / 实施 / 门禁"]
  impl --> fin["change archive"]
  fin --> rm["wt remove"]
```

- 收口一律 `change archive`,不用 `wt merge`(`change archive` 负责合并、删除 `changes/<id>/`、剪枝下游依赖、固定 Git Trailer 提交并默认自动 `rebase --onto` 重栈下游栈式分支;`squash` 模式默认保留原特性分支便于审阅,`--delete-branch` 可清理)
- 同批并行 change 的 `llmanspec/specs/` 必须两两不相交(`validate --changes` 会对同级并发修改同一 `.feature` 报 `concurrent spec overlap` 告警);顺序依赖的 specs 改动走 `change start` 自动栈式分支与 `change restack`
- worktree 内 `bun run qa`;合并顺序由 main worktree 串行执行
- 多 agent 拉起:`wt switch sdd/<id> -x <agent-cli>`;监控 `wt list` / `wt step for-each`

## 演进路线:人类定理与轻量技能

核心目标:增强开发者体验(DX)。随着模型变强,技能减少微观步骤规定,重心收敛到**什么必须成立**与**什么不得被擅自改变**;能自动化的约束下沉到类型、测试、脚本或合并门禁,不把 AI 自检当作唯一保证。

```mermaid
flowchart LR
  HT["人类定理(只读硬不变量)"] -->|"OS 权限锁 / 只读注入"| Agent["Agent 会话与轻量 Skills"]
  SP["llmanspec/specs/(随需求演进)"] --> Agent
  Agent --> Gate["类型 / 测试 / 脚本 / 合并门禁"]
  HT --> Studio["Studio 交互预览与高召回检索"]
  SP --> Studio
```

| 层 | 变更权 | 定位 | 约束落点 |
| --- | --- | --- | --- |
| 人类定理(Human Theorems) | 仅人类(可选只读/`root` 权限锁) | 迭代沉淀的少量高杠杆硬不变量(数据归属、接口兼容、模块边界、资源底线) | 文档宣言 + 可选可执行门禁;全员只读注入与 Studio 预览 |
| 行为规格(`llmanspec/specs/`) | 人类与 Agent 协作演进 | 顺应需求迭代的可执行行为合约与活产品说明 | Gherkin 规格 + BDD/单测 + Studio 可视化协商 |
| 轻量技能(`llman-sdd-*`) | 随强模型持续瘦身 | 少管过程细枝末节,守住不变量、事实来源与验证门禁 | `packages/core/templates/` 精简迭代 |

- 剩余演进草案以 `llman-sdd list` 实时输出为准
