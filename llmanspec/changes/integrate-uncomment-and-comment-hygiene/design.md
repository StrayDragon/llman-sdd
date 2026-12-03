# 技术设计：集成 uncomment AST 注释门禁与 comment-sicko 审查侧面

## 1. 架构分层与分工

```mermaid
flowchart LR
  Commit["开发者 / Agent 提交"] --> Pre["lefthook pre-commit\nuncomment --check --staged --changed-lines"]
  Pre -->|"0-token 确定性拦噪"| Review["llman-sdd-review 第 4 侧面\n只读审计被保留的注释"]
  Review -->|"~keep 合理性 / lint 抑制 / 约束编码 / 锚点时效"| QA["bun run qa\ncheck:comments 全仓 --check"]
  Init["llman-sdd init / --update"] -->|"幂等补齐 [global]"| Config[".uncomment.toml"]
```

两层严格互补：
- **确定性 AST 层（`uncomment`）**：零 token 成本拦截未声明的废话注释；由 `llman-sdd init` 保障其不误伤 `@llmanspec:` 与 `LLMANSPEC:` 等核心资产。
- **语义反作弊层（`llman-sdd-review` 第 4 侧面）**：假设项目已在 pre-commit/CI 启用 `uncomment`，裁判重点审查**通过了 `uncomment` 过滤、被保留进 diff 的注释**，阻止「随手贴 `~keep` / `oxlint-disable` 掩盖坏代码」的作弊行为。

---

## 2. `init` 幂等修补 `.uncomment.toml`（纯域实现）

### 2.1 模块位置与定理合规

- 新增纯域模块：`packages/core/src/init/uncommentConfig.ts`
- 严格遵守 `theorem:core-zero-io`（零 `node:*` IO、零 `process.*`、零无参 `Date`）与 `theorem:cli-dual-runtime`。
- TOML 解析校验：引入纯 JS 零副作用依赖 `smol-toml`（用于解析校验 TOML 语法并读取现有 `[global].preserve_patterns` / `[global].exclude` 的真实语义值）；写回则采用**保格式文本外科修补**，确保保留：
  - 顶部 `#:schema ...` 注释指令；
  - 用户手写注释、空行、其他表（`[lint]`、`[languages.*]`、`[patterns.*]`）与键顺序；
  - 单行数组或多行数组风格。

### 2.2 发现与优先级（对齐 `uncomment` 原生规则）

仅扫描仓库根目录（不递归子目录），按以下顺序命中第一个存在的文件：
1. `.uncomment.toml`
2. `.uncommentrc.toml`
3. `uncomment.toml`

- 三者均不存在：返回 `{ status: 'absent' }`，静默跳过，不新建文件。
- 同时存在多个：仅修补最高优先级的一个（与 `uncomment` 忽略低优先级同名文件的行为一致）。

### 2.3 必选保护条目（SSOT 常量）

```ts
export const LLMAN_UNCOMMENT_PRESERVE_PATTERNS = [
  '@llmanspec:',
  'LLMANSPEC:',
] as const;

export const LLMAN_UNCOMMENT_EXCLUDES = [
  'llmanspec/**',
  '.llman-sdd/**',
  '.agents/skills/llman-sdd-*/**',
] as const;
```

### 2.4 幂等修补算法与边界处理

输入 `(rawContent: string)`，输出 `{ changed: boolean; content: string; addedPreserve: string[]; addedExclude: string[]; warning?: string }`：

1. **解析校验**：用 `smol-toml` 解析 `rawContent`。
   - 若解析抛错：返回 `{ changed: false, content: rawContent, addedPreserve: [], addedExclude: [], warning: '...' }`，**绝不覆写损坏文件**。
   - 若 `[global]` 存在但非表，或 `preserve_patterns` / `exclude` 存在但非字符串数组：同样返回告警并跳过，不强行破坏用户配置。
