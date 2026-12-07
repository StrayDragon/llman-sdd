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

## 标准推进

1. **立项与绑定**：`llman-sdd change new <id>`（或 `--from "<描述>"`）；开工时在干净工作树运行 `llman-sdd change start <id>`（并行加 `--worktree`）。
2. **实现与按需同步锚点**：编码并以常规测试验证（编辑与验证串行）；仅高层边界、状态或主流程变化时更新 `llmanspec/specs/`，否则在 `proposal.md` 置 `needs_specs_change: false`。
3. **门禁与独立裁判**：逐级验证至 `llman-sdd validate <id> --check --strict`，再加载 `llman-sdd-review` 完成独立只读审查。
4. **状态查询**：`llman-sdd show <id>`、`llman-sdd list`、`llman-sdd graph <id>`、`llman-sdd change diff <id>`。

## 按需子手册

| 场景 | 子手册 |
| --- | --- |
| 仅沉淀轻量排期草案（不切分支、不改 specs） | `playbooks/draft.md` |
| 独立审查通过后合并与归档收口 | `playbooks/archive.md` |
