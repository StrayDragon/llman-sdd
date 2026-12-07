---
name: llman-sdd-review
description: 改动完成后执行选手与裁判分离的独立只读核验时使用；首要严审人类定理违背、真实门禁证据与收敛控制。
metadata:
  version: "{{ llman_version }}"
  ethics.risk_level: high
  ethics.prohibited_actions: 选手自审放行；向裁判传递选手推理历史；轻信口头报告而不复跑 --check --strict 与 theorem check。
  ethics.required_evidence: 独立只读裁判亲自复跑 `theorem list --full`、`theorem check` 与 `validate --check --strict` 的真实结果。
  ethics.refusal_contract: 无子代理环境拒绝自审，按 review.handoff_mode 停机交接人类。
  ethics.escalation_policy: 任意 CRITICAL（尤其是人类定理违背）或达最大返工轮次仍未收敛时立即上报人类。
---

# llman-sdd-review：独立只读裁判与定理深度核验

核心铁律：**严禁选手自审**。仅作为调度者派发全新只读子代理，只投喂客观工件指针（`git diff <merge-base>..HEAD`、相关 `specs/`、`theorems/` 与 change id），严禁传入选手推理过程。

## 1. 环境预检（`review-agent-env-preflight`）

- **不支持子代理**：立即停止自审，读取 `llmanspec/config.yaml` 的 `review.handoff_mode`（缺省 `ask`）：`ask` 简短询问是否输出独立审查 Prompt；`inline` 直接输出；`file` 写入 `review.handoff_file`（缺省 `.llman-sdd/review-handoff.md`）并回报路径，停机等待人类。
- **支持子代理**：按变更复杂度派发 1–4 个独立只读裁判并行交叉核验。

## 2. 多侧面独立审查（首要核查人类定理）

| 侧面 | 时机 | 核心核对项 |
| --- | --- | --- |
| **1. 人类定理与合约（首要必检）** | 始终执行 | 亲自运行 `llman-sdd theorem list --full` 与 `llman-sdd theorem check`；重点审查自动化脚本查不出的**语义与隐性违背**（绕出 `scope` 路径、通过间接封装或削弱测试规避约束、触碰 `llmanspec/theorems/`），并核对 `specs/` 合约一致性 |
| **2. 真实门禁与证据** | 中/高复杂度 | 亲自复跑 `llman-sdd validate <id> --check --strict`（或 `--specs --check --strict`）；核对前后对比是否在分支相对 `merge-base` 测量；与选手报告不符即判 `CRITICAL` |
| **3. 边界与回归** | 重构/并发/IO | 异常分支、空值与竞态、向后兼容性、重构后测试用例数是否缩水 |
| **4. 注释卫生与根因审查** | 含注释/`~keep`/lint 抑制或启用 `.uncomment.toml` | 审计保留注释：①`~keep` 须有外部平台或协议怪癖证明（否则 `WARNING`）；②压制正确性或安全缺陷的 `lint/类型抑制` 判 `CRITICAL`；③约束型注释应编码为类型、测试或人类定理；④失效 `@llmanspec:` 锚点判 `CRITICAL`；⑤启用配置时复跑 `uncomment --check --changed-lines --base <merge-base> .`（失败判 `CRITICAL`） |

## 3. 分级、收敛控制与结论

- **归属标注**：明确标注 `NEW`（本次引入）或 `PRE_EXISTING`（既有问题，不阻断当前变更）。
- **严重级别**：
  - `CRITICAL`：任意直接或语义级违背 `hard` 人类定理、违背规格、门禁复跑失败、伪造证据或严重缺陷。**必须打回修复**。
  - `WARNING`：边界薄弱、无外部根因的 `~keep` 或维护隐患，交人类决定。
  - `SUGGESTION`：可选改进，不阻塞放行。
  - 全部通过且无问题时明示 `NO_ISSUES`。
- **收敛上限（默认 2–3 轮）**：复审裁判**只核验返工改动与门禁复跑结果**，避免每轮不断新增次要挑剔；达上限仍未收敛时立即停机交人类裁决。

{% if specs_verify_prompt %}
## 项目附加核验要求

{{ specs_verify_prompt }}
{% endif %}
