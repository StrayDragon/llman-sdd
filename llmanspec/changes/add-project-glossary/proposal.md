---
title: 新增项目术语表目录（llmanspec/glossary/）与无 MCP 优先的术语对齐机制
depends_on: []
needs_specs_change: true
---

# 新增项目术语表目录（`llmanspec/glossary/`）与无 MCP 优先的术语对齐机制

## 动机

在人机协同开发中，项目常会演化出专属复合概念或自造缩写（例如本仓库的 `[[引导面]]`）。若缺乏结构化词典，跨会话或派发子代理时容易发生：

- 人类被迫反复解释同一组概念边界；
- LLM 遇到似曾相识的自然语言词汇时依赖预训练先验“假懂不查”，导致改动漏面或跑偏；
- 强行把术语塞入 `llmanspec/theorems/` 会引入 OS 强锁维护摩擦并稀释高优项目定理的注意力权重。

## 草案设计边界

### 1. 存储与格式（YAML + 自动 Schema LSP 头）

- 目录定位：`llmanspec/glossary/`，与 `specs/`、`theorems/`、`changes/` 并列作为项目领域控制面资产，**不施加 OS 强锁**（走常规 Git Review，人类主导、允许 Agent 提议增补）。
- 文件粒度：按子域/主题分文件 `llmanspec/glossary/<domain>.yaml`（小项目可仅保留单一文件），校验器递归扫描并检查全局 `id` / `term` / `aliases` 唯一性。
- 自动注入与维护 `# yaml-language-server: $schema=...` 注释头，提供编辑器补全与实时校验。
- 收录纪律：**仅收录项目特有概念或自造缩写词**，避免收录已有通用认知词造成语义混淆。

### 2. 单条术语最小契约（遵循 `stable-anchor-references` 定理）

- 必填：`id`（kebab-case）、`term`（标准称呼）、`summary`（≤ 25 字极简定义，供 L0 紧凑索引使用）。
- 可选：`aliases`（别称/英文/口语简称）、`meaning`（补充详述）、`not`（易混淆排除边界，治 LLM“假懂”）、`anchors`（软导航定位线索）。
- 抗重构约束：依据项目定理 `stable-anchor-references`，`anchors` 优先指向包/目录级粗粒度边界、规格 `@req` 锚点或语义短语，禁止硬编码易碎叶子文件名；`validate` 对失效 `anchors` **仅报 `warning`**，绝不阻断重构与 CI。

### 3. 无 MCP 优先的触达策略（`AGENTS.md` + `[[术语]]` + 轻量 CLI）

- **前期不强依赖 MCP**：避免 MCP 工具 schema 的固定 token 消耗与用户手工接入成本。
- **子目录指引 + 根指针**：在 `llmanspec/glossary/AGENTS.md` 沉淀目录用途、收录边界与编写示例；在 `llmanspec/AGENTS.md` 托管引导段提醒查阅 `llmanspec/**/AGENTS.md`（兼容不自动加载子目录 `AGENTS.md` 的 Agent）。
- **显式触发记号 `[[术语]]`**：用户输入或文档使用 `[[词]]` 时作为确定性注意力开关，触发先查 `llmanspec/glossary/` 再作答；上下文已加载时裸词同样正常识别。
- **轻量 CLI 面**：提供 `llman-sdd glossary list`（输出极简 L0 紧凑表）、`glossary show <词或别名>`（展开完整 `not` 与 `anchors`）及 `glossary init` / schema 头刷新能力，并接入 `llman-sdd validate`。

### 4. 远期可选演进（暂不纳入首期实现）

- **MCP / SessionStart Hook 动态注入（可选草案）**：在支持运行时的宿主中实时编译 L0 极简词表注入首屏，实现零双写、零过期、零冷启动轮次。
- **Studio 集成（可选草案）**：在 Studio Web 工作台提供术语表浏览/搜索面板，并支持将文档与图谱说明中的 `[[术语]]` 渲染为可悬停/跳转的词条高亮。
