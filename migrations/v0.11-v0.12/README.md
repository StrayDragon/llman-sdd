# v0.11 → v0.12 迁移

图方言断代：只认白名单场景 tag，中文配置只认中文列名，方言大纲 0 步骤。没有旧语法兼容。对照与防幻觉提示词见 change 内 `llmanspec/changes/replace-graph-dsl-with-explicit-english-tags/migrate-dsl-syntax.md`（归档后随 change 进 `changes/archive/`）。

## Tag

| 旧                            | 新                             |
| ----------------------------- | ------------------------------ |
| `@transitions`                | `@state`                       |
| `@flow`                       | `@flow`（语义不变，仍跳过 E4） |
| `@states`                     | `@nodes`                       |
| `@no-transitions` / `@ignore` | 删掉。无 tag 即不抽图          |
| （无 / 剩余例子表当决策表）   | `@decision_table`              |

同一场景只能挂一个白名单 tag。无 tag 的表即使列名像边表也不纳入。

## 列名（zh-Hans，无别名）

| 角色     | 旧                                          | 新                                       |
| -------- | ------------------------------------------- | ---------------------------------------- |
| 状态机边 | `from/event/to` 或 `初始状态/事件/目标状态` | `当前/触发/目标`                         |
| 流程图边 | 同上或英文                                  | `当前步骤/分支/下一步`                   |
| 可选边   | `guard/守卫`                                | `条件`；另可 `动作/执行方/边类型/元信息` |
| 节点     | `状态/子机/网关`                            | `节点/类型/引用`                         |

`from/event/to`、`初始状态/事件/目标状态` 直接 ERROR（`unsupported column headers`），不会当别名。

嵌套指针列是 `引用`，单元格 `@req:rN` 或 `@req:rN#场景名`。

## 步骤

方言大纲必须 0 步骤。删掉 `假如 状态 / 当 读取属性` 这类占位符，否则 E1 ERROR。

```bash
llman-sdd init --update
llman-sdd spec transitions
llman-sdd validate --specs --strict
```
