<!-- LLMANSPEC:START -->

<!-- 由 `llman-sdd init [--update]` 自动维护 -->

# 延后变更存放区（`llmanspec/changes_deferred/`）

本目录存放**暂缓推进、优先级延后或尚待前置条件成熟的变更规划**；目录内条目不参与 `llman-sdd list`、`llman-sdd graph` 与 `llman-sdd validate --changes` 活跃队列扫描，用于保持 `llmanspec/changes/` 聚焦当前可推进工作。

## 核心纪律（移动即语义，省 Token）

1. **只移目录，不改原稿**：需要延后某项变更时，**直接将整个目录移入本目录**（`mv llmanspec/changes/<id> llmanspec/changes_deferred/`），**不要为“标注 defer 或补充延后原因”去改写原 `proposal.md` 正文**；目录位置本身即完整表达延后语义，避免无谓的文本编辑与 Token 消耗。
2. **重启时再统一修订**：只有当决定重新推进并将目录移回 `llmanspec/changes/` 时，再结合当时的最新代码基线、活规格与关联提案统一修订正文、合并拆分条目或重设 `depends_on`。
3. **不留悬空依赖**：若活跃队列中仍有其他 `llmanspec/changes/<other>/proposal.md` 的 `depends_on` 指向刚被延后的条目，须同步在活跃提案中清理该依赖（或一并移入本目录），避免 `llman-sdd validate --changes --strict` 报未知依赖错误。
4. **不在本目录绑定开发分支**：本目录仅存规划草案；推进实施前须先移回 `llmanspec/changes/`，校验通过后再运行 `llman-sdd change start <id>`。

## 常见操作

- 延后变更：直接移动目录 `llmanspec/changes/<id>/` → `llmanspec/changes_deferred/<id>/`（零修改原文件）
- 恢复推进：移回 `llmanspec/changes/<id>/` → 按最新上下文修订 `proposal.md` → 运行 `llman-sdd validate --changes --strict` → `llman-sdd change start <id>`
- 刷新本目录托管说明：运行 `llman-sdd init --update`
<!-- LLMANSPEC:END -->
