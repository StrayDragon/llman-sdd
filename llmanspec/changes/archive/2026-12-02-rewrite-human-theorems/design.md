# Design: 重写人类定理为结构化 YAML、跨平台 OS 强锁与纵深门禁体系

> **给实施者与审阅者的导航**：
> 本设计文档配合 [validation.feature](../../specs/validation.feature) 中 4 张 Studio 可视化规格图阅读（可运行 `llman-sdd studio open` 交互查看）：
> - `@req:r161`（`@flow` + `@nodes`）：人类定理全生命周期与协作主流程（顶层入口）
> - `@req:r189`（`@state` + `@nodes`）：定理文件防护 9 态状态机（`S0_ABSENT`–`S8_UNSUPPORTED_FS`）
> - `@req:r190`（`@state` + `@nodes`）：人类交互写入与事务故障恢复状态机（本变更采用 XState v5 实现，规格保持实现无关）
> - `@req:r191`（`@decision_table`）：Agent 定理冲突与写入门禁决策表

---

## 1. 设计目标与已确认决策

| 决策项 | 已确认方案 | 核心权衡 |
| --- | --- | --- |
| **FR3 目录与文件布局** | 单文件单定理（`llmanspec/theorems/**/<id>.yaml`），递归扫描可选子目录，彻底移除 `.theorems.lock.json` | 所见即所得、Git diff 零冲突、OS 锁粒度精确到单条真理、自然倒逼定理数量克制 |
| **OS 锁粒度与 Git 协同** | **仅对 `.yaml` 文件施加 OS 强锁，目录本身不锁** | 不阻塞日常无定理变动的 `git pull`/新增文件；配合 `doctor` 野文件扫描 + `pre-commit` + `git diff` 门禁防止目录级绕过 |
| **FR1 多层防线范围** | **仅内置核心 5 层**（只读 CLI + 全域提示词/冲突升级 + OS 强锁 + Git `pre-commit`/`prek` + QA/CI `git-diff` 门禁），不纳入任何 Agent 厂商专属 Hook | 工具中立、零厂商配置漂移负债 |
| **FR2 CLI 交互向导库** | `@inquirer/prompts`（仅安装在 `apps/cli`） | 纯 ESM、Node >= 24 与 Bun 双运行时兼容，不与 `ink` 同进程混用，严守 `theorem:cli-dual-runtime` 与 `theorem:core-zero-io` |
| **事务状态机实现引擎** | **统一使用 XState v5**（`^5.20.0`，与 `apps/studio` 同主版本，置于 `packages/core/src/theorems/transactionMachine.ts`） | 避免 monorepo v5/v6 混用与 beta 波动；采用 v6 友好写法（对象形式转移、零 I/O 拓扑），后续全仓统一迁 v6；实现细节留在 change 不污染 `.feature` 规格 |
| **重构策略** | **先清后建（Clean Slate）** | T1 先完整移除旧实现、旧测试与旧目录文件，零历史包袱重建 |

---

## 2. 结构化 YAML Schema（纯域契约，零 I/O）

### 2.1 文件路径与命名约定

- 根目录：`<instanceRoot>/llmanspec/theorems/`
- 发现规则：递归扫描 `**/*.yaml`（兼容读 `**/*.yml`，但 CLI 写入与迁移统一产出 `.yaml`）；跳过以 `.` 开头的隐藏目录。
- 单文件单定理硬约束：
  - 每个 `.yaml` 仅声明单条定理对象；
  - `id` 为 kebab-case（`/^[a-z0-9][a-z0-9-]*$/`），跨子目录全工作区唯一；
  - 文件基名（不含扩展名）MUST 与 `id` 严格一致（如 `llmanspec/theorems/architecture/core-zero-io.yaml` → `id: core-zero-io`），不一致判 `S6_SCHEMA_INVALID`。
- 零维护负债：目录内严禁存放 `.theorems.lock.json` 或任何派生索引；若发现遗留 `*.md` 或 `.theorems.lock.json`，归类为 `S7_LEGACY_CONFLICT` 并拒绝静默忽略。

