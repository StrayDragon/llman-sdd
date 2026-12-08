---
title: 缩短 Studio 多分支深链与图谱锚点（低优先级，允许破坏性语法演进）
depends_on: []
needs_specs_change: true
---

# 缩短 Studio 多分支深链与图谱锚点（低优先级）

> **2026-12-08 裁决备注**：暂缓纳入 0.13.0，保留当前深链形态；待整体锚点与插件跳转方案完全想透后再重评。

## Why

当前 Studio 深链形如 `/p/<wsKey>?kind=machine&target=rN#<中文场景名>`，单条链接在特性分支与中文标题下可达 250+ 字符（`%40` 与汉字 9 字符 `%XX` 膨胀），在聊天/终端/PR 评论中冗长易折行、消耗额外 Token，且改中文标题会导致断链。

该问题当前仅影响链接观感、Token 占用与少量 Agent 评估体验，**优先级较低**；且真正设计好用可能需要破坏性扩展图方言标签（如 `@flow:<id>` 或 `@flow(<id>)`）及重写路由主键，因此暂以独立草案沉淀，不阻塞 `add-studio-agent-deeplink-helper`。

## What Changes

- **多分支/多 worktree 短工作区段**：在单 Hub 挂载多 worktree 场景下，以 `<repo>~<6位确定性短码>` 替代长分支 `wsKey`（默认分支可简写 `<repo>`），零 `%40` 编码；原 worktree 销毁后按 `<repo>` 优雅回退至默认分支并提示。
- **去中文主键的纯 ASCII 图锚点**：
  - 单图 `@req:rN` 直接用 `rN`（如 `r66`、`r161`）；
  - 多图 `@req:rN` 探索破坏性扩展轻量短标识语法（如 `@flow:<id>`、`@flow(<id>)` 或 `@state:<id>`，未显式声明时回退 `rN.1`/`rN.2`），彻底脱离中文标题，避免改标题断链与 `%XX` 膨胀；
  - 节点/边高亮改为短参数 `?f=<shortNodeId>`。
- **极简路径路由**：探索 `/p/<repo>~<hash6>/m/<graphAnchor>[?f=<id>]` 替代冗长查询串（40–55 字符，压降 80%+）。
- **定理前置核对**：纯解析与路由编码落 `packages/core`（遵守 `core-zero-io`），CLI 遵守 `cli-dual-runtime`，与 `studio-production-hygiene` 无冲突。
