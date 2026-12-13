# Tasks

- [ ] T1: 在特性分支更新 `llmanspec/specs/config-schema.feature` 与 `llmanspec/specs/spec-validation.feature`（含 `@decision_table`/`@flow`/`@nodes` 图谱规格）并通过 `validate --specs --strict` 与 `studio validate --specs`
- [ ] T2: 扩展 `packages/core/src/config/schema.ts` 支持 `specs.attestation_ignore` 并运行 `bun run gen:schema` 同步 Schema 产物
- [ ] T3: 在 `packages/core/src/validation/attestation.ts` 实现纯域凭证模型、自适应 TTL、16 条自动裁剪与统一决策器
- [ ] T4: 在 `apps/cli/src/` 实现只读两段式 Git 工作区哈希、Fail-Closed 降级、`.llman-sdd/attestations.json` 原子读写与幂等 `.llman-sdd/.gitignore`
- [ ] T5: 接入 `validate` 与 `change archive`（`--force-check` / `--defer-spec-check` / CI 守卫 / 可观测 `[INFO]` 日志）
- [ ] T6: 补齐纯域单测、CLI 集成单测与 BDD 步骤绑定，运行全量门禁 `bun run qa` 与 `validate spec-check-attestation --check --strict`