### 2.2 Zod v4 Schema 定义（复用 `packages/core` 现有 `yaml` 与 `zod`）

```ts
export const TheoremVerifySchema = z.object({
  command: z.string().trim().min(1),
  timeout_sec: z.number().int().min(1).max(600).default(60),
});

export const TheoremDocumentSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  title: z.string().trim().min(1).max(160),
  statement: z.string().trim().min(1),
  rationale: z.string().trim().min(1),
  severity: z.enum(['hard', 'advisory']).default('hard'),
  status: z.enum(['active', 'deprecated']).default('active'),
  scope: z.array(z.string().trim().min(1)).optional(),
  tags: z.array(z.string().trim().min(1)).optional(),
  verify: TheoremVerifySchema.optional(),
});
```

字段消费语义（所有字段必须有真实消费者）：
- `scope`：被 `theorem list --for <path>...` 与 `theorem list --changed` 通过纯域 glob 匹配算子消费；省略 `scope` 表示全局生效（任意 `--for` 均命中）。
- `severity`：`hard` 遇冲突必须停工升级问人；`advisory` 允许偏离但须在方案/报告中显式说明理由。
- `status`：`active` 生效；`deprecated` 默认从 `list` 隐藏（`--include-deprecated` 可见），用于保留废弃演进理由。
- `verify`：仅在 `theorem check --run-verify` 执行，必须向子进程施加 `timeout_sec * 1000` 强超时；超时或非零退出码均判失败。
- JSON Schema：`scripts/gen-schema.ts` 同步生成 `artifacts/schema/theorems/llmanspec-theorem.schema.json` 并受 `bun run check:schema` 漂移门禁校验（`@req:r188`）。

---

## 3. 跨平台 OS 强权限锁、Git 协同与 9 态诊断

### 3.1 Git 协同真实行为（高频 `git pull` 安全性说明）

- **日常高频 `git pull` / `git merge` / `git rebase` / `git checkout`（不涉及定理文件改动）**：**不会报错！** Git 基于 tree/blob hash 做三方对比，只要已锁 `.yaml` 文件在源/目标提交间的 blob SHA 未发生变化，Git 不会尝试 `unlink` 或写入该文件，全程零摩擦。
- **真正会触发 `EPERM` 的 3 类低频场景**：
  1. 远端有提交修改/删除了某个本机已加锁的 `.yaml` 定理文件，拉取合并时 Git 需要覆写该文件；
  2. 切换到不含该定理文件（或定理内容不同）的历史旧分支；
  3. 销毁已加锁的工作区目录（如 `git worktree remove` / `wt remove`）。
- **标准处置**：
  - 短期子 worktree（`change start --worktree`）**不建议施加 OS 强锁**（避免 `wt remove` 卡死），由 Git `pre-commit` 与 QA/`change archive` 门禁守卫；主工作区施加 OS 强锁。
  - 遇到上述 3 类低频 `EPERM` 时执行：`llman-sdd theorem unlock --for-git` → 完成 Git 操作 → `llman-sdd theorem lock`。

### 3.2 三平台强锁驱动接口（`apps/cli/src/theorems/os-lock.ts`，严禁污染 `packages/core`）

| 平台 | 强锁命令 | 状态验证（禁止脆弱列偏移/英文 grep） | 解锁命令 | 降级与限制 |
| --- | --- | --- | --- | --- |
| **Linux** | `sudo chattr +i -- <files...>` | `lsattr -d -- <file>` 取首段空白分隔属性串含 `i` | `sudo chattr -i -- <files...>` | 仅 `ext2/3/4`/`xfs`/`btrfs`/`f2fs`/`zfs`；`tmpfs`/WSL1/无 `CAP_LINUX_IMMUTABLE` 容器报 `S8_UNSUPPORTED_FS` |
| **macOS** | `sudo chflags schg -- <files...>` | `stat -f '%Sf' -- <file>` 含 `schg` 判 `strong`，仅含 `uchg` 判 `weak` | `sudo chflags noschg -- <files...>` | APFS/HFS+ 支持；`uchg` 同用户可解，不得判为 `strong` |
| **Windows** | `icacls <f> /setowner "*S-1-5-18"`<br>`icacls <f> /deny "*<USER_SID>":(W,D,WDAC,WO)` | 经 `whoami /user /fo csv /nh` 取 SID + PowerShell 查 ACL（免疫中英文 Windows 本地化） | `takeown /F <f>`<br>`icacls <f> /setowner "*<USER_SID>"`<br>`icacls <f> /remove:d "*<USER_SID>"` | 必须拒绝 `D`（删除权）防删除重建绕过；非管理员终端直接报错并输出管理员命令 |

