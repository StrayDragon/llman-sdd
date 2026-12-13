# llman-sdd 未发布版本（自 v0.13.2 起）升级提示词草稿（AI Coding Agent 版）

> 注：本文件为 `main` 分支尚未正式发版前的迁移清单草稿，发版时将重命名为对应版本目录并同步登记至 `project migrate prompt`。

```text
请帮我把当前仓库的 llman-sdd 从 v0.13.2 升级至最新主干版本。

## 红线（必须遵守）
1. 先运行 `git status`：工作区不干净就停下来告诉我；干净后新建分支 `git switch -c chore/upgrade-llman-sdd`。
2. 不改业务代码与测试逻辑；不动 `.agents/skills/` 下非 `llman-sdd-` 前缀的自定义技能。
3. 不修改、删除或非交互调用 `llmanspec/theorems/`；定理相关问题停下来交给我处理。
4. 不跳过验证、不伪造门禁通过；每条验证命令必须真实执行并报告退出码。
5. 遇到语义歧义或存量历史错误，停止猜测，列出文件与行号让我确认。

## 步骤
### Step 1：排查脚本对人读输出的依赖
1. 探测项目脚本与 CI 是否 grep/解析 `llman-sdd` 的旧英文人读输出（如 `OK spec/`、`FAIL spec/`、`Totals:`）。
2. 如存在机器消费场景，改为使用 `--output json` 或 `--output toon`，避免依赖人类可读文本。

### Step 2：核对规格 (spec) 检查验收凭证与 CI 旗标
1. `validate --check` 与 `change archive` 现默认在 Git 仓库复用 `.llman-sdd/attestations.json`（自动写入 `.llman-sdd/.gitignore`）；如需忽略派生/生成目录，可在 `llmanspec/config.yaml` 的 `specs.attestation_ignore` 中补充 glob。
2. 确认 CI 脚本未传入 `--defer-spec-check`（CI 环境下该旗标将以退出码 2 拒绝）；如需强制重跑可使用 `--force-check`。

### Step 3：检查术语表 (glossary) `@req` 软锚点与依赖图环检测
1. 若项目存在 `llmanspec/glossary/`，运行 `llman-sdd glossary check`，查看是否存在新增的 `@req:rN` 悬空锚点 `WARNING` 并按需修正。
2. 若项目维护 `llmanspec/changes_deferred/`，可运行 `llman-sdd graph --scope all --check` 确认活跃与延后变更之间无 `depends_on` 依赖环。

### Step 4：刷新技能包与托管块
1. 运行 `llman-sdd init --update`，同步内置术语表指引、规格检查验收凭证说明与 5 个 `llman-sdd-*` 技能。
2. 运行 `llman-sdd init --check`，必须退出 0。

### Step 5：门禁验收与汇报
依次真实执行，并报告退出码与关键输出：
1. `llman-sdd init --check`
2. `llman-sdd theorem check --strict`
3. `llman-sdd validate --all --strict`
4. 若配置了 `specs.check_command`，运行 `llman-sdd validate --specs --check`

最后输出：升级分支名、变更文件清单、各命令退出码与结论、需要我人工确认的待办。
```
