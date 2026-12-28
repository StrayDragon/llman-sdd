# llman-sdd v0.15.0 升级提示词（AI Coding Agent 版）

将下方代码块整体复制给你的 AI Coding Agent（Claude Code / Codex / Cursor / Antigravity 等），即可把 `v0.14.x` 项目升级到 `llman-sdd v0.15.0`。更早版本请先用 `llman-sdd project migrate prompt --from-version <起始版本> --to-version 0.15.0` 取得累积手册。

```text
请帮我把当前仓库的 llman-sdd 从 v0.14.0 升级至 v0.15.0。

## 红线（必须遵守）
1. 先运行 `git status`：工作区不干净就停下来告诉我；干净后新建分支 `git switch -c chore/upgrade-llman-sdd`。
2. 不改业务代码与测试逻辑；不动 `.agents/skills/` 下非 `llman-sdd-` 前缀的自定义技能。
3. 不修改、删除或非交互调用 `llmanspec/theorems/`；定理相关问题停下来交给我处理。
4. 不跳过验证、不伪造门禁通过；每条验证命令必须真实执行并报告退出码。
5. 遇到语义歧义或存量历史错误，停止猜测，列出文件与行号让我确认。

## 步骤
### Step 1：刷新技能包、托管块与根指针，并确认幂等
1. 运行 `llman-sdd init --update`，同步 5 个 `llman-sdd-*` 技能与各实例根托管块；仓库根 `AGENTS.md` 将写入瘦指针块（全量托管块仍单份存于 `llmanspec/AGENTS.md`），标记外正文保留。
2. 再次运行 `llman-sdd init --update`，工作区应无新增 diff（幂等）。

### Step 2：核对 Studio 全局 Hub（新增）
1. 若已有按工作区启动的 Studio Hub，先运行 `llman-sdd studio stop` 停掉，再以 `llman-sdd studio serve --open` 在任一目录启动一次全局单实例 Hub；最近工作区会持久化到 `~/.llman-sdd/studio-workspaces.json`。
2. 在另一目录再次运行 `llman-sdd studio serve --open`，应复用活 Hub 并按目录路由（工作区深链或全局首页）后以退出码 0 结束，而不是再起一个 Hub；Agent 不得自行拉起或复用 Hub，只在人类给出 `<base>` 后拼深链。

### Step 3：核对验收门禁自判口径（新增）
1. 托管引导面现在按 `llmanspec/config.yaml` 的 `specs:` 段自判验收证据：配置了 `specs.check_command` 或 `specs.check_dangling_bdd_command` 时保留 `validate --check --strict` 真实输出；两者均未配置时以 `validate --all --strict`（启用 `specs.anchors.enabled` 时另加 `validate --anchors --strict`）与项目自身测试输出为证据。
2. 如项目需要测试 harness，按上口径补配 `specs.check_command` 后再跑门禁；不要因为未执行 `--check` 直接判违规。

### Step 4：可选采用 modules 可选模块配置（新增）
1. 不需要任何改动即可继续使用（缺省全启用）。如项目只需要部分管理面，在 `llmanspec/config.yaml` 增加 `modules:` 段（`specs` / `changes` / `glossary` / `theorems` 四个布尔项），例如只要术语表与项目定理：`modules: { specs: false, changes: false }`。
2. 关闭某项后须知：`init` 只为已启用项建目录与技能（`review` 恒装）；聚合 `validate` 跳过已关闭项并在 `surfaces` / `skipped` 如实上报，存量文件只打一行 WARNING 不改写；显式读写命令照存量执行（读打 NOTE、写拒绝并指引改 `modules` 配置）；`modules.specs: false` 同时使 `specs.*` 段（harness/anchors）失效并整组停用 `studio` 命令组。
3. 已关闭项的存量目录不会被自动删除；确认不再需要时由人类自行处置。

### Step 5：刷新技能包与托管块
1. 运行 `llman-sdd init --check`，必须退出 0（期望集为当前可选模块配置派生的候选技能集）。

### Step 6：门禁验收与汇报
依次真实执行，并报告退出码与关键输出：
1. `llman-sdd init --check`
2. `llman-sdd theorem check --strict`
3. `llman-sdd validate --all --strict`
4. `llman-sdd validate --anchors`（如启用 `specs.anchors` 或修复了锚点）
5. 若配置了 `specs.check_command`，运行 `llman-sdd validate --specs --check`

最后输出：升级分支名、变更文件清单、各命令退出码与结论、需要我人工确认的待办。
```
