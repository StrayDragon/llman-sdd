---
depends_on: []
title: "Studio 世界线降噪：合并属性提交、去重同步快照与显式切 head 确认"
branch: sdd/reduce-studio-worldline-noise
base_branch: main
base_sha: 4f3971b273ee54be185db2e6dbd2fe1a75539011
---

# Studio 世界线降噪：合并属性提交、去重同步快照与显式切 head 确认

## Why

用户反馈 Studio 世界线干扰大。属性面板每按一次键就追加一格世界线；每次文件过期且有语义差就追加「刚才在画布上的版本」；点击卡片直接切 head，误触后画布立即回退。

本机草稿 `.llman-sdd/studio/states/workspace-draft.json` 共 39 格：15 格同步快照、13 格「更新节点属性」、2 格「更新转移属性」。噪声占 30/39。属性面板逐键提交与重复快照是主因。

## What Changes

1. **属性面板本地草稿**：文本字段 `onChange` 只更新本地值；blur 或 600ms 空闲防抖后聚合提交一次。同一连续输入窗口只产生一格世界线。
2. **注释字段分类**：节点 `summary`/`bind`/`done`/`actor` 与边 `action`/`actor`/`meta` 标记为 annotation；提交只含注释字段时世界线条目带 `annotation: true`。Diff、同步与 UI 复用同一分类。
3. **同步快照去重**：`snapshotBeforeSync` 在 head 快照与当前 IR 语义等价时复用 head 条目，不追加；同步面板关闭时调用 `closeSyncSnapshot`。
4. **切 head 显式二次确认**：世界线卡片不再整卡切换；「切到此节点」按钮在按钮旁弹出应用内确认浮层，智能避让视口边缘，展示目标条目完整信息与 Diff 计数；确认后切换并清除对比，取消零改动。
5. **世界线加载/保存回收**：bootstrap 载入后与保存前调用 `pruneStudioTimelines(doc, nowIso, timeZone, 30)`；服务端写盘兜底执行。
6. **规格更新**：新增 `studio-core` r194/r195 与 `studio-web` r196/r197/r198；调整 r165/r185 的快照措辞。

## Capabilities

### Modified Capabilities

- `studio-core`：世界线条目注释标记、注释字段分类、同步快照去重与释放、回收纯域 helper。
- `studio-web`：属性面板本地草稿与聚合提交、切 head 二次确认、加载/保存回收。

## Impact

- 纯域：`packages/core/src/studio/model.ts`、`store.ts`、`diff.ts`、`sync.ts`、`time.ts`、`index.ts`。
- Web：`apps/studio/src/store/studioStore.ts`、`components/MachinePropertyPanel.tsx`、`components/WorldlineDrawer.tsx`、新增确认浮层锚点 helper、Tab 切换 flush。
- 服务端：`apps/cli/src/studio-server/server.ts` 写盘前回收。
- 规格与测试：`llmanspec/specs/studio-core.feature`、`studio-web.feature`、BDD steps、unit/e2e。
- 无持久化字段迁移：`TimelineEntry.annotation` 可选，旧条目按非注释处理。回收会删除 30 日外且不在 head 祖先链上的分叉；这是本地草稿行为，不改 `llmanspec/specs/`。
