# llman-sdd v0.13.0 升级提示词（AI Coding Agent 版）

将下方代码块整体复制给你的 AI Coding Agent（Claude Code / Codex / Cursor / Antigravity 等），即可把 `v0.12.x` 项目升级到 `llman-sdd v0.13.0`。更早版本请先用 `llman-sdd project migrate prompt --from-version <起始版本> --to-version 0.13.0` 取得累积手册。

---

```text
请帮我把当前仓库的 llman-sdd 从 v0.12.x 升级到 v0.13.0。

## 红线（必须遵守）
1. 先运行 `git status`：工作区不干净就停下来告诉我；干净后新建分支 `git switch -c chore/upgrade-llman-sdd-0.13`。
2. 不改业务代码与测试逻辑；不动 `.agents/skills/` 下非 `llman-sdd-` 前缀的自定义技能。
3. 不修改、删除或非交互调用 `llmanspec/theorems/`；定理相关问题停下来交给我处理。
4. 不跳过验证、不伪造门禁通过；每条验证命令必须真实执行并报告退出码。
5. 遇到语义歧义或存量历史错误，停止猜测，列出文件与行号让我确认。

## 步骤
### Step 1：确认 CLI 并探测现状
1. 运行 `llman-sdd --version`，必须是 `0.13.x`；否则停止并提醒我先升级 CLI（`bun add -g @llman-sdd/cli@0.13.0`，需 PATH 具备 Bun >= 1.4.0）。
2. 探测并汇报：
   - 是否存在 `llmanspec/.sdd-state.json` 或 `llmanspec/.context/sdd-state.json`（0.13 起退役）。
   - 是否存在 `llmanspec/changes/archive/`，或自建的延后目录（如 `llmanspec/delay/`、`llmanspec/deferred/`）。
   - 项目脚本、文档、CI 中是否使用 `llman-sdd freeze` / `thaw`，或在 `studio open --no-open` 末尾手动加 `&`。
   - 提示词、文档中是否残留 `llman-sdd-propose` / `llman-sdd-apply` 等旧技能名。
   - 脚本、CI、文档中是否使用 `llman-sdd graph --scope archived|all`、`llman-sdd project migrate frozen-cards-unfence`（均已移除），或依赖 `llman-sdd theorem list` 的完整字段输出（0.13 起默认紧凑索引，需加 `--full`）。
   - 是否下载使用过 GitHub Releases 的单文件二进制（0.13 起不再发布，改用 npm）。
   - `proposal.md` 是否被脚本强制要求 `## Why` / `## What Changes`。

### Step 2：获取官方迁移手册
运行 `llman-sdd project migrate prompt --from-version 0.12.2 --to-version 0.13.0`，把适用条目纳入后续步骤。

### Step 3：刷新技能包与托管块
1. 运行 `llman-sdd init --update`。确认 5 个 `llman-sdd-*` 技能与 `llmanspec/AGENTS.md` 已更新，`specs/`、`changes/` 及已存在的 `changes_deferred/`、`glossary/`、`theorems/` 已有托管 `AGENTS.md`，自定义技能完好。
2. 运行 `llman-sdd init --check`，必须退出 0。

### Step 4：按探测结果分流（未命中项直接跳过）
1. 删除两个版本戳文件：`llmanspec/.sdd-state.json`、`llmanspec/.context/sdd-state.json`（保留 `llmanspec/.context/` 目录）。
2. 延后提案：把自建延后目录里的每个变更原样 `git mv` 到 `llmanspec/changes_deferred/<id>/`，不要改原稿内容。多个相关提案是否合并，列给我决定。完成本步后再运行一次 `llman-sdd init --update`，生成 `changes_deferred/AGENTS.md`。
3. 若存在 `llmanspec/changes/archive/`，确认内容已在 git 历史后删除；脚本里的 `freeze`/`thaw` 改为把变更移到 `changes_deferred/`；`graph --scope archived|all` 改为 `--scope active` 或省略，删除 `project migrate frozen-cards-unfence` 调用；`studio open --no-open` 后的手动 `&` 去掉（0.13 起已自动后台启动并退出 0）。
4. 把旧技能名 `llman-sdd-propose` / `llman-sdd-apply` 替换为 `llman-sdd-specs` / `llman-sdd-change`。
5. 可选：若项目有稳定术语，建议我确认后运行 `llman-sdd glossary init`，再按需新增 `llmanspec/glossary/*.yaml`（含 `not` 边界）并运行 `llman-sdd glossary check`。先给我清单，不要自行创造术语。

### Step 5：门禁验收与汇报
依次真实执行，并报告退出码与关键输出：
1. `llman-sdd init --check`
2. `llman-sdd validate --specs --strict`（区分历史遗留与本次升级引入的问题）
3. `llman-sdd validate --check`（0.13 起除项目 `specs.check_command` 外，还会运行定理 `verify` 与 `glossary check`，耗时可能变长）
4. `llman-sdd theorem check --strict`
5. 若存在图方言规格：`llman-sdd studio validate --specs`

最后输出：升级分支名、变更文件清单、各命令退出码与结论、需要我人工确认的待办。
```
