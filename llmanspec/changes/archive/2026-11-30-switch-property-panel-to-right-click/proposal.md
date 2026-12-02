---
depends_on: []
title: Studio 属性面板改为右键查看属性触发
branch: sdd/switch-property-panel-to-right-click
base_branch: main
base_sha: f32a40a50dbf0bd7a954d178b656eae514cd25e5
---

## Why

`llmanspec/specs/studio-web.feature` 的 `@req:r179` 要求选中节点或连线时弹出属性面板。当前实现改为右键径向菜单「查看属性」才打开面板，左键只选中图元，规格与实现不一致。

## What Changes

- 把 `@req:r179` 的触发条件从「选中」改为「右键图元后选择查看属性」。
- 面板仍贴在图元屏幕矩形旁、钳在视口内、不平移镜头、不占顶栏单槽；标题栏仍可拖动。
- 同步更新该规则下场景的 GWT 文案。

## Impact

- 影响能力：`studio-web`。
- 影响文件：`llmanspec/specs/studio-web.feature`。
- 测试：`tests/e2e/studio/run.ts` 与 `tests/e2e/studio/conflict-run.ts` 已按右键径向菜单断言属性面板。
