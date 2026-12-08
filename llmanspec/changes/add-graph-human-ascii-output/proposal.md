---
title: 为 llman-sdd graph 新增 --output human|code 终端 ASCII 渲染模式
depends_on: [unify-llmanspec-subdir-agents]
needs_specs_change: true
---

# 为 `llman-sdd graph` 新增 `--output human|code` 终端 ASCII 渲染模式

## 动机

当前 `llman-sdd graph` 仅输出原始 Mermaid 源码（`flowchart TD`），便于复制到 Markdown / Mermaid 渲染器或给脚本/Agent 消费，但在终端中直接面向人类快速巡检 change 依赖拓扑时不够直观。为 `llman-sdd graph` 引入与 `llman-sdd list` 风格对齐的 `--output <mode>` 选项（支持 `code` / `human`），可在保持默认向后兼容的前提下，让人类在 CLI 直接阅读清晰的终端框线图。

## 草案范围

- **CLI 选项与默认向后兼容**（`apps/cli/`）：
  - 为 `llman-sdd graph` 新增 `--output <mode>` 选项，合法值为 `code`（默认）与 `human`；
  - 默认（不传 `--output` 或传 `--output code`）维持现有行为不变，直接输出 Mermaid 源码，确保既有脚本、测试与 Agent 调用零破坏；
  - 传入非法 `--output` 值时输出明确错误并以退出码 `2` 退出。
- **终端 ASCII / Unicode 渲染引擎**（`packages/core/`）：
  - 引入纯 TypeScript、零 DOM 依赖、全同步渲染的 `beautiful-mermaid`（`renderMermaidAscii`），将现有 `graphMermaid` 产出的 Mermaid 文本直接渲染为终端框线图；
  - 覆盖单连通分量、多连通分量（`subgraph`）、`missing` 缺失节点与空图场景，确认 `beautiful-mermaid` 渲染输出美观且无异常报错（必要时对 `classDef` 等纯样式行做轻度清洗再送入 ASCII 渲染器）。
- **规格与测试补齐**：
  - 在 `llmanspec/specs/` 对应规格（`cli-output`）补充 `--output human|code` 的合约场景；
  - 补充单测、BDD 与双运行时/二进制冒烟验证。

## 定理前置核对

- `core-zero-io`：`beautiful-mermaid` 为纯内存同步计算，零 DOM / 零文件系统 / 零墙钟依赖，可在 `packages/core/` 安全调用。
- `cli-dual-runtime`：不引入任何 `Bun.*` API，须通过 Bun 与 Node 24 双运行时及打包构建验证。
- `stable-anchor-references`：控制面资产仅指向包边界与 `llman-sdd graph` 稳定 CLI 入口。
