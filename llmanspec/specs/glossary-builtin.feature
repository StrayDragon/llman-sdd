# language: zh-CN
# purpose: 定义 llman-sdd 内置术语表的只读 SSOT、glossary CLI 回退与引导面生成单元的一致性契约。

功能: glossary-builtin

  @req:r219
  规则: 内置术语表 SSOT 与开放边界
    `packages/core/src/glossary/` MUST 导出符合 `GlossaryDocumentSchema` 的 `BUILTIN_GLOSSARY`（domain `llman-sdd`），至少含 `[[规格标签]]`、`[[图谱标签]]`、`[[锚点标签]]`；内置词条 MUST 从仓库 `llmanspec/glossary/sdd.yaml` 的对应术语生成，生成物 MUST 只读并纳入 `bun run qa` 漂移门禁；`[[图谱标签]]` 的标签集合 MUST 从 `DIALECT_TAGS` 派生，有固定列族的标签列名 MUST 从 `TRANSITIONS_INTROSPECTION` 派生；内置表 MUST NOT 写入用户项目的 `llmanspec/glossary/`，其词条 MUST NOT 参与用户项目的术语唯一性校验。

    场景: 内置表通过 Schema 且标签集合与白名单一致
      假如 一个内置术语表
      当 校验内置表结构与标签集合
      那么 内置表通过 Schema 且标签集合等于方言白名单

    场景: 项目术语表不因内置词条报冲突
      假如 一个含同名项目词条与合法别名的临时工作区
      当 运行 glossary check --json
      那么 glossary 校验通过且退出码为 0

    场景: 仓库术语表变更后内置词条生成物漂移被报出
      假如 一个含被篡改内置词条生成物的临时文件
      当 运行 gen-builtin-glossary --check 指向临时文件
      那么 check 报出内置词条漂移且退出码非零

  @req:r220
  规则: glossary CLI 内置回退与列表开关
    `glossary show` MUST 在项目词条未命中时回退内置词条，输出完整词条并附中文 `[NOTE]`，退出码 0；`--json` 与 `--compact-json` MUST NOT 追加文本提示。`glossary list` 默认 MUST 只列项目词条，`--include-builtin` MUST 追加未被项目词条遮蔽的内置词条。

    场景: 无项目术语表时 show 命中内置词条
      假如 一个不含项目术语表的临时工作区
      当 运行 glossary show "[[图谱标签]]" --json
      那么 show 退出码为 0 且返回内置 [[图谱标签]]

    场景: list --include-builtin 列出内置词条
      假如 一个不含项目术语表的临时工作区
      当 运行 glossary list --json 与 glossary list --include-builtin --json
      那么 默认 list 为空且 include-builtin 列出内置词条

  @req:r221
  规则: 引导面生成单元与漂移门禁
    `scripts/` MUST 提供生成入口，从 `BUILTIN_GLOSSARY` 与 `TRANSITIONS_INTROSPECTION` 生成 `packages/core/templates/zh-Hans/units/` 下的标签单元；`--check` MUST 在内容不一致时非零退出并纳入 `bun run qa`。`llman-sdd-specs` 技能模板、托管块模板与受控子目录模板 MUST 经 `unit()` 引用生成内容；托管块与受控子目录 AGENTS 渲染 MUST 加载单元注册表。

    场景: 生成单元与模板一致时 check 通过
      假如 工作目录是仓库根
      当 运行 gen-guidance-terms --check
      那么 生成单元与模板一致且退出码为 0

    场景: 篡改单元后漂移被报出
      假如 一个含被篡改 spec-tags 单元的临时单元目录
      当 运行 gen-guidance-terms --check 指向临时单元目录
      那么 check 报出 spec-tags 漂移且退出码非零
