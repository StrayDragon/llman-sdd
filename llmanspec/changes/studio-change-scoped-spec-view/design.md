# Design: Studio 变更分支感知的规格过滤与专属变更视图

## 1. 基准分支探测与变更范围计算（复用既有 SSOT）

严禁硬编码 `main`/`master` 或自创第二套分支解析逻辑；服务端必须复用项目既有 `base_branch` 解析序（与 `llmanspec/AGENTS.md` 一致）：

```text
当前分支绑定的活跃 change frontmatter `base_branch`
  → `git config branch.<current>.base` / 本地 upstream
  → `git config init.defaultBranch`
  → 本地 `main` → 本地 `master` → `origin/HEAD`
```

### 1.1 只读 Diff 计算路径
1. 判断当前 `HEAD` 是否为非默认分支（`currentBranch !== defaultBranch`），并检查是否存在挂接该分支的活跃 change（`boundChangeId`）。
2. 计算受影响的 `llmanspec/specs/**/*.feature` 集合，合并两路信号：
   - **已提交分支差**：当 `currentBranch !== baseBranch` 时，执行只读 `git merge-base <baseBranch> HEAD` 与 `git diff --name-status <mergeBase>...HEAD -- llmanspec/specs/`；
   - **工作区未提交差**：执行 `git status --porcelain -- llmanspec/specs/`（标记 `hasUncommitted: true`），覆盖正在编辑尚未 commit 的场景（包括在任意分支临时预览未提交修改）。
3. **细粒度 `@req` 与图谱锚点提取（纯域函数）**：
   - 对受影响的 `.feature` 文件，对比 `<mergeBase>` 版本与当前工作区版本解析后的规则/图 IR，精确计算 `touchedReqIds` 与 `touchedGraphIds`（区分 `added` / `modified`），让前端不仅能过滤到文件级，还能直接高亮本次动的具体 `@req` 和状态机/流程图！
4. 当处于默认分支且无任何未提交 specs 改动时，`changeScope.active = false`，Studio 零干扰退回全量主视图。

### 1.2 Zod 契约草案（`packages/core/src/studio/contracts.ts`）

```ts
export const StudioTouchedSpecSchema = z.object({
  capId: z.string(),
  status: z.enum(['added', 'modified', 'deleted']),
  hasUncommitted: z.boolean(),
  touchedReqIds: z.array(z.string()),
  touchedGraphIds: z.array(z.string()),
});

export const StudioChangeScopeSchema = z.object({
  active: z.boolean(),
  branch: z.string().nullable(),
  baseBranch: z.string().nullable(),
  mergeBaseSha: z.string().nullable(),
  boundChangeId: z.string().nullable(),
  touchedSpecs: z.array(StudioTouchedSpecSchema),
});
```

## 2. 两种 UI 形态对比与融合推荐

| 维度 | 方案 A：独立「本次变更」专属 Tab（过滤主视图延伸） | 方案 B：主视图内快捷过滤开关 + 语义 Badge | **推荐：A + B 融合方案** |
| --- | --- | --- | --- |
| **首屏降噪** | 极佳：打开直接只看本次动过的 N 个 capability 与图 | 一般：需手动点击开关才能滤掉无关规格 | **极佳**：`changeScope.active` 且存在改动时，默认选中「本次变更 (N)」分段 Tab，一键切「全部规格 (M)」 |
| **上下文保留** | 需切回主视图看跨 capability 全局关系 | 极佳：在全量树中也能一眼看到谁被改了 | **极佳**：切回「全部规格」时保留语义色点与轻量 Badge，全局与局部视角无缝衔接 |
| **视觉克制（六真言）** | 放在左侧导航区顶部，不占用顶栏中轴单槽 | 同上，需防 Badge 过多产生视觉噪音 | 严守无彩色 Emoji、低饱和度语义色点 + 极简文字 Badge（`新增` 绿 / `已改` 琥珀 / `未提交` 蓝） |

### 2.1 交互细节与视觉规范
1. **导航区分段切换器**（置于能力列表顶部，不占顶栏浮条槽位）：
   - 当 `changeScope.active === true` 且 `touchedSpecs.length > 0`：显示 `[ 本次变更 (N) | 全部规格 (M) ]`，并默认激活「本次变更」；
   - 上方附一行极简上下文条：分支名（如 `sdd/rewrite-human-theorems`）+ 对比基准（`vs main`）+ 若绑定 change 则显示 change 标题；
   - 若处于非默认分支但尚未触及任何 `.feature`（`touchedSpecs.length === 0`）：默认留在「全部规格」，仅在分支条显示 `本次分支尚无规格变动`。
2. **变更图谱快捷入口**：
   - 在「本次变更」视图内，把 `touchedGraphIds`（例如本次新增的 `r161` / `r189` / `r190`）直接分组置顶展示，用户点开 Studio 后 1 次点击即可进入画布审查新图，无需先展开 capability 再在规则列表中翻找。
3. **语义色点与 Badge（零 Emoji，遵守 `theorem:studio-production-hygiene`）**：
   - `added`：柔和翡翠绿点 + `新增`
   - `modified`：柔和琥珀色点 + `已改`
   - `hasUncommitted`：柔和钴蓝点 + `未提交`（可与 `新增`/`已改` 合并展示为 `已改 · 未提交`）
   - `deleted`：柔和灰红删除线 + `已删`（只读提示，不提供画布编辑）
4. **URL / 深链兼容**：
   - 过滤状态仅影响本地导航展示，不改变现有 Canonical Deep-Link `/p/:wsKey/...` 协议；若用户通过深链直达某张不在变更集内的规格图，自动回退展开该能力或切换为「全部规格」避免空白页。

## 3. 待后续排期确认的开放项

1. 「本次变更」视图下，能力内部是**仅显示被触及的 `@req` 与图**（默认折叠未改动规则，提供「展开其余未改动规则」按钮），还是显示该能力下全部规则仅做高亮？推荐前者（默认折叠未改规则，一键展开），进一步压缩审阅噪音。
2. 是否需要为「本次变更」视图提供快捷键盘切换（如 `⌘K` 中优先置顶 `touchedSpecs` 命中项或增加 `changed` 过滤词）？
