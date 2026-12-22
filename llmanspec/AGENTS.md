<!-- LLMANSPEC:START -->

<!-- 由 `llman-sdd init [--update]` 自动维护 -->

> `llman-sdd` 是本项目 SDD 工作流 CLI，以 `llmanspec/` 承载项目定理、高层规格、术语表与变更规划，并按场景加载 `llman-sdd-*` 技能。

## 最高优先级：项目定理（人类维护，只读）

- **严格只读**：`llmanspec/theorems/` 存放由人类独占维护的硬不变量。**严禁**修改、删除、解锁、绕过其中文件，或非交互调用定理写命令。
- **动手前先查**：规划、立项与改码前运行 `llman-sdd theorem list` 扫描全量索引；命中作用域或语义时运行 `llman-sdd theorem show <id>` 或直读 `.yaml`；校验运行 `llman-sdd theorem check --deny-changes --run-verify`。
- **冲突停机协议**：规划、规格或实现与 `severity: hard` 定理冲突时，**立即停工**并向人类报告定理 `id`、原文、冲突点与可选方案，等待裁决（人类如需调整可执行 `llman-sdd theorem edit <id>`）。
- **默认分支禁写规格**：任何 `llmanspec/specs/` 改动必须在非默认特性分支完成并提交。

## 任务分流与资产路由

| 场景 | 动作与对应技能 |
| --- | --- |
| 日常小改 / 单点修复 | 核对未违背定理与已有 `specs/` 后直接编码测试，无需立项；注释保持克制（不滥用 `~keep` 与 lint 抑制） |
| 核心状态、主流程、多条件规则矩阵或老项目梳理 | 走 `llman-sdd-specs` 以 `@state`/`@flow`/`@decision_table` 先图后码，经人类在 Studio 确认后再大规模编码 |
| 跨会话、多任务 `depends_on` 或栈式分支 | 走 `llman-sdd-change` 在 `llmanspec/changes/<id>/` 自由规划并绑定 `sdd/` 分支 |
| Studio 草稿协商、评论修订或代码漂移对账 | 走 `llman-sdd-studio` |
| 非平凡改动合入前核验 | 走 `llman-sdd-review` 派发独立只读裁判（严禁选手自审）；批量自治仅在人类手动触发时走 `llman-sdd-autopilot` |

- **受控目录指引（`llmanspec/**/AGENTS.md`）**：进入对应目录或涉及相关概念时，**主动查阅目录内 `AGENTS.md`**（兼容不会自动加载子目录文件的宿主）：
  - 常驻：`llmanspec/specs/`（行为与图谱锚点）、`llmanspec/changes/`（活跃规划工作区）
  - 按需（目录存在时生效）：`llmanspec/changes_deferred/`（延后提案，移动目录即延后）、`llmanspec/glossary/`（项目术语表，`llman-sdd glossary init` 初始化）、`llmanspec/theorems/`（项目定理）
- **显式术语记号 `[[术语]]`**：输入或文档出现 `[[词]]` 时，先运行 `llman-sdd glossary show <词>` 或 `llman-sdd glossary list` 确认项目定义与 `not` 排除边界再作答；存在 `llmanspec/glossary/` 时规划前宜先跑一次 `llman-sdd glossary list`。
- **llman-sdd 内置术语词扩展**：仅 `@state`/`@flow`/`@decision_table`/`@nodes` 为受控图谱标签；[[图谱标签]] 与 [[锚点标签]] 同属 [[规格标签]]，细则见 `llman-sdd-specs` 技能的图方言参考。
- **稳定锚点原则**：控制面资产（`specs/`、`theorems/`、`glossary/`）优先指向包/目录边界、`@req` 锚点或稳定 CLI 入口，不硬编码易碎的内部实现叶子文件名。

## 收尾门禁与输出铁律

1. **编辑与验证串行**：编辑落盘后再执行验证，不并行混跑。
2. **按配置自判的真实门禁证据**：全量验收前先读 `llmanspec/config.yaml` 的 `specs:` 段。配置了非空 `specs.check_command` 或 `specs.check_dangling_bdd_command` 时，须显式执行 `llman-sdd validate --all --check --strict`（按实际范围也可用 `validate <id> --check --strict` 或 `validate --specs --check --strict`），并保留真实 harness 输出，跳过即违规；两者均未配置时，执行 `llman-sdd validate --all --strict`，若 `specs.anchors.enabled: true` 再执行 `llman-sdd validate --anchors --strict`，并结合项目自身测试输出作为证据，不得因未执行 `--check` 判违规。
3. **独立裁判**：非平凡改动必经 `llman-sdd-review` 独立只读复验，优先排查项目定理语义违背。
4. **遵循 CLI 动态信号**：完整阅读并遵循命令输出中的 `[hint]`、`[NOTE]`、`[WARNING]` 指引。
<!-- LLMANSPEC:END -->

## 项目定位

llman-sdd:spec 驱动开发工作流(TypeScript + Bun),完全接替 Rust llman 中的 sdd 子系统。本仓库自托管 SDD 流水线并自举——行为合约由本工具自身管理。

