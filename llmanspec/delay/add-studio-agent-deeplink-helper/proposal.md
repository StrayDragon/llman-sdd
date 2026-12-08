---
title: 提供面向 Agent 的 Studio 深链生成命令（支持按变动文件与高亮锚点拼接）
depends_on: []
needs_specs_change: true
---

# 提供面向 Agent 的 Studio 深链生成命令（支持按变动文件与高亮锚点拼接）

> **2026-12-08 裁决备注**：暂缓新增 `llman-sdd studio link` CLI 命令，也不为 Gherkin `.feature` 扩展额外语法或 ID。当前“涉及 `[[图谱标签]]` 改动时在结束语给出可点击 Studio 地址并后台启动 Studio”的需求，直接沉淀为 `[[引导面]]` skills 规则与合适场景的 hint（0.13.0 前顺手落地）；程序化精确跳转留待后续 IDE/插件能力建设时再重评。

## Why

Studio Web 已具备「分享状态」深链与内容协商机制（格式 `/p/<wsKey>?kind=...&target=...&nest=...&focus=...`），能直接打开并高亮指定图谱或节点。但当前 Agent 在改完规格/图谱并启动 Studio 后，无法通过一条轻量 CLI 命令直接拿到活 Hub 地址、工作区 `wsKey` 与各变动图的精确高亮深链，只能回复首页 `http://127.0.0.1:4710/`，迫使人类手动翻找变动图。

## What Changes

- **新增 CLI 只读命令 `llman-sdd studio link`**（`apps/cli/` + `packages/core/src/studio/` 纯 URL 拼接复用）：
  - 自动探测本地活 Hub（复用 `resolveLiveHub` / `defaultHubFilePath`）与当前工作区 `wsKey`；
  - 支持按目标生成单条深链：`llman-sdd studio link <capability|machineKey> [--focus <nodeId|edgeId>]`；
  - 支持批量模式：`llman-sdd studio link --changed`（自动基于当前分支 `merge-base..HEAD` 扫描变动的 `.feature` 与图谱，按变动文件与图谱清单输出可直接点击的高亮深链，兼容 `human` / `toon` / `--json`）；
  - 当 Hub 未运行时，可按默认回环地址输出候选链接并附 `[hint]` 提示启动 `llman-sdd studio open` / `serve`。
- **同步技能指引**：在 `llman-sdd-studio` 与 `llman-sdd-specs` 中将 `llman-sdd studio link --changed` 接入汇报与人类确认环节。
- **定理前置核对**：纯 URL 拼接落 `packages/core`（遵守 `core-zero-io`），Hub 探测与 CLI 入口遵守 `cli-dual-runtime`，与 `studio-production-hygiene` 无冲突。
