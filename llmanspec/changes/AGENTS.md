<!-- LLMANSPEC:START -->

<!-- 由 `llman-sdd init [--update]` 自动维护 -->

# 变更规划工作区（`llmanspec/changes/`）

本目录存放**跨会话立项、多任务依赖 DAG 与栈式特性分支规划**（每个变更一个 `<id>/proposal.md`）；日常小改动直接编码与常规测试即可，无需强行立项。

## 规划与生命周期纪律

1. **轻量与自由表达**：`changes/<id>/` 是面向规划与对齐的非标准工作区，仅 `proposal.md` 为必需文件；可按问题复杂度自由搭配草图、原型、备忘或可选的 `design.md`/`tasks.md`。
2. **依赖与栈式分支**：多任务间通过 frontmatter `depends_on` 声明依赖，由 `llman-sdd change start <id>` 自动绑定 `sdd/<id>` 分支（单一未合并绑定前驱自动栈式分叉）。
3. **收口边界**：可选 `tasks.md` 仅记录实现与验证项，严禁把归档/收口本身写入任务勾选清单；合并前须工作区干净并通过 `llman-sdd validate <id> --check --strict`。
4. **归档即删盘与自动重栈**：`llman-sdd change archive <id>` 负责合并至目标分支、删除本目录并自动剪枝下游 `depends_on` 与级联重栈；归档历史以 Git 提交记录为真源。
5. **暂缓延后（移动即语义）**：决定延后某项草案时，直接将整个 `<id>/` 目录移至 `llmanspec/changes_deferred/`（勿为标注原因去改写原 `proposal.md` 正文，移回重启时再统一修订），并同步清理活跃队列中指向该项的 `depends_on`。

## 常用命令

- 查看队列与依赖拓扑：`llman-sdd list`、`llman-sdd graph`、`llman-sdd show <id>`
- 新建与绑定分支：`llman-sdd change new <id>`、`llman-sdd change start <id>`
- 校验与手动重栈：`llman-sdd validate <id> --check --strict`、`llman-sdd change restack <id>`
- 合并归档：`llman-sdd change archive <id>`
<!-- LLMANSPEC:END -->