2. **计算差集**：
   - `missingPreserve = LLMAN_UNCOMMENT_PRESERVE_PATTERNS.filter(p => !existingPreserve.includes(p))`
   - `missingExclude = LLMAN_UNCOMMENT_EXCLUDES.filter(e => !existingExclude.includes(e))`
   - 若两者均为空：返回 `{ changed: false, content: rawContent, ... }`（完全幂等，零字节变动）。
3. **外科写回**：
   - 若存在 `[global]` 表头：
     - 对已有键（`preserve_patterns` / `exclude`），定位该键在 `[global]` 区块内的数组闭合 `]`（正确跳过引号内字符串与 `#` 行尾注释），在 `]` 前追加缺失项（尊重单行/多行格式与尾逗号）。
     - 对缺失键，在 `[global]` 区块末尾（下一个 `[...]` 表头之前或文件尾）插入该键行。
   - 若不存在 `[global]` 表头：在文件末尾（确保前有空行）追加 `[global]` 表及两个数组键。
4. **写后二次验证**：对产出 `nextContent` 再用 `smol-toml` 解析一次，断言解析成功且 `[global].preserve_patterns` / `[global].exclude` 确实包含全部必选条目；否则抛出内部错误避免写出非法 TOML。
5. **输出反馈**：`init` / `init --update` 仅在 `changed === true` 或存在 `warning` 时在结果/提示中输出一行简短消息（例如说明已向 `.uncomment.toml` 补齐了哪些保护项，或提示语法错误需手工修复）；已满足或无文件时保持安静。

---

## 3. Agent 运行时注入（模板、技能与托管块）

### 3.1 `packages/core/templates/zh-Hans/skills/llman-sdd-review/SKILL.md`

在第二阶段多侧面审查表中新增**第 4 独立只读侧面**：

| 审查侧面 | 适用时机 | 重点核对项 |
| --- | --- | --- |
| 4. 注释卫生与根因审查 | 变更含源码注释变动、新增 `~keep`/lint 抑制，或项目启用了 `.uncomment.toml` | 优先假设 pre-commit 已做确定性去噪，聚焦审计 diff 中**被保留/纳入的注释**：(1) 新增 `~keep` 是否确为无法改变的外部平台/协议/供应商怪癖，而非掩盖自有代码坏味道的借口（后者标 `MUST KILL` 要求重构）；(2) lint/类型抑制（`oxlint-disable`、`eslint-disable`、`@ts-ignore`/`@ts-expect-error` 等）是否压制了真实正确性/安全缺陷；(3) 约束型注释（`IMPORTANT`、`do not remove`、`注意不得修改` 等）是否应编码为类型、运行时断言、测试或人类定理（`llmanspec/theorems/`）后删除；(4) 涉及的 `@llmanspec:` 锚点是否仍指向真实有效的 `@req:rN`/场景；(5) 若环境已装 `uncomment` 且启用了配置，只读复跑 `uncomment --check --changed-lines --base <merge-base> .` 核验无漏网注释 |

判定分级对齐：
- **CRITICAL**：`uncomment --check` 复跑失败（在启用配置的项目上）；压制真实正确性/安全 bug 的 lint/类型抑制；指向已失效/错误需求的伪造 `@llmanspec:` 锚点。
- **WARNING**：无外部根因证明的 `~keep` 或自有代码 workaround 注释（需重构消除）；本可编码为类型/测试/人类定理的约束型注释；过时的文档注释。
- **SUGGESTION**：可进一步精简或以更好命名替代的边界解释。

### 3.2 `packages/core/templates/zh-Hans/llmanspec-agents-stub.md`

仅做极克制的半句补充（不新增独立大段，控制每会话 token）：
- 在「协作原则与全局治理底线」中补充精简一句（或并入现有条目）：注释保持克制，不写叙事/废话注释，不滥用 `~keep` 与 lint 抑制；业务约束优先编码为类型、测试或人类定理。

改动模板后，按工程规则执行 `init --update` 刷新 `.agents/skills/` 与 `llmanspec/AGENTS.md`，并重新生成 `tests/golden/` 基线。

---

## 4. 本仓 `.uncomment.toml` 与全仓门禁闭环

