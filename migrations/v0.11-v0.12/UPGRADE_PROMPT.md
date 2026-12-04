# llman-sdd v0.12.0 通用升级提示词（AI Coding Agent 版）

将以下提示词完整复制粘贴给你的 AI Coding Agent（Claude Code / Codex / Cursor / Antigravity 等），即可安全、可验证地将任意存量版本（`v0.8` ~ `v0.11`）的项目升级至 `llman-sdd v0.12.0`。

---

```text
请帮我将当前仓库的 llman-sdd 工作流配置、技能与规格迁移升级到 v0.12.0（如我未指定当前版本，请先自动探测仓库版本）。

## 安全边界与红线（必须严格遵守）
1. 先检查 `git status`：如果工作区不干净，先停下来告知我处理，不要在脏树上混杂升级改动；确认干净后新建独立升级分支（如 `git switch -c chore/upgrade-llman-sdd-0.12`）。
2. 严禁修改业务代码与测试逻辑（除非 Step 4 中确实探测到需要更新的源码 `@llmanspec:` 注释锚点）；严禁删除或改写 `.agents/skills/` 下非 `llman-sdd-` 前缀的用户自定义技能。
3. 严禁修改、删除或非交互调用 `llmanspec/theorems/`；若发现旧版 `llmanspec/theorems/*.md` 或 `.theorems.lock.json`，必须停下来提示我亲自在交互终端运行 `llman-sdd theorem migrate && llman-sdd theorem lock`。
4. 严禁跳过验证或伪造门禁通过（不得用 `--no-check` 冒充真实验收）；每个验证命令必须真实执行并记录退出码。
5. 遇到图方言表语义歧义（如无法确定无 tag 表格是普通数据表还是状态机/流程图）、或存量规格存在历史阻塞错误时，停止猜测并把具体文件与行号列给我确认。

## 标准化执行步骤（请逐项执行并记录结果）

### Step 1：确认 CLI 版本并探测仓库现状
1. 运行 `llman-sdd --version`，确认当前已安装 CLI 为 `0.12.x`（未就位则停止并提醒我先升级 CLI）。
2. 探测以下状态并简要汇报：
   - 读取 `llmanspec/.sdd-state.json`（或回退只读 `llmanspec/.context/sdd-state.json`）中的 `cli_version`；若缺失，根据 `llmanspec/config.yaml` 与 `.feature` 特征推断起始版本（若仍不明确可按 `0.11.0` 起步并兼容排查更早残留）。
   - 检查 `llmanspec/config.yaml` 是否含废弃键（`extra_skills`、`specs.check_transitions`、`bdd:`）或缺少 `locale:`。
   - 列出 `.agents/skills/` 下现有 `llman-sdd-*` 技能与非 `llman-sdd-` 自定义技能；检查仓库根 `AGENTS.md` 是否残留 `<!-- LLMANSPEC:START -->` 托管块。
   - 扫描 `llmanspec/specs/**/*.feature` 是否存在：
     a) 历史头部 `# capability:` / `# scope:` / `# reviewed-through:`；
     b) 旧图方言标签 `@transitions` / `@states` / `@no-transitions` / `@ignore` / `@decision`；
     c) 旧图方言列名 `from` / `event` / `to` / `guard` / `初始状态` / `事件` / `目标状态` / `守卫` / `状态` / `子机` / `网关` / `落地锚点`；
     d) 无 tag 但疑似状态流转/流程的例子表。
   - 检查是否存在 `llmanspec/theorems/*.md` 或 `.theorems.lock.json`（常规 v0.11.0 仓库通常没有，无需处理）。
   - 扫描源码中是否存在旧 `@llmanspec:machine:` 或裸 `@llmanspec:rN` 锚点注释。
   - 检查仓库根是否存在 `.uncomment.toml` / `.uncommentrc.toml` / `uncomment.toml` 与本地 `.llman-sdd/studio/states/*.json`。

### Step 2：获取官方跨版本迁移手册
运行：
`llman-sdd project migrate prompt --from-version <探测或指定的起始版本> --to-version 0.12.0`
阅读输出的跨版本 checklist，将其中适用当前仓库的条目纳入后续步骤。

### Step 3：刷新技能包、托管块与 `.uncomment.toml`
1. 运行 `llman-sdd init --update`。
   - 确认输出摘要显示旧 `llman-sdd-*` 技能已收敛为 5 个正交领域技能（`llman-sdd-specs`、`llman-sdd-studio`、`llman-sdd-change`、`llman-sdd-review`、`llman-sdd-autopilot`）。
   - 确认全部非 `llman-sdd-` 自定义技能完好保留。
   - 确认 `llmanspec/AGENTS.md` 已更新且仓库根 `AGENTS.md` 不再含 `LLMANSPEC:` 托管块。
   - 若仓内原有 `.uncomment.toml`，确认已幂等补齐 `@llmanspec:`、`LLMANSPEC:` 与 `llmanspec/**`、`.llman-sdd/**`、`.agents/skills/llman-sdd-*/**` 排除规则。
