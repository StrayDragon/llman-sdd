# Design: Studio 世界线降噪

## 1. 背景与目标

| 噪声源 | 当前行为 | 目标 |
| --- | --- | --- |
| 属性面板逐键提交 | `onChange` 直接走 `mutateMachine`，每次按键一格 | 本地草稿，blur 或 600ms 空闲后聚合提交，一个连续输入窗口一格 |
| 重复同步快照 | 每次文件过期且有语义差都追加「刚才在画布上的版本」 | head 快照与当前 IR 等价时复用，不追加 |
| 误切 head | 卡片整块点击直接 `switchWorldlineHead` | 仅显式按钮发起，应用内二次确认 |
| 抽屉残留 | `worldlineOpen` 不随 Tab 切换复位 | 切 Tab、切工作区、切世界线前 flush 并收敛抽屉 |
| 历史无界 | `pruneTimelineEntries` 有函数无调用点 | 加载与保存时回收 30 日外分叉 |

本机草稿 39 格中 15 格同步快照、13 格节点属性、2 格转移属性；噪声占 30/39。目标是把属性噪声降到每输入窗口一格，把重复快照降到零，把误切 head 降到零。

## 2. 注释字段模型

注释字段定义为不参与图门禁与结构签名的自由文本字段。

| 图元 | annotation 字段 | 非注释语义字段 |
| --- | --- | --- |
| 节点 | `summary`、`bind`、`done`、`actor` | `nodeKind`、`nestKey` |
| 边 | `action`、`actor`、`meta` | `event`、`condition`、`edgeKind`、`verify` |

`edgeKind` 影响画布视觉角色，`verify` 是图追溯指针，`event`/`condition` 参与确定性门禁，均不归入 annotation。annotation 变更仍进入语义 Diff 与同步条目，但 UI 可以按 `annotation: true` 分组。

## 3. 属性面板提交状态机

```mermaid
stateDiagram-v2
  [*] --> Clean
  Clean --> Dirty: onChange
  Dirty --> Dirty: onChange 重置防抖
  Dirty --> Committing: blur / 600ms 空闲
  Dirty --> Committing: 面板关闭 / 切 Tab / 切工作区 / 切世界线
  Committing --> Clean: 聚合提交一格
  Committing --> Dirty: 外部同字段更新，本地胜出并提示
```

- 文本字段（`summary`、`bind`、`done`、`event`、`condition`、`verify`、`action`、`meta`）使用本地草稿。
- `onChange` 只更新本地值与脏字段集合，不调用 `updateStateMeta`/`updateEdgeMeta`。
- 提交在 blur 或 600ms 空闲防抖后触发；一次提交把当前图元全部脏字段聚合为一个 patch，只产生一格世界线。
- 连续输入期间每次输入重置防抖；同一连续输入窗口只落一格。暂停超过防抖窗口后再输入，视为新的编辑窗口。
- 离散选择（`nodeKind`、`actor`、`edgeKind`）立即提交。`nestKey` 保持 blur 提交。
- 面板关闭、切 Tab、切工作区、切世界线前必须 flush 未提交草稿；组件卸载同样 flush。
- 提交前比较本地值与最新 IR；无实际变化时跳过提交。
- 提交作用于最新 IR，不覆盖其他字段；同字段外部更新时本地提交胜出，并显示一句白话提示。
- 任意提交仍置 `pageCanvasEdited`，避免采用文件时丢失注释草稿。

## 4. 世界线条目与提交 API

`TimelineEntry` 增加可选 `annotation?: boolean`。`recordWorldlineCommit` 接受 `annotation?: boolean`，并在条目上落标。`mutateMachine`、`updateStateMeta`、`updateEdgeMeta` 增加可选 `{ annotation?: boolean }` 透传。

不引入 `coalesceKey` 或 amend。连续输入窗口由防抖/blur 定义，提交仍只追加，保持 r146 的非破坏多叉语义。

纯域导出：

| helper | 作用 |
| --- | --- |
| `isAnnotationField(kind, field)` | 判断节点或边字段是否注释 |
| `isAnnotationOnlyPatch(patch)` | 判断提交 patch 是否全注释 |
| `isAnnotationOnlyEntry(entry)` | 判断世界线条目是否注释提交 |
| `isAnnotationOnlyDiff(diff)` | 判断语义 Diff 是否仅注释变更 |

`NodeMetaDiff` 天然属于注释；边的 `TransitionModifiedDiff.changedFields` 用 `isAnnotationField` 计算注释子集。

## 5. 同步快照去重

```mermaid
sequenceDiagram
  participant U as 用户
  participant C as Studio Web
  participant S as Studio Server
  U->>C: 文件过期且有语义差
  C->>C: snapshotBeforeSync
  alt 已有打开快照
    C->>C: 幂等返回
  else head 与当前 IR 等价
    C->>C: 复用 head id，登记 syncOpen
  else 不等价
    C->>C: 追加一格
  end
  U->>C: 关闭冲突条
  C->>C: closeSyncSnapshot
  S->>S: sync-apply 后 closeSyncSnapshot
```

`machineIrSemanticallyEquivalent(a, b)` 为纯域 canonical deep equal，覆盖状态、边、嵌套、节点类型、注释字段、图类型与列族；IR 不含布局坐标。

