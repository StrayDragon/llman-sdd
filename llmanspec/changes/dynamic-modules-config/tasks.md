# 任务：动态模块面配置、validate 分级与根 AGENTS 指针注入

## 规格先行

- [ ] 新增 `llmanspec/specs/config-modules.feature`：modules 字段域与解析、面注册表与派生、validate 分级与显式优先、存量 WARNING、init 按面塑造与 theorems/glossary upsert、根 AGENTS 瘦指针、技能候选与片段、写命令门禁；适用场景以 [[图谱标签]]（@state/@flow/@decision_table/@nodes）表达
- [ ] 修订既有规格：config-schema r5/r37、init-templates r19/r93/r216、skills-distribution r122/r163 与本面的一致性
- [ ] `llman-sdd validate --specs --strict` 与 `llman-sdd studio validate --specs` 通过，图大纲结论一致

## Phase 0：解析器与配置面

- [ ] core 新增 modules 解析器与面注册表（纯函数），`sddConfigSchema` 增 `modules` 段（宽松未知键）
- [ ] 未知面键/冲突子段的加载期一次性 WARNING 接线（复用 legacy 告警通道）
- [ ] `config` 概览增 modules 要素；默认配置注释示例；schema artifact 重生成（`bun run gen:schema`）
- [ ] 定向单测：缺省全开、逐面关闭、null 配置、派生关系、重定向兼容（全开等价旧行为）

## Phase 1：validate 分级

- [ ] 聚合范围与 `--check` 附加门按面跳过；人读 NOTE 与机器 `surfaces`/`skipped` 字段
- [ ] 显式作用域照存量执行 + NOTE；单 item 消歧在 specs 禁用时直走 change
- [ ] 已禁用面存量文件一行 WARNING（不阻断）
- [ ] change 域 `specsEnabled` 注参：specs-landed/sibling overlap/收口门/收口 harness 联动；glossary `reqExists` 在 specs 禁用时跳过 dangling
- [ ] 定向单测与 BDD 绑定更新（validate/change/glossary 相关场景）

## Phase 2：init、引导面与技能选择

- [ ] `runInit` 按面建目录/`.gitkeep`；子目录同步增 `skipped-disabled`；theorems/glossary 启用时建目录并 upsert AGENTS（theorems 只读容忍不变）
- [ ] 根 `AGENTS.md` 瘦指针块写入（仅仓库根实例），退役 `stripRootAgents` 剥离逻辑；`isValidRoot` 判定对称放宽（如涉及）
- [ ] `skillCandidates` 按面过滤；`init --check` 期望集对齐候选集；命名空间清理沿现行通路
- [ ] 定向单测：逐面关闭的 init 产物面、根指针幂等与标记外保留、--check 应装集

## Phase 3：技能片段与写命令门

- [ ] 五技能面专属句条件块 + `buildTemplateVars` 面变量；ethics frontmatter 通用化；golden 基线重刷并与全开预期 diff 对账
- [ ] 写命令按面硬拒绝（spec 写、change 生命周期、glossary init、studio 写路径与整组）；读命令显式放行 + NOTE
- [ ] 模板 parity 门禁按面覆盖（全开必含标记不回退、关面缺席断言补齐）
- [ ] 项目迁移手册登记 `modules:` 新段（`project migrate` 注册表）

## 验收

- [ ] 定向单测 → 定向 BDD 逐级扩大至全绿（分支相对 merge-base 测量，测试用例数不缩水）
- [ ] `llman-sdd validate dynamic-modules-config --check --strict` 真实 harness 输出留证
- [ ] `bun run qa` 全量门禁通过（含 golden、schema、guidance terms 与 Standards 门）
- [ ] `llman-sdd theorem check --deny-changes --run-verify` 通过且本 change 未触碰 `llmanspec/theorems/`
- [ ] 独立裁判（llman-sdd-review）无 CRITICAL