### 4.1 依赖与配置

- `package.json` `devDependencies` 新增 `"@polylint/uncomment"`（版本锁定当前 3.x），`packages/core/package.json`（及根 workspace）新增 `"smol-toml"`。
- 根目录新增 `.uncomment.toml`：

```toml
#:schema https://raw.githubusercontent.com/polylint/uncomment/main/schema/uncomment.schema.json

[global]
remove_todos = false
remove_fixme = false
remove_docs = false
use_default_ignores = true
respect_gitignore = true
preserve_patterns = [
  "@llmanspec:",
  "LLMANSPEC:",
  "oxlint-disable",
]
exclude = [
  "llmanspec/**",
  ".llman-sdd/**",
  ".agents/skills/llman-sdd-*/**",
  "tests/golden/**",
]
```

说明：
- 不启用 `[lint]`（不强制 Jira issue key）。
- 若 `tests/` 下存在包含刻意构造注释夹具的目录/文件（如 `drift.test.ts` 中的测试样例在字符串内，tree-sitter 不会误伤；若有任何 `.ts`/`.md` 夹具文件依赖原始注释），在清理核查时按最小范围决定是保留字符串形式还是加入 `exclude`。

### 4.2 存量 1,148 条注释全仓清理原则

1. **`scripts/*.ts` 首行模块注释**：`llmanspec/AGENTS.md` 规定“脚本的用途写在各自首行注释里”。将 `scripts/*.ts` 顶部 `// ...` 块统一转为 JSDoc `/** ... */`（若首行是 `#!/usr/bin/env bun`，JSDoc 紧随 shebang 之后），由 `uncomment` 作为 doc comment 天然保留，既守约定又零例外配置。
2. **存量非文档注释清理**：
   - 先用 `uncomment scan packages/ apps/ scripts/ tests/ --only removable --group-identical` 审视高频注释；
   - 对确实记录外部平台/协议/运行时硬约束（例如 Windows 路径 quirk、Playwright/Bun/Node 兼容性约束、Gherkin parser 行为 quirk）的极少数注释，加 `// ~keep`（或升级为公共 API JSDoc）；
   - 对 `oxlint-disable` / `@ts-expect-error` 等抑制逐条核查，确属规则误报的保留，隐藏真实问题的直接修代码；
   - 其余叙事性/过程性/显而易见的注释运行 `uncomment` 清理，然后跑 `bun run format:write` 与全量 `bun run qa` 确保零行为回归。

### 4.3 门禁接线与合约对账

- `package.json`：
  - 新增 `"check:comments": "uncomment --check --quiet ."`
  - 新增 `"check:comments:full": "uncomment --check ."`
- `scripts/qa.ts`：
  - 在 `STEPS` 中新增 `{ name: 'check:comments', tag: 'pass', quiet: 'check:comments', full: 'check:comments:full' }`（对齐默认静默 + `QA_VERBOSE=1` 全量输出双档契约）。
- `lefthook.yml`：
  - `pre-commit` 并行 jobs 中新增：
    ```yaml
    - name: uncomment-check
      run: bunx --no-install uncomment --check --staged --changed-lines {staged_files}
    ```
    （或直接调用 `node_modules/.bin/uncomment` / `uncomment`，确保在 `bun install` 后的本地与 CI 环境均可无网运行；注意 `bun run` / `lefthook` 的 PATH 已包含 `node_modules/.bin`）。
- `tests/bdd/assert/quality-gates.ts`：
  - 同步锁定 `check:comments` 在 `package.json`、`scripts/qa.ts`、`ci.yml`（不重列）与 `lefthook.yml` 中的 `uncomment-check` job。
- `.github/workflows/ci.yml`：
  - `qa` job 通过 `bun run qa` 自动执行 `check:comments`（不重列，遵守 `quality-gates.ts` 合约）；
  - `windows-check` job 可视情况保持三项静态门或按需增加 `bun run check:comments`（需验证 `@polylint/uncomment` 在 Windows runner 可直接运行）。
