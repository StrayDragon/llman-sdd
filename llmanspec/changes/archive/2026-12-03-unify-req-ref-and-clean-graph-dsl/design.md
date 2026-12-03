# Design：统一需求引用坐标系、精简图方言与补齐校验门禁

## 1. 核心决策（已拍板，破坏性收口、零历史兼容分支）

| 主题 | 新规范（0.12.0） | 废弃项（彻底删除，不留兼容分支） |
| --- | --- | --- |
| 唯一 `reqId` 正则 | `REQ_ID_RE = /^r\d+$/`（单一常量，parser / 引用 / 验证 / 代码锚点 / demo 共享） | `[A-Za-z0-9_-]+`、`[a-zA-Z0-9_-]+`、`demo-r1`、`rTODO` |
| `machineKey` 主键 | 有 `reqId`：`rN#<场景名>`；新建无 `reqId` 草稿：`draft:<capability>#<场景名>` | `${capability}/${reqId \|\| 'new'}/${scenarioName}`、`parseMachineKeyParts` / `machineKeyOf` 重复实现 |
| spec 内引用 | `@req:rN`、`@req:rN#<场景名>`、`@req:rN#"带空格 场景"` | `验证` 列按纯空白切分导致带空格场景名不可写 |
| 源码注释锚点 | `@llmanspec:req:rN`、`@llmanspec:req:rN#<场景名>`、`@llmanspec:req:rN#"带空格 场景"` | `@llmanspec:machine:<machineKey>`、裸 `@llmanspec:<reqId>` |
| `@nodes` 列族 | `节点`（必填）+ 可选 `类型` / `引用` / `执行方` / `人类说明` / `完成标准` | `落地锚点`（`state.bind`） |
| A1 WARNING | 无 `引用` 的叶子节点缺少 `人类说明` 时出 WARNING | 原“同时缺 `人类说明` 与 `落地锚点`” |
| 同规则重名场景 | 同一 `规则:` 下存在同名场景 → ERROR | 静默覆盖 |
| `@decision_table` 列检查 | 出现 `验证` 列 → ERROR（补齐 r124） | 漏检 |
| 旧角色 tag | `parser.ts` 移除 `@human`/`@executable` 特殊过滤，全部按普通未知 tag 透传 | 前缀过滤残留 |

## 2. 共享 `reqRef` 与 `machineKey` 解析设计

在 `packages/core/src/spec/`（或 `packages/core/src/validation/` 被 core 内部共用并从 `packages/core/src/index.ts` 导出）沉淀单一纯函数模块（遵守 `core-zero-io` 定理，零 I/O、零 `node:*`）：

### 2.1 `REQ_ID_RE` 与 `parseReqRef`

- `REQ_ID_RE = /^r\d+$/u`
- 统一引用格式（去掉前缀 `@req:` 或 `@llmanspec:req:` 后的 payload）：
  - 规则级：`r12` → `{ reqId: 'r12', scenarioName: undefined }`
  - 无空格场景级：`r12#待办生命周期` → `{ reqId: 'r12', scenarioName: '待办生命周期' }`
  - 带空格场景级：`r12#"Studio Web 主态流转"` → `{ reqId: 'r12', scenarioName: 'Studio Web 主态流转' }`（引号内允许空格、`/` 等字符，不允许未转义双引号或换行）
