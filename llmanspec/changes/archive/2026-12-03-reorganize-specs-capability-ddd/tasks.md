# Tasks：按 DDD 有界上下文重组 specs capability 命名与边界

- [x] 实现本仓 capability DDD 命名门禁单测（对应 `monorepo-architecture` `@req:r204`）并绑定 BDD 步骤
- [x] 更新 `apps/studio/src/routing/domainGroups.ts` 的 `KNOWN_DOMAIN_RULES` 以适配 7 个 DDD 有界上下文与新 capability id
- [x] 更新 `llmanspec/AGENTS.md` 中的 specs DDD 命名规范表与 `studio-workbench.feature` 真源路径引用
- [x] 核查并修复引用旧 `.feature` 文件名或 capability id 的单测与夹具（保证在绑定分支上相对 merge-base 测试用例数不减少）
- [x] 逐级验证：定向单测 → `bun test tests/bdd` → `bun run qa` → `llman-sdd validate reorganize-specs-capability-ddd --check --strict`