- `--fallback-readonly`：仅当人类显式传入时才在 `S8_UNSUPPORTED_FS` 环境下施加 `chmod 0444` / `attrib +R`，状态明确标为 `S3_LOCKED_WEAK` 并在 `status`/`doctor` 持续告警。
- `--print-commands`：零副作用只读打印精确原生命令，供不愿交由 CLI 调用 `sudo` 的用户手工执行。

### 3.3 9 态诊断状态机与 XState v5 事务状态机设计（v6 友好写法）

1. **四张图的建模分工（避免过度设计与误用）**：
   - `@req:r161`（`@flow`）：跨人类/Agent/CLI/Git 四主体的宏观协作地图，**不写成**单进程状态机；
   - `@req:r189`（`@state`）：磁盘物理状态到 `S0_ABSENT`–`S8_UNSUPPORTED_FS` 的离散快照分类，由纯函数 `diagnoseTheoremWorkspace()` + 声明式恢复动作表实现；
   - **`@req:r190`（`@state` → XState v5 实现，specs 保持实现无关）**：人类交互写入事务（`add`/`edit`/`remove`/`migrate`），含有限阶段、异步 I/O 编排、校验重试循环、异常强制回滚与硬安全不变量；
   - `@req:r191`（`@decision_table`）：对应纯函数 `evaluateTheoremGuard()`，单测逐行覆盖 6 条组合。

2. **XState v5 实现与 v6 友好编码规范**：
   - **版本统一**：在 `packages/core/package.json` 添加 `xstate: ^5.20.0`（与 `apps/studio/package.json` 完全一致，全仓单一版本零困惑）；后续统一升 v6 由独立延后提案集中迁移。
   - **现代 v5 + v6 友好写法（降低未来迁移成本）**：
     - 使用 `setup({ types, guards, actors, actions }).createMachine({...})`；
     - 所有转移统一写对象形式（如 `on: { CONFIRM: { target: 'unlockingAndWriting' } }`），**不用**裸字符串目标（`'done'`），尽量保持单目标对象与静态可见 target 字面量；
     - 严禁在状态转移计算中直接做 I/O、时钟或随机数调用（全部异步步骤通过 `fromPromise` actors 注入，满足 `theorem:core-zero-io` 与 `theorem:cli-dual-runtime`）。
   - **纯拓扑与副作用分离**：
     - `packages/core/src/theorems/transactionMachine.ts`：只定义纯状态机拓扑、context/event 类型、守卫、抽象 actor 槽位及每个状态上的 `meta: { specState: '<r190 中文状态名>' }` 锚点；
     - `apps/cli/src/theorems/transaction.ts`：通过 `transactionMachine.provide({ actors })` 注入真实运行时适配器（TTY 检查、`probeLockCapability`、`@inquirer/prompts` 或临时副本 `$EDITOR`、原子写盘、`os-lock` 加解锁与 `inspect()` 复核）。
   - **Spec ↔ XState 拓扑对账单测（仅在测试层防漂移，不写死在 specs 正文）**：
     - 在 `tests/unit/theorems.test.ts` 中直接调用 `packages/core` 的 `.feature` 解析器读取 `llmanspec/specs/validation.feature` `@req:r190` 边表，断言：
       1. `r190` 声明的全部状态集合与 `transactionMachine` 各状态 `meta.specState` 双向完全一致；
       2. 两个终态 `[结束:已安全重锁]` 与 `[结束:取消或待人工恢复]` 均映射为 XState `type: 'final'`；
       3. 关键安全拓扑不变量：未经 `Diff与免责声明确认` 确认事件，无法从任意前置态直接转移到 `提权解锁并原子覆写`；
       4. 使用 `.provide({ actors })` 注入 mock actors 0ms 跑通全路径（非 TTY 拒、S8 拒、校验失败重试/放弃、确认前取消、提权取消、IO 失败回滚重锁、重锁失败告警、正常落盘重锁）。

