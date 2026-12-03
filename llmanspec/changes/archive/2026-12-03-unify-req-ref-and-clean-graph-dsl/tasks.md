# Tasks：统一需求引用坐标系、精简图方言与补齐校验门禁

> 注意：以下任务均须在 `llman-sdd change start unify-req-ref-and-clean-graph-dsl` 绑定的特性分支（或 worktree）上执行，严禁在 `main` 分支直接改写 `llmanspec/specs/` 或源码。`change archive` 属收口流水线步骤，不列为任务项。

## 阶段 1：行为合约（Specs）先行更新

- [x] 更新 `llmanspec/specs/studio-drift.feature`：将 `@llmanspec:<reqId>` / `@llmanspec:machine:<machineKey>` 合约收口为 `@llmanspec:req:rN` 与 `@llmanspec:req:rN#<场景名>`（支持双引号包带空格场景名），明确可匹配规则、图方言与普通场景。
- [x] 更新 `llmanspec/specs/studio-ir.feature`：将 `machineKey` 合约更新为 `rN#<场景名>`（无 `reqId` 草稿为 `draft:<capability>#<场景名>`）；移除 `落地锚点` 列要求；声明新建草稿落盘自动分配 `r<max+1>`。
- [x] 更新 `llmanspec/specs/spec-graph-validation.feature`：移除 `@nodes` 列族中的 `落地锚点`，简化 A1 为仅检查无 `引用` 叶子缺少 `人类说明`；补充同规则同名场景判 ERROR、补齐 `@decision_table` 出现 `验证` 列判 ERROR、以及 `引用`/`验证` 支持引号包空格场景名的合约。
- [x] 更新 `llmanspec/specs/spec-grammar.feature`（若涉及旧角色 tag 过滤与唯一 `REQ_ID_RE` 规则）：明确旧角色 tag 不再做特殊过滤。
- [x] 清理本仓业务 specs 中已有的 `落地锚点` 列：`llmanspec/specs/theorem-guard.feature`、`llmanspec/specs/skills-distribution.feature`（并全仓 grep 确认无残留）。

## 阶段 2：核心域（`packages/core`）重构与门禁补齐

- [x] 抽出共享纯函数模块（`REQ_ID_RE = /^r\d+$/`、`parseReqRef`、`tokenizeReqRefs`、`allocateNextReqId`），保证 100% 遵守 `core-zero-io` 定理。
- [x] 改造 `packages/core/src/spec/parser.ts`：复用 `REQ_ID_RE`；移除 `@human`/`@executable` 旧角色 tag 特殊过滤残留；增加同规则下同名场景校验（或在 `validate.ts` / `xstateTransitions.ts` 统一拦截并判 ERROR）。
- [x] 改造 `packages/core/src/spec/machineKey.ts` 与 `packages/core/src/validation/flowAndNesting.ts`：`makeMachineKey` / `splitMachineKey` 改为 `rN#<场景名>` 与 `draft:<capability>#<场景名>`；删除 `flowAndNesting.ts` 中重复的 `parseMachineKeyParts` 与 `machineKeyOf`。
- [x] 改造 `packages/core/src/validation/xstateTransitions.ts`：移除 `落地锚点`/`bind` 列；A1 简化为仅查 `人类说明`；补齐 `validateDecisionScenario` 拒绝 `验证` 列（ERROR）；`引用` 与 `验证` 列统一走共享 `reqRef` 解析器（支持引号包空格）。
- [x] 改造 `packages/core/src/studio/drift.ts`：将 `scanLlmanspecAnchors` 收口为仅识别 `@llmanspec:req:rN` 与 `@llmanspec:req:rN#<场景名>`（支持双引号包空格），移除 `@llmanspec:machine:` 与裸 `@llmanspec:<id>` 分支；`buildDriftSlicePacket` 支持命中规则、图方言与普通场景；适配新 `machineKey`。
- [x] 改造 `packages/core/src/studio/` 其余模块（`extract.ts`、`featureSync.ts`、`store.ts`、`sync.ts`、`diff.ts`、`search.ts`、`demos.ts`）：彻底移除 `bind`；`featureSync.ts` 新建规则落盘自动分配 `r<max+1>`（废除 `rTODO`）；`demos.ts` 改用 `r1`/`r2`；排查所有按 `machineKey.split('/')[0]` 取 `capability` 的旧代码（如 `search.ts`、`featureSync.ts`）改为读取结构化字段或新 `splitMachineKey`。
- [x] 更新 `packages/core/src/hints/jitHints.ts`：更新 A1 等提示，移除 `落地锚点`。

