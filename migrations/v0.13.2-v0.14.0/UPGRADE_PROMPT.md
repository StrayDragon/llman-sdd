# llman-sdd v0.14.0 升级提示词（AI Coding Agent 版）

将下方代码块整体复制给你的 AI Coding Agent（Claude Code / Codex / Cursor / Antigravity 等），即可把 `v0.13.x` 项目升级到 `llman-sdd v0.14.0`。更早版本请先用 `llman-sdd project migrate prompt --from-version <起始版本> --to-version 0.14.0` 取得累积手册。

```text
请帮我把当前仓库的 llman-sdd 从 v0.13.2 升级至 v0.14.0。

## 红线（必须遵守）
1. 先运行 `git status`：工作区不干净就停下来告诉我；干净后新建分支 `git switch -c chore/upgrade-llman-sdd`。
2. 不改业务代码与测试逻辑；不动 `.agents/skills/` 下非 `llman-sdd-` 前缀的自定义技能。
3. 不修改、删除或非交互调用 `llmanspec/theorems/`；定理相关问题停下来交给我处理。
4. 不跳过验证、不伪造门禁通过；每条验证命令必须真实执行并报告退出码。
5. 遇到语义歧义或存量历史错误，停止猜测，列出文件与行号让我确认。

## 步骤
### Step 1：排查脚本对人读输出的依赖
1. `llman-sdd` 的人类可读输出与交互提示已全量中文化（Breaking）；探测项目脚本与 CI 是否 grep/解析旧英文人读输出（如 `OK spec/`、`FAIL spec/`、`Totals:`）。
2. 如存在机器消费场景，改为使用 `--output json` 或 `--output toon`，避免依赖人类可读文本；JSON/TOON 字段键名、状态码、日志前缀与 `--help` 仍为英文。

### Step 2：核对规格 (spec) 检查验收凭证与 CI 旗标
1. `validate --check` 与 `change archive` 现默认在 Git 仓库复用 `.llman-sdd/attestations.json`（自动写入 `.llman-sdd/.gitignore`）；如需忽略派生/生成目录，可在 `llmanspec/config.yaml` 的 `specs.attestation_ignore` 中补充 glob。
2. 确认 CI 脚本未传入 `--defer-spec-check`（CI 环境下该旗标将以退出码 2 拒绝）；如需强制重跑可使用 `--force-check`。

### Step 3：核对全仓代码锚点（新增）
1. 可选在 `llmanspec/config.yaml` 的 `specs.anchors` 下配置 `enabled`、`roots`、`ignore`；`enabled: true` 时 `validate --check` 自动纳入全仓 `@llmanspec:req:` 锚点校验，缺省不改变既有行为。
2. 运行 `llman-sdd validate --anchors`（默认 `WARNING` 放行），按 `file:line` 修复 `malformed` / `missing_req` / `missing_scene`；需要阻断时运行 `llman-sdd validate --anchors --strict`。
3. 新建场景可用 `llman-sdd spec add-scenario <capability> <req_id> <scenario_id> --emit-anchor` 获取规范锚点片段，或用 `llman-sdd spec anchor add <req_id> [--scene <标题>] --file <path>` 幂等注入。
4. 场景标题重命名后先运行 `llman-sdd spec anchor sync --since <ref> --dry-run` 审阅待改清单，再执行同一命令完成原子改写；存在歧义时用 `--map <old=new>`。

### Step 4：检查术语表 (glossary) `@req` 软锚点与依赖图环检测
1. 若项目存在 `llmanspec/glossary/`，运行 `llman-sdd glossary check`，查看是否存在新增的 `@req:rN` 悬空锚点 `WARNING` 并按需修正。
2. 若项目维护 `llmanspec/changes_deferred/`，可运行 `llman-sdd graph --scope all --check` 确认活跃与延后变更之间无 `depends_on` 依赖环。

### Step 5：刷新技能包与托管块
1. 运行 `llman-sdd init --update`，同步内置术语表指引、规格检查验收凭证说明、全仓锚点校验指引与 5 个 `llman-sdd-*` 技能（含 `llman-sdd-specs/references/graph-hygiene.md`）。
2. 运行 `llman-sdd init --check`，必须退出 0。

### Step 6：门禁验收与汇报
依次真实执行，并报告退出码与关键输出：
1. `llman-sdd init --check`
2. `llman-sdd theorem check --strict`
3. `llman-sdd validate --all --strict`
4. `llman-sdd validate --anchors`（如启用 `specs.anchors` 或修复了锚点）
5. 若配置了 `specs.check_command`，运行 `llman-sdd validate --specs --check`

最后输出：升级分支名、变更文件清单、各命令退出码与结论、需要我人工确认的待办。
```