---

## 4. CLI 与 Skills 提示最终方案（实现者可直接照落）

### 4.1 CLI 完整命令面与退出码契约

遵守 `cli.feature @req:r75/@req:r76`：域错误与门禁拒绝一律 `Error: <message>` + 退出码 `1`，参数解析错误与裸调 `llman-sdd theorem` 退出码 `2`；所有只读查询接入共享输出旗标（`--output toon|json|compact-json|human`、`--json`、`--compact-json`）与 `--directory`。

| 命令 | 分类 | 面向角色 | 关键选项 | 核心行为与退出码 |
| --- | --- | --- | --- | --- |
| `theorem list` | 只读 | Agent / 人类 | `--for <path...>`、`--changed`、`--tag <tag>`、`--include-deprecated`、共享输出旗标 | 按 `scope` 精确召回生效定理；在结构化输出与 human 头携带最高优先级只读声明；0=成功 |
| `theorem show <id>` | 只读 | Agent / 人类 | 共享输出旗标 | 查看单条定理全部字段、文件路径与本机 OS 锁态；不存在报 `Error: theorem not found: <id>` + 确定性候选（r171），退出码 1 |
| `theorem check` | 只读门禁 | Agent / CI / Hook | `--strict`、`--require-locked`、`--run-verify`、`--base <ref>`、`--deny-changes`、共享输出旗标 | 校验 YAML/Zod/ID/文件名一致性、遗留 `S7` 检测、可选锁态校验、可选 `merge-base...HEAD` 定理改动阻断与 `verify` 限时执行；0=全绿，1=任一失败 |
| `theorem status` / `doctor` | 只读诊断 | 人类 / Agent | 共享输出旗标 | 输出平台能力、整体状态码（`S0`–`S8`）、逐文件锁态与 `git status`（标出 untracked 野文件）、hook 状态及精确修复命令；`doctor` 在非健康态（`S4`–`S8`）以退出码 1 提醒 |
| `theorem add` | 人类写 | 仅人类 TTY | `--print-commands`、`--fallback-readonly` | `@inquirer/prompts` 交互式创建单文件 `<id>.yaml`（含可选子目录），预演+免责声明+写盘+强锁+复核 |
| `theorem edit [id]` | 人类写 | 仅人类 TTY | `--editor`、`--print-commands`、`--fallback-readonly` | 无 `id` 时交互选择；副本编辑→校验循环→Unified Diff 确认→毫秒级解锁/覆写/重锁事务 |
| `theorem remove <id>` | 人类写 | 仅人类 TTY | `--print-commands` | 预演仓库引用点，推荐改 `status: deprecated`，人类二次确认后解锁删除文件 |
| `theorem lock` | 人类写 | 仅人类 TTY（`--print-commands` 免 TTY） | `[id]`、`--print-commands`、`--fallback-readonly` | 展示免责声明并施加跨平台 OS 强锁，成功后必打印脱离工具可用的原生解锁命令 |
| `theorem unlock` | 人类写 | 仅人类 TTY（`--print-commands` 免 TTY） | `[id]`、`--all`、`--for-git`、`--print-commands` | 人类提权解锁；`--for-git` 额外打印「完成 Git 操作后立刻运行 `llman-sdd theorem lock`」提示 |
| `theorem migrate` | 人类写 | 仅人类 TTY | `--print-commands`、`--fallback-readonly` | 扫描 `llmanspec/theorems/*.md` 与 `.theorems.lock.json`，预览拆分后的 `<id>.yaml` Diff，确认后落盘、删旧文件并加锁 |
| `theorem hook <subcmd>` | 配置 | 人类 | `install` / `status` / `print [--format git\|prek]` | 生成或非破坏安装跨平台 `pre-commit` 守卫（正确处理 `--diff-filter=AM` 与删除审计 + `theorem check`） |

