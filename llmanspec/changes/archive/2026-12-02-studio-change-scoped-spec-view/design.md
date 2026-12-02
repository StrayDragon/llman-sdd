# Design: Studio 变更分支感知的规格过滤与专属变更视图

## 1. 基准分支探测与变更范围计算（复用既有 SSOT，严守 `core-zero-io` 与 `cli-dual-runtime`）

严禁硬编码 `main`/`master` 或另造分支解析逻辑；服务端必须复用核心既有 `base_branch` 解析序（与 `llmanspec/AGENTS.md`、`packages/core/src/git/spawnGit.ts`、`packages/core/src/change/frontmatter.ts` 一致）：

```text
当前分支绑定的活跃 change frontmatter `base_branch`
  → `git config branch.<current>.base` / 本地 upstream
  → `git config init.defaultBranch`
  → 本地 `main` → 本地 `master` → `origin/HEAD`
```

### 1.1 只读 Diff 计算路径
1. 判断当前 `HEAD` 是否为非默认分支（`currentBranch !== defaultBranch`），并查找绑定该分支的活跃 change（`boundChangeId` / `boundChangeTitle`）。
2. 合并两路只读信号计算受影响的 `llmanspec/specs/**/*.feature` 集合：
   - **已提交分支差**：当 `currentBranch !== baseBranch` 时，执行只读 `git merge-base <baseBranch> HEAD`、`git diff --name-status <mergeBase>...HEAD -- llmanspec/specs/` 与 `git show <mergeBase>:<path>`；
   - **工作区未提交差**：执行 `git status --porcelain -- llmanspec/specs/`（标记 `hasUncommitted: true`），覆盖正在编辑尚未 commit 的场景（含在默认分支临时预览未提交修改）。
3. **纯域细粒度 `@req` 与图谱锚点提取（`packages/core/src/studio/changeScope.ts`）**：
   - 纯函数 `computeFeatureChangeDiff(baseRaw: string | null, currentRaw: string | null)` 零 I/O 对比 `baseRaw` 与 `currentRaw` 的解析结果，精确输出：
     - `touchedReqIds` 与 `reqStatuses`（`added` / `modified` / `deleted`）
     - `touchedGraphIds` 与 `graphStatuses`（覆盖 `@state` / `@flow` / `@decision_table`）
4. **激活判定**：
   - 默认分支且无未提交 `.feature` 改动：`changeScope.active = false`，前端整颗胶囊隐藏，零干扰；
   - 非默认分支或存在未提交 `.feature` 改动：`changeScope.active = true`；若 `touchedSpecs.length > 0` 则默认聚焦「本次变更」，否则停留在「全部规格」并轻提示「当前分支尚无规格变动」。

### 1.2 Zod 契约（`packages/core/src/studio/contracts.ts`）

```ts
export const studioChangeItemStatusSchema = z.enum(['added', 'modified', 'deleted']);

export const studioTouchedSpecSchema = z.object({
  capId: z.string().min(1),
  status: studioChangeItemStatusSchema,
  hasUncommitted: z.boolean(),
  touchedReqIds: z.array(z.string()),
  reqStatuses: z.record(z.string(), studioChangeItemStatusSchema),
  touchedGraphIds: z.array(z.string()),
  graphStatuses: z.record(z.string(), studioChangeItemStatusSchema),
});

export const studioChangeScopeSchema = z.object({
  active: z.boolean(),
  branch: z.string().nullable(),
  baseBranch: z.string().nullable(),
  mergeBaseSha: z.string().nullable(),
  boundChangeId: z.string().nullable(),
  boundChangeTitle: z.string().nullable(),
  touchedSpecs: z.array(studioTouchedSpecSchema),
});
```

`bootstrapResponseSchema` 新增 `changeScope: studioChangeScopeSchema` 只读字段。

## 2. 画布原生交互设计（适配当前 4 悬浮岛工作台与六真言）

当前 Studio Web 为无侧边栏的画布式工作台（左上 Tab 岛、右上工作区/定理/世界线岛、顶栏中轴单槽、左下/底中浮条）。变更视图原生融入该体系，不引入侧边栏、不侵占顶栏中轴单槽（守 `@req:r147` 真言 2 与 `qa-studio-e2e`）。

### 2.1 左上 Tab 栏正下方「变更作用域胶囊」
- 与进入 capability 后的 `@req:r193` 能力内切换条共享同一垂直锚点、按视图互斥显示：
  - **有改动**：`[ 本次变更 (N) | 全部规格 (M) ]` 分段切换 + 「`+ 关联规格`」（开启态「已含关联」，tooltip：`显示与本次变更直接相连的上下游规格`，仅在「本次变更」模式下显示、默认关闭）+ 分支对比胶囊（`<branch> vs <baseBranch>`，点击展开轻量浮层直达受影响的 capability / 图谱 / `@req`）。
  - **非默认分支但无改动**：展示 `<branch> vs <baseBranch> · 当前分支尚无规格变动`，不渲染空画布。
  - **默认分支且干净**：整颗胶囊完全隐藏。

### 2.2 主视图画布行为
1. **「本次变更 (N)」视角**：
   - 仅渲染 `touchedSpecs` 对应的 capability 卡片及其所属领域分组（空分组自动隐藏），走同一套排他分组空间守卫与避障路由并自动 `fitView` 居中；
   - **复合能力自动展开**：当 `touchedSpecs.length <= 4` 且受影响复合能力包含 `touchedGraphIds` 时，默认以 L1 子图容器展开并点亮改动子图，打开 Studio 1 次点击直达目标图；
   - **「`+ 关联规格`」开关**：开启后按 `edges` 计算与 `touchedSpecs` 直接相连的未改动上下游 capability，以低强调虚线轮廓 + 轻量「关联」角标呈现，兼顾降噪与架构上下文。
2. **「全部规格 (M)」视角**：
   - 全量展示所有领域与卡片，被触及卡片保留低饱和语义左边框、色点与轻量文字 Badge，充当全局影响面地图。
3. **视觉卫生（严守 `theorem:studio-production-hygiene`）**：
   - 零彩色 Emoji，全部使用单色 SVG 图标 + 低饱和色点：
     - `added`：翡翠绿点 + `新增`
     - `modified`：琥珀色点 + `已改`
     - `hasUncommitted`：钴蓝点 + `未提交`（可与状态并列）
     - `deleted`：灰红删除线 + `已删`（只读提示）

### 2.3 钻入 Capability 与快捷导航
1. **能力内切换条（`@req:r193`）**：受影响子图项（`@state`/`@flow`/`@decision_table`）与「文档规则」项附带对应语义色点。
2. **文档规则页（`SpecDocCanvas`）**：存在 `touchedReqIds` 时，规则过滤条扩展为 `本次变更 (k) | 全部 | 仅文档`；从「本次变更」视角进入时默认聚焦 `本次变更 (k)`，底部提供「展开其余未改动规则」按钮；改动 `@req` 规则卡附语义左边框与 Badge。
3. **`⌘K` 与 `+ 新标签页`**：`changeScope.active && touchedSpecs.length > 0` 时，顶部置顶「本次变更」分组。
4. **URL 深链与热更新**：Canonical Deep-Link 访问变更集外规格时自动放行不白屏；文件变动 SSE / 工作区切换时同步刷新 `changeScope`。
