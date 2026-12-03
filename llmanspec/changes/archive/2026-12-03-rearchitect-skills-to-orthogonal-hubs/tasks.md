# Tasks: 重构 0.12 技能为 5 个纯粹领域能力、结果导向门禁与独立裁判多侧面审查

- [x] T1: 落地规格变更（更新 `init-generators.feature`、`config-schema.feature`、`monorepo-structure.feature`、`peripheral-commands.feature` 并落盘 Studio `@flow`/`@nodes` 0 步图大纲），通过 `validate --specs` 与 `studio validate --specs`
- [x] T2: 松绑结果导向门禁（`packages/core/src/report/show.ts` 中 `design.md` 与 `tasks.md` 缺席自动豁免、存在即校验）并补充/更新相关单测与 BDD
- [x] T3: 扩展配置 Schema（`packages/core/src/config/schema.ts` 新增可选 `review.handoff_mode` 与 `review.handoff_file`）并重新生成 `artifacts/schema/configs/en/llmanspec-config.schema.json`
- [x] T4: 升级技能目录生成器（`packages/core/src/templates/skills.ts`、`packages/core/src/init/init.ts`、`apps/cli/src/commands/init.ts`）支持 5 个领域技能包的嵌套 `playbooks/` 与 `references/` 渲染、原子清理旧目录/子文件与迁移摘要输出
- [x] T5: 重写 `packages/core/templates/zh-Hans/` 为 5 个正交领域技能包（`specs`/`studio`/`change`/`review`/`autopilot`）+ 按需子手册 + 治理下沉 `llmanspec-agents-stub.md` + 精简共享单元
- [x] T6: 移除 STC 机械文风门禁（删除 `scripts/check-stc.ts`、`scripts/stc-baseline.json`，同步清理 `scripts/qa.ts`、`package.json`、`tests/bdd/assert/quality-gates.ts`、`tests/unit/template-guidance-parity.test.ts`）
- [x] T7: 更新单测与 BDD 步骤（`tests/unit/`、`tests/bdd/steps/init.ts`、`tests/unit/template-guidance-parity.test.ts`、`tests/unit/template-cli-parity.test.ts`），刷新 `.agents/skills/` 与 `tests/golden/baseline/skills/`
- [x] T8: 运行全量门禁 `bun run qa` 与 `bun apps/cli/src/main.ts validate rearchitect-skills-to-orthogonal-hubs --check --strict` 全绿，并由独立只读子代理完成多侧面审查（无 CRITICAL）
