# Tasks: CLI 事件驱动动态提示（Just-in-Time Hints）

- [x] T1: 落地规格变更（在 `llmanspec/specs/cli.feature` 新增 `@req:r203` 规则、可执行 BDD 场景及 Studio `@decision_table` 0 步决策表），通过 `validate --specs --strict` 与 `studio validate --specs`
- [x] T2: 在 `packages/core/src/hints/jitHints.ts` 实现纯核心动态提示生成器（遵循 `core-zero-io`）并导出至 `@llman-sdd/core`
- [x] T3: 在 `apps/cli/src/cli-shared.ts` 添加 `emitCliHint` 统一渲染出口（`--json` / `--compact-json` 严禁输出文本提示）并同步更新 `SKILL_DESCRIPTIONS` 为 0.12 五领域技能
- [x] T4: 接入 `change new`、`change start`、`validate --check` 与 `studio validate` 的事件驱动动态提示（常规只读成功命令保持静默）
- [x] T5: 补充单元测试（`tests/unit/jit-hints.test.ts`）与 BDD 步骤（`tests/bdd/steps/cli.ts`），运行全量 `bun run qa` 与 `validate add-cli-jit-contextual-hints --check --strict` 全绿，并由独立只读裁判审查通过（无 CRITICAL）
