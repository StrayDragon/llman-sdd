# Tasks

## 1. 规格与图谱设计（先图后码）

- [ ] 在 `llmanspec/specs/spec-validation.feature` 新增全仓锚点校验规则与 `validate --anchors` 判定矩阵（`@decision_table`）
- [ ] 在 `llmanspec/specs/spec-authoring.feature` 新增 `--emit-anchor`、`spec anchor add`、`spec anchor sync` 规则、锚点闭环主干图（`@flow` + `@nodes`）与重命名配对决策表（`@decision_table`）
- [ ] 在 `llmanspec/specs/config-schema.feature` 补齐 `specs.anchors` 配置段契约
- [ ] 在 `llmanspec/specs/studio-drift.feature` 对齐与 `validate --anchors` 共享扫描内核的约束
- [ ] 运行 `llman-sdd validate --specs --strict` 与 `llman-sdd studio validate --specs` 并经人类确认图谱

## 2. Core 纯域实现（零 I/O）

- [ ] 将跨语言 `@llmanspec:req:` 扫描内核下沉至 `packages/core/src/spec/`，新增 `malformed` 诊断与 docstring/块注释覆盖，`studio` 侧改为复用
- [ ] 实现纯域全仓锚点校验器（`req` + 场景/图块统一索引、`malformed`/`missing_req`/`missing_scene` 诊断）
- [ ] 扩展 `packages/core/src/config/` 的 `specs.anchors` schema 并同步重新生成 config JSON Schema artifact
- [ ] 实现纯域锚点注释格式化/幂等插入与 `spec anchor sync` 场景重命名配对及代码改写引擎

## 3. CLI 适配层

- [ ] 在 `apps/cli/` 实现 `validate --anchors`、`specs.anchors.enabled` 接入 `validate --check`、全仓文件遍历与默认排除目录（仅 `node:` API）
- [ ] 在 `apps/cli/` 为 `spec add-scenario` 增加 `--emit-anchor`
- [ ] 在 `apps/cli/` 新增 `spec anchor add` 与 `spec anchor sync --since <ref> [--dry-run] [--map <old=new>]`

## 4. 测试与门禁验证

- [ ] 补齐单元测试（扫描/畸形/docstring、全仓校验、锚点注入幂等、sync 单对单与歧义处理）与 BDD/集成测试
- [ ] 串行执行 `bun run qa`、`llman-sdd validate anchor-validation-and-sync --check --strict` 与 `llman-sdd theorem check --deny-changes --run-verify`
- [ ] 完成 `llman-sdd-review` 独立只读复验
