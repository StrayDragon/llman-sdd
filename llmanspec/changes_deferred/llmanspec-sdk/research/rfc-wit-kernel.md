# RFC：Rust 纯域内核 + WIT Component + TS 应用壳

草案 `llmanspec-sdk` 的立项稿。不改业务代码。结论均钉本仓路径或一手文档 URL。

## 1. 执行摘要与架构裁决

**裁决：可行，且应作为 SDK 的 Clean-Break 形态。** 第一外部用户是 Rust（xylitol），本仓应用壳是 TS（CLI / Studio）。内核放 Rust、WIT 出多语言面、TS 只留 I/O 与产品壳，能同时满足「离线 `cargo test` 零 Node」和「浏览器 / `bun build --compile`」。

不选：

| 候选 | 否决原因 |
| --- | --- |
| 纯 TS 引擎 + WASM 给 Rust | xylitol CI 无 Node；Wasmtime 跑 TS 编译的 wasm 不是本仓栈，且 `packages/core` 依赖 nunjucks/zod/7z-wasm，无法整包进内核 |
| 全仓重写 Rust | CLI、Hono Hub、Studio React、freeze、git port 体量大且已钉双运行时（`llmanspec/specs/monorepo-structure.feature` r1–r3） |
| CLI dump JSON 当用户契约 | 不作用户契约；列族会漂到每个仓 |
| 长期 TS + Rust 双引擎 | 违反单引擎；列/E 门会再次分叉 |

必须改的题面假设：

