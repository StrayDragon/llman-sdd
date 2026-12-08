<!-- LLMANSPEC:START -->

<!-- 由 `llman-sdd init [--update]` 自动维护 -->

# 项目定理（`llmanspec/theorems/`）

本目录存放由**人类独占维护的项目定理（最高优先级只读硬不变量）**，单文件单定理（`*.yaml`/`*.yml`），通常受跨平台 OS 强锁保护。

## Agent 红线纪律（最高优先级）

1. **严格只读**：严禁修改、删除、解锁或绕过本目录下的任何定理 `.yaml` 文件，严禁通过削弱测试或挪出 `scope` 路径规避语义约束。
2. **写前全量核对**：规划、立项与改码前，先运行 `llman-sdd theorem list` 扫描全量紧凑索引（覆盖路径规则之外的语义约束）；命中相关作用域或语义时，运行 `llman-sdd theorem show <id>` 或直读对应 `.yaml` 确认细则。
3. **冲突立即停机**：一旦需求、规划、规格或实现与任意 `severity: hard` 定理冲突，**立即停工**并向人类报告定理 `id`、原文、冲突点与可选方案，等待人类最终裁决。
4. **仅人类 TTY 可写**：`theorem add`、`edit`、`remove`、`lock`、`unlock` 与 `migrate` 均受交互式 TTY 门禁保护，仅限人类直接执行。

## 常用只读命令

- 查阅紧凑索引或全文：`llman-sdd theorem list`、`llman-sdd theorem list --full`
- 展开单条定理：`llman-sdd theorem show <id>`
- 校验定理、锁态与分支零改动：`llman-sdd theorem check`、`llman-sdd theorem status`
<!-- LLMANSPEC:END -->
