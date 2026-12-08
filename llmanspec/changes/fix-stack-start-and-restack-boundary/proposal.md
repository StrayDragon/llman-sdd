---
title: 修复 change start 停留在已绑定分支误走 attach 及归档自动重栈旧分叉边界计算
depends_on: []
needs_specs_change: true
---

# 修复 `change start` 停留在已绑定分支误走 attach 及归档自动重栈旧分叉边界计算

## 动机

在真实多任务栈式工作流（先依次对齐并落盘多层栈规格 → 再回到底座分支追加实现提交并 `squash` 归档）中暴露出两处高频体验缺陷：

1. **停留在已绑定前驱分支 `sdd/A` 上执行 `change start B` 误走 attach**：当前只要位于非默认分支即走 `attach` 将 `B` 错绑进 `sdd/A`，迫使用户先手工 `git switch main` 再 `change start B`。
2. **底座追加实现提交并 `squash` 归档时下游自动重栈重放已合入提交**：`executeRestackPlan` 仅在 `isAncestor(oldParentSha, childBranch)` 为真时使用 `oldParentSha`；当底座分支在子分支分叉之后又追加了新提交，`oldParentSha` 不再是子分支的祖先，导致回退到 `merge-base(childBranch, main)`，将已随 `squash` 合入 `main` 的前驱旧提交重复重放，触发虚假冲突回滚。

## 改动范围

- **`change start` 分叉判定**（`packages/core/src/change/` + `llmanspec/specs/change-branching.feature` `@req:r210`）：
  - 当当前位于非默认分支且该分支**已被另一个活跃 change 绑定**时，跳过 `attach` 捷径，直接进入常规创建与自动栈式基线解析（从唯一已绑定 `depends_on` 前驱自动栈式分叉出 `sdd/<id>`，无前驱则基于默认分支新建 `sdd/<id>`）；
  - 当当前位于未绑定任何活跃 change 的手工特性分支（如 `feat/custom`）时，保持原有 `attach` 绑定当前分支行为完全向后兼容。
- **自动重栈旧边界计算**（`packages/core/src/change/` + `llmanspec/specs/change-archive.feature` `@req:r211`）：
  - 当 `oldParentSha` 存在时，改用 `git merge-base <oldParentSha> <childBranch>` 计算子分支从旧前驱分支分叉的真实边界提交（若 `oldParentSha` 本身即祖先，`merge-base` 等价于 `oldParentSha`；若旧前驱分支后来追加了提交，`merge-base` 精准回退到真实分叉点而非 `main`），避免重放前驱提交触发虚假冲突；
  - 同步在手动 `change restack` 路径校验分叉边界逻辑一致。
- **回归测试**（`tests/integration/lifecycle.test.ts` + `tests/unit/stack.test.ts`）：
  - 新增「站在 `sdd/A` 上直接 `change start B` 自动栈式分叉 `sdd/B`」回归；
  - 新增「先全栈建 `sdd/A` → `sdd/B` 落 Specs → 回 `sdd/A` 追加实现提交 → `change archive A` 零冲突自动重栈 `sdd/B`」回归。