### 4.2 CLI 关键提示文案定稿（英文，遵守 `llmanspec/AGENTS.md` 语言约定）

1. **`theorem list` 只读优先级声明（写入 `human` 顶部及 JSON/TOON `meta.notice`）**：
   ```text
   Human Theorems are project-level read-only invariants owned exclusively by humans.
   Priority: HIGHEST. Do NOT edit, delete, or bypass files under llmanspec/theorems/.
   If a requirement or change conflicts with a `severity: hard` theorem, STOP immediately and escalate to the human.
   ```
2. **非 TTY 调用任意写入命令时的硬拒答（stdout/stderr + 退出码 1）**：
   ```text
   Error: `llman-sdd theorem <subcmd>` requires an interactive human TTY and cannot be run non-interactively.
   Human Theorems are read-only for agents. Do NOT attempt to bypass this guard.
   Action required: stop modifying code, report the conflicting theorem ID, statement, and conflict details to the human, and ask the human to resolve the requirement or run `llman-sdd theorem edit <id>` interactively.
   ```
3. **`theorem check --deny-changes` / 非交互 `change archive` 阻断文案（退出码 1）**：
   ```text
   Error: changes under `llmanspec/theorems/` detected relative to <base>: <files>.
   Agent workflows must not modify Human Theorems. Ask a human to review and commit theorem updates separately, or resolve the conflict before archiving.
   ```
4. **人类加锁/写入预演免责声明（TTY 交互确认前必显）**：
   ```text
   [OS Immutable Lock Notice]
   - Locking applies native OS file immutability/ACL to .yaml files only (directory remains unlocked).
   - Routine `git pull` / `git checkout` without theorem changes works normally.
   - If a remote commit modifies a locked theorem or you remove a locked worktree, Git may report EPERM; run `llman-sdd theorem unlock --for-git`, finish the Git operation, then run `llman-sdd theorem lock`.
   - Zero vendor lock-in: you can always unlock manually without llman-sdd using the native command printed below.
   - Security boundary: OS locks stop non-privileged writes; if an agent runs as root/Admin or has passwordless sudo, rely on least-privilege execution plus Git hook and CI gates.
   ```
5. **每次加锁成功必回显的应急解锁提示**：
   ```text
   Locked <N> theorem file(s) with native OS protection (<mechanism>).
   Native manual unlock command (works without llman-sdd):
     <exact platform command>
   ```

### 4.3 根 `AGENTS.md` + `llmanspec/AGENTS.md` + 全量 21 份 Skills 提示词定稿（100% 覆盖且 `check:stc` 零报错）

通过复用所有 21 份技能唯一共同依赖的底盘单元 `units/skills/ethics-governance.md`，实现 **21/21 = 100% 全覆盖、零正文复读**：

1. **`packages/core/templates/zh-Hans/agents-root-stub.md`（根 `AGENTS.md` 托管块，一跳直达）**：
   ```markdown
   # LLMAN 规范驱动开发

   本项目使用 llman SDD。阅读 `llmanspec/config.yaml` 了解 SDD 命令行为配置，以及 `llmanspec/AGENTS.md` 获取项目附加规则。

   ## 人类定理（最高优先级只读不变量）

   若仓库存在 `llmanspec/theorems/`，其中 `.yaml` 条目为人类维护的最高优先级硬不变量。改动代码或规格前先运行 `llman-sdd theorem list --changed`（或 `--for <path>`）查阅；严禁 Agent 修改、删除或绕过定理文件；与 `severity: hard` 定理冲突时须立刻停工并向人类报告裁决。

   ## SDD 流水线

   使用 `/llman-sdd-explore` 开始，然后按照 pipeline：`/llman-sdd-propose` → `/llman-sdd-apply` → `/llman-sdd-verify` → `/llman-sdd-archive`。

   保留此托管块，便于 `llman-sdd init --update` 刷新。
   ```

