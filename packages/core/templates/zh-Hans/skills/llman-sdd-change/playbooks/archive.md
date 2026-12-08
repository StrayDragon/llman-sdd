# Playbook：变更合并与删盘收口（Archive）

在独立审查通过（无 CRITICAL）且准备合并回基准分支时执行。

## 收口前核对

1. 确认当前位于该 change 的绑定特性分支且工作区干净（`git status` 无未提交改动）。
2. 若存在 `tasks.md`，确认全部实现与验证任务已勾选（未勾项会阻断收口）。
3. 确认已完成独立裁判核验（见 `llman-sdd-review`）。

## 执行收口

- `llman-sdd change archive <id>` 是唯一收口命令：合并前自动执行校验 sweep、定理改动门禁与已配置的 `specs.check_command` / `specs.check_dangling_bdd_command`；随后将特性分支合并到目标分支、直接删除 `llmanspec/changes/<id>/`、自动剪除其余活跃 change 中对 `<id>` 的 `depends_on`/`blocks` 引用，并以固定 Git Trailer 模板提交 `archive(sdd): <id>`。历史回溯统一经 `git log --grep="Change-Id:"` 完成。
- **下游自动重栈与分支策略**：归档提交落盘后，默认按拓扑序以 `git rebase --onto` 自动重栈所有下游栈式分支（栈顶复用防提交膨胀，传 `--no-restack` 可跳过）。`squash` 模式默认保留原特性分支以便回看细粒度提交（传 `--delete-branch` 清理）；`ff` 模式默认清理已合并分支（传 `--keep-branch` 保留）。若下游重栈遇冲突，命令会立即 `git rebase --abort` 回滚保洁、保留已完成的归档提交并保活原特性分支，同时输出 `[hint] fix:` 指引解冲后运行 `llman-sdd change restack <downstream>`。
- 如需预览收口、剪枝与拟重栈计划，先运行 `llman-sdd change archive <id> --dry-run`。
- 若主合并本身遇到冲突，命令会自动回滚目标分支保持干净并输出冲突文件清单与 `[hint] fix:` 指引：请在特性分支合并或变基目标分支解决冲突、重跑全量验收与独立审查后，再重新执行 `llman-sdd change archive <id>`（若冲突涉及 `llmanspec/specs/` 语义漂移或硬项目定理，先停工向人类汇报）。