`snapshotBeforeSync` 顺序：

1. `hasOpenSyncSnapshot` 为真时直接返回。
2. 当前 IR 与 head 条目快照等价时，把 `syncOpen[machineKey]` 指向 head id，不追加。
3. 否则调用 `recordWorldlineCommit` 追加一格，并把 `syncOpen` 指向新条目。

`closeAllSyncSnapshots(doc)` 纯域 helper 遍历 `syncOpen` 键并逐个 `closeSyncSnapshot`。Studio Web 关闭冲突条时调用并保存；服务端 `sync-apply` 继续在应用后关闭。

## 6. 切 head 二次确认

```mermaid
flowchart TB
  card["卡片点击"] --> select["仅选中，不切 head"]
  btn["切到此节点按钮"] --> pop["确认浮层贴按钮"]
  pop -->|"确认"| sw["switchWorldlineHead + 清对比"]
  pop -->|"取消 / Esc / 点外部"| noop["零改动"]
```

卡片整块不再绑定切换；只有「切到此节点」按钮发起确认。浮层锚点 helper：

| 顺序 | 条件 |
| --- | --- |
| 右侧 | `anchor.right + gap + panel.width <= viewport.width` |
| 左侧 | `anchor.left - gap - panel.width >= 0` |
| 下方 | `anchor.bottom + gap + panel.height <= viewport.height` |
| 上方 | `anchor.top - gap - panel.height >= 0` |
| 兜底 | 水平与垂直 clamp 到视口内 |

浮层展示：目标条目 id、标签、actor、本地时间、branchRef、父条目、当前 head 标签、`computeWorldlineOverlayDiff` 的新增/删除/修改节点与边计数，以及「切换后画布回到该节点，后续修改会从这里分叉」提示。确认后调用 `switchWorldlineHead` 并清除 `worldlineComparing`；取消、Esc、点外部零改动。目标即当前 head 时不显示按钮。

浮层使用应用内按钮，不使用 `window.prompt()`；文案遵守 r165 的白话禁令。

## 7. 回收策略

`pruneStudioTimelines(doc, nowIso, timeZone, retainDays = 30)` 纯域 helper：逐状态机调用 `pruneTimelineEntries`，返回新 doc。保留 BASE、当前 head 祖先链与 30 日窗口内条目。

| 调用点 | 行为 |
| --- | --- |
| Studio Web bootstrap | 载入草稿后回收 |
| Studio Web 保存前 | `flushPendingSaves` 的 state PUT 前回收 |
| Studio Server 写盘 | 写入前兜底回收 |

回收不改 `llmanspec/specs/`，不截断用户新提交。抽屉计数与「更早」折叠反映回收后条目。可选 toast 报告回收条数。

## 8. 规格映射

| 规格 | 规则 | 变更 |
| --- | --- | --- |
| `studio-core` | r194 | 新增：注释字段分类、条目 annotation 标记、单窗口聚合提交、Diff 分类 helper |
| `studio-core` | r195 | 新增：同步快照去重、head 复用、关闭释放 |
| `studio-web` | r196 | 新增：属性面板本地草稿、blur/防抖聚合提交、annotation 透传、flush |
| `studio-web` | r197 | 新增：切 head 显式按钮、二次确认浮层、边缘避让、完整信息 |
| `studio-web` | r198 | 新增：加载/保存/服务端写盘回收 |
| `studio-web` | r165 | 调整：同步快照增加等价复用，不重复追加 |
| `studio-web` | r185 | 调整：过期采用文件时增加等价复用，不重复追加 |

## 9. 测试计划

| 层 | 覆盖 |
| --- | --- |
| unit | `store.test.ts` annotation 落标与追加；`diff.test.ts` 注释分类；`sync.test.ts` 快照去重与关闭；`time.test.ts` `pruneStudioTimelines`；`studio-web-frontend.test.ts` 确认浮层锚点与属性提交策略 |
| BDD | `studio-core` r194/r195 与 `studio-web` r196/r197/r198 场景步骤；`validate --check` 无悬空绑定 |
| e2e | 属性面板连续输入只落一格；同步冲突关闭释放快照；切 head 确认与取消；小视口边缘避让 |
| 门禁 | `bun run qa`、`bun run qa-studio-e2e`、`llman-sdd validate --check`、`bun run check:theorems` |

## 10. 风险与边界

- 撤销粒度变粗：一个连续输入窗口只留一格，撤销回到窗口起点。这是降噪的代价，需在提案与 UI 文案说明。
- annotation 仍进入 Diff 与同步；本提案只做分类与聚合，不做静默丢弃。
- 回收会删除 30 日外且不在 head 祖先链上的分叉；只作用于本地草稿，BASE 与 head 祖先保留。
- 外部同字段更新与本地草稿冲突时本地胜出；提示必须清楚，不得静默覆盖其他字段。
- 确认浮层必须覆盖 1280x800 与 1440x900 两档视口及四角贴边场景；不得越出视口。
- 纯域保持零 I/O、零墙钟：时间与时区由调用方注入，不得导入 `node:*` 或调用无参 `new Date()`。
