---
title: 按项目 locale 统一 CLI 引导面语义提示语言与术语口径
depends_on: [add-graph-human-ascii-output]
needs_specs_change: true
---

# 按项目 `locale` 统一 CLI `[[引导面]]` 语义提示语言与术语口径

## 动机

当前 CLI 的事件驱动 `[hint]` 动态提示已统一切换为中文并使用「项目定理」口径，但部分属于 `[[引导面]]` 的高优先级语义提示（如 `theorem list` 输出的 `notice` 只读声明、非 TTY 定理写命令拒答升级提示等）仍硬编码为英文并沿用旧称 `Human Theorems`，导致同一条 CLI 输出中 stdout 与 stderr 出现中英割裂与术语不一致。

## 草案范围与边界

- **纳入统一的范围（属于 `[[引导面]]` 的语义约束与升级提示）**：
  - `theorem list` 的只读与冲突升级声明（`notice` 字段与 human 头部提示）；
  - 非交互 TTY 调用定理写命令时的拒答与人类升级指引；
  - 其余面向 Agent/人类的约束类 CLI 语义提示与 `[hint]` 文案（位于 `packages/core/src/hints/` 与 `apps/cli/src/` 相关命令入口）。
- **保持英文的范围（不盲目汉化，维持稳定机器契约与低维护成本）**：
  - 机器输出字段键名（`stateCode`、`items`、`ok`、`filePath`、`id` 等）、状态码与结构枚举；
  - 常规 CLI `--help` 与底层技术校验日志。
- **实现策略**：
  - 按 `llmanspec/config.yaml` 的 `locale`（如 `zh-Hans` 输出中文并统一使用「项目定理（人类维护，只读）」口径，默认/其他回退英文）渲染语义引导提示；
  - 同步更新 `llmanspec/specs/` 中受影响的合约断言（如 `theorem-guard`、`cli-surface` 相关 `@req`）与单测/BDD 基线。

## 优先级

低（延后排期，不阻塞当前主线）。
