# 设计方案：Studio 单 capability 多图谱拆分与多级展开交互

## 1. 数据模型与纯域投影（`studio-core`）

### 1.1 类型体系

将 `StudioSpecKind` / `ForestNodeKind` 从 4 态扩展为 5 态，子图项仍保持 4 种原子类型：

| 类型 | 枚举值 | 语义 |
| --- | --- | --- |
| `ForestGraphItemKind` | `'machine' \| 'flow' \| 'decision' \| 'doc'` | 单个图谱单元或聚合文档规则单元的类型 |
| `ForestNodeKind` | `ForestGraphItemKind \| 'composite'` | 主视图 capability 卡片类型；当 `distinctKindCount > 1 \|\| totalGraphs > 1` 时为 `'composite'` |

### 1.2 `ForestNode` / `SpecIndexItem` 扩展字段

保持向后兼容（全部新增字段为可选）：

- `graphItems?: SpecGraphItem[]`：
  - 每张 `@flow` / `@state` 产出 1 项（`machineKey`、`stateCount`、同 capability 内的 `nests` / `nestedBy`）；
  - 每张 `@decision_table` 产出 1 项（`decisionTableId`、`rowCount`）；
  - 若存在常规非图规则（按规则内场景是否含 `@flow`/`@state`/`@decision_table` 标签判别，不依赖 `reqId` 格式），聚合产出 1 项 `doc:<capId>`（`ruleCount`）。
- `kindCounts?: { flow: number; machine: number; decision: number; doc: number }`：用于 L0 复合卡片表面徽章渲染。

## 2. 主视图 L0 / L1 展开与空间约束（`studio-web`）

### 2.1 L0 折叠态与图例筛选

- 复合 capability（`kind === 'composite'`）使用独立语义色槽（`--t-composite*`）与 `Layers` 图标，卡片头显示 `复合 · Nr`，底栏显示 `#composite`，中部展示分类徽章（如 `2 流程 · 1 状态机 · 1 决策表 · 2 文档`）及 `展开 (N)` 按钮。
- 单图 capability（如仅含 1 张 `@state` 的 `inventory-service`）保持原单类型卡片，不渲染多余展开按钮。
- 底栏图例新增独立 `复合` 过滤项；每个图例计数按 `specs.filter(s => s.kind === kind).length` 统计，与画布卡片 1:1 严格对齐。

### 2.2 L1 展开态（ReactFlow 父子分组 + 边可见性）

- **展开控制**：支持单卡 `展开 (N)` / `收起` 与底栏 `展开子图 (M)` / `收起子图` 全局切换；展开集合 `expandedSpecIds` 仅持久化在浏览器 `localStorage`（`PersistedUiSession`），不修改 `.llman-sdd/studio/views.json` 契约。
- **排他空间守卫（Axiom 5）**：`layoutMainViewWithGroups` 新增可选 `cardSizes` 参数，按行感知展开容器尺寸，确保展开容器不与兄弟卡片或相邻领域框重叠。
- **父子拖拽联动**：展开容器节点保持 `id: sp.id`（确保所有跨 capability `macroEdges` 不断裂）；子卡作为 ReactFlow 原生子节点（`parentId: sp.id`、`extent: 'parent'`、相对坐标 `{ x: p.dx, y: p.dy }`），拖动容器时子卡与内部连线严格同步跟随。
- **层叠与连线可见性**：因 `index.css` 全局固定 `.react-flow__viewport .react-flow__edges { z-index: 1 !important }` 与 `.react-flow__viewport .react-flow__nodes { z-index: 4 !important }`，能力容器主体必须采用极浅半透明底色（对齐 `machineBoundary`，仅标题栏使用实底），使内部带箭头的 `引用` 虚线连线（`r2 → r3/r4`）在容器中 100% 清晰可见。
- **容器内布局**：若存在同文件 `@nodes` 嵌套关系，将顶层图/决策表/文档放左列、被嵌套子图放右列，使 `引用` 连线自然从左向右无交叉展开。

## 3. L2 画布顶栏统一切换器与 `| 文档规则`

- **定位与冲突规避**：放置于左上角 Tab 栏正下方（同一 `fixed top-3 left-3 flex-col` 容器内左对齐），符合浏览器子导航直觉；该切换条显示时自动抑制顶部中央小贴士条（`showCapSwitcher => return null`），保持单槽位无冲突。
- **全量覆盖与分隔语义**：不仅适用于复合 capability，也适用于单图 capability（如单一 `@state`）；左侧列出本文件全部图谱与决策表（嵌套子图标注 `子图`），右侧通过 `|` 分隔常驻 `文档规则` 按钮，保证任意 capability 随时可切换回看完整文档与规则。
- **原地切换与互斥高亮**：通过 `switchActiveTabToMachine` / `switchActiveTabToDoc` 原地复用当前 Tab 切换内容，避免 Tab 爆炸；对同落点 `SpecDocCanvas` 的决策表项与 `文档规则` 项通过独立选中态互斥高亮，不出现双高亮。

