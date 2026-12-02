# 本仓 specs 与 BDD runner 胶水对账

扫描对象：当前工作区 `llmanspec/specs/**/*.feature`（18）+ `tests/bdd/features/smoke.feature`，对照 `tests/bdd/steps/*.ts` 注册表与 `tests/bdd/runner.ts` 的 `compilePattern` / `matchStep`。实跑 `bun test tests/bdd`：379 pass / 0 fail。

## 结论

可执行 GWT 步骤无缺失胶水（静态 undefined = 0）。runner 绿不能说明测试树与活规格字面对齐：有死绑定、同文多注册、以及 e2e/夹具场景名不在活规格里。

## Undefined

无。展开场景大纲后 1367 条可执行步骤实例，对 980 条 step pattern，未命中 0。

## Unused（死胶水，runner 不失败）

30 条 pattern 与当前 specs + smoke 中任意展开步骤文本均无匹配。

| 文件 | 条数 | 与活规格的关系 |
| --- | ---: | --- |
| `tests/bdd/steps/migrate-scope.ts` | 11 | `strip-legacy-headers`、`--version-expr` 已 MUST NOT 存在 |
| `tests/bdd/steps/validation.ts` | 5 | `# scope:` 路径 WARNING、孤儿 WARNING 等步骤原文已撤 |
| `tests/bdd/steps/cli.ts` | 4 | `config skills`、`index check` compact-json 原文已撤 |
| `tests/bdd/steps/studio-web.ts` | 3 | 泛化 `{from}/{event}/{to}` 三件套，活规格用具体文案 |
| `tests/bdd/steps/lifecycle.ts` | 2 | `切到特性分支再运行 change start` 等原文已撤 |
| `tests/bdd/steps/output-contract.ts` | 2 | 旧 then `输出含 Stage 的文本`；活规格为 `文本模式不设门且输出 Stage` |
| `tests/bdd/steps/peripheral.ts` | 2 | `index rebuild --backend rag` 无对应场景 |
| `tests/bdd/steps/spec-unbound.ts` | 1 | 旧 then `unbound 单条含 reqId 与文件路径` |

这是「规格已换、胶水仍像关键代码」的本仓实证。扫描器从 specs 出发时，这些是测试侧多余字面，不是「新规格未找到」。正式化前勿把它们当需求。

## 同文多注册

约 30 个步骤实例命中同 kind 多条 pattern（`matchStep` 取先注册者）。最多的是 `对其运行 change archive`、`对其运行 change start` 在 `lifecycle.ts` 双份。suite 仍绿；后注册条目可被改而不生效。字面扫描会列路径，不会消歧。就地改 glue 时先看注册顺序。

## 图方言

仅 `studio-web.feature` 的 `场景大纲: Studio Web 主态流转`（`@state`）为 0 步大纲，不要求 GWT glue。

## 测试树场景名 / e2e 字面

BDD runner 不以场景标题为绑定键。下列字符串不出现在当前 `场景:` / `场景大纲:` 名中，属 hygiene 字面扫描的第二类（非 undefined）：

- e2e：`场景大纲: 订单主流程` 等（`tests/e2e/studio/`）
- step 夹具：`报销主流程`、`写入审计`、`验收样例` 等

## 姊妹仓发现（能否自动找到胶水根）

| 仓 | 形态 | 能自动找到什么 | 不能当成真理的 |
| --- | --- | --- | --- |
| 本仓 | bun 桥，`run.test.ts` walk `llmanspec/specs` + `tests/bdd/features` | `tests/bdd/steps/*.ts` 的 `bdd.given/when/thenStep` 字符串 vs 可执行 feature | 30 条死胶水、同文双注册；e2e 场景名 |
| xylitol | `specs.framework: rstest-bdd`；仅 `#[scenario(path,name)]`，无 `scenarios!` | `bindings_*.rs` 的 `name=` vs `场景:`（强）；`steps_*.rs` 的 `#[given("…")]` vs feature（弱） | 共用 `steps_shared_thens`；`{param}`；无 `cargo bdd unused` |
| crystalith | 同族 bun 桥，但 runner **只**加载 `apps/server/tests/bdd/features/` | 胶水在 `apps/server/tests/bdd/steps/common.ts`；应对那棵 feature 树 | 若拿 `llmanspec/specs` 去对 step 会错位（产品规格 ≠ 可执行 Gherkin） |
| scalim | `check_command: just test`；无 pytest-bdd；`tests/` 零 `@req` | 指纹「无 BDD 宏」→ **停止 glue 扫描** | GWT 去撞 pytest 会误报；治理脚本是另一条线 |

## 方法边界

Step 提取靠正则抓 `bdd.given` / `when` / `thenStep` 首参；unused 以 `pattern.test(text)` 计「用过」，不模拟注册顺序。`@skip` / `@experimental` 未进分母。未跑 `bun run qa`。
