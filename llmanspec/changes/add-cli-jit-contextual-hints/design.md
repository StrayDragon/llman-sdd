# Design: CLI 事件驱动动态提示（Just-in-Time Hints）

## 1. 设计纪律：高信噪比 + 机器格式纯净

- **触发克制**：只在「状态跃迁」「门禁/校验失败」与「独立裁判预检命中」时输出；常规只读成功命令保持静默（0 token 噪音）。
- **单行聚焦**：每次最多 1–2 行，给出直接可复制执行的下一步命令或最小修复点。
- **分层解耦（遵循 `core-zero-io`）**：
  - `packages/core` 只返回纯数据结构（`nextHint?: string`、`gateChecks[].hint`、`issues[].hint`），绝不直接写 stdout/stderr。
  - `apps/cli` 统一经轻量 helper 在非 JSON 模式下渲染 `next: ...` / `fix: ...`；`--json` / `--compact-json` 严禁追加文本行。

## 2. 触发矩阵

| 命令 | 场景 | 纯域层来源 | 非 JSON 输出示例 |
| --- | --- | --- | --- |
| `change new` | 成功建草案 | `ChangeCreateResult.nextHint` | `next: 运行 llman-sdd change start <id> 绑定特性分支（design/tasks 按需补充）` |
| `change start` | 成功绑分支 | `ChangeStartResult.nextHint` | `next: 在当前分支编辑 llmanspec/specs/** 并 commit（含图大纲时跑 llman-sdd studio validate --specs）` |
| `show <id>` | 存在未过 gate | `gateChecks[].hint` | 逐项展示首个阻塞项及精确修复命令（`design`/`tasks` 缺席自动豁免） |
| `validate` | 命中高频错误 | `Issue.hint` | `fix: 补齐 # purpose: 头或运行 llman-sdd validate <id> --check` |
| `studio validate` | 命中 E1–E4/F3/N6/A1 | `Diagnostic.hint` | `fix: N6 子图 [结束:X] 需与父图引用节点出边分支同名对齐` |
| `validate --check` | 特性分支门禁通过 | `nextHint` | `next: 重要变更请经 llman-sdd-review 派发独立只读裁判核验（单会话交接偏好: review.handoff_mode）` |

## 3. 拟落入 `llmanspec/specs/` 的 Studio 图规格草案（`@decision_table`）

绑定特性分支后，以下 0 步决策表将正式落入对应规格 `.feature` 供 Studio 可视化审阅与人类调整：

```gherkin
  @decision_table
  场景大纲: CLI 事件驱动动态提示触发规则
    例子:
      | 输出模式 | 命令结果 | 是否状态跃迁 | 动态提示行为 |
      | json 或 compact-json | 成功 | 是或否 | stdout 仅输出纯净 JSON，不追加文本提示 |
      | json 或 compact-json | 失败 | 否 | 结构化字段携带 hint，不污染 stdout |
      | default 或 human | 成功 | 否 | 静默，不输出多余提示 |
      | default 或 human | 成功 | 是 | 尾部输出 1 行 next 推荐下一步命令或命中裁判配置 |
      | default 或 human | 失败或未过门禁 | 否 | 尾部输出 1–2 行 fix 最小修复命令 |
```