---

## 4. 待落盘规格变更（Deferred Specs Landing Plan）

> 因当前处于临时 worktree 分支，以下 Gherkin 合约暂不直接写入 `llmanspec/specs/`；待基线迁移至 `main` 后按本节精确落盘并补充对应测试。

### 4.1 `llmanspec/specs/studio-core.feature`（已落盘为 `@req:r192`）

```gherkin
  @req:r192
  规则: 宏观森林复合能力分类与单文件多图索引投影
    当单个 .feature 文件包含多种规则类型或多张图谱（@flow/@state/@decision_table）时，
    buildForestGraph 应将其归类为 composite 类型，并在 ForestNode / SpecIndexItem 中输出
    graphItems（含同文件 @nodes 双向嵌套引用 nests/nestedBy）与 kindCounts；
    常规规则计数应基于场景标签判定而非依赖 reqId 格式，避免单图规则被误计为常规文档规则。

    场景: 单文件含多张图谱与常规规则时归类为 composite 并输出完整子图索引
      假如 存在包含 2 张 @flow、1 张 @state、1 张 @decision_table 与 2 条普通规则的 capability 规格，且主流程通过 @nodes 引用状态机与子流程
      当 执行 buildForestGraph 生成宏观业务森林
      那么 该 capability 节点的 kind 为 composite 且 kindCounts 为 flow=2、machine=1、decision=1、doc=2
      而且 graphItems 包含 5 个条目且主流程条目的 nests 包含被引用的状态机与子流程 machineKey

    场景: 单状态机文件不含常规规则时不被误归类为 composite
      假如 存在仅包含 1 条 @state 规则（含非 rN 格式 reqId）的 capability 规格
      当 执行 buildForestGraph 生成宏观业务森林
      那么 该 capability 节点的 kind 为 machine 且 kindCounts.doc 为 0 且 graphItems 长度为 1
```

### 4.2 `llmanspec/specs/studio-web.feature`（已落盘为 `@req:r193`）

```gherkin
  @req:r193
  规则: 复合能力 L0/L1 主视图展开、复合图例过滤与全量 capability L2 文档切换栏
    主视图应将 composite 能力渲染为独立复合类型卡片并展示构成徽章，底栏图例提供独立「复合」过滤项且计数与画布卡片 1:1 对应；
    复合卡片支持单卡按需展开与底栏全局展收，展开态采用父子分组使拖动同步跟随，容器主体保持半透明以完整呈现内部引用连线，展开态仅保存于本地浏览器会话；
    进入任意 capability（含单图与复合）的画布或文档 Tab 后，左上角 Tab 栏正下方应提供统一切换条并以竖线分隔常驻「文档规则」入口，支持原地切换且不与小贴士重叠。

    场景: 主视图展开复合能力容器并拖动时子卡与内部引用连线同步保持可见
      假如 主视图加载包含 composite 能力的规格索引
      当 点击复合卡片的展开按钮并在画布中拖动能力容器
      那么 容器内展示全部子图/决策表/文档规则子卡，拖动时子卡随父容器同步移动，且内部引用连线不被容器底色遮盖

    场景: 单图与复合 capability 进入画布后均可在 Tab 栏下方原地切换至文档规则
      假如 用户打开任意单状态机或复合 capability 的 Tab
      当 点击 Tab 栏正下方切换条中竖线右侧的「文档规则」或左侧任意图谱项
      那么 当前 Tab 原地切换至对应视图且任意时刻仅高亮当前选中项，同时顶部小贴士自动让位隐藏
```

---

## 5. 跨 Squash-Merge 基线迁移规程（严禁触碰旧 base branch）

当前 worktree 切出于 `sdd/rewrite-human-theorems` 的提交 `4609cb8`。由于旧 base branch 即将合入 `main`（可能采用 squash merge），为避免直接 `git rebase main` 重放旧分支提交引发冲突：

1. **禁止操作**：不得修改、变基、合并或推送 `sdd/rewrite-human-theorems` 及原工作区目录。
2. **本 worktree 封存**：将本 worktree 的变更整理为清晰提交（位于 `4609cb8..HEAD`），变更范围与 `sdd/rewrite-human-theorems` 完全不相交。
3. **待 `main` 合入后的无冲突迁移**（任选其一，推荐方案 A）：
   - **方案 A（原地精确变基）**：
     ```bash
     git fetch origin main # 或确保本地 main 已包含 squash merge
     git rebase --onto main 4609cb8 sdd/studio-support-multi-graph-expansion-levels-per-feature
     ```
   - **方案 B（基于 `main` 重建标准 SDD 绑定分支）**：
     ```bash
     # 在 main 上执行标准立项绑定后 cherry-pick 本分支提交
     git cherry-pick 4609cb8..sdd/studio-support-multi-graph-expansion-levels-per-feature
     ```
4. **迁移完成后**：按第 4 节落盘 `llmanspec/specs/`、补齐单测/BDD/E2E 回归并跑通 `just qa`。
