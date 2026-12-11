# language: zh-CN
# purpose: 定义项目术语表 llmanspec/glossary/ 的 YAML Schema、[[术语]] 字面命名、软锚点仅 Warning 校验及无 MCP 优先 CLI 契约。

功能: glossary-management

  @req:r213
  规则: 术语表 YAML Schema 与全局 [[术语]] 唯一性契约
    `llmanspec/glossary/` 下的 `.yaml`/`.yml` 文件（递归扫描，跳过点目录）MUST 符合确定性 JSON Schema（通过 `gen:schema` 产出 `artifacts/schema/glossary/llmanspec-glossary.schema.json` 并受 `check:schema` 守护）：文件顶层 MUST 包含 kebab-case 的 `domain` 与 `terms` 数组；单条术语 MUST 包含 kebab-case 的 `id`、`[[...]]` 字面形态的 `name` 及非空 `summary`，可选 `aliases`（每项 MUST 为 `[[...]]` 字面形态）、`meaning`、`not`（排除边界）与 `anchors`（软导航定位线索）；校验器 MUST 检查跨文件全局 `id` 唯一性及规范化后（去外层 `[[...]]`、trim、小写）`name`/`aliases` 跨术语无冲突，任一结构或唯一性违规 MUST 报 `ERROR` 并令 `glossary check` 返回非零退出码。

    场景: 合法术语表通过校验且重复 id 或冲突别名被拒
      假如 一个含合法项目术语表的临时工作区
      当 运行 glossary check --json
      那么 glossary 校验通过且退出码为 0
      当 写入与已有术语冲突的别名后运行 glossary check --json
      那么 glossary 校验报 ERROR 且退出码非零

  @req:r214
  规则: 术语表软锚点校验仅报 WARNING 绝不阻断重构与 CI
    依据项目定理 `stable-anchor-references`，术语表条目的 `anchors` 若指向工作区中不存在的路径、或硬编码了内部源码目录（`packages/`、`apps/`、`src/`）下的具体代码叶子文件名，校验器 MUST 仅报 `WARNING`（绝不升级为 `ERROR`，也不改变 `glossary check` 或 `validate --check --strict` 的退出码）；文件顶部缺少 `# yaml-language-server: $schema=...` 注释头时同样仅报 `WARNING`。

    @decision_table
    场景大纲: 术语表问题严重级别决策表
      例子:
        | 问题类型                      | 校验级别 | 阻断退出码 | 处置指引                             |
        | YAML语法错或Schema缺失必填键   | ERROR    | 是         | 补齐domain/id/name/summary并修正格式 |
        | name或aliases未用[[*]]形态     | ERROR    | 是         | 改为[[术语]]形态以支持1:1全文直检    |
        | 跨文件id或规范化别名冲突       | ERROR    | 是         | 合并重复词条或消除别名歧义           |
        | anchors路径失效或指叶子源码文件 | WARNING  | 否         | 改用包目录边界或@req锚点，不阻断CI   |
        | 缺少$schema注释头              | WARNING  | 否         | 运行glossary init --refresh-schema   |

    场景: 失效软锚点仅输出 WARNING 且不阻断退出码
      假如 一个术语表含失效路径锚点与代码叶子文件锚点的临时工作区
      当 运行 glossary check --json
      那么 glossary 校验退出码为 0 且仅输出 anchor WARNING

  @req:r215
  规则: 无 MCP 优先的 glossary CLI 命令面与 validate --check 集成
    CLI MUST 提供顶级父命令组 `glossary`（裸调按父命令契约输出帮助并退出码 2），下设四个叶命令（均支持 `--directory`）：`glossary list`（输出极简 L0 紧凑索引，支持 `--domain`、`--include-builtin` 与 `--json`/`--compact-json`/`--output`）、`glossary show <query>`（按 `id`、`[[name]]`、裸 `name`、`[[alias]]` 或裸 `alias` 大小写不敏感展开完整词条；项目词条未命中时 MUST 回退内置词条并附中文 `[NOTE]`、退出码 0，项目与内置均未命中退出码 1 并附中文 `[hint] fix:`）、`glossary check`（执行 Schema/唯一性/软锚点校验）与 `glossary init`（复用受控子目录注册表以 `<!-- LLMANSPEC:START/END -->` 托管块幂等初始化或刷新 `llmanspec/glossary/AGENTS.md` 并保留块外正文，同时生成带 `$schema` 注释头的示例文件，支持 `--refresh-schema` 幂等补齐/刷新已有 `.yaml` 顶部 `$schema` 头）；`validate --check` 在 `llmanspec/glossary/` 存在时 MUST 同步执行结构与唯一性门禁（仅 `ERROR` 阻断，软锚点 `WARNING` 不阻断）。

    场景: glossary list/show/init 与大小写不敏感双语别名查询
      假如 一个已初始化的临时工作区
      当 运行 glossary init 后补充中英双语 [[规格标签]] 词条
      当 运行 glossary list --json 与 glossary show "spec tag" --json
      那么 list 输出 L0 紧凑词表且 show 经裸英文别名精准命中 [[规格标签]]
      当 删去顶部 schema 注释头并运行 glossary init --refresh-schema
      那么 顶部 yaml-language-server schema 头被幂等补齐
