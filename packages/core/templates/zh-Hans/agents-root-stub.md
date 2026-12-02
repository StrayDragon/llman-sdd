# LLMAN 规范驱动开发

本项目使用 llman SDD。阅读 `llmanspec/config.yaml` 了解 SDD 命令行为配置，以及 `llmanspec/AGENTS.md` 获取项目附加规则。

## 人类定理（最高优先级只读不变量）

若仓库存在 `llmanspec/theorems/`，其中 `.yaml` 条目为人类维护的最高优先级硬不变量。改动代码或规格前先运行 `llman-sdd theorem list --changed`（或 `--for <path>`）查阅；Agent 不得修改、删除或绕过定理文件；与 `severity: hard` 定理冲突时立即停工并向人类报告裁决。

## SDD 流水线

使用 `/llman-sdd-explore` 开始，然后按照 pipeline：`/llman-sdd-propose` → `/llman-sdd-apply` → `/llman-sdd-verify` → `/llman-sdd-archive`。

保留此托管块，便于 `llman-sdd init --update` 刷新。
