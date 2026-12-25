<div align="center">
  <img src="docs/assets/logo.svg" alt="logo" width="10%">

# llman-sdd

[![CI](https://github.com/StrayDragon/llman-sdd/actions/workflows/ci.yml/badge.svg?style=flat-square)](https://github.com/StrayDragon/llman-sdd/actions/workflows/ci.yml)
[![NPM](https://img.shields.io/badge/npm-@llman--sdd%2F*-cb3837?style=flat-square)](https://www.npmjs.com/org/llman-sdd)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square)](LICENSE)

**s**pec-**d**riven development —— agent 管判断，CLI 管机械，git 管生命周期

前身：Rust 版 [llman](https://github.com/StrayDragon/llman) 的 sdd 子命令，现以 TypeScript + Bun 重写（支持 Bun `>= 1.4` 与 Node `>= 24` 双运行时）。

</div>

---

llman-sdd 是一套面向 AI 协同编码的**轻量规格与工程控制面（SDD）工作流**：**项目定理守底线，高层图谱对齐意图，代码与常规测试承载细节**。日常小改动直接编码并以常规测试验收；遇到复杂状态流转或多阶段业务主干时，主动用原生 Gherkin 0 步图方言（`@state` / `@flow` / `@nodes` + `引用` 子图）在本地 **Studio Web 工作台**经人类确认主干与下钻粒度后再实施。

本仓库自举（dogfooding：用 llman-sdd 开发 llman-sdd 自身），[llmanspec/](llmanspec/) 就是它自身的行为合约——工具的可信度由它自己证明。

## 快速上手

安装后（见下文「[安装](#安装)」），在你的项目根目录运行：

```bash
llman-sdd init    # 生成 llmanspec/ + llmanspec/AGENTS.md 托管块 + 5 个领域技能
```

日常清晰的小改动不需要创建 change 目录，先核对项目定理（`llman-sdd theorem list`），再直接编码并以常规测试验证即可；涉及复杂状态/主流程或需要跨会话、多任务依赖规划的中大型改动，按需结合分层图谱与 `llman-sdd-change` 推进：

```mermaid
sequenceDiagram
    participant you as 你
    participant agent as AI agent
    participant cli as llman-sdd CLI

    you->>agent: 加个功能比如结账风控状态流
    agent->>cli: theorem list（写前核对全量项目定理）
    agent-->>you: 顶层 @state/@flow 主图与子图清单（Studio 可视化预览）
    you->>agent: 确认主干与下钻粒度，动手
    agent->>agent: 自由探索/写码 → 常规测试 → 门禁修复
    agent->>cli: validate --check --strict（输出中文 [hint] 引导）
    agent->>agent: /llman-sdd-review（独立只读裁判穿透核查定理与门禁）
    you->>agent: 确认收口
    agent->>cli: change archive <id>（按需合并与归档）
```

你只负责两件事：**把握方向** 和 在**关键节点拍板**

- 概念说明、最高优先级项目定理（写前先扫全量紧凑索引 + 冲突停机）、协作准则与 `[hint]` 信号约定收敛在 `llmanspec/AGENTS.md` 托管块中；
- 具体操作由领域技能按需加载，机械校验全部由 CLI 与自动化门禁承担；

## 5 个正交领域技能

`llman-sdd init` 会在 `.agents/skills/` 渲染以下 5 个精简高内聚领域技能包（并保留你自己的非 `llman-sdd-` 自定义技能）：

| 领域技能                                                           | 职责                                                           | 嵌套按需手册                                               |
| ------------------------------------------------------------------ | -------------------------------------------------------------- | ---------------------------------------------------------- |
| [llman-sdd-specs](.agents/skills/llman-sdd-specs/SKILL.md)         | 高层行为锚点、主动分层 `@state`/`@flow` 与子图下钻人类确认     | `references/graph-dsl.md`、`playbooks/{doctor,compact}.md` |
| [llman-sdd-studio](.agents/skills/llman-sdd-studio/SKILL.md)       | Studio 可视化审阅、深链直跳汇报、评论修订与代码漂移对账        | `playbooks/{onboard,collab,drift}.md`                      |
| [llman-sdd-change](.agents/skills/llman-sdd-change/SKILL.md)       | 规划前定理核对、多任务依赖规划、自由变化量工作区与归档收口     | `playbooks/{draft,archive}.md`                             |
| [llman-sdd-review](.agents/skills/llman-sdd-review/SKILL.md)       | **独立只读裁判**：首要严审项目定理语义违背、真实门禁与收敛控制 | —                                                          |
| [llman-sdd-autopilot](.agents/skills/llman-sdd-autopilot/SKILL.md) | 仅手动触发：完成全量定理预检后的受控自治闭环                   | —                                                          |

## 规格与图方言长什么样

一个能力一个 `.feature` 文件，放在 `llmanspec/specs/`。需求写在 `规则:` 块里，块头 `@req:<id>` 是唯一句柄（`rN`）；块内嵌套的 `场景:`（假如 / 当 / 那么）绑定测试代码真跑——**规格即测试**。

图方言同样内嵌在 `规则:` 块中，只认 4 个白名单标签（`@state`、`@flow`、`@nodes`、`@decision_table`）、zh-Hans 中文列名与 **0 步骤** `场景大纲:`：

```gherkin
# language: zh-CN
# purpose: 示例能力

功能: order-payment

  @req:r1
  规则: 支付状态流转
    支付单按校验后事件流转。

    @state
    场景大纲: 支付主状态机
      例子:
        | 当前   | 触发 | 目标   |
        | 待支付 | 扣款 | 已支付 |
        | 已支付 | 退款 | 已退款 |

    场景: 扣款成功流转至已支付
      假如 一笔待支付订单
      当 执行扣款
      那么 状态变为已支付
```

源码轻标注与全仓需求坐标完全统一：

- 规格内需求句柄：`@req:rN`
- 源码锚点注释：`@llmanspec:req:rN` 或 `@llmanspec:req:rN#<场景名>`（含空格写成 `@llmanspec:req:rN#"带空格 场景"`）
- 校验：`llman-sdd spec transitions` 查看图门禁规则，`llman-sdd validate --specs --strict` 与 `llman-sdd studio validate --specs` 校验结构与拓扑。

## Studio Web 工作台与人机协商

```bash
llman-sdd studio serve --open  # 前台启动本地 Hub 并打开浏览器工作台（默认 127.0.0.1:4710，npm 包内置前端产物）
llman-sdd studio validate  # 校验本地草稿或从 specs 抽取的状态机/流程图
llman-sdd studio drift     # 0-Token 离线 Runtime Trace 对账与 @llmanspec: 最小影响切片
llman-sdd studio mcp       # 启动 Studio MCP 桥接服务
```

- **单实例多工作区 Hub**：基于 Hono + `@hono/node-server` + React + `@xyflow/react` + XState v6，支持主视图排他领域分组、世界线历史与分支对比、多级嵌套下钻、`?` 快捷键速查与单步推演。
- **人机同链内容协商**：Deep-Link `/p/:wsKey/*` 对浏览器返回完整 SPA，对 Agent HTTP 客户端默认返回精简 Markdown（`?format=json` 返回结构化 JSON）。
- **零静默覆写**：人类在画布上的改图先落本地草稿（`.llman-sdd/studio/states/`），经 `studio diff` / `studio prompt` 与 Agent 协商后，仅可在非默认分支通过 `studio apply` 写回 `.feature`。

## 项目定理（人类维护的只读硬不变量）

当项目需要沉淀不可被 AI 擅自修改的高杠杆底线（如架构边界、安全红线、零静默覆写）时，可在 `llmanspec/theorems/**/<id>.yaml` 定义结构化 YAML 项目定理并施加跨平台 OS 原生强锁（Linux `chattr +i` / macOS `chflags schg` / Windows `icacls`）：

- **写前全量紧凑索引与后置严守**：`llman-sdd theorem list` 缺省输出低 Token 的全量紧凑索引表（覆盖路径 glob 之外的语义约束，传 `--full` 查看全文，按需用 `--for <path>` / `--changed` 过滤）；`llman-sdd theorem check` 由 `validate --check` 与 `change archive` 自动守卫，失败时向 stderr 输出违背定理详情与中文 `[hint] fix:` 阻断指引；遇 `severity: hard` 冲突时 Agent 必须停机交由人类裁决。
- **人类专属交互写入**：`llman-sdd theorem add` / `edit` / `remove` / `lock` / `unlock` 强制校验 TTY 并采用原子事务编辑，无任何非交互绕过开关。

## 一个 change 的 git 一生

change 不是静态文件夹，而是一条受门禁守护的 git 分支：

```mermaid
gitGraph
    commit id: "main"
    branch sdd/add-dark-mode
    checkout sdd/add-dark-mode
    commit id: "change start: 绑定分支"
    commit id: "specs 落地 · 实现 · 测试"
    commit id: "validate --check & 独立 review"
    checkout main
    merge sdd/add-dark-mode id: "change archive: 合并与归档"
```

`change start` 创建 `sdd/<id>` 分支（并行多任务支持 `--worktree`），并把 `branch` / `base_branch` / `base_sha` 写入 `proposal.md` frontmatter。收口统一由 `llman-sdd change archive` 执行合并、规格落地校验、`specs.check_command` + 可选 `specs.check_dangling_bdd_command` + `theorem check` 守卫以及归档提交。历史归档可用顶层 `llman-sdd freeze` / `thaw` 经 `.gitignore` 过滤后打包进 `.7z` 冷备。

## 安装与升级

- **npm / Bun 包**（推荐）：`bun add -g @llman-sdd/cli` 或 `npm install -g @llman-sdd/cli`；入口 shebang 为 `#!/usr/bin/env bun`，运行需 PATH 具备 Bun `>= 1.4.0`。
- **源码直跑**：`git clone https://github.com/StrayDragon/llman-sdd.git && cd llman-sdd`，`bun install --frozen-lockfile`，`node apps/cli/src/main.ts --version`；兼容 Node `>= 24` 与 Bun `>= 1.4`。
- **本地二进制（可选）**：`bun run build` 生成 `apps/cli/dist/llman-sdd`，不随 Release 分发。
- **开发跟随（贡献者）**：`bun run link`，PATH symlink 直指 `apps/cli/src/main.ts`，改码即时生效。

从更早版本渐进升级至最新：

- 在线阅读迁移文档 & 一键升级提示词：[migrations/](migrations/)
- 直接使用命令行迁移参考：`llman-sdd project migrate prompt --from-version ... --to-version ...`

## 工程细节

- **契约**：结构化结果走 stdout，进度与统一中文 `[hint] next:` / `[hint] fix:` 提示走 stderr。`--json` / `--compact-json` 保持 stdout 100% 纯净。
- **输出格式**：报告型命令缺省 TOON，`--output` 可切 `toon`、`json`、`compact-json`、`human`。
- **`.uncomment.toml` 协同**：若项目使用 `polylint/uncomment` 清理注释，`llman-sdd init --update` 会幂等保护 `@llmanspec:` 与 `LLMANSPEC:` 标记不被误删。
- **本仓门禁**：`bun run qa` 与 CI 等价——聚合 `typecheck`、`lint`、`format:check`、`check:hygiene`、全量 `bun test`、skills 渲染基线门、pending 门、dangling-BDD 门、schema 漂移门、`check:comments`、`check:theorems` 与 Playwright 真实浏览器门（`qa-studio-e2e`）；默认静默，排障使用 `QA_VERBOSE=1 bun run qa`。预提交钩子由 `lefthook` 承担。

## 文档

- [llmanspec/specs/](llmanspec/specs/) —— 本仓自身的行为合约（27 个 DDD 有界上下文 capability）
- [.agents/skills/](.agents/skills/) —— 领域技能的渲染产物；模板在 [packages/core/templates](packages/core/templates)
- [llmanspec/AGENTS.md](llmanspec/AGENTS.md) —— 项目规则、技术栈与协作规范
- [CHANGELOG.md](CHANGELOG.md) —— 版本历史与破坏性变更说明
- [migrations/](migrations/) —— 迁移手册与 Agent 升级提示词
- [AGENTS.md](AGENTS.md) —— 工作区速览

## 许可证

MIT
