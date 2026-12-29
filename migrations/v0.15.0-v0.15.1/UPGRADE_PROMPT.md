# llman-sdd v0.15.1 升级提示词（AI Coding Agent 版）

将下方代码块整体复制给你的 AI Coding Agent（Claude Code / Codex / Cursor / Antigravity 等），即可把 `v0.15.0` 项目升级到 `llman-sdd v0.15.1`。更早版本请先用 `llman-sdd project migrate prompt --from-version <起始版本> --to-version 0.15.1` 取得累积手册。

```text
请帮我把当前仓库的 llman-sdd 从 v0.15.0 升级至 v0.15.1。

## 红线（必须遵守）
1. 先运行 `git status`：工作区不干净就停下来告诉我；干净后新建分支 `git switch -c chore/upgrade-llman-sdd`。
2. 不改业务代码与测试逻辑；不动 `.agents/skills/` 下非 `llman-sdd-` 前缀的自定义技能。
3. 不修改、删除或非交互调用 `llmanspec/theorems/`；定理相关问题停下来交给我处理。
4. 不跳过验证、不伪造门禁通过；每条验证命令必须真实执行并报告退出码。
5. 遇到语义歧义或存量历史错误，停止猜测，列出文件与行号让我确认。

## 步骤
### Step 1：刷新托管块与技能包并验证幂等
1. 运行 `llman-sdd init --update`，同步最新引导面托管块与 5 个 `llman-sdd-*` 技能包（包含 `modules:` 全组合裁剪修复、`units/gate-evidence.md` 门禁口径收敛、新命令引导补齐与 `graph-dsl.md` 示例修正）。
2. 再次运行 `llman-sdd init --update`，工作区应无新增 diff（幂等）。

### Step 2：排查依赖英文 stderr 告警的自动化脚本（如有）
1. v0.15.1 将残余的英文 stderr `[WARNING]`/`[NOTE]`（含旧 `bdd:`/`check_transitions`、技能版本漂移、默认分支脏 specs、新建实例、缺少 `locale`、只读子目录、`uncomment` 修补及 Studio 静态资产/MCP 告警）统一为中文正文；`[WARNING]`/`[NOTE]` 前缀、退出码与 JSON/TOON 字段保持英文。
2. 如仓库脚本或 CI 通过正则抓取英文 stderr 告警正文，改用 `--output json` 或 `--output toon` 或退出码判断；如未依赖则无需改动。

### Step 3：门禁验收与汇报
依次真实执行，并报告退出码与关键输出：
1. `llman-sdd init --check`
2. `llman-sdd theorem check --strict`
3. `llman-sdd validate --all --strict`
4. 若配置了 `specs.check_command` 或启用了 `specs.anchors`，视项目需要补充执行 `llman-sdd validate --check --strict` / `llman-sdd validate --anchors --strict`

最后输出：升级分支名、变更文件清单、各命令退出码与结论、需要我人工确认的待办。
```
