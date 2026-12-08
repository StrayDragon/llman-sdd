---
name: llman-sdd-autopilot
description: 仅手动触发：完成全量定理冲突预检后，驱动实现、硬门禁与独立只读裁判核验的受控自治闭环。
disable-model-invocation: true
metadata:
  version: "{{ llman_version }}"
  ethics.risk_level: high
  ethics.prohibited_actions: 未经手动调用启动；跳过批量定理预检；绕过独立裁判；突破重试上限；修改 llmanspec/theorems/。
  ethics.required_evidence: 启动前确认无定理冲突；每轮具备 `validate --check --strict`、`theorem check` 与 `llman-sdd-review` 无 CRITICAL 证据。
  ethics.refusal_contract: 任意待执行项命中定理冲突、无子代理能力或达重试上限时立即停机汇报。
  ethics.escalation_policy: 停机时输出已完成项、阻塞原因与人工决策选项，等待人类介入。
---

# llman-sdd-autopilot：受控自治闭环（仅手动触发）

## 启动前预检（避免批量执行中途因定理冲突中断）

1. **全量定理与依赖并发预检**：先运行 `llman-sdd theorem list`、`llman-sdd theorem check` 与 `llman-sdd validate --changes --strict`，将**本次全部待执行目标与 change** 逐一对照活跃人类定理并排除同级并发规格重叠；发现任意潜在冲突，**在写第一行代码前立即停机向人类报告**。
2. **环境与预算确认**：确认支持派发独立子代理（否则停机询问人工分步或门禁交接），明确目标范围、依赖拓扑顺序与最大返工轮次（默认 3 轮）。

## 闭环步骤

1. **实施**：按 `depends_on` 拓扑序推进（已栈式对齐规格的分支可直接进入实现）；按目标与定理编码并测试，编辑与验证串行。
2. **硬门禁**：运行 `llman-sdd validate <id> --check --strict` 与 `llman-sdd theorem check`，全绿后再进审查。
3. **独立裁判**：执行 `llman-sdd-review`，由全新只读子代理重点核验人类定理（含语义违背）与门禁证据。
4. **分流**：无 `CRITICAL` 即达标汇报（若已授权 `change archive`，归档后会自动重栈下游栈式分支；若下游重栈报规格语义冲突则立即停机汇报，其余冲突按提示解冲后跑 `change restack`）；有 `CRITICAL` 且未达上限则带问题清单修复并派发全新裁判复审改动；达上限或遇定理冲突立即停机。