1. **内核范围 = 整份 `parseCapability` + 图抽取 + E/N/D/F 门，不是只抽边。** 否则 TS 仍留 `@cucumber/gherkin`，Rust SDK 再解析一遍，Clean-Break 失败。`parseCapability` 消费面遍布 validate / unbound / Studio / BDD（`packages/core/src/spec/parser.ts` `parseCapability`，`packages/core/src/index.ts` 导出）。
2. **目录对齐现状，不造 `packages/cli`。** 真源是 `apps/cli/`、`apps/studio/`（rsbuild）、`packages/core/`（`apps/studio/package.json` `dev`/`build`；`apps/cli/scripts/build-binary.ts`）。
3. **Phase 1 允许对拍用的短期双跑。** 黄金样本与现网 TS 逐字节一致之前，不得删 TS 解析。删是 Phase 2 的检查清单项，不是第一周。
4. **WASM 组件禁止 WASI 导入。** 内核无 FS。`jco` 默认把 WASI 映到 `@bytecodealliance/preview2-shim`（[jco transpiling](https://bytecodealliance.github.io/jco/transpiling.html)）。带 shim 则浏览器、`bun build --compile`、体积全部恶化。目标：零 import 的 component，`jco transpile --no-wasi-shim --no-nodejs-compat`。
5. **手写「500–800 行官方级 Gherkin」偏乐观。** 见 §4。范围应锁在当前 IR 投影，并用本仓全部 `.feature` 对拍 `@cucumber/gherkin@43`。

```mermaid
flowchart TB
  wit["wit/llmanspec.wit 人写"]
  kernel["crates/llmanspec-kernel 人写 无 FS"]
  wit --> kernel
  kernel -->|native path dep| rsSdk["crates/llmanspec crates.io"]
  kernel -->|wasm32 component + jco| tsGen["packages/spec/generated CI 生成"]
  kernel -->|wasmtime.bindgen 阶段2| pyGen["bindings/python/_generated"]
  rsSdk --> xy["xylitol cargo test 离线"]
  tsGen --> tsSdk["packages/spec @llman-sdd/spec"]
  tsSdk --> cli["apps/cli bun compile"]
  tsSdk --> studio["apps/studio ./browser"]
  tsSdk --> core["packages/core 转发 不再自解析"]
```

## 2. 代码库盘点表

图相关 TS 合计约 2.5k 行（wc）；真正要进内核的是解析投影 + 方言门，不是整个 core。

| 文件 | 行 | 去向 | 依据 |
| --- | --- | --- | --- |
| `packages/core/src/spec/parser.ts` | 216 | **迁入 kernel** | `parseFeatureSource` / `parseCapability`：`Parser`+`AstBuilder`+`GherkinClassicTokenMatcher`（en / zh-CN） |
| `packages/core/src/spec/ir.ts` | 105 | **迁入 kernel**（WIT 投影） | `CapabilityDoc` / `ruleHasRunnableScenario`（方言 tag + 0 步有数据行算 bound，L85–94） |
| `packages/core/src/spec/keywords.ts` | 157 | **迁入 kernel** | `dialects` from `@cucumber/gherkin`；r88 锁 en/zh-CN 关键字 |
| `packages/core/src/validation/xstateTransitions.ts` | 622 | **迁入 kernel** | 列族、E1 占位步骤、E2–E4、N/D/A、`extractTransitions` |
| `packages/core/src/validation/flowAndNesting.ts` | 386 | **迁入 kernel** | 嵌套 `引用`、N1–N6、F 门 |
| `packages/core/src/studio/extract.ts` | 329 | **迁入 kernel** | `extractStudioMachines`、`applyNodeAttributes` |
| `packages/core/src/studio/model.ts` | 266 | **拆** | `StudioMachineIR` / `makeMachineKey` / `StudioTransitionEdge` → kernel；`StudioStateDoc`、评论、世界线 → 留 TS |
| `packages/core/src/studio/validate.ts` | 370 | **迁入 kernel 并与 spec 门合并** | `validateMachineGraph` 第二套 E1–E4 + W1/W2 + F（`@statelyai/graph`） |
| `packages/core/src/studio/decisionTree.ts` | 206 | **留 TS**（消费 kernel IR） | 决策表→树是 Studio 编译，不是方言解释 |
| `packages/core/src/studio/demos.ts` | 168 | **Phase 2 删除双份真理** | `buildDemoStudioWebDrafts` 手写 r143 九边（L58–88）；`--demo` 空仓可留合成草稿 |
| `packages/core/src/studio/featureSync.ts` | 562 | **留 TS** | `.feature` 写回；应用壳 |
| `packages/core/src/validation/validate.ts` | 204 | **拆** | `validateTransitionsForRule` / unbound 形状 → kernel；`assignSpecIds`、req 注册表、purpose/feature 标题 → 可留 TS 或一并迁（建议 kernel 出 `analyze` 一次返回） |
| `packages/core/src/spec/migrateNative.ts` | 200 | **留 TS** | 一次性迁移；可用 kernel parse，不必进 WASM |
| `packages/core/src/studio/{store,sync,search,forest,revisions,contracts,drift,deeplink,textfold}.ts` | — | **留 TS** | Hub / 画布 / Zod HTTP |
| `packages/core/src/{config,change,git,archive,templates,review,init,report}/**` | — | **留 TS** | 非图方言 |
| `apps/cli/**` | — | **留 TS** | 依赖 `@llman-sdd/spec` |
| `apps/studio/**` | — | **留 TS** | 依赖 `@llman-sdd/spec/browser` |
| `tests/bdd/runner.ts` | — | **留 TS** | bun-bridge 仍 skip 0 步；图覆盖改走 SDK 测 |

外部依赖进内核：

- `@cucumber/gherkin` / `@cucumber/messages`：解析。迁走后 core 不再直接依赖（`packages/core/package.json` L28–30）。
- `@statelyai/graph`：仅 `xstateTransitions.ts` L6 与 `studio/validate.ts` L6 的 BFS/路径。内核用 ~50 行邻接表重写，**不要**把 JS 图画库带进 Rust。

**两套 E 门必须并成一套。** spec 路径 `validateTransitionScenario`（`xstateTransitions.ts` L397+，消息含 `dialect outline must not carry placeholder steps`）与 Studio 路径 `validateMachineGraph`（`studio/validate.ts` L183+，E1=至少 2 态 1 边）。Clean-Break 时用同一诊断码与同一图算法，对拍现有 `tests/unit/transitions.test.ts` 与 `tests/unit/studio/validate.test.ts`。

## 3. 目标目录与 WIT 契约草案

贴合本仓真实布局（相对题面参考树的裁剪：`apps/cli` 非 `packages/cli`；`apps/studio` 非 `studio-web` 包）。

```text
llman-sdd/
├── wit/llmanspec.wit
├── crates/llmanspec-kernel/     # 无 FS；native + wasm 同一 crate
├── crates/llmanspec/            # 发布 crates.io；path 依赖 kernel + std::fs load
├── packages/spec/               # 发布 @llman-sdd/spec
│   ├── generated/               # jco 产物，git 追踪
│   └── src/{index.ts,browser.ts}
├── packages/core/               # 转发 spec；删 parser/extract/E 门
├── apps/cli/
├── apps/studio/
├── bindings/python/             # 阶段 2
├── fixtures/conformance/
└── scripts/{build-kernel.ts,check-drift.ts}
```

`monorepo-structure` r1 今日只钉 `packages/core` 与 `apps/cli`。加 `crates/` / `packages/spec` 须走 SDD 改该规则（提案阶段再绑分支）。

### 3.1 WIT（可编译级草案）

WIT 无 map；中文列走 `raw-columns`。语义字段 ASCII，与现有 `TransitionEdge`（`xstateTransitions.ts` L11–20）及 `makeMachineKey`（`model.ts` L181–187，格式 `capability/reqId|new/scenarioName`）对齐。

```wit
package llmanspec:kernel@0.1.0;

interface analyze {
  record spec-file {
    path: string,
    utf8: string,
  }

  record column-pair {
    header: string,
    value: string,
  }

  variant graph-kind {
    machine,
    flow,
  }

  record state-edge {
    uid: string,
    from: string,
    event: string,
    to: string,
    condition: option<string>,
    action: option<string>,
    actor: option<string>,
    edge-kind: option<string>,
    meta: option<string>,
    verify: list<string>,
    raw-columns: list<column-pair>,
  }

  record flow-edge {
    uid: string,
    from-step: string,
    branch: string,
    next-step: string,
    condition: option<string>,
    verify: list<string>,
    raw-columns: list<column-pair>,
  }

  variant edge {
    state(state-edge),
    flow(flow-edge),
  }

  record machine {
    machine-key: string,
    capability: string,
    req-id: option<string>,
    rule-title: string,
    scenario-name: string,
    kind: graph-kind,
    initial: option<string>,
    edges: list<edge>,
  }

  record diagnostic {
    code: string,
    severity: string,
    id: string,
    message: string,
  }

  record bundle {
    machines: list<machine>,
    diagnostics: list<diagnostic>,
  }

  analyze: func(files: list<spec-file>) -> result<bundle, string>;
}

world kernel {
  export analyze;
}
```

演进：新列（`验证`）先出现在 `raw-columns`（旧客户端忽略），再加 `verify: list<string>`。WIT 对 `record` 加字段视为跨主版本；发版纪律是 **同 tag 三包齐发**，不承诺跨主版本字段兼容。`option` 新字段可在 0.x 用「生成客户端始终跟 tag」规避。

`analyze` 一次过 WASM 边界。不要每条边一次 call。

## 4. Rust Gherkin 解析方案

### 4.1 本仓实际用到的 AST

`parseCapability`（`parser.ts` L168–216）只投影：

| 用 | 不用（解析后丢弃） |
| --- | --- |
| `# language:` → en/zh-CN matcher（L41–52） | 其它 78 种方言运行时解析（keywords 表仍有 80 方言给**生成**用） |
| Feature name；`规则:` tags/`@req`/name/description/嵌套场景 | Feature `背景:`（children 只走 `rule`/`scenario`，L185–212） |
| 场景 keyword（`outline|大纲` 或有 examples → `isOutline`，L145） | 步骤 DocString、步骤 DataTable |
| 步骤 `keyword`+`text` | 行号/列号（IR 无 location） |
| Examples：name、header cells、body cells，trim（L110–121） | pickle 展开 |
| 场景/规则 tags（去 `@req` / skip / 历史 inert） | 注释节点 |

`# purpose:` 是自定义头注释（L85–96），不是 Gherkin。内核要留。

因此内核解析器需要对齐的是 **CapabilityDoc 投影**，不是完整 Cucumber Messages。

### 4.2 选型

| 方案 | 0 步 `例子:` | 与 `@cucumber/gherkin@43` | WASM | 建议 |
| --- | --- | --- | --- | --- |
| A. 投影解析器 + 锁定的 `gherkin-languages.json` | 自己实现：description 停词含 examples（0.16 的洞） | 用本仓+xylitol corpus 对拍 | 纯 Rust，易 | **主选** |
| B. fork `cucumber-rs/gherkin` 0.16 | 补 `excluded_scenario_outline` + xylitol 已有 `规则` 提升（`vendor/gherkin/src/parser.rs` 约 L551–572；`keywords.rs` L103–114 无 examples） | 非 berp 官方生成；golden 失败即弃 | 纯 Rust | 仅当 A 进度不够时的引导实现 |
| C. 官方 C `cucumber/gherkin` | 官方行为 | 最接近 JS | C→wasm32-wasip2 / cc 痛苦，体积与编译矩阵差 | 否 |
| D. 继续 TS `@cucumber/gherkin` 给 WASM | 已证 0 步 pickle 正确 | 同源 | xylitol 无 Node；core 其它依赖拖不进 | 否 |

**主选 A**，边界用例（conformance 夹具最低集）：

1. zh-CN 0 步 `@state` 表（`llmanspec/specs/studio-web.feature` r143）
2. 假 GWT + `@state` → E1（`tests/unit/transitions.test.ts` L91–105）
3. 英文 `from/event/to` + `@state` → unsupported column headers（同文件 L85–89）
4. 多 `例子:` 块、空表 `runnable=false`（`parser.ts` L146–147）
5. `规则:` 嵌套、顶层 orphan 场景
6. 表细胞 trim、管道转义（官方 Gherkin 转义）
7. `# language: zh-CN` 与无头自动发现（`parser.ts` L41–56、`sourceDialect` L67–76）
8. `@nodes` `引用` `@req:rN#场景名`（`flowAndNesting.ts`）
9. xylitol 风格英文列 + 有步大纲（不应当图机器抽出）

对拍协议：TS 冻结一版 `parseCapability` JSON（Phase 1 双跑）与 kernel 比；漂移则 kernel 修到过，禁止改夹具迁就 kernel。

工作量：投影解析器更接近 **1200–2000 行**，不是 500–800。800 行只够 token+表，不够 Rule/outline/E1 停词与错误信息稳定。

## 5. 多语言构建与 CI

### 5.1 现状

- Bun **1.4.5**（`.bun-version`）。CI `oven-sh/setup-bun@v2` + `bun-version-file`（`.github/workflows/ci.yml` L20–22）。
- CLI：`Bun.build({ compile, define })`（`apps/cli/scripts/build-binary.ts` L104–121）。**已有 WASM 内联先例**：`7zz.wasm` → `LLMAN_SDD_DEV_BUILD_EMBEDDED_7ZZ_WASM_B64`（L11–15, L70–72）。注释写明 `with { type: "file" }` / `type: "text"` **不能**同时满足 Bun compile 与 Node >= 24。
- Studio：**rsbuild** + React（`apps/studio/package.json` L7–9, L26–27），产物 `apps/studio/dist/` 再打进 CLI 二进制（`build-binary.ts` L79–115）。
- CI **无 Rust**。`bun run qa` / 根 `package.json` `qa` 与 CI test job 同集（monorepo-structure r2）。加 Rust/WASM 门须改该合约。
- 发布：tag `v*` → 五平台 bun compile + npm `@llman-sdd/core`（`.github/workflows/release.yml`）。无 crates.io。

### 5.2 生成命令（拟）

```bash
cargo component build -p llmanspec-kernel --release --target wasm32-wasip2
# 或 cargo build --target wasm32-unknown-unknown 再 wasm-tools component new
# 约束：component 的 import 段必须为空（wasm-tools print | 断言）

jco transpile dist/llmanspec_kernel.wasm \
  -o packages/spec/generated \
  --no-wasi-shim \
  --no-nodejs-compat \
  --tla-compat \
  --base64-cutoff=2147483647 \
  --no-namespaced-exports
```

[`--base64-cutoff`](https://bytecodealliance.github.io/jco/transpiling.html) 把 core wasm 内联进 JS，避免运行时找 `.wasm` 路径——这是 CLI 单文件与 npm 包的关键。`--no-nodejs-compat` 禁止用 `fs` 读旁路 wasm（同页）。`--tla-compat` 导出 `$init`，避开部分环境无 TLA。

`@llman-sdd/spec` 的 Node/Bun 入口：`await $init` 后调 `analyze`；`load(root)` 用 `node:fs/promises` + 递归 `llmanspec/specs/**/*.feature`（遵守 r3：运行时不用 `Bun.glob`）。

`./browser`：只导出 `fromEntries` / `analyze`，无 `node:fs`。rsbuild 打进 Studio；内核 wasm 已在 generated JS 的 base64 里，浏览器 `WebAssembly.instantiate` 即可。

**`bun build --compile`：** 不要让 compile 去解析独立 `.wasm`。走与 7zz 相同的 define 内联，或直接 bundle `packages/spec/generated/*.js`（base64 已在 JS 内）。Node 源码路径同样 import 该 JS，满足双运行时。

组件内 core 的优化用 **`jco transpile --optimize`**，不要对 component 跑 `wasm-opt -Oz`：component 二进制 wasm-opt 不认（[Bun WASI p2 说明](https://bun.aphrody.app/docs/bundler/wasm.md) 亦写 p2 不经 wasm-opt）。

Rust SDK：**不经 WASM**，`llmanspec` path/version 依赖 `llmanspec-kernel`。xylitol `Cargo.toml` `dev-dependencies` 即可离线。

Python（阶段 2）：`python -m wasmtime.bindgen` + 内嵌 wasm；pure-python wheel + 依赖 `wasmtime`。

### 5.3 门禁

| 门 | 行为 |
| --- | --- |
| 日常 TS | `wit/` 与 `crates/llmanspec-kernel/` 未改 → 不跑 Rust；用 git 内 `packages/spec/generated` |
| Drift | 上述路径变更 → `scripts/build-kernel.ts` + `git diff --exit-code packages/spec/generated bindings/python/**/_generated` |
| Conformance | 同一 `fixtures/conformance/**`：`cargo test -p llmanspec` 与 `bun test packages/spec`（后 pytest）比 `bundle` 规范化 JSON |
| qa 合约 | 新增 `qa-kernel-drift` 须写入 `scripts/qa.ts`、根 `package.json` `qa`、CI test job 三处（r2） |
| 发版 | 单 tag：先 `crates.io llmanspec-kernel`+`llmanspec`，再 npm `@llman-sdd/spec`，再现有 CLI 二进制与 `@llman-sdd/core`（core 此时只是壳） |

缓存：`Swatinem/rust-cache` + bun 的 wasm-tools/jco 版本钉在 `package.json` devDependencies。Windows CI 今日只跑 TS；kernel drift 可先 linux-only，Rust SDK 仍 cross-compile 给 xylitol。

### 5.4 体积与耗时（估算，非实测）

无 WASI、投影解析器：wasm **0.4–1.2MB** 量级（wit-bindgen + std alloc + parser）。crates.io 单 crate 10MB 限制对 **源码 crate** 足够；不要把 `.wasm` 塞进 `llmanspec` native crate（Rust 用户不需要）。npm 包含 base64 JS，约 1.3× wasm；可接受。

冷 CI：装 rustup + `wasm32-wasip2` + jco，约数分钟；热缓存后 kernel 未改应 **0s**。

## 6. 分阶段与 Clean-Break 清单

**Phase 0 — 合约（SDD propose `llmanspec-sdk`）**  
改 `monorepo-structure`（crates/`packages/spec`、qa 集合）、validation 不改 E1 语义、init 技能改「用 SDK 迭代边」。

**Phase 1 — Kernel + 对拍（双跑合法）**  
kernel `analyze`；`fixtures/conformance` 从本仓 specs 生成期望 JSON（TS 冻结）。TS 解析仍在。检查：corpus 100% 匹配才进入 Phase 2。

**Phase 2 — TS 换心**  
`@llman-sdd/spec` 发布；`packages/core` 的 `parseCapability` / `extractStudioMachines` / `validateMachineGraph` / `validateTransitionsForRule` **删除**，改为转发。CLI / Studio import spec。`studio-web` 自举测：`LlmanSpec.fromEntries([studio-web.feature])` 的 r143 边驱动 XState，**禁止** `buildDemoStudioWebDrafts` 当边真源（`demos.ts` L58–88）。`--demo` 可保留合成机。  
检查：`rg extractStudioMachines packages/core` 仅 re-export；`rg from '@cucumber/gherkin' packages/core` 为零。

**Phase 3 — Rust SDK → xylitol，重新评估 #14**  
`llmanspec` crate；xylitol 加 oracle 测（`for e in machine.edges` 打 `TurnCoordinator`）。**现有 `#[scenario]` 图绑定在 oracle 绿之前不删。** 绿后删手写 `.feature` 解析。rstest-bdd 继续跑非图场景。  
检查：xylitol 无自写列解析；`cargo test` 无 Node；错边（#14 的 `streaming|finish|turn_id_stale`）红。

**Phase 4 — Python**  
bindgen + conformance。不阻塞 #14 的重新评估。

## 7. GitHub #14 重新评估标准

当前判断：图方言标签未稳定，机器可读边与 runner 契约推迟；下游自 fork 的 gherkin 与 rstest-bdd 绑定覆盖当前需求。以下标准作为重新评估的检查清单。

自动可验：

1. `@llman-sdd/spec`（或本仓测试）对 0 步 `@state` 表 `edges.length === 数据行数`（studio-web r143 = 9）。
2. 假 GWT + `@state` 仍 E1 ERROR，文案含 `dialect outline must not carry placeholder steps`（`xstateTransitions.ts` L412–414）。
3. `studio validate --specs --json` 仍可无 edges（CLI 载荷不是用户契约）；用户文档指向 SDK。
4. xylitol：`llmanspec` crate 表驱动测试覆盖原 68 张图大纲行；手写 parser 文件删除；`cargo test` 在无 Node 的 CI job 绿。
5. 本仓 `rg "buildDemoStudioWebDrafts"` 测试不再用其 `transitions` 当期望边集。
6. Drift gate 在改 `.wit` 的 PR 上失败，直到生成物提交。

仅发 TS SDK、Rust 未落地：**不得宣称 #14 的问题已解决**（报告者是 xylitol）。

## 8. 风险矩阵与降级

| 风险 | 证据 | 阈值 | 降级 |
| --- | --- | --- | --- |
| jco 产物 `bun build --compile` 找不到 wasm | 本仓 7zz 已踩过 `$bunfs`（`build-binary.ts` L11–15） | compile 后 `--version` 之外的 `analyze` 抛路径错 | `--base64-cutoff` 拉满；再不行 define 注入 b64，同 7zz |
| WASI shim 进浏览器 | [jco WASI 默认 map](https://bytecodealliance.github.io/jco/transpiling.html) | generated JS import `preview2-shim` | 强制零 import component；CI `wasm-tools print` 禁 `import` |
| 投影解析器 ≠ cucumber 边角 | 0.16 已吞 0 步表 | Phase 1 corpus 任一 diff | 先 B（patch 0.16）引导，golden 仍对 JS；或把 cucumber testdata 加入（只测投影字段） |
| 双套 E 门语义差 | `validate.ts` vs `xstateTransitions.ts` | 同夹具两端诊断码集合不等 | 并入 kernel 前写差异表，规格钉一套 |
| wasm 体积 > 2MB npm | 估 0.4–1.2MB | 发布包 > 2MB | `jco --optimize --minify`；parser `no_std`+alloc |
| jco×compile 不可接受阻塞 | 发布矩阵 5 OS（`release.yml` L18–36） | 任一台 compile 失败或启动 +analyze > 5s | **napi-rs** 仅 CLI 原生；Studio 仍要 wasm。**禁止** CLI JSON-RPC 当用户契约（可当 CLI 内部，不得写进 xylitol 文档） |
| xylitol 过早拆 `#[scenario]` | 空绑定无 oracle = 纯文档 | oracle 未绿 | 技能写明：SDK 未落地不得拆 |

napi-rs 只作 CLI 降级，不能替代 Rust crate（xylitol 要原生）也不能替代 `./browser`（Studio 无 native addon）。

## 附录：最小公共 API

`machine-key` = `makeMachineKey`（`model.ts` L181–187）。

Rust `llmanspec`：

```rust
impl LlmanSpec {
    pub fn load(root: impl AsRef<Path>) -> Result<Self, Error>;
    pub fn from_entries(files: &[SpecFile]) -> Result<Self, Error>;
    pub fn machines(&self) -> &[Machine];
    pub fn machine(&self, key: &str) -> Option<&Machine>;
    pub fn diagnostics(&self) -> &[Diagnostic];
}
impl Machine {
    pub fn edges(&self) -> &[Edge]; // Edge::{State, Flow}；State { from, event, to, .. }
}
```

Rust **不用** `当前` 当字段名（合法 ident 但 rstest/生态差）。方言原文在 `raw_columns`。TS 可加 getter `e.当前` 映到 `from`（locale 锁 zh-Hans 时）。

TS `@llman-sdd/spec`：

```ts
class LlmanSpec {
  static load(root: string): Promise<LlmanSpec>;
  static fromEntries(files: readonly { path: string; utf8: string }[]): Promise<LlmanSpec>;
  machines(): Machine[];
  machine(key: string): Machine | undefined;
  diagnostics(): Diagnostic[];
}
```

`./browser` 只导出 `fromEntries`。

Python 同名 `LlmanSpec.load` / `machine` / `edges`。