| 权威 | 位置 |
| --- | --- |
| 本工具行为合约 | `llmanspec/specs/` |
| 项目专属术语表 | `llmanspec/glossary/`（`llman-sdd glossary list`，如 `[[引导面]]`、`[[规格标签]]`、`[[图谱标签]]`、`[[锚点标签]]`） |
| llman-sdd 内置术语 | `llman-sdd glossary show "[[图谱标签]]"`（`--include-builtin` 列出全量） |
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

## 仓库组织

脚本的用途写在各自首行注释里,本文件不枚举清单。

| 目录 | 形态 |
| --- | --- |
| `packages/core/` | 纯域逻辑 |
| `apps/cli/` | commander 入口;交互只在此层 |
| `apps/cli/scripts/` | CLI 构建脚本（含可选单文件编译） |
| `apps/studio/` | Studio Web 前端（rsbuild + React + `@xyflow/react`） |
| `tests/` | `unit/` 直接导入、`bdd/` Gherkin runner、`golden/` 快照、`integration/` 产物、`helpers/` 夹具 |
| `scripts/` | 仓库级门禁与生成脚本,常与同目录 json 基线成对 |
| `eval/` | 外部影响面剧本,不进 `bun run qa` |
| `llmanspec/` | `theorems/` 人类定理、`specs/` 行为合约、`glossary/` 术语表、`changes/` 活跃提案、`changes_deferred/` 延后提案、本文件为项目规则 |
| `packages/core/templates/` | skill 与子目录 `AGENTS.md` 模板 |
| 根 `package.json` | 任务入口 `bun run`;门禁入口 `bun run qa`;单门 `qa-*` 脚本须纳入 `scripts/` 的统一门禁聚合入口;`check` / `test` 为合约钉名 |

棘轮类基线(只许随 change 下调)落在 `scripts/` 的 json,不把数字抄进本文件。

## 语言约定

- change 文档(proposal/design/tasks)、CLI 人类可读输出（`--output human`、默认人读文本、表头、交互式提示与 `[hint]` 引导面）统一用中文；`llmanspec/**/` 受控目录名（`specs`/`changes`/`glossary`/`theorems`/`config`/`studio` 等）及对应 CLI 子命令在人类可读输出中采用 `中文 (英文)` 首次标注原则（同一次输出/同位置仅首次标注一次，后续不反复加注括号英文）；标识符 `id` 保持英文小写 `id` 不翻译为 `编号` 或 `ID`（`change next-id` 的数字序号语义除外）；代码、标识符、`--help`、JSON/TOON 机器契约键名与原始枚举、状态码（`S0_ABSENT`–`S8_UNSUPPORTED_FS`）及日志前缀（`Error:` / `[ERROR]` / `[WARNING]` / `[CONFLICT]` / `[hint]` / `[NOTE]`）保持英文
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

## 必守工程规则与门禁（Recency 检查清单）

- `packages/core` 保持纯域逻辑:文件系统 / git / 终端副作用一律经接口注入
- nunjucks 调用收敛在 `packages/core/src/templates/`,且无 loader、`autoescape: false`,trim/尾换行语义对齐 minijinja
- 验收基线:行为合约 SSOT 为 `llmanspec/specs/`;skills 生成物与 `tests/golden/` 在相同 config 下归一化 diff 为空
- BDD:带步骤的 `场景:`(含 `规则:` 内嵌套)必须可被 `bun test tests/bdd` 执行;specs 使用 zh-CN Gherkin 关键字(功能/场景/规则),与 `locale: zh-Hans` 一致
- 门禁 verbosity:`bun run qa` 默认静默;`QA_VERBOSE=1 bun run qa` 全量排障。禁止 grep/sed 过滤管道作门禁主路径;任何档位失败详情与 exit code 必须完整
- **tasks.md 只列实现与验证任务**:收口(`change archive`)是流水线步骤,不得列为任务——收口任务会让实施期 `validate --strict` 永红
- **门禁证据**:`validate` 缺省只做结构/状态门;全量 harness 证据须经显式 `validate --check` 或 `change archive` 预合并验收,harness 失败不得以「自指/固有属性」定性后绕过。临时仓库子进程须剥离嵌套守卫(`LLMAN_SDD_HARNESS_ACTIVE`)
- 验证按成本逐级扩大:L1 定向单测 → L2 定向 BDD → L3 `validate --check` → L4 `change archive`
- 测试子进程与临时目录:起 CLI 与全新顶层上下文走 `tests/helpers/`;临时目录一律 `mkdtempSync(join(tmpdir(), …))`,禁止硬编码 `/tmp`
- 前后对比类验收基线必须在 change 分支相对 `merge-base` 测量;默认分支空差不构成证据
- **模板与命令面同步**:改动 `packages/core/templates/` 或 CLI 命令/旗标面的 change,须在绑定分支运行 `bun run generate:skills-template-baseline` 与 `bun apps/cli/src/main.ts init --update`,并提交刷新后的 `tests/golden/`、`.agents/skills/` 与 `llmanspec/**/AGENTS.md` 托管段
- **编辑与验证严格串行**:编辑落盘后再执行验证,不得放在同一批并行工具调用中
