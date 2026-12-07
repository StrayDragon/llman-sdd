---
title: 修复 Studio 展开容器宏连线遮挡悬空、图例计数失真并支持 Alt+左键独显筛选
depends_on: []
needs_specs_change: true
---

# 修复 Studio 展开容器宏连线遮挡悬空、图例计数失真并支持 Alt+左键独显筛选

## Why

在 Studio 实际查看分支变更（`本次变更 (2)` + 展开复合能力容器）时发现三处直接影响阅读与筛选体验的问题：

1. **展开容器跨能力宏连线遮挡与悬空**：右侧能力指向左侧展开容器的跨能力宏连线（如 `theorem-guard → skills-distribution`）位于 `zIndex: 0`，被展开容器（`zIndex: 4`）遮住主干且未避开展开后的动态容器尺寸，导致容器左侧探出悬空虚线箭头，拖动容器时箭头脱离锚点悬浮在空白画布上。
2. **左下角图例计数与当前画布失真**：`BottomChrome.tsx` 直接统计全仓未按 `本次变更` 作用域过滤的 `specs`（如显示 `状态机 0 | 流程图 0 | 决策表 0 | 规则 21 | 复合 6`），既未随当前可见作用域同步，也未反映复合能力内部的状态机/流程图/决策表数量。
3. **图例筛选缺少「独显（Solo）」手势**：目前点击图例只能逐项隐藏，想单独高亮某一类时被迫逐个关闭其余 4 项；缺少类似 `Alt + 悬停` 的 `Alt + 左键` 独显（Solo）以及可选点击模式切换。

## What Changes

- **宏连线避障与层级修复**（`apps/studio/src/components/StateMachineCanvas.tsx` L2563–L2615 及避障路由层）：
  - 确保跨能力宏连线在节点展开为复合容器后，使用展开后的真实容器宽高计算锚点与避障路径，避免穿模遮挡与拖动悬空。
- **图例计数按当前可见作用域与实际图形态同步**（`apps/studio/src/components/BottomChrome.tsx` L138–L154）：
  - 与 `projectMacroSpecsForChangeScope` / 当前 Forest 视图的 `visibleSpecs` 保持一致；合理统计当前可见能力及展开/包含的状态机、流程图、决策表数量，不再出现满屏流程图却显示 `0` 的误导。
- **图例筛选增加 `Alt + 左键` 独显（Solo）与清晰切换**（`apps/studio/src/components/BottomChrome.tsx` L165–L190 与 `studioStore`）：
  - 保留普通左键逐项切换显示/隐藏；
  - 新增 `Alt + 左键` 单独显示目标类型（再次 `Alt + 左键` 恢复全显），并评估提供显式点击模式切换（点击隐藏 / 点击独显）与 hover 提示。
- **定理前置核对**：与 `studio-production-hygiene`、`core-zero-io`、`cli-dual-runtime` 均无冲突。
