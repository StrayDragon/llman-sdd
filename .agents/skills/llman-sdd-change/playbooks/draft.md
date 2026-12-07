# Playbook：轻量草案记录（Draft）

仅把想法沉淀为排期草案以便后续讨论或组织依赖时使用；不切分支、不建 `tasks.md`、不改 `llmanspec/specs/`。

## 步骤

1. 先运行 `llman-sdd theorem list`，核对新想法与现有活跃人类定理是否存在冲突；若冲突则先向人类暴露并确认。
2. 运行 `llman-sdd change new <id>`（或 `llman-sdd change new --from "<描述>"`）生成骨架。
3. 补齐 `proposal.md` 的核心元数据（`title`、`depends_on`、`needs_specs_change`）与正文摘要；必要时可在同一 change 目录内自由补充草图、交互式 HTML 或参考笔记。
4. 运行 `llman-sdd validate <id>` 确认结构合法后即止，把下一步选择权交还人类。
