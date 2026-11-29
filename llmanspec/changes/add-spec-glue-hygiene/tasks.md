# Tasks

- [ ] T1 core 抽出规格可执行字面、对 diff / 全量做集合差、渲染 Markdown Prompt（注入搜索命中；无 node I/O）
- [ ] T2 CLI `spec hygiene`：`--base` 增量（工作区含未提交）、`--all` 全量、用法互斥退出码 2、有待打扫项退出码 1、不注册 TOON 输出面
- [ ] T3 过短/过泛字面跳过；搜索范围 `tests/` 排除 `llmanspec/specs/`；裸规则无字面时 Prompt 引导项目 spec 验证命令
- [ ] T4 `validate` / `review` / `change archive` 不调用 hygiene（回归既有夹具）
- [ ] T5 propose / apply / verify 模板捷径与 template-guidance 对账标记；刷新 golden
- [ ] T6 `studio apply --dry-run` 在写回会改可执行字面时先打同一 Prompt 再打 Unified Diff，退出码 0 且零写盘
- [ ] T7 夹具覆盖：改场景标题、改步骤、新增、删除、只改规则散文、图单元格、共用过短步骤跳过
