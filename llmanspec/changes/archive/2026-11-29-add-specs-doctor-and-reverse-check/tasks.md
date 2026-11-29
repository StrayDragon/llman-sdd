# Tasks

> 验收 seam：① 含 `check_dangling_bdd_command` 的 config 能加载，schema artifact 含该字段；② `validate --check` 对反向命令 batch-once、非零 ERROR、与 `check_command` 可并存，两条都未配时 INFO 无效果；③ archive 在已配置时合并前执行反向，失败零写入，未配置不阻断；④ 渲染 `llman-sdd-specs-doctor` 含 Features/Gherkin 章、人裁决、已合入命令，ethics 与 golden 过门。前后对比类判据在 change 分支上相对 merge-base 测量。

- [x] T1 规格落地：`config-schema` / `validation` / `change-lifecycle` / `init-generators` 四条规则与嵌套场景（见绑定分支 specs）。BDD 步骤可暂红，实现时补齐。

- [x] T2 `[blocked-by: T1]` config：zod `specs.check_dangling_bdd_command`、r5 字段域、JSON Schema artifact、`DEFAULT_CONFIG` 注释示例。加载用例：有键成功；无键与旧 config 成功。

- [x] T3 `[blocked-by: T2]` `validate --check`：harness 有序执行正向与反向；反向失败 ERROR 含 `dangling bdd check failed`；只配反向也执行；两条都未配才 INFO 无效果；嵌套守卫覆盖反向。cwd 项目根，batch-once。

- [x] T4 `[blocked-by: T3]` `change archive`：已配置反向则在 `check_command` 之后、合并之前执行；失败退出 1、无合并无改名；未配置跳过且收口成功；`--no-check` 与 `needs_specs_change: false` 跳过反向。

- [x] T5 `[blocked-by: T1]` 技能：`llman-sdd-specs-doctor` 模板登记 `OPTIONAL_SKILL_FILES`；propose/apply 预防句；stc 基线；`init --update` 刷新 `.agents/skills/` 与 golden。渲染场景断言 Features/Gherkin、人裁、`validate --check`、`spec unbound`，且不含未合入子命令。

- [x] T6 本仓 dogfood：`scripts/check-dangling-bdd.ts` 写入 `specs.check_dangling_bdd_command`；清扫 unused step，使该命令退出 0。