- `@flow` 的 `验证` 列词法切分：按空白切分 token，但**双引号内的空白不切分**（例如 `@req:r1#"主态 流转" @req:r2` 正确拆为 2 个引用）。
- `@nodes` 的 `引用` 列：调用同一 `parseReqRef`，仅允许单个引用。
- 源码注释扫描 `scanLlmanspecAnchors`（[drift.ts](file:///home/l8ng/Projects/__straydragon__/llman-sdd/packages/core/src/studio/drift.ts)）：
  - 仅识别注释行中的 `@llmanspec:req:<rN>(?:#(?:"([^"\r\n]+)"|([^\s*#;,)\]]+)))?`。
  - 返回结构：
    - 无 `#<场景名>` → `kind: 'req'`，匹配对应 `规则:`；
    - 有 `#<场景名>` → `kind: 'scenario'`（或按目标类型解析：命中图方言则输出图摘要，命中普通场景/决策表则输出该场景摘要；不再局限于 `machine`）。
  - `resolveTraceMachine` 仍服务于 Runtime Trace JSONL 的 `machine` 字段匹配：优先精确匹配新 `machineKey`（`rN#<场景名>`），短别名继续支持 `capability`、`scenarioName`、`ruleTitle`、`rN`、`capability/rN`（若唯一命中）。

### 2.2 `makeMachineKey` / `splitMachineKey`

唯一权威实现落在 [spec/machineKey.ts](file:///home/l8ng/Projects/__straydragon__/llman-sdd/packages/core/src/spec/machineKey.ts)，由 [model.ts](file:///home/l8ng/Projects/__straydragon__/llman-sdd/packages/core/src/studio/model.ts) 再导出，并在 [flowAndNesting.ts](file:///home/l8ng/Projects/__straydragon__/llman-sdd/packages/core/src/validation/flowAndNesting.ts) 删除重复的 `parseMachineKeyParts` 与 `machineKeyOf`。实现不放在 `model.ts` 的原因：`validation/` 需要调用它，而 `studio/` 反向依赖 `validation/`（r72 分层），把实现下沉到 `spec/` 才能保持依赖无环：

```ts
// 正式图：r1#待办生命周期
// 未分配 reqId 草稿：draft:todo-app#新建状态机
export function makeMachineKey(
  capability: string,
  reqId: string | null | undefined,
  scenarioName: string,
): string {
  const id = reqId?.trim();
  if (id && id !== '') return `${id}#${scenarioName}`;
  return `draft:${capability}#${scenarioName}`;
}

export interface ParsedMachineKey {
  reqId: string | null;       // 'r1'；草稿时为 null
  draftCapability?: string;   // 仅草稿时有值
  scenarioName: string;       // 保留完整场景名（可含 '/'、'#'、空格）
}
```

- 拆分规则：定位**首个 `#`**，左侧为 `head`，右侧为 `scenarioName`（不可为空）。
  - 若 `head` 匹配 `^r\d+$` → `{ reqId: head, scenarioName }`；
  - 若 `head` 以 `draft:` 开头且后续非空 → `{ reqId: null, draftCapability: head.slice(6), scenarioName }`；
  - 其余返回 `null`。
- `formatNestCell(machineKey)`：`reqId` 存在时输出 `@req:${reqId}#${quoteIfNeeded(scenarioName)}`（场景名含空白则加双引号）；目标为 `draft:` 草稿时抛 `StudioSyncError`，不得写出无句柄的 `引用` 单元格。
- `StudioMachineIR` 依然保留 `capability: string` 字段，Studio 按 capability 分组、搜索、写回均读取 `machine.capability`，不再从 `machineKey` 字符串反猜 `capability`。

### 2.3 新建草稿落盘自动分配 `r<max+1>`

- 在 `featureSync.ts`（[buildRuleBlock](file:///home/l8ng/Projects/__straydragon__/llman-sdd/packages/core/src/studio/featureSync.ts#L156-L165) 及其写盘调用方）中，当 `machine.reqId` 为空时，由调用方传入全仓已占用的 `reqId` 集合（或 `nextReqId` 纯计算函数 `allocateNextReqId(existingReqIds)`，算出 `r${max + 1}`），写盘生成合法的 `@req:r<N>`，彻底废除 `rTODO`。
- 同步更新内存/状态文档中对应草稿的 `reqId` 与 `machineKey`（从 `draft:<cap>#<name>` 升级为 `rN#<name>`）。

## 3. `@nodes` 移除 `落地锚点`（`bind`）的清理清单

| 层 | 改动点 |
| --- | --- |
| 校验 | `packages/core/src/validation/xstateTransitions.ts`：`NODES_OPTIONAL` 去掉 `落地锚点`；`ColumnMap` 去掉 `bind`；A1 仅检查叶子无 `引用` 且缺 `人类说明` |
| Studio IR & Store | `model.ts`、`store.ts`、`extract.ts`、`diff.ts`、`sync.ts`、`featureSync.ts`：彻底移除 `bind` 字段与 `落地锚点` 表头/列 |
| Studio Web | `apps/studio/src/components/MachinePropertyPanel.tsx`：移除 `落地锚点` 输入框与 `bind` draft 字段；`apps/studio/src/store/studioStore.ts` 移除 `bind` |
| 提示与文档 | `packages/core/src/hints/jitHints.ts` 更新 A1 提示 |
| 本仓 specs | 更新 `llmanspec/specs/studio-ir.feature`、`spec-graph-validation.feature`、`theorem-guard.feature`、`skills-distribution.feature` |

## 4. Agent 运行时三层按需注入（低 Token 原则）

| 层级 | 文件 | 注入内容 |
| --- | --- | --- |
| 常驻层（极简 1 句） | `packages/core/templates/zh-Hans/llmanspec-agents-stub.md` | 增补 1 句总则：规格引用统一 `@req:rN[#场景名]`，源码漂移注释统一 `@llmanspec:req:rN[#场景名]`（核心实现入口轻标注） |
| 按需层：图 DSL | `packages/core/templates/zh-Hans/skills/llman-sdd-specs/references/graph-dsl.md` | 修正 `引用` 列仅属 `@nodes`；移除 `落地锚点`；列出 `@nodes` 6 列族与 `@req:rN#"带空格 场景"` 写法 |
| 按需层：漂移对账 | `packages/core/templates/zh-Hans/skills/llman-sdd-studio/playbooks/drift.md` | 补齐 `@llmanspec:req:rN` / `@llmanspec:req:rN#<场景名>`（含多语言注释示例与带空格双引号写法）及“仅核心实现入口轻标注、不污染胶水/测试代码”原则 |
| JIT 层（0 常驻） | `packages/core/src/hints/jitHints.ts` | 更新 A1 等单行修复提示 |
| 仓库自举同步 | `.agents/skills/` 与 `tests/golden/` | 在绑定分支运行 `init --update` 刷新 `.agents/skills/`，并同步更新 golden 快照 |

## 5. 人类定理与工程门禁核对

- `core-zero-io`：新增共享 `reqRef` 解析与 `allocateNextReqId` 纯函数严禁导入 `node:*`、读取 `process.*` 或调用无参 `Date`。
- `cli-dual-runtime`：`apps/cli/src/**` 不使用 `Bun.*` 或 `import.meta.dir`。
- `studio-production-hygiene`：`apps/studio/src/**` 不引入违规 UI 元素或主干静默写盘。
- 验证阶梯：L1 定向单测 → L2 定向 BDD → L3 `llman-sdd validate unify-req-ref-and-clean-graph-dsl --check --strict`（须含 `bun run qa` 全绿），并对照重构前后测试用例数不回退。

## 6. 复审修复：严格前缀与全量重映射

| 面 | 决策 |
| --- | --- |
| 规格侧前缀 | `parseReqRef` 增加 `mode: 'spec' \| 'anchor' \| 'payload'`；`@nodes` `引用` 与 `@flow` `验证` 只接受 `@req:` 前缀，裸 `rN` 与 `@llmanspec:req:` 形态判非法 |
| 场景名语法 | 禁止散落双引号（如 `#foo"bar`）、禁止 `#` 后前导空格（如 `# foo`）；带空格场景名必须整体双引号包裹 |
| 锚点扫描 | `scanLlmanspecAnchors` 以 token 扫描器完整捕获 `@llmanspec:req:` 之后的目标（引号内允许空白），再交唯一解析器校验；非法 token 整条忽略，不回退前缀匹配 |
| 分配重映射 | `applyAllocatedReqIds` 对全部机器重映射 `states[*].nestKey`（含自身未改号的正式机），并同步各 `TimelineEntry.snapshot` 的 `machineKey`/`reqId`/`nestKey` |
| 渲染前预分配 | 新增纯函数 `planStudioApply(doc, diskReqIds)`：先纳入磁盘 id 与同批显式 `reqId`，再为无 `reqId` 的新建草稿分配互不冲突的 `r<max+1>`，返回 `allocations`/`usedReqIds`/`keyMap`/`doc`；`studio apply` 与三处 preview-diff 共用同一计划 |

`planStudioApply` 保持 `core-zero-io`：只做内存规划，不触磁盘、不读时钟；渲染前预映射使同批父子 `create` 草稿的嵌套引用可直接落盘，preview-diff 不再让多条草稿复用同一临时编号。
