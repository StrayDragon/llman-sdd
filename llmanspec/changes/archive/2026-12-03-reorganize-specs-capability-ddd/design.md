# Design：按 DDD 有界上下文重组 specs capability 命名与边界

## 1. 架构决策

| 决策项 | 结论 | 理由 |
| --- | --- | --- |
| 目录形态 | 平铺 `<domain>-<subject>.feature` | 保持 `specId` 无斜杠，兼容 Studio `/api/specs/:capId`、`machineKey`（`<capId>/<reqId>/<title>`）与 CLI 参数 |
| 长效约束层 | `llmanspec/AGENTS.md` 文档 + `monorepo-architecture` `@req:r204` 本仓门禁 | 仅约束本仓自身规范健康度，不向外部用户项目强加业务命名偏好 |
| `validation` 拆解 | 拆为 `spec-validation`、`spec-graph-validation`、`change-validation`、`theorem-guard` | 彻底清空筐名，6 条 change/proposal/tasks 校验归回 Change 域 |
| Studio 细拆 | 去掉 `studio-core`/`studio-web`/`studio-cli` 实现层名，按业务子域拆为 8 个文件（含 `studio-collaboration`） | 聚合散落在 core/cli/web 三处的 drift、worldline 与 collaboration 合约 |
| 小体量命令面 | `config-command` 并入 `config-schema`；`completion` 改名 `cli-completion` | 消除 2 规则薄文件，保留补全契约独立性 |
| 前缀对齐 | `graph-validation` → `spec-graph-validation`；`command-output` → `cli-output` | 与 `spec-*` / `cli-*` 域前缀统一，兼顾可读性与 Studio 自动分组 |

## 2. 本仓 DDD 命名规范与门禁口径（`@req:r204`）

本仓 `llmanspec/specs/*.feature` 的所有 `specId` 必须同时满足：

1. **结构格式**：至少两段小写 kebab-case（`/^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$/`），禁止单词名。
2. **合法域前缀白名单**：首段 `<domain>` 必须属于以下 12 个已登记域前缀之一：
   - `spec`（规格创作与校验）
   - `change`（Change 生命周期）
   - `cli`（CLI 命令面与输出）
   - `init`、`skills`（初始化与技能分发）
   - `studio`（Studio 协作）
   - `theorem`、`config`、`scope`（项目治理）
   - `review`、`eval`、`monorepo`（质量与运维）
3. **禁用筐名/实现层词**：禁止整名为 `validation`/`utils`/`misc`/`common`/`helpers`/`core`/`cli`/`completion`；禁止 `<subject>` 仅由无主题筐词（`utils`/`misc`/`common`/`helpers`/`core`）构成。

## 3. 规则级迁移映射（196 条存量规则 + 1 条新增）

| 有界上下文 | 目标 capability | 来源与规则编号 | 规则数 |
| --- | --- | --- | --- |
| 规格创作与校验 | `spec-grammar` | `spec-parsing` 全部 (`r7, r8, r101, r9, r10, r65, r88, r103`) | 8 |
| 规格创作与校验 | `spec-authoring` | `spec-authoring` (`r41, r42, r43`) + `peripheral-commands` (`r22, r55, r89, r90, r94, r105`) | 9 |
| 规格创作与校验 | `spec-validation` | `validation` (`r11, r12, r32, r13, r47, r48, r74, r91, r181`) | 9 |
| 规格创作与校验 | `spec-graph-validation` | `validation` (`r104, r124, r125, r126, r127, r169, r177, r178, r184`) | 9 |
| Change 生命周期 | `change-branching` | `change-lifecycle` (`r14, r16, r31, r36, r44, r45, r60, r68, r95`) | 9 |
| Change 生命周期 | `change-archive` | `change-lifecycle` (`r15, r39, r40, r79, r69, r81, r96, r182`) | 8 |
| Change 生命周期 | `change-inspection` | `change-lifecycle` (`r34, r35, r46, r118, r119`) | 5 |
| Change 生命周期 | `change-validation` | `validation` (`r63, r64, r78, r73, r87, r99`) | 6 |
| CLI 面 | `cli-surface` | `cli` 全部 (`r75, r76, r77, r107, r108, r109, r171, r203`) | 8 |
| CLI 面 | `cli-completion` | `completion` 全部 (`r110, r111, r112`) | 3 |
| CLI 面 | `cli-output` | `peripheral-commands` (`r20, r21, r61, r30, r51, r52, r53, r54, r58`) | 9 |
| 初始化与分发 | `init-templates` | `init-generators` (`r17, r18, r19, r49, r50, r93, r106`) + `peripheral-commands` (`r100`) | 8 |
| 初始化与分发 | `skills-distribution` | `init-generators` (`r66, r70, r71, r80, r97, r122, r123, r138, r152, r160, r163, r175, r183, r201`) | 14 |
| Studio 协作 | `studio-ir` | `studio-core` (`r128, r129, r130, r133, r153, r158, r168, r192`) | 8 |
| Studio 协作 | `studio-worldline` | `studio-core` (`r132, r187`) + `studio-web` (`r146, r185, r186, r197, r198`) | 7 |
| Studio 协作 | `studio-collaboration` | `studio-core` (`r131, r164, r194, r195`) + `studio-web` (`r165, r166`) | 6 |
| Studio 协作 | `studio-drift` | `studio-core` (`r149`) + `studio-cli` (`r150`) + `studio-web` (`r151`) | 3 |
| Studio 协作 | `studio-hub` | `studio-web` (`r144, r145, r154, r159, r199`) | 5 |
| Studio 协作 | `studio-workbench` | `studio-web` (`r143, r147, r148, r155, r156, r157, r162, r172, r173, r174, r176, r179, r193, r196, r200`) | 15 |
| Studio 协作 | `studio-negotiation` | `studio-cli` (`r134, r135, r136, r137, r167, r170`) | 6 |
| Studio 协作 | `studio-mcp` | `studio-mcp` 全部 (`r139, r140, r141, r142`) | 4 |
| 项目治理 | `theorem-guard` | `validation` (`r161, r189, r190, r191`) | 4 |
| 项目治理 | `config-schema` | `config-schema` (`r5, r6, r59, r102, r180, r188, r202`) + `config-command` (`r37, r38`) | 9 |
| 项目治理 | `scope-boundaries` | `scope-boundaries` 全部 (`r113, r114, r115, r116, r117`) | 5 |
| 质量与运维 | `review-freeze` | `review-freeze` 全部 (`r23, r24, r25, r121, r33, r56, r120`) | 7 |
| 质量与运维 | `eval-playbook` | `eval-playbook` 全部 (`r82, r83, r84, r85, r86, r98`) | 6 |
| 质量与运维 | `monorepo-architecture` | `monorepo-structure` (`r1, r2, r3, r4, r67, r72`) + 新增 `r204` | 7 |
