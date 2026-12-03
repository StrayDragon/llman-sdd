---
depends_on: []
title: 统一需求引用坐标系、精简图方言与补齐校验门禁
needs_specs_change: true
branch: sdd/unify-req-ref-and-clean-graph-dsl
base_branch: main
base_sha: 759835af918b5faec42e41db17e99d7f8c1d1b52
---

# 统一需求引用坐标系、精简图方言与补齐校验门禁

## Why

临近 0.12.0 复核图方言、Studio 主键与漂移锚点概念时，暴露出三类影响用户心智、维护成本与 Agent token 消耗的割裂问题：

1. **寻址坐标分裂为三套**：spec 内使用 `@req:rN[#场景名]`，内部 `machineKey` 拼接了易变的 `capability/reqId/scenarioName`（目录布局 `capability` 含 `/` 会拆错位，移动/改名 `.feature` 会孤立 Studio 状态），源码漂移注释又另造了 `@llmanspec:machine:<machineKey>` 与裸 `@llmanspec:<reqId>`（既不通用，又在场景名含空格时被截断）。
2. **`@nodes` 的 `落地锚点`（`bind`）列制造双向冗余与概念撞词**：它只被当作不校验的自由文本透传，容易随重构腐烂，且与源码注释锚点撞词导致误填；代码与规格的映射完全可由源码侧 `@llmanspec:req:...` 反向建立。
3. **语法与门禁存在多处不一致**：`reqId` 正则存在三套口径、`featureSync` 写盘输出 parser 不认的 `@req:rTODO`、`demos.ts` 使用 `demo-r1`、同规则同名场景静默覆盖、`@decision_table` 漏拒 `验证` 列、`parser.ts` 残留旧角色 tag 特殊过滤逻辑，且 Agent 模板未同步清晰约定。

因 0.12.0 尚未发版，本变更按第一性原理做**一次性破坏性收口**，不背历史兼容包袱。

## What Changes

- **统一全仓唯一坐标系**：
  - `machineKey` 去掉 `capability` 冗余段，收口为 `rN#<场景名>`（新建无 `reqId` 草稿用 `draft:<capability>#<场景名>`），去重 `flowAndNesting.ts` 中的重复解析/拼接函数。
  - 源码注释锚点废弃 `@llmanspec:machine:` 与裸 `@llmanspec:<id>`，统一为 `@llmanspec:req:rN` 与 `@llmanspec:req:rN#<场景名>`（带空格场景名支持双引号 `rN#"带空格 场景"`）。
  - `@nodes` `引用`、`@flow` `验证`、源码 `@llmanspec:req:...` 共享唯一 `reqRef` 解析器与唯一 `REQ_ID_RE = /^r\d+$/` 常量。
- **移除 `@nodes` 的 `落地锚点`（`bind`）列**：
  - 从图方言校验、Studio IR、store schema、diff、sync、featureSync、Studio Web 属性面板及本仓 specs/templates 中彻底移除 `落地锚点`（`bind`）。
  - A1 告警简化为：无 `引用` 的叶子节点缺少 `人类说明` 时出 WARNING。
- **补齐校验漏洞与清理历史残留**：
  - 同规则下同名场景判 ERROR，杜绝 `rN#<场景名>` 冲突静默覆盖。
  - `@decision_table` 出现 `验证` 列判 ERROR（补齐 r124 门禁）。
  - Studio 新建无 `reqId` 草稿落盘时自动分配全仓下一个可用 `r<max+1>`（废除 `rTODO`）；`demos.ts` 改用合法 `r1`/`r2`。
  - 清理 `parser.ts` 中旧角色 tag（`@human`/`@executable`）的特殊过滤残留。
- **三层低 token Agent 注入**：
  - 同步更新常驻层 `llmanspec-agents-stub.md`、按需层 `graph-dsl.md` 与 `playbooks/drift.md`（含“核心实现入口轻标注”原则）、JIT 层 `jitHints.ts`，并刷新 `.agents/skills/`。

## Capabilities

- `spec-grammar`：清理旧角色 tag 特殊过滤残留，锁定唯一 `REQ_ID_RE` 与同规则同名场景唯一性。
- `spec-graph-validation`：移除 `落地锚点` 列并简化 A1；补齐 `@decision_table` 拒 `验证` 列；共享支持引号空格的 `reqRef` 解析器；去重 `machineKey` 解析。
- `studio-ir`：`machineKey` 收口为 `rN#<场景名>` / `draft:<capability>#<场景名>`；移除 `state.bind`；`featureSync` 落盘自动分配 `r<max+1>`；`demos.ts` 改用 `r1`/`r2`。
- `studio-drift`：源码注释锚点收口为 `@llmanspec:req:rN` / `@llmanspec:req:rN#<场景名>`（支持引号包空格），通用匹配规则/图/场景。
- `studio-workbench`：属性面板移除 `落地锚点` 输入框，适配新 `machineKey` 拆分逻辑。
- `skills-distribution` / `init-templates`：同步三层模板注入与 `.agents/skills/`，并更新本仓使用过 `落地锚点` 的 specs（`theorem-guard`、`skills-distribution`）。

## Impact

- **破坏性变更（未发版可接受）**：
  - 旧 `@llmanspec:machine:<key>` 与裸 `@llmanspec:rN` 注释不再被扫描，改用 `@llmanspec:req:rN[#场景名]`。
  - `@nodes` 表不再接受 `落地锚点` 列（出现即按未知列 ERROR 拒绝）。
  - `.studio-state.json` 中 `machines` / `layouts` / `timelines` / `comments` 等键变为 `rN#<场景名>` 格式，不保留旧三段 key 迁移分支。
- **人类定理合规**：不触碰 `llmanspec/theorems/`；严格遵守 `core-zero-io`、`cli-dual-runtime`、`studio-production-hygiene`。