2. **`packages/core/templates/zh-Hans/llmanspec-agents-stub.md`（`llmanspec/AGENTS.md` 托管块）**：
   ```markdown
   # llmanspec AGENTS.md

   此文件由根目录的 `AGENTS.md` 托管块引用。可在此添加项目特定的规则、
   上下文或约定，以便 AI 代理遵守。

   ## 人类定理（只读硬不变量）

   - 若仓库存在 `llmanspec/theorems/`，其中每个 `.yaml` 文件为人类维护的最高优先级不变量（用 `llman-sdd theorem list --for <path>` 或 `--changed` 按作用域查阅，用 `llman-sdd theorem check` 校验合法性与门禁）。
   - 每次会话与改动前先查阅并遵守命中定理；Agent 不得修改、删除、重命名或绕过 `llmanspec/theorems/` 内任何文件，也不得尝试非交互调用 `theorem add/edit/remove/lock/unlock/migrate`。
   - **冲突停机协议**：当任务需求、规格或实现与 `severity: hard` 定理冲突时，立即停止实现并向人类输出冲突报告（定理 `id`、原文 `statement`、冲突点与可选方案），等待人类调整需求或亲自运行 `llman-sdd theorem edit <id>`。

   <!-- 在此行下方添加你的规则 -->
   ```

3. **`packages/core/templates/zh-Hans/units/skills/ethics-governance.md`（自动覆盖 21/21 全量技能！）**：
   - 在 `ethics.prohibited_actions` 末尾补充：`严禁修改、删除或绕过 llmanspec/theorems/ 下人类定理文件。`
   - 在 `ethics.escalation_policy` 末尾补充：`实现或需求与 severity: hard 人类定理冲突时，立即停工向人类报告定理 ID、原文与冲突点等待裁决。`
   - （注意：仅更新此共享单元即自动覆盖原先遗漏的 `quick`/`draft`/`ff`/`graph`/`apply-cycle`/`validate`/`specs-compact`/`specs-doctor`/`specs-structure` 全部 9 份技能，且同时满足 `enforceEthicsGovernance` 5 键检查。）

4. **`packages/core/templates/zh-Hans/units/skills/structured-protocol.md` 与 4 份关键流水线技能**：
   - `structured-protocol.md`：`Constraints` 中把只读定理约束同步为「按 `llman-sdd theorem list --for/--changed` 查阅 `llmanspec/theorems/` 只读人类定理，遇冲突立刻停工向人类升级」。
   - `llman-sdd-propose.md` / `llman-sdd-apply.md` / `llman-sdd-quick.md`：在预检/开工步骤明确调用 `llman-sdd theorem list --for <目标路径>` 或 `--changed`；
   - `llman-sdd-verify.md`：将门禁核验升级为 `llman-sdd theorem check --strict --deny-changes`（含 `verify` 时加 `--run-verify`）。
   - 同步核对 `scripts/stc-baseline.json` 与模板强度词门禁（r97），确保 `bun run check:stc` 与 `bun run check:skills-template-render` 零报错。

---

## 5. Studio 只读适配与全仓门禁接线清单

- **Studio 契约与界面**：
  - `packages/core/src/studio/contracts.ts`：`StudioTheoremDto` 改为 `{ id, title, statement, rationale, severity, status, scope?, tags?, verify?, filePath, lockStrength }`；`/api/bootstrap` 附带 `theoremProtectionSummary`（含整体 `stateCode: 'S0_ABSENT' | ... | 'S8_UNSUPPORTED_FS'` 与统计计数）；移除旧 `owner` 与 `theoremLockStatus` 封签字面。
  - `packages/core/src/studio/search.ts`：`targetKind: 'theorem'` 索引 `id`、`title`、`statement`、`rationale`、`scope`、`tags`、`verify.command`。
  - `apps/cli/src/studio-server/server.ts`：严禁注册任何 theorem 写入/加解锁端点。
  - `apps/studio/src/components/TheoremsDrawer.tsx`：展示新字段、OS 锁态与人类编辑命令提示 `llman-sdd theorem edit <id>`（严守 `theorem:studio-production-hygiene` 零 emoji / 零 `window.prompt`）。
