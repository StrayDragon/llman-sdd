---
depends_on: []
title: "Studio 支持单 capability 多图谱拆分、复合节点与多级展开交互"
needs_specs_change: true
branch: sdd/studio-support-multi-graph-expansion-levels-per-feature
base_branch: main
base_sha: df1bf26c420713cb71c240dc5277e212ffabbd56
---

# Studio 支持单 capability 多图谱拆分、复合节点与多级展开交互

## Why

当前 Studio 主视图以「1 个 `.feature`（capability）= 1 张单一类型卡片 = 1 个单图 Tab」组织内容。当单个 capability 文件同时包含多张 `@flow` / `@state` / `@decision_table` 以及常规 GWT 规则时，存在三类核心问题：

1. **卡片类型与图例筛选失真**：只要文件含任意 `@flow`，整张卡片即被归类为单一 `流程图`，无法一眼识别内部构成，图例过滤也无法区分纯单图能力与多图复合能力。
2. **主视图无法按层级展开内部结构**：无法在主视图展开查看单个 capability 内的多张子图、决策表、常规规则以及同文件 `@nodes` 嵌套引用关系。
3. **画布内入口受限且单图能力缺失文档入口**：进入某个 capability 后只能看到主图，缺乏同文件多图原地切换；即便是单图 capability（如单一 `@state`），进入画布后也缺少直接切换到「文档规则」视图的入口。

## What Changes

1. **核心索引投影扩展（`packages/core/src/studio/`）**：
   - 新增第五种 capability 节点类型 `composite`（「复合」），当单文件含多种规则类型或多张图谱（`distinctKindCount > 1 || totalGraphs > 1`）时自动归类为 `composite`。
   - `ForestNode` / `SpecIndexItem` 新增可选 `graphItems`（每张 `@flow` / `@state` / `@decision_table` 及聚合常规规则项，含同文件 `@nodes` 双向引用 `nests` / `nestedBy`）与 `kindCounts`（按场景标签精准判别，避免非 `rN` 规则 ID 误计入常规规则）。
2. **主视图 L0 卡片、复合图例与 L1 父子容器展开（`apps/studio/`）**：
   - L0 复合卡片展示 `复合` 图标与构成徽章（如 `2 流程 · 1 状态机 · 1 决策表 · 2 文档`）及 `展开 (N)` 按钮；底栏图例新增独立 `复合` 过滤项，各图例计数与画布卡片严格 1:1 对应。
   - L1 展开支持单卡按需展开与底栏「展开子图 / 收起子图」全局快捷切换；展开态采用 ReactFlow 原生父子分组（`parentId` + `extent: 'parent'`），拖动容器时子卡同步跟随；容器主体采用半透明底色（对齐 `machineBoundary`），使内部带箭头的 `引用` 虚线连线清晰浮现。
   - L1 展开态仅保存在浏览器 `localStorage` 会话状态，不侵入 `.llman-sdd/studio/views.json` 契约。
3. **L2 画布顶栏统一切换器与 `| 文档规则`（`apps/studio/`）**：
   - 所有 capability Tab（含单图与复合 capability）均在左上角 Tab 栏正下方提供紧凑切换条，左侧列出本文件全部图谱与决策表（嵌套子图标注 `子图`），右侧以 `|` 分隔常驻 `文档规则` 入口，支持原地切换且选中态互斥；该切换条显示时自动抑制顶部小贴士，避免位置冲突。

## Capabilities

### Modified Capabilities
- `studio-core`：扩展宏观业务森林投影与 `SpecIndexItem` 契约，支持 `composite` 类型、单 capability `graphItems` 与 `kindCounts`。
- `studio-web`：新增复合节点视觉与图例过滤、主视图 L0/L1 容器展开与父子联动、以及全量 capability 的 L2 顶栏多图/`| 文档规则` 切换交互。

> 注：本分支为基于临时分支切出的独立 worktree，暂不直接改动 `llmanspec/specs/`；精确的待落盘 Gherkin 规格变更已沉淀于 `design.md`「待落盘规格变更」节，待基线合入 `main` 并完成变基迁移后统一绑定落盘。

## Impact

- 后端/纯域：`packages/core/src/studio/forest.ts`、`packages/core/src/studio/contracts.ts`、`apps/cli/src/studio-server/server.ts`
- 前端：`apps/studio/src/routing/multiGraph.ts`、`apps/studio/src/routing/domainGroups.ts`、`apps/studio/src/routing/specOpen.ts`、`apps/studio/src/store/studioStore.ts`、`apps/studio/src/components/StateMachineCanvas.tsx`、`apps/studio/src/components/BottomChrome.tsx`、`apps/studio/src/components/TopChrome.tsx`、`apps/studio/src/components/NewTabQuickPage.tsx`、`apps/studio/src/index.css`
- 规格（迁移至 `main` 后落盘）：`llmanspec/specs/studio-core.feature`、`llmanspec/specs/studio-web.feature`
