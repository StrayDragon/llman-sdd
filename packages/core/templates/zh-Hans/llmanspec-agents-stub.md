# llmanspec AGENTS.md

此文件由根目录的 `AGENTS.md` 托管块引用。可在此添加项目特定的规则、
上下文或约定，以便 AI 代理遵守。

## 人类定理（只读硬不变量）

- 若仓库存在 `llmanspec/theorems/`，其中每个 `.yaml` 文件为人类维护的最高优先级不变量（用 `llman-sdd theorem list --for <path>` 或 `--changed` 按作用域查阅，用 `llman-sdd theorem check` 校验合法性与门禁）。
- 每次会话与改动前先查阅并遵守命中定理；Agent 不得修改、删除、重命名或绕过 `llmanspec/theorems/` 内任何文件，也不得尝试非交互调用 `theorem add/edit/remove/lock/unlock/migrate`。
- 冲突停机协议：当任务需求、规格或实现与 `severity: hard` 定理冲突时，立即停止实现并向人类输出冲突报告（定理 `id`、原文 `statement`、冲突点与可选方案），等待人类调整需求或亲自运行 `llman-sdd theorem edit <id>`。

<!-- 在此行下方添加你的规则 -->