2. 运行 `llman-sdd init --check`（必须退出 0）。

### Step 4：按探测结果分流迁移
按 Step 1 探测到的实际命中使用对应规则逐项处理（未命中项直接跳过）：
1. **配置清理（`llmanspec/config.yaml`）**：
   - 删除 `extra_skills`、`specs.check_transitions` 等废弃键；若存在旧 `bdd:` 段则迁入 `specs:`；若缺少 `locale` 则显式补 `locale: zh-Hans`。
2. **存量冻结卡与历史规格头（若从 <= 0.10 升级）**：
   - 若归档中存在旧 `---` 围栏卡，运行 `llman-sdd project migrate frozen-cards-unfence`。
   - 若从 <= 0.9 升级或存在 `# capability:` / `# scope:` / `# reviewed-through:` 头部注释（0.10+ 视为惰性注释，不影响通过但建议顺手清理），可移除旧头行并核对 `功能:` 标题与 spec id 一致。
3. **旧图方言重写（若命中旧图标签或旧列名）**：
   - 严格使用唯一白名单 tag：`@state` / `@flow` / `@nodes` / `@decision_table`（每场景仅 1 个；原 `@no-transitions`/`@ignore` 直接删除 tag）。
   - `zh-Hans` 配置只用中文列名：`@state` 用 `当前 | 触发 | 目标`（可选 `条件 | 动作 | 执行方 | 边类型 | 元信息`）；`@flow` 用 `当前步骤 | 分支 | 下一步`（可选列同上加 `验证`）；`@nodes` 用 `节点` 加可选 `类型 | 引用 | 执行方 | 人类说明 | 完成标准`（**禁止再写 `落地锚点`**）。
   - 全部图方言 `场景大纲:` 下保持 **0 步骤**（删除所有 `假如/当/那么` 占位步骤行，直接接 `例子:`）。
   - 若某状态只有单条带 `条件` 的出边而缺少无条件/互补兜底分支，会触发 `W1` 告警（`--strict` 下失败），请补充兜底边或确认语义。
   - 改完立即运行 `llman-sdd spec transitions` 核对规则。若遇到语义歧义或无 tag 疑似图表的边界，停下来问我。
4. **旧人类定理（仅当存在 `llmanspec/theorems/*.md` 或 `.theorems.lock.json` 时）**：
   - 立即暂停此项，提示我由人类在交互终端亲自执行 `llman-sdd theorem migrate && llman-sdd theorem lock && llman-sdd theorem check --strict`。
5. **源码旧锚点与本地 Studio 草稿**：
   - 若存在旧 `@llmanspec:machine:<key>` 或裸 `@llmanspec:rN`，按统一坐标改写为 `@llmanspec:req:rN` 或 `@llmanspec:req:rN#<场景名>`（场景名含空格写成 `@llmanspec:req:rN#"带空格 场景"`）。
   - 若 `.llman-sdd/studio/states/*.json` 存在旧三段式 key 草稿且确认无未提交人工编辑，询问我后执行 `llman-sdd studio state prune --all`。
6. **检查新关键配置**: 有个新功能配置项目在 llmanspec/config.yaml - specs.check_dangling_bdd_command, 请参考 llman-sdd 的配置找到当前使用测试框架runner是否有提供方便检查方式, 进行集成并扫描, 报告结论情况, 大部分应该是无bind的坏case, 但是要关注其受影响关联的业务代码, 整理后询问用户建议

### Step 5：最终门禁验收与汇报
串行执行以下门禁并如实汇报每个命令的真实退出码与关键输出：
1. `llman-sdd init --check`
2. `llman-sdd validate --specs --strict`（若仓库原本已有历史 spec 错误，请明确区分「历史遗留问题」与「本次升级/新门禁引入问题」，不要强行篡改规格语义）
3. `llman-sdd studio validate --specs`（若存在图方言规格）
4. `llman-sdd theorem check`（以及仓库既有的 `llman-sdd validate --check` 或项目测试命令，若无 `specs.check_command` 则说明跳过原因）

最后输出：
- 升级变更摘要（分支名、更新/删除/保留的文件与技能清单）
- 各门禁命令真实退出码与结论
- 需要我人工确认或执行的待办清单（如有）
```
