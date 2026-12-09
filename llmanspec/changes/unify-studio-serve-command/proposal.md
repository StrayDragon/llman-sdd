---
depends_on: []
title: 统一 studio serve 命令面并重写引导面
---

## Why

`llman-sdd studio open` 与 `studio serve` 启动同一条 Hub 链路，形成一对语义重叠的命令：`open` 复用活 Hub、可选打开浏览器，`--no-open` 时又自动后台拉起 Hub 并退出 0。一条命令兼两种进程模型让 Agent 无法稳定判断该跑哪条；引导面把 `studio open --no-open` 写成 Agent 的收尾义务，导致 Agent 在人类未要求预览时也启动 Hub。

自动后台模式放大运维风险：`findAvailablePort` 在 4710 起 25 个端口内静默换端口，重复启动形成多实例；后启动者覆盖 `~/.llman-sdd/studio-hub.json`，`studio stop` 只能停最后一个，孤儿进程残留。

## What Changes

- 命令面收敛为 `llman-sdd studio serve [--open]`：恒前台常驻，缺省不打开浏览器，`--open` 显式打开；删除 `studio open`、`--no-open`、`--foreground` 与自动后台拉起。
- `serve` 启动前探测 `~/.llman-sdd/studio-hub.json` 与 `/api/health`：已有活 Hub 时打印现有 URL 与 `studio stop` 提示并退出 1。
- 引导面去掉「Agent 收尾前必须拉起 Studio」义务；Agent 不再负责获取 `<base>`，深链由人类启动后提供。
- 同步重写 `studio-hub`（r144）、`studio-negotiation`（r170）、`skills-distribution`（r66/r175）规格，并刷新相关测试与 golden 基线。

## Impact

- 破坏性：依赖 `studio open --no-open` 后台启动的脚本与文档必须改为人类显式运行 `studio serve --open`。
- 人类习惯：`studio open` 改为 `studio serve --open`。