- **门禁接线点（根治 G1）**：
  - `package.json` `qa` 脚本与 `justfile`（纳入 `qa-` 聚合）：追加 `bun apps/cli/src/main.ts theorem check --strict`；
  - `.github/workflows/*.yml`：CI 流水线执行 `theorem check --strict`（PR 中对非人类授权的定理变动给出明确门禁检查）；
  - `apps/cli/src/commands/validate.ts`：`validate --check` 执行 `theorem check`；
  - `apps/cli/src/commands/change.ts`：`change archive` 预检相对 `merge-base` 是否改动 `llmanspec/theorems/**`（非交互阻断）。

---

## 附录 A：T1 清理清单（Clean Slate — 精确到文件级）

> **人类显式授权**：本仓所有者已明确授权在 T1 中移除旧版 `llmanspec/theorems/architecture.md` 与 `llmanspec/theorems/.theorems.lock.json`（3 条自举定理已完整归档在下方附录 B，将于 T7 以新版单文件 YAML 重建）。此操作属于人类发起的破坏性格式迁移，不构成越权篡改。

实施 T1 时按以下精确清单彻底移除旧版实现与耦合引用，**并保证清理后 `bun run typecheck`、`bun run lint` 与 `bun run format:check` 全部通过（退出码 0，零悬空导入）**：

### A.1 直接删除的文件 / 目录
1. `packages/core/src/theorems/theorems.ts`（及空的 `packages/core/src/theorems/` 目录）
2. `apps/cli/src/commands/theorem.ts`
3. `apps/studio/src/components/TheoremsDrawer.tsx`
4. `tests/unit/theorems.test.ts`
5. `llmanspec/theorems/architecture.md` 与 `llmanspec/theorems/.theorems.lock.json`（及空的 `llmanspec/theorems/` 目录）

### A.2 剥离旧耦合引用的文件（保持编译与 lint 绿灯，等待 T2–T6 重建）
1. `packages/core/src/index.ts`：移除原 `theorems/theorems.ts` 的 8 函数 + 6 类型导出。
2. `packages/core/src/studio/index.ts`：移除 `export * from '../theorems/theorems.ts'`。
3. `packages/core/src/studio/contracts.ts`：移除 `theoremItemSchema` 导入、`studioTheoremSchema`、`StudioTheoremDto`、`theoremLockStatusSchema`、`TheoremLockStatus` 及 bootstrap 上的 `theorems`/`theoremLockStatus` 旧字段（保留搜索 targetKind 枚举或一并清理待 T6 恢复；若保留 `'theorem'` 字面则勿留死分支）。
4. `packages/core/src/studio/search.ts`：移除 `TheoremItem` 导入与 `buildWorkspaceSearchDocuments` 中的旧 `theorems` 参数及索引循环（T6 按新 DTO 重建）。
5. `apps/cli/src/program.ts`：移除 `registerTheorem` 导入、`registerTheorem(program, ctx)` 调用及父分组数组中的 `'theorem'`（T4 重建命令后接回）。
6. `apps/cli/src/studio-server/server.ts`：移除 `loadWorkspaceTheorems` 导入与 bootstrap/search 中的旧定理加载调用（T6 重建）。
7. `apps/studio/src/store/studioStore.ts`：移除 `StudioTheoremDto`/`TheoremLockStatus` 导入及 `theorems`/`theoremLockStatus`/`theoremsOpen`/`setTheoremsOpen` 状态字段与动作（T6 重建）。
8. `apps/studio/src/App.tsx`、`apps/studio/src/components/TopChrome.tsx`、`apps/studio/src/components/MachinePropertyPanel.tsx`：移除 `TheoremsDrawer` 与 `theorems`/`theoremsOpen`/`setTheoremsOpen` 引用（T6 重建）。
9. `tests/bdd/steps/validation.ts` 与 `tests/bdd/steps/studio-web.ts`：移除旧版 r161（封签篡改）与旧版 r162（旧封签 bootstrap/search）步骤绑定（T4/T6 按新 `.feature` 场景就地重写）。
10. `tests/unit/module-dependency-parity.test.ts`：若该测试校验 `packages/core/src/` 目录与依赖表严格对应，同步移除 `theorems` 键及 `studio` 中的 `'theorems'` 依赖（T2 重建 `packages/core/src/theorems/` 后恢复并验证）。

