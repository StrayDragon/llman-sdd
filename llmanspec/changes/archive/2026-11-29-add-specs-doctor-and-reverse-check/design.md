# 反向检查命令与规格体检技能

## 命令面（不加新子命令）

| 步骤 | 已有命令 |
| --- | --- |
| 正向 + 可选反向 | `llman-sdd validate --check` |
| 收口门（反向仅当已配置） | `llman-sdd change archive` |
| SDD 需求绑定 | `llman-sdd spec unbound` |
| 结构门 | `llman-sdd validate --specs --strict` |

技能只引用上表。项目脚本本身写在 `specs.check_dangling_bdd_command`，由用户仓库维护（例如 `cargo bdd unused`、`cucumber --dry-run --format usage`、自写 `just bdd-unused`）。本工具不解释脚本输出，只看退出码。

## 为何独立键，不塞进 `check_command`

| | 塞进 `check_command` | 独立 `check_dangling_bdd_command` |
| --- | --- | --- |
| 正向绿 vs 反向红 | 一条脚本必须同时表达两种政策 | 项目可让测试绿、反向另门 |
| 未配置 | 不能单独关掉反向 | 缺省不跑、不 WARNING |
| 嵌套 / `--no-check` | 已有守卫可复用 | 同一套守卫覆盖两条 |

`framework` 不派生反向命令：无法从「pytest-bdd」断言用户有 unused 门。

## harness

`packages/core` 继续零 I/O。现有 `HarnessGate` 只有一条 `runCommand`。本 change 扩成有序命名命令表（`check` / `dangling`），CLI 从 config 填入。每条独立 batch-once 缓存；`--check` 两条都配时都跑（正向失败不短路 dangling，agent 一次看全）。消息前缀：

- 正向：沿用现有 `spec check passed/failed`
- 反向：`dangling bdd check passed` / `dangling bdd check failed`（含退出码与展开命令）

`--check has no effect` 仅当两条都未配置。只配反向时不得再报 `specs.check_command is not configured` 为无效果。

archive：先跑 `check_command`（现有 r81），通过后再跑 `check_dangling_bdd_command`（若有）。反向失败零写入。未配置反向不输出 `specs.check_command` 那种引导 WARNING。

## 技能 `llman-sdd-specs-doctor`

登记 `OPTIONAL_SKILL_FILES`。不进 `MANUAL_INVOCATION_SKILLS`。触发句（description 首句）：在用户项目中诊断规格健康时使用。

```mermaid
flowchart TD
  start[调用 specs-doctor] --> observe[观察 config.yaml / 测试入口 / 源码]
  observe --> chapters{按仓里实际存在的面选章}
  chapters --> gherkin[Features / Gherkin 章]
  chapters --> sdd[spec unbound / validate]
  gherkin --> configured{check_dangling_bdd_command?}
  configured -->|有| check["validate --check"]
  configured -->|无| observeGlue[观察胶水与 specs 字面]
  check --> candidates[反向失败或候选列表]
  observeGlue --> candidates
  candidates --> human{人裁}
  human -->|规格漏了| propose[propose 补规格]
  human -->|不再需要| delete[删胶水, 再 rg 相关实现]
```

Features / Gherkin 章约束：

- 指纹（rstest-bdd `#[scenario]`、bun `bdd.given`、两棵 feature 树、无 step def）只作提示词线索，不得写成封闭枚举或「项目必为某组合」。
- 缺规格 → propose；不再需要 → 删胶水。禁止为过测试倒改规格、禁止平行注册。
- 其它章可调用 `spec unbound`、`validate`（含 `--check`），不发明命令。

行数：新模板宜 ≤ 80 行，ethics 五键走共享单元。改完 `init --update` 与 golden。

## propose / apply 预防

改 `.feature` 的场景标题或 GWT 时，在同一 change 内就地改 step / `name=` 等绑定字面。已配置反向命令则改完 `validate --check`。指引写入 propose 与 apply 模板，并对账进 r70 门禁标记。

## 本仓 dogfood

`scripts/check-dangling-bdd.ts`：扫 `tests/bdd/steps` 的 `bdd.given|when|thenStep` 字面，用 runner 的 `compilePattern` 对照 `llmanspec/specs` 与 `tests/bdd/features` 展开后的步骤文本。无一命中即 unused，退出码 1。配置在 `llmanspec/config.yaml` 的 `specs.check_dangling_bdd_command`。just 单门 `dangling-bdd` 不进 `qa`（避免与 r2 门禁集合扩面）；`validate --check` / `change archive` 经该键消费。

## 非目标

- 一级 TS runner / usage JSON 协议（delay `add-unified-ts-spec-runner`）
- `@req` 换执行键（delay `add-spec-glue-hygiene` 方向 C）
