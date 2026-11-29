# 图 DSL 迁移提示词（0.11 → 0.12）

把仓库里的图方言 `.feature` 一次改成白名单 tag + 中文列名 + 0 步骤。不要双写别名，不要留假 Given/When/Then。改完跑校验，红了先修表。

## 硬规则（防幻觉）

- 只认四个 tag：`@state` `@flow` `@nodes` `@decision_table`。旧 `@transitions` `@states` `@no-transitions` `@ignore` `@decision` 无效。
- zh-Hans 只写中文列：`当前 | 触发 | 目标`（状态机）、`当前步骤 | 分支 | 下一步`（流程图）。禁止 `from/event/to` 和 `初始状态/事件/目标状态`。
- 方言大纲 0 步骤：`场景大纲:` 下面直接 `例子:`。不要写假如/当/那么。
- 嵌套用 `@nodes` 的 `引用` 列，单元格 `@req:rN`。不要写 `子机`/`细化`。
- 无 tag 的例子表不是图，不要抽成状态机或决策树。
- 不要发明 `*` 通配起点。
- 校验：`llman-sdd spec transitions` 然后 `llman-sdd validate --specs --strict`。

## Before / After 1 — 状态机

Before（会 ERROR）：

```gherkin
    @transitions
    场景大纲: 开关
      假如 当前处于 "<from>"
      当 发生 "<event>"
      那么 进入 "<to>"
      例子:
        | from | event | to |
        | 关 | 打开 | 开 |
        | 开 | 关闭 | 关 |
```

After：

```gherkin
    @state
    场景大纲: 开关
      例子:
        | 当前 | 触发 | 目标 |
        | 关 | 打开 | 开 |
        | 开 | 关闭 | 关 |
```

## Before / After 2 — 流程图 + 嵌套

Before（会 ERROR）：

```gherkin
    @flow
    场景大纲: 主流程
      假如 步骤 "<from>"
      当 分支 "<event>"
      那么 下一步 "<to>"
      例子:
        | from | event | to |
        | [开始] | 立项 | 实施 |
        | 实施 | 通过 | [结束:通过] |

    @states
    场景大纲: 属性
      假如 状态 "<状态>"
      当 读取属性
      那么 子机为 "<子机>"
      例子:
        | 状态 | 子机 |
        | 实施 | @req:r202 |
```

After：

```gherkin
    @flow
    场景大纲: 主流程
      例子:
        | 当前步骤 | 分支 | 下一步 |
        | [开始] | 立项 | 实施 |
        | 实施 | 通过 | [结束:通过] |

    @nodes
    场景大纲: 节点
      例子:
        | 节点 | 类型 | 引用 |
        | 实施 | 常规 | @req:r202 |
```

目标规则 `r202` 自己挂 `@state` 或 `@flow` 边表。子图若有 `[结束:通过]`，父边 `分支`/`触发` 必须能对上 `通过`。