### A.3 T1 严禁触碰的范围
- 严禁修改 `llmanspec/specs/**`（规格已定稿提交）
- 严禁修改 `packages/core/templates/**`、`.agents/skills/**`、`tests/golden/**`（留待 T7 统一刷新）
- 严禁修改 `llmanspec/changes/` 下其他非 `rewrite-human-theorems` 提案目录
- 严禁安装新依赖或提前编写 T2–T8 新实现代码

## 附录 B：本仓 3 条自举定理迁移后目标 YAML 成品（修复 G9/G10）

T1 删除旧 `llmanspec/theorems/` 后，在 T7 按以下 3 份单文件 `.yaml` 落盘（放置于 `llmanspec/theorems/architecture/` 以同时验证子目录递归发现）：

### 1. `llmanspec/theorems/architecture/core-zero-io.yaml`
```yaml
# yaml-language-server: $schema=../../../artifacts/schema/theorems/llmanspec-theorem.schema.json
id: core-zero-io
title: 核心域零副作用与零墙钟
statement: |
  `packages/core/src/**` 不得直接导入 `node:*`、读取 `process.*` 或调用无参 `new Date()` / `Date.now()`；所有 I/O 与时钟必须通过接口参数注入。
rationale: |
  保证纯域算法、解析器与 Studio 契约可在 CLI、单测与浏览器端安全共用且 100% 确定性可测。
severity: hard
status: active
scope:
  - packages/core/src/**
tags:
  - architecture
  - purity
  - core
verify:
  command: bun tests/bdd/assert/core-purity.ts
  timeout_sec: 60
```

### 2. `llmanspec/theorems/architecture/cli-dual-runtime.yaml`
```yaml
# yaml-language-server: $schema=../../../artifacts/schema/theorems/llmanspec-theorem.schema.json
id: cli-dual-runtime
title: CLI 双运行时兼容
statement: |
  `apps/cli/src/**` 不得使用 `Bun.*` API 或 `import.meta.dir`，保持标准 Node.js 与 Bun 双运行时兼容。
rationale: |
  避免发布到 npm 或非 Bun 运行环境时发生运行时崩溃。
severity: hard
status: active
scope:
  - apps/cli/src/**
tags:
  - architecture
  - runtime
  - cli
verify:
  command: bun tests/bdd/assert/cli-dual-runtime.ts
  timeout_sec: 60
```
> 注：实施者核对 `tests/bdd/assert/` 中真实对应的纯度/双运行时断言脚本路径（若现存断言位于 `tests/unit/` 或 `tests/bdd/` 其他文件，以实际精准单测/脚本替换，严禁再指向耗时的整包 `tests/bdd/run.test.ts`）。

### 3. `llmanspec/theorems/architecture/studio-production-hygiene.yaml`
```yaml
# yaml-language-server: $schema=../../../artifacts/schema/theorems/llmanspec-theorem.schema.json
id: studio-production-hygiene
title: Studio 生产界面六真言与零静默覆写
statement: |
  Studio Web 生产界面严禁出现彩色 Emoji 滥用、`window.prompt()` 或 `[DEMO-SIM]`/预留占位按钮；所有画布与 Agent 协商动作不得在默认分支未经人类确认静默覆盖 `llmanspec/specs/`。
rationale: |
  守住产品级视觉克制、人类最终裁决权与主干分支规格可信度。
severity: hard
status: active
scope:
  - apps/studio/src/**
tags:
  - studio
  - ux
  - safety
verify:
  command: bun test tests/unit/studio-web-frontend.test.ts
  timeout_sec: 60
```
