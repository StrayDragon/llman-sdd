# Design: 0.12 5 领域技能、结果导向门禁与独立裁判多侧面审查

## 1. 结果导向门禁松绑（`packages/core/src/report/show.ts`）

- `design.md` 与 `tasks.md` 改为真正可选：缺席自动豁免，存在即校验（有 `tasks.md` 且存在未勾项时仍阻塞）。
- 收口硬门禁收敛为：`clean-tree` + `on-bound-branch` + `specs-landed`（或 `needs_specs_change: false`）+ `validate`（含人类定理与 `--check` 真实 harness）。

## 2. 5 个纯粹领域技能与目录式生成器

1. **目录式模板**：`packages/core/templates/zh-Hans/skills/<skill-name>/` 支持 `SKILL.md` 与 `playbooks/*.md`、`references/*.md`。表达清楚优先，不硬卡死行数，但彻底消除跨单元重复与历史考古说明。
2. **内嵌与原子升级**：`packages/core/src/templates/skills.ts` 声明 5 个内置技能，`embedded.ts` 递归内嵌全部子树；`init --update` 原子同步子树并清理过期 `llman-sdd-*` 目录与子文件，保留非 `llman-sdd-` 用户自定义技能，打印迁移摘要。
3. **治理下沉托管块 & 移除 STC**：`llmanspec-agents-stub.md` 集中承载人类定理只读协议、全局治理底线、中立客观不谄媚原则与「必看 `llman-sdd` 子命令输出」约定；移除 `check:stc` 与 `scripts/stc-baseline.json`。

## 3. 独立裁判预检与通用多侧面审查

- 不新增独立的子代理模型配置文件；用户若需指定特定模型，直接通过 `AGENTS.md` 或各自 harness 原生配置约定即可。
- 仅在 `llmanspec/config.yaml`（`packages/core/src/config/schema.ts`）新增极简可选 `review:` 交接偏好：
  - `handoff_mode`: `'ask' | 'inline' | 'file'`（缺省 `'ask'`，避免单会话无子代理时刷屏）
  - `handoff_file`: 可选路径（缺省 `.llman-sdd/review-handoff.md`，`handoff_mode: file` 时生效）
- `llman-sdd-review` 专注两步：① 环境预检（无 subagent 工具则禁止选手自审，按 `handoff_mode` 询问、直接贴出或写入文件交由人类决定）；② 支持 subagent 时按变更复杂度与通用多侧面（合约与人类定理 / 工程与测试 / 边界与回归）派发全新只读子代理，借鉴 `pstack` 文件指针模式只投喂客观 diff/specs/theorems，绝不传入选手推理历史。

## 4. 拟落入 `llmanspec/specs/` 的 Studio 0 步图大纲草案

绑定特性分支后落盘至 `llmanspec/specs/init-generators.feature` 供人类在 Studio 中审阅微调：

```gherkin
  @flow
  场景大纲: 技能渐进式加载与下游无感升级流
    例子:
      | 当前步骤 | 分支 | 下一步 |
      | 检测 CLI 版本漂移 | 版本一致 | 加载顶层正交技能 |
      | 检测 CLI 版本漂移 | 版本不一致 | 提示运行 init --update |
      | 提示运行 init --update | 人类或 Agent 执行 | 原子同步技能子树与托管块 |
      | 原子同步技能子树与托管块 | 完成 | 加载顶层正交技能 |
      | 加载顶层正交技能 | 常规任务 | 执行并关注 CLI 输出 |
      | 加载顶层正交技能 | 命中专项场景 | 按需读取子手册 |
      | 按需读取子手册 | 完成 | 执行并关注 CLI 输出 |
      | 执行并关注 CLI 输出 | CLI 输出 next 或 fix | 按提示推进或修复 |
      | 执行并关注 CLI 输出 | 无阻塞 | [结束:完成] |

  @flow
  场景大纲: 独立裁判环境预检与多侧面审查流
    例子:
      | 当前步骤 | 分支 | 下一步 |
      | 检查子代理工具能力 | 不支持子代理 | 输出独立审查提示词并停机 |
      | 检查子代理工具能力 | 支持子代理 | 按多侧面派发独立只读裁判 |
      | 按多侧面派发独立只读裁判 | 汇总中立结果 | 判定是否存在 CRITICAL |
      | 判定是否存在 CRITICAL | 存在 CRITICAL | 打回选手修复并重跑门禁 |
      | 判定是否存在 CRITICAL | 无 CRITICAL | [结束:核验通过] |
      | 输出独立审查提示词并停机 | 交由人类决定 | [结束:等待人类独立审查] |

  @nodes
  场景大纲: 独立裁判环境预检与多侧面审查节点
    例子:
      | 节点 | 类型 | 执行方 | 人类说明 | 落地锚点 |
      | 检查子代理工具能力 | 判断 | Agent | 判断当前环境是否具备派发独立子代理的能力 | packages/core/templates/zh-Hans/skills/llman-sdd-review/SKILL.md |
      | 输出独立审查提示词并停机 | 动作 | Agent | 禁止选手自审，按 review.handoff_mode（ask/inline/file）交接独立审查 Prompt | packages/core/templates/zh-Hans/skills/llman-sdd-review/SKILL.md |
      | 按多侧面派发独立只读裁判 | 动作 | Agent | 按合约与定理/工程与测试/边界回归多侧面派发全新只读裁判（仅投喂 diff + specs + theorems） | packages/core/templates/zh-Hans/skills/llman-sdd-review/SKILL.md |
      | 判定是否存在 CRITICAL | 判断 | Agent | 汇总中立结论，存在 CRITICAL 必须打回 | packages/core/templates/zh-Hans/skills/llman-sdd-review/SKILL.md |
      | 打回选手修复并重跑门禁 | 动作 | Agent | 修复后重跑 validate --check 并派发全新裁判复审 | packages/core/templates/zh-Hans/skills/llman-sdd-review/SKILL.md |
```
