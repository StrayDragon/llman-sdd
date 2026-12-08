---
depends_on: []
title: 统一 llmanspec/ 受控子目录 AGENTS.md 注入面与一致性注册门禁
needs_specs_change: true
---

# 统一 `llmanspec/` 受控子目录 `AGENTS.md` 注入面与一致性注册门禁

## 动机

随着 `llmanspec/` 下受控资产目录逐步演进（`changes/`、`glossary/`、`specs/`、`theorems/`），当前仅有 `llmanspec/AGENTS.md` 与 `llmanspec/glossary/AGENTS.md` 具备局部引导说明。当外部用户项目使用不同 Coding Agent（含支持目录级 `AGENTS.md` 自动加载或按需查阅的 Agent）进入 `specs/`、`changes/`、`theorems/` 时，缺乏一致的就地概念解释与行为红线指引；同时未来新增受控子目录时也容易遗漏配套的 `AGENTS.md` 注入面。

## 提案范围与规则设计

### 1. 受控子目录注册表（SSOT）
在 `packages/core/` 建立单一受控子目录清单（`changes`、`glossary`、`specs`、`theorems`），统一管理每个子目录的：
- 概念定位与适用场景（1–2 句直白解释，零历史墓碑）；
- 目录级编写纪律、红线边界与常用 `llman-sdd` 命令入口；
- 对应模板资源（`packages/core/templates/<locale>/subdir-agents/<dir>.md` 或等价目录布局），均以 `<!-- LLMANSPEC:START/END -->` 托管块方式幂等写入与刷新，保留用户在托管块外的自定义补充。

### 2. 各受控子目录 `AGENTS.md` 职责分工
| 子目录 | 面向 Agent 的核心说明与边界 |
| --- | --- |
| `llmanspec/specs/AGENTS.md` | 活行为合约定位、受控规格标签（图谱标签 `@state`/`@flow`/`@decision_table`/`@nodes` 与锚点标签 `@req:rN`）、先图后码确认门、禁止默认分支直接改写、`validate --specs` 与 `studio validate --specs` |
| `llmanspec/changes/AGENTS.md` | 轻量规划与依赖队列定位、仅用于跨会话备忘与多任务 DAG、约定 `sdd/` 分支前缀、自由表达工作区、`change new / start / restack / archive` 边界（收口不写入 `tasks.md`） |
| `llmanspec/glossary/AGENTS.md` | 项目特有术语与自造缩写定位、`[[术语]]` 字面形态、`not` 排歧边界、软锚点仅 Warning 原则、`glossary list / show / check / init` |
| `llmanspec/theorems/AGENTS.md` | 人类独占维护的最高优先级只读硬不变量红线、严禁修改/删除/绕过、冲突立即停机协议、`theorem list / show / check`；须与 `theorem check` 扫描规则兼容（仅识别 `.yaml`/`.yml`，绝不将 `AGENTS.md` 误判为遗留/非法定理文件，且对已强锁目录须优雅跳过不报错） |

### 3. 初始化与刷新机制
- `llman-sdd init [--update]` 为已存在或默认创建的受控子目录（如 `specs/`、`changes/`）自动生成/刷新对应 `AGENTS.md` 托管块；可选目录（`glossary/`、`theorems/`）在对应目录存在或其专属初始化（`glossary init` / `theorem init`）时一并生成/刷新，不空建无用目录。
- 根托管段 `llmanspec/AGENTS.md` 保持精简，统一指向各子目录 `llmanspec/**/AGENTS.md`，避免同一套细则在多处模板重复铺陈。

### 4. 一致性门禁（防止未来新增子目录遗漏）
- 纳入 `tests/unit/` 模板与结构奇偶门禁：受控子目录注册表中的每一项 **MUST** 拥有对应的 `zh-Hans` 模板、通过托管块渲染测试与非墓碑/稳定锚点校验，确保未来在 `llmanspec/` 下新增受控目录时强制配套子目录 `AGENTS.md` 注入面。

### 5. `[[引导面]]` Studio 结束语观测规则（顺手补齐）
- 在 `llman-sdd-specs` 与 `llman-sdd-studio` 技能模板及对应引导中固化规则：凡涉及 `[[图谱标签]]`（`@state`/`@flow`/`@decision_table`/`@nodes`）的新增或修改，Agent 在向人类汇报/结束语前须确认后台已拉起 Studio（复用活 Hub 或 `llman-sdd studio open --no-open`），并在结束语中拼接并附上可直接点击的目标图 Studio 地址，方便人类观测与及时 review。

## 定理前置核对

- `core-zero-io`：受控子目录注册表与模板渲染纯逻辑落 `packages/core/src/`，所有读写经 `InitIo` / `FsPort` 注入。
- `cli-dual-runtime`：CLI 仅做编排，零 `Bun.*` 调用。
- `stable-anchor-references`：全部子目录 `AGENTS.md` 模板仅指向包/目录边界、稳定 CLI 命令或 `@req` 锚点，严禁硬编码内部源码叶子文件名；且面向外部用户项目保持通用（不硬编码本仓专属定理 id 或本仓专属术语）。
- `llmanspec/theorems/` 不可变原则：实施时严禁修改或解锁本仓现有定理 `.yaml` 文件；`theorems/AGENTS.md` 写入逻辑须妥善处理目录只读或锁态保护。
