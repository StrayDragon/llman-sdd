---
name: llman-sdd-change
description: 跨会话立项、组织多任务依赖规划、绑定特性分支与收口时使用；常规小改直接编码验证即可。
metadata:
  version: "{{ llman_version }}"
  ethics.risk_level: medium
  ethics.prohibited_actions: 默认分支改写 specs；将 change archive 写入 tasks.md；跳过 --check 宣称通过。
  ethics.required_evidence: 规划前定理核对结果；干净工作区与 `llman-sdd validate <id> --check --strict` 通过证据。
  ethics.refusal_contract: 目标与人类定理冲突或缺少分支绑定前提时立即停机上报。
  ethics.escalation_policy: 批量规划命中定理冲突、依赖冲突或合并冲突时升级人类裁决。
---

# llman-sdd-change：轻量规划与依赖变更脚手架

## 规划前先核对人类定理

- 创建单个或**一批** change 前，先运行 `llman-sdd theorem list` 将全部计划目标与活跃人类定理逐条对照；发现潜在冲突须在规划阶段提前暴露给人类裁决，避免进入编码或自动批量执行后中途受阻。

## 自由的变化量工作区

- `changes/<id>/` 是非标准变化量工作区，按问题需要自由选用最合适的表达方式（短笔记、交互式 HTML 权衡页、草图、原型脚本均可）；`design.md` 与 `tasks.md` 均可选。
- 若使用 `tasks.md`：只列实现与验证项（收口 `change archive` 为流水线步骤）；涉及前后对比的判据须在特性分支相对 `merge-base` 测量，重构任务须核对测试用例数。
- **暂缓延后**：需延后推进的草案直接将整个 `<id>/` 目录移至 `llmanspec/changes_deferred/`（移动本身即表达延后语义，不要改写原 `proposal.md` 正文省 Token；未来移回 `changes/` 重启时再统一修订）。

## 标准推进

1. **立项与栈式绑定**：`llman-sdd change new <id>`（或 `--from "<描述>"`）；开工时在干净工作树运行 `llman-sdd change start <id>`（并行加 `--worktree`，先预演加 `--dry-run`），约定统一使用 `sdd/` 分支前缀以区分常规 `feat/`/`fix/` 分支。若 `depends_on` 恰有唯一已绑定活跃前驱，`change start` 自动从该前驱分支栈式分叉（并按需携带草案），可用 `--no-stack` 或 `--base <branch>` 覆写；菱形多前驱会零写入拒绝，待前驱归档后再启动。
2. **先对齐规格再按需实现**：可在绑定分支先仅改 `llmanspec/specs/` 并跑 `llman-sdd validate --specs --strict` + `llman-sdd studio validate --specs`，再用 `llman-sdd studio open` 相对 `base_branch` 增量预览；实现阶段编码并测试（编辑与验证串行）；仅高层边界、状态或主流程变化时更新 `llmanspec/specs/`，否则在 `proposal.md` 置 `needs_specs_change: false`。
3. **重栈与并发预检**：上游推进或归档冲突恢复时用 `llman-sdd change restack [id]`（支持 `--onto <branch>` / `--dry-run`）对齐整棵栈；同级无依赖活跃分支不得并发修改同一 `.feature` 文件（`validate --changes --strict` 会阻断 `concurrent spec overlap` 告警）。
4. **门禁与独立裁判**：逐级验证至 `llman-sdd validate <id> --check --strict`，再加载 `llman-sdd-review` 完成独立只读审查。
5. **状态查询**：`llman-sdd show <id>`、`llman-sdd list`、`llman-sdd graph <id>`、`llman-sdd change diff <id>`。

## 按需子手册

| 场景 | 子手册 |
| --- | --- |
| 仅沉淀轻量排期草案（不切分支、不改 specs） | `playbooks/draft.md` |
| 独立审查通过后合并与归档收口 | `playbooks/archive.md` |
