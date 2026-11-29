# Tasks: replace-graph-dsl-with-explicit-english-tags

> 验收 Seam：① `validation` / `spec-parsing` / `studio-core` 嵌套场景（发现、E/F/N/D/A、绑定口径、抽取写回）；② `peripheral-commands` r105 自省无旧词；③ 夹具往返：读入 → 改节点/边元信息 → 写回 → `validate --specs`。前后对比在 change 分支上相对 merge-base 测量。

- [ ] T1 解析与门禁：方言常量改为 `@flow/@state/@nodes/@decision/@ignore`；删除嗅探与旧列族；E1 改为非空 `例子:` + 新列族、0 步骤合法、残留占位符步骤 ERROR；E2 并行扇出；E3/E4 伪节点；N1–N5 词表改为 `细化`；N6 出口契约；D1/D2；A 系列 WARNING；`ruleHasRunnableScenario` 新绑定口径；`TRANSITIONS_INTROSPECTION` 与 `spec transitions` 同步。单测覆盖红绿（含 0 步骤通过、无 tag 表不纳入、N6 缺漏、并行、`@ignore`）。

- [ ] T2 `[blocked-by: T1]` Studio 纯域：IR `nestKey`/`nodeKind`/边与节点元数据列；`extractStudioMachines` / `extractDecisionTables`（仅 `@decision`）；`renderUpdatedFeatureSource` 写新 tag 与 0 步骤大纲，无语义改动原样返回；diff/sync 签名含新列。单测：多列表往返不丢列、改名后 `@nodes` 同步。

- [ ] T3 `[blocked-by: T2]` Studio Web：边类型视觉、节点类型、细化下钻文案（进入子状态机/进入子流程 按目标 `graphKind`）；属性面板读写新列。E2E 至少覆盖读入 → 改说明/条件 → 写回。

- [ ] T4 `[blocked-by: T1]` BDD 夹具与步骤：`tests/bdd/steps/` 对齐新场景措辞；本仓 skills 模板与 golden `init --update`；demo 去掉旧词。至少 3 层流程图↔状态机嵌套 + N6 红绿、并行、`@decision` 被边 `条件` 引用。

- [ ] T5 `[blocked-by: T4]` 迁移：`migrations/v0.11-v0.12/README.md` + `MIGRATIONS` 0.12.0；按**已实现**语法写迁移提示词到 `llmanspec/changes/replace-graph-dsl-with-explicit-english-tags/migrate-dsl-syntax.md`（新旧对照、防幻觉、校验命令、2 个实测 Before/After）。全库搜索旧词仅允许该手册与 archive 记录。

- [ ] T6 `[blocked-by: T5]` L1 定向单测 → L2 定向 BDD → L3 `validate --check` → `just qa` 0 failed。