## 阶段 3：CLI 与 Studio Web 适配

- [x] 适配 `apps/cli/src/`（`commands/studio.ts`、`studio-server/server.ts` 等）：确认新 `machineKey`（含 `#`）在路由编解码、校验输出与 `studio drift` CLI 输出中正常工作；确保新建草稿写盘时传入已有 `reqId` 集合以自动分配 `r<max+1>`。
- [x] 适配 `apps/studio/src/`：`MachinePropertyPanel.tsx` 移除 `落地锚点` 输入框与 `bind` draft 状态；`studioStore.ts` 移除 `bind` 字段；排查 `apps/studio/src/` 中所有依赖 `splitMachineKey` 或 `machineKey` 格式的组件（如 `nestRef.ts`、`specOpen.ts`）。

## 阶段 4：Agent 运行时模板注入与同步

- [x] 更新 `packages/core/templates/zh-Hans/llmanspec-agents-stub.md`：常驻层加入 1 句统一坐标与源码轻标注铁律。
- [x] 更新 `packages/core/templates/zh-Hans/skills/llman-sdd-specs/references/graph-dsl.md`：移除 `落地锚点`，修正 `引用` 列仅属 `@nodes`，补齐 `@nodes` 列族与 `@req:rN#"带空格 场景"` 示例。
- [x] 更新 `packages/core/templates/zh-Hans/skills/llman-sdd-studio/playbooks/drift.md`：补齐 `@llmanspec:req:rN[#场景名]` 多语言注释写法与“核心实现入口轻标注”原则。
- [x] 运行 `llman-sdd init --update` 刷新仓库内 `.agents/skills/` 并同步更新 `tests/golden/` 快照。

## 阶段 5：测试更新与全量门禁验证

- [x] 更新并补全单元测试（`tests/unit/`）与 BDD 步骤/夹具（`tests/bdd/`），覆盖：新 `machineKey`（含目录布局 `capability` 带 `/` 不错位）、`@llmanspec:req:rN[#场景名]` 含引号空格扫描、同规则同名场景 ERROR、`@decision_table` 拒 `验证` 列、`@nodes` 拒 `落地锚点`、简化后 A1 WARNING、草稿落盘自动分配 `r<max+1>`。
- [x] 串行执行验证阶梯：定向单测（`bun test tests/unit/...`）→ 定向 BDD（`bun test tests/bdd`）→ `bun run qa` → `llman-sdd validate unify-req-ref-and-clean-graph-dsl --check --strict` 全绿，并记录相对 merge-base 的测试用例数对比（不得回退）。

## 阶段 6：复审修复（严格前缀、锚点边界、全量重映射、渲染前预分配）

- [x] 强制规格单元格 `@req:` 前缀并收紧场景名语法：裸 `rN`、`@llmanspec:req:`、散落双引号、`#` 后前导空格均判非法，补 `parseNestRef` / `@flow 验证` / `@nodes 引用` 单测。
- [x] `scanLlmanspecAnchors` 改为整条 token 捕获后严格校验：`r12-sub`、`r12abc`、`r1#`、`r1# foo` 整条忽略且不回退前缀，补单测。
- [x] `applyAllocatedReqIds` 全量重映射 `states[*].nestKey` 与 `TimelineEntry.snapshot`（`machineKey`/`reqId`/`nestKey`），补单测覆盖世界线回放。
- [x] 新增 `planStudioApply` 渲染前预分配与预映射，`studio apply` 与三处 preview-diff 复用；补同批父子 `create` 草稿 apply 集成测试与显式/隐式 id 不撞号单测。
- [x] 补齐 drift 手册多语言示例与轻标注范围、`graph-dsl` `@nodes` 表头、`jitHints` A1 文案，并刷新 `.agents/skills` 与 golden 快照。
