# llman-sdd v0.13.1 升级提示词（AI Coding Agent 版）

将下方代码块整体复制给你的 AI Coding Agent（Claude Code / Codex / Cursor / Antigravity 等），即可把 `v0.13.0` 项目升级到 `llman-sdd v0.13.1`。更早版本请先用 `llman-sdd project migrate prompt --from-version <起始版本> --to-version 0.13.1` 取得累积手册。

---

```text
请帮我把当前仓库的 llman-sdd 从 v0.13.0 升级到 v0.13.1。

## 红线（必须遵守）
1. 先运行 `git status`：工作区不干净就停下来告诉我；干净后新建分支 `git switch -c chore/upgrade-llman-sdd-0.13.1`。
2. 不改业务代码与测试逻辑；不动 `.agents/skills/` 下非 `llman-sdd-` 前缀的自定义技能。
3. 不修改、删除或非交互调用 `llmanspec/theorems/`；定理相关问题停下来交给我处理。
4. 不跳过验证、不伪造门禁通过；每条验证命令必须真实执行并报告退出码。
5. 遇到语义歧义或存量历史错误，停止猜测，列出文件与行号让我确认。

## 步骤
### Step 1：确认 CLI 并探测现状
1. 运行 `llman-sdd --version`，必须是 `0.13.1`；否则停止并提醒我先升级 CLI（`bun add -g @llman-sdd/cli@0.13.1`，需 PATH 具备 Bun >= 1.4.0）。
2. 探测并汇报：
   - 项目脚本、文档、CI、提示词中是否使用 `llman-sdd studio open`（含 `--no-open`、`--foreground`、`--directory` 变体；历史 change 提案文档豁免）。
   - 是否有 agent 脚本依赖 `studio open --no-open` 打印 URL 并退出 0 的后台启动行为。

### Step 2：获取官方迁移手册
运行 `llman-sdd project migrate prompt --from-version 0.13.0 --to-version 0.13.1`，把适用条目纳入后续步骤。

### Step 3：命令面替换
1. 把 `llman-sdd studio open` 与 `llman-sdd studio open --no-open` 统一替换为 `llman-sdd studio serve`（前台常驻；需要打开浏览器时加 `--open`）。`--no-open`、`--foreground` 与自动后台拉起已删除。
2. 若脚本依赖 `studio open --no-open` 打印 URL 并退出 0：改为由人类运行 `llman-sdd studio serve --open` 并把 `<base>` URL 交给 agent；agent 不得自行拉起 Hub。
3. 若曾用 `studio open --directory <path>` 把第二个 worktree 挂到运行中的 Hub：该入口已移除，改为 `llman-sdd studio stop` 后从目标 worktree 运行 `llman-sdd studio serve`。

### Step 4：刷新技能包与托管块
1. 运行 `llman-sdd init --update`，确认 5 个 `llman-sdd-*` 技能与 `llmanspec/AGENTS.md` 已更新，自定义技能完好。
2. 运行 `llman-sdd init --check`，必须退出 0。

### Step 5：门禁验收与汇报
依次真实执行，并报告退出码与关键输出：
1. `llman-sdd init --check`
2. `llman-sdd validate --all --strict`
3. `llman-sdd studio serve --help`（必须列出 `--open`，不再列出 `--no-open` / `--foreground`）
4. 项目既有测试命令（若配置了 `specs.check_command`）

最后输出：升级分支名、变更文件清单、各命令退出码与结论、需要我人工确认的待办。
```
