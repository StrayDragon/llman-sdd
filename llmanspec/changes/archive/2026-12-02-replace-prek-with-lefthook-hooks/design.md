# Design: 以 `lefthook` 全面替代 `prek`（零记忆自动安装 + 自研文件卫生门禁）

> 本设计文档面向后续独立实施者编写，覆盖**已确认决策、Clean-Slate 清理清单、确定性脚本与配置规格、CLI 合约与完整验证链路**。关键决策已记录；实施时按验证链路核对，未验证项在实施阶段闭环。

---

## 1. 已确认架构决策（不可随意偏离）

| 决策项 | 已确认定案 | 理由 |
| --- | --- | --- |
| **Hook 引擎与激活方式** | `lefthook`（`devDependencies`）+ `package.json` `"prepare": "bun scripts/setup-hooks.ts"`；lefthook 自身 postinstall 也会执行 `lefthook install`，`prepare` 作为显式失败层 | `bun install` 自动下载 Go 原生二进制并激活，换机零记忆、后续 `git pull` 自动同步，跨 Linux/macOS/Windows CI |
| **`prek` 去留** | 彻底移除 `prek`：删除 `.pre-commit-config.yaml`；删除 CLI `theorem hook` 命令（`install`/`status`/`print`）与片段生成 | 消灭双轨维护负担，工具链彻底统一 |
| **`core.hooksPath` 策略** | 非空时 setup-hooks 静默跳过并提示，不执行 `--force`；未设置时执行普通 `lefthook install`（自动把旧 hook 改名为 `.old`） | 避免覆盖 husky/自定义 hooks，同时保留旧 hook 可回滚 |
| **文件卫生检查模式** | 自动修复：`scripts/check-file-hygiene.ts` 清理尾随空格与补尾换行，由 `stage_fixed: true` 自动重暂存；archive 文件允许 EOF/尾随空格修复，不做豁免；YAML 严格单文档不豁免 | 行为对齐原 `pre-commit-hooks`，归档卡仍受严格 YAML 检查 |
| **YAML 空文件** | 空文件（0 文档）按原 `check-yaml` 放行；多文档或解析错误阻断 | 对齐原行为，避免误伤空占位文件 |
| **`theorem-guard` 触发范围** | 仅暂存区触及 `llmanspec/theorems/**`；`--diff-filter=ACMR` 覆盖增/改/重命名；删除用 `--diff-filter=D` 单独阻断 | 防止纯重命名漏检，同时保持日常提交零额外耗时 |
| **worktree hooks** | `setup-hooks.ts` 用 `existsSync('.git')` 兼容 worktree 下 `.git` 为文件；`core.hooksPath` 用 `git config --get` 全作用域；`lefthook` 自行解析 hooks 目录 | 不误判无 `.git`，避免覆盖自定义 hooks |
| **`theorem hook` 命令删除** | `theorem hook` 不再存在；未知命令按 CLI 统一错误出口；定理守卫统一由 `lefthook.yml` 承担 | 消除盲写入口，避免 CLI 与 lefthook 双轨 |
| **Hook 命令复用原则** | `lefthook.yml` 统一委托给 `bun run` 脚本（`lint`、`format:write`、`check:schema`、`hygiene`、`theorem-guard`） | 后续在 `package.json` 中叠加门禁/格式化逻辑自动透传 |
| **实施顺序** | 先删后建（Clean Slate） | 先清理 `.pre-commit-config.yaml` 与全部 `prek` 残留，再重建 `lefthook` 与自研门禁 |
| **迁移** | 不新增 v0.11→v0.12 迁移条目 | 该变更由本仓/团队 `bun i` 自动接管；`theorem hook` 命令直接删除 |

---

## 2. 阶段一：Clean-Slate 清理清单（先删后建，精确到文件与行）

实施首个任务必须先清理以下全部活跃 `prek` 痕迹；允许对 `llmanspec/changes/archive/**` 做尾随空格与尾换行修复，不得改其内容语义或 YAML 结构，YAML 严格检查不豁免 archive：

| # | 文件 | 清理动作 |
| --- | --- | --- |
| 1 | `.pre-commit-config.yaml` | **直接删除文件** |
| 2 | `apps/cli/src/commands/theorem-write.ts` | 删除 `preCommitSnippet()`/`prekSnippet()`/`hookPath()`/`registerHook()`；阶段四删除 `theorem hook` 命令 |
| 3 | `tests/unit/theorem-write.test.ts` | 移除 hook 片段导入与旧测试用例；阶段四断言 `theorem hook` 命令不存在 |
| 4 | `tests/bdd/assert/quality-gates.ts` | 移除 `.pre-commit-config.yaml` 读取与 `prek` 注释（准备由阶段五改为锁定 `lefthook.yml` + `prepare` + `check-file-hygiene.ts`） |
| 5 | `llmanspec/AGENTS.md` | 工具链表格中的 `prek` 替换为 `lefthook` |
| 6 | `scripts/gen-schema.ts` | 首部注释中的 `(prek/CI)` 替换为 `(lefthook/CI)` |
| 7 | `llmanspec/specs/monorepo-structure.feature` | 绑定特性分支后更新 `@req:r2`（去掉 `prek` 与 `pre-commit-hooks v5` 字面） |
| 8 | `llmanspec/specs/validation.feature` | 绑定特性分支后更新 `@req:r161`（移除 `theorem hook` 条款；补命令不存在与 lefthook 守卫场景） |
| 9 | 11 个缺尾换行文件 | 补尾换行：8 个 `llmanspec/changes/archive/**` markdown、`llmanspec/changes/reorganize-specs-capability-ddd/proposal.md`、`llmanspec/delay/llmanspec-sdk/research/prompt-model-as-constraint.result.md`、`packages/core/templates/zh-Hans/skills/llman-sdd-specs-structure.md`；模板修复后跑 golden 检查 |
| 10 | `llmanspec/changes/theorem-check-quiet-hook-output/{proposal,design}.md` | 同步移除 `prek` 与 `theorem hook` 表述，改为 lefthook 口径 |

> **清理复查命令**（最终验收必跑）：
> `grep -rn "prek\|\.pre-commit-config" llmanspec/AGENTS.md llmanspec/specs/ packages/ apps/ tests/ scripts/ package.json .github/` → **必须 0 命中**。

---

## 3. 阶段二：`lefthook` 编排与跨平台自动安装规格

### 3.1 `package.json` 改动
- `devDependencies` 新增：`"lefthook": "^2.2.4"`（经 `bun add -d lefthook` 写入并提交更新后的 `bun.lock`）。
- `scripts` 新增：
  ```json
  "prepare": "bun scripts/setup-hooks.ts"
  ```
- **lefthook postinstall 与 `prepare` 的分工**：
  lefthook 的 npm 包自带 postinstall，`bun install` 会先执行 `lefthook install`；根 `prepare` 作为显式失败层，负责 CI、无 `.git`、`core.hooksPath` 判定，并在安装失败时以非零退出码阻断 `bun install`。
- **为什么不直接写 `"prepare": "lefthook install"`**：
  本仓 CI 包含 `ubuntu-latest` 与 `windows-latest`（[ci.yml](../../.github/workflows/ci.yml)），且包安装也可能发生在无 `.git` 的容器/发布解压目录；直接写 bash 风格的 `command -v ... && ... || true` 会在 Windows cmd 失败，而无条件跑 `lefthook install` 在 CI 浪费时间或在无 `.git` 目录报错。统一通过跨平台 TypeScript 脚本 `scripts/setup-hooks.ts` 控制。

### 3.2 `scripts/setup-hooks.ts` 精确行为规格
- 首行模块注释声明用途（遵守 `llmanspec/AGENTS.md` 仓库组织规范）。
- 仅使用标准 `node:*` API（`node:fs`、`node:path`、`node:child_process`），跨 Linux / macOS / Windows 通用。
- 执行逻辑（导出纯逻辑判定函数 `shouldSkipHookSetup(env, hasGitDir, hooksPath)` 以便单测）：
  1. 若 `process.env.CI` 为真值（非空且不为 `'0'`/`'false'`）或 `process.env.LEFTHOOK` 为 `'0'`/`'false'` → 静默退出码 `0`。
  2. 若仓库根无 `.git`（文件或目录，需兼容 git worktree 下 `.git` 为文件的情况，故用 `existsSync('.git')` 而非 `isDirectory`）→ 静默退出码 `0`。
  3. 用 `git config --get core.hooksPath`（全作用域，不限定 `--local`）检查：
     - 若存在且非空，向 stderr 输出提示（说明 `core.hooksPath` 正在覆盖 hooks 目录，需先 `git config --unset core.hooksPath` 再运行 `bun install`），并**静默退出码 `0`**，不尝试安装。
  4. 执行普通 `lefthook install`（不加 `--force`）：lefthook 会把已有 foreign hook 自动改名为 `.old` 后接管；若 `.old` 已存在导致改名失败，按失败处理。
  5. 若命令失败，输出完整 stderr 并以**非零退出码**失败（绝不静默吞错）。

### 3.3 `bun run` 脚本复用与 `lefthook.yml` 定稿配置

为避免在 `lefthook.yml` 中重复拼写底层命令，`lefthook.yml` **统一调用 `bun run` 脚本**；复用既有 `lint`、`format:write`、`check:schema`，并补充 `hygiene` 与 `theorem-guard` 两个非门禁脚本（遵守 `monorepo-structure @req:r2`：非门禁脚本不进入 `qa` 聚合，不破坏 `qa` 覆盖断言）：

```json
"lint": "oxlint --quiet",
"format:write": "oxfmt --write",
"check:schema": "bun scripts/gen-schema.ts --check",
"hygiene": "bun scripts/check-file-hygiene.ts",
"theorem-guard": "bun scripts/check-theorem-hook.ts"
```

对应 `lefthook.yml` 定稿形态（采用 `group` 串行写盘子组消除 `oxfmt` 与 `hygiene` 并发写竞态，只读门禁与该组并发）：

```yaml
# lefthook 驱动的 git hooks（lefthook postinstall 与根 prepare 在 bun install 时自动激活）。
# 所有命令统一复用 bun run 脚本，避免多处维护；手动全量演练：bunx lefthook run pre-commit --all-files。
pre-commit:
  parallel: true
  jobs:
    - name: lint
      run: bun run lint
    - name: check-schema
      run: bun run check:schema
    - name: theorem-guard
      # 关键：lefthook 默认 {staged_files} 过滤了已删除文件(D)，必须用自定义 files 列表
      # 才能同时捕获新增(A)、修改(M)与删除(D)暂存；日常不碰定理时返回空列表直接跳过（~5ms）。
      files: git diff --cached --name-only -- llmanspec/theorems/
      run: bun run theorem-guard
    - name: format-and-hygiene
      group:
        parallel: false
        jobs:
          - name: oxfmt
            run: bun run format:write
            stage_fixed: true
          - name: file-hygiene
            run: bun run hygiene {staged_files}
            stage_fixed: true
```

> **实施自检**：
> 1. 实施前跑一次 `bunx lefthook validate` 确认 `lefthook@2.2.4` 对 `jobs` / `group` 与 `files` 字段 100% 通过；
> 2. 确认 `bun run hygiene` 不带参数时默认校验空集（安全无操作），带 `--all --check` 时扫描全仓；
> 3. `scripts/setup-hooks.ts` 在本地安装完成时可顺带探测 `bun` 是否在 PATH（缺 `bun` 时给出清晰告警提示，不阻塞 CI）。

---

## 4. 阶段三：自研脚本精确规格（零歧义）

### 4.1 `scripts/check-file-hygiene.ts`

完整承接原 `.pre-commit-config.yaml` 的 4 项 `pre-commit-hooks`，零 Python / 外部仓库依赖，直接复用根依赖中的 `yaml` 包：

| 维度 | 精确规则 |
| --- | --- |
| **CLI 接口** | `bun scripts/check-file-hygiene.ts [--check] [--all] [files...]`：<br>- 默认（无 `--check`）：对尾随空格与缺尾换行执行**原地自动修复**（退出码 `0` 交由 `lefthook` `stage_fixed: true` 重新暂存）；对大文件与非法 YAML 报错退出码 `1`。<br>- `--check`：纯只读校验模式，不写盘；发现任何尾随空格、缺尾换行、大文件或非法 YAML 均退出码 `1`（供全仓验证与单测使用）。<br>- `--all`：从 `git ls-files` 读取全部受追踪文件。 |
| **排除规则** | 1. 跳过不存在的文件（如已被 `git rm` 的路径）。<br>2. 跳过 `.agents/skills/`（对齐原 `exclude: ^\.agents/skills/`）。<br>3. 对含 NUL 字节（前 8192 字节内 `buffer.includes(0)`）的二进制文件：仅执行**大文件门禁**，跳过尾随空格、尾换行与 YAML 文本检查。 |
| **规则 1：大文件门禁** | `statSync(file).size > 1000 * 1024`（`1024000` 字节，等价 `--maxkb=1000`）→ 输出 `[large-file] <file>: <kb>KB exceeds 1000KB limit`，判失败（退出码 `1`）。 |
| **规则 2：尾随空格** | 按行切分处理行尾 `[ \t]+$`：<br>- 非 `.md` 文件：全部移除；<br>- `.md` 文件：严格保留行尾**恰好两个普通空格**（硬换行，即不以空格结尾后紧跟恰好 `  `）；行尾 1 个空格、>=3 个空格或含 `\t` 一律清理（对齐 `--markdown-linebreak-ext=md`）。 |
| **规则 3：文件尾换行** | 空文件（0 字节）不改动；非空文本文件若不以 `\n` 结尾，自动补 `\n`（保留文件原有 LF/CRLF 风格）。 |
| **规则 4：严格单文档 YAML** | 对 `.yaml` / `.yml` 文件（**严禁豁免 `llmanspec/changes/archive/` 归档冻结卡**，守护 `review-freeze r24/r121`）：<br>- 使用 `parseAllDocuments(content)`（来自 `yaml` 包）；<br>- 若 `docs.length > 1`（多文档 `---`）→ 报错 `[yaml] <file>: expected single YAML document, got <N>`；<br>- 若 `docs.length === 0`（空文件）→ 放行（对齐原 `check-yaml`）；<br>- 若 `docs[0].errors.length > 0` → 逐条输出解析错误；<br>- 任一命中判失败（退出码 `1`）。 |

### 4.2 `scripts/check-theorem-hook.ts`

专供 `lefthook.yml` 的 `theorem-guard` 调用（跨 Linux / macOS / Windows，零 POSIX shell 语法依赖）：

1. 执行 `git diff --cached --name-only --diff-filter=D -- llmanspec/theorems/`：
   - 若非空：向 stderr 打印删除阻断提示（`theorem guard: deleting theorem files requires human review` + 文件列表 + `Restore the file, or ask a human to run 'llman-sdd theorem remove <id>' interactively.`）并以退出码 `1` 退出。
2. 执行 `git diff --cached --name-only --diff-filter=ACMR -- llmanspec/theorems/`（覆盖新增、修改与重命名）：
   - 若非空：执行 `bun apps/cli/src/main.ts theorem check --strict --require-locked`，透传 stdout/stderr 并原样返回其退出码。
3. 若两者皆空：退出码 `0`。

---

## 5. 阶段四：删除 CLI `llman-sdd theorem hook` 命令

改动文件：`apps/cli/src/commands/theorem-write.ts`（同步更新 `validation.feature @req:r161` 与 `tests/unit/theorem-write.test.ts`）。

1. **删除命令注册与片段生成**：
   - 删除 `registerHook()` 及 `registerTheoremWrites()` 中的调用；`theorem hook install|status|print` 不再存在。
   - 删除 `preCommitSnippet()`、`prekSnippet()`、`hookPath()`、`HookOptions` 及相关常量。
2. **定理守卫改由 lefthook 承担**：
   - `lefthook.yml` 的 `theorem-guard` 调用 `scripts/check-theorem-hook.ts`；该脚本执行 `theorem check --strict --require-locked`，删除/重命名检测由脚本负责。
   - 不再由 CLI 写入 `.git/hooks/pre-commit`；`setup-hooks.ts` 只负责 `lefthook install`，`core.hooksPath` 非空时跳过。
3. **规格适配**：
   - `validation.feature @req:r161` 删除 `theorem hook` 条款；改为「`theorem hook` 命令 MUST NOT 存在；定理守卫由 `lefthook.yml` 的 `theorem-guard` 与 `scripts/check-theorem-hook.ts` 承担」。
   - `@flow`「本地与CI纵深门禁」节点说明改为 lefthook 守卫；不新增 worktree hook 命令场景。
   - `tests/bdd/steps/validation.ts` 增加 `theorem hook` 未知命令断言。

---

## 6. 阶段五：对账断言与行为合约更新要点

1. **`tests/bdd/assert/quality-gates.ts`**（锁定 r2 质量门禁对账）：
   - 断言 `.pre-commit-config.yaml` 不再存在（防回流）；
   - 断言根 `lefthook.yml` 存在，且通过 `bun run` 脚本接入 `lint`、`oxfmt`（`format:write` + `stage_fixed: true`）、`check-schema`、`file-hygiene`（`hygiene {staged_files}` + `stage_fixed: true`）与 `theorem-guard`；
   - 断言 `package.json` 含上述复用脚本，且非门禁脚本未破坏 `qa` 聚合约束；
   - 断言 `package.json` 的 `devDependencies` 含 `lefthook` 且 `scripts.prepare` 为 `bun scripts/setup-hooks.ts`；
   - 断言 `scripts/check-file-hygiene.ts` 存在且不含多文档放宽或归档路径豁免。
2. **`.feature` 规格修订（仅在绑定分支提交）**：
   - `monorepo-structure.feature` `@req:r2`：将 `pre-commit(prek)` 条款更新为 `lefthook` + `prepare` 自动安装 + 4 项文件卫生（含 archive 尾随空格/尾换行修复，不豁免 YAML）与 `theorem-guard` 合约；补 `setup-hooks` 兼容 worktree `.git` 文件与 `core.hooksPath` 跳过。
   - `validation.feature` `@req:r161`：删除 `theorem hook` 条款；改为「`theorem hook` 命令 MUST NOT 存在；定理守卫由 `lefthook.yml` 的 `theorem-guard` 与 `scripts/check-theorem-hook.ts` 承担」。
   - `validation.feature` `@flow`「本地与CI纵深门禁」节点说明改为 lefthook 守卫；新增 `theorem hook` 命令不存在场景与 lefthook 守卫场景。
   - `tests/bdd/steps/validation.ts` 增加对应 step 定义。
3. **归档卫生与模板**：
   - 修复 11 个缺尾换行文件（8 个 archive markdown、`reorganize-specs-capability-ddd/proposal.md`、`llmanspec/delay/...result.md`、模板）；archive 只做尾随空格/尾换行修复，不改内容语义。
   - 模板修复后跑 `bun run check:skills-template-render`；有 drift 则刷新 `tests/golden/baseline` 与 `.agents/skills`。
4. **关联 change 同步**：
   - 更新 `llmanspec/changes/theorem-check-quiet-hook-output/{proposal,design}.md`：删除 prek 与 `theorem hook` 片段，改为 lefthook theorem-guard 口径。
5. **迁移**：
   - 不新增 v0.11→v0.12 迁移条目；`theorem hook` 命令删除由本仓/团队 `bun i` 自动接管。

---

## 7. 确定性验证链路（L1 → L4，实施者验收清单）

| 层级 | 必跑命令与预期结果 |
| --- | --- |
| **L1 单元测试** | - `bun test tests/unit/check-file-hygiene.test.ts`（覆盖：尾空格自动清理、`.md` 双空格硬换行保留、缺尾换行补全、空文件不动、二进制跳过文本改写但大文件拦截、`>1000KB` 阻断、多文档 YAML 与坏 YAML 阻断、**空 YAML 放行**、归档冻结卡不豁免、`.agents/skills/` 排除、`--check` 模式不写盘）<br>- `bun test tests/unit/setup-hooks.test.ts`（覆盖：`CI=true` 跳过、`LEFTHOOK=0|false` 跳过、无 `.git` 跳过、非空 `core.hooksPath` 跳过、有 `.git` 正常触发）<br>- `bun test tests/unit/theorem-write.test.ts`（覆盖：`theorem hook` 命令不存在、片段生成函数已删除、未知命令按 CLI 统一错误出口） |
| **L2 对账与真机 Hook 演练** | - `bunx lefthook validate`（退出码 0，确认 `lefthook.yml` 语法合法）<br>- `bun tests/bdd/assert/quality-gates.ts`（退出码 0）<br>- `bun scripts/check-file-hygiene.ts --all --check`（退出码 0；先修复 11 个缺尾换行文件）<br>- `bun run check:skills-template-render`（退出码 0；模板修复后有 drift 则刷新 baseline）<br>- **独立临时 git 仓库实测**：模拟 `bun scripts/setup-hooks.ts` 安装 → 暂存带尾空格文件自动修并重暂存通过 → 暂存多文档 YAML 被拒 → 暂存空 YAML 放行 → 暂存未锁定理被 `theorem-guard` 拒 → 暂存 `git rm` 定理被 `theorem-guard` 拒 → 暂存重命名定理被 `theorem-guard` 拒 → 普通改动跳过 `theorem-guard` 放行 → worktree 下 `setup-hooks.ts` 不误判无 `.git` |
| **L3 残留与全仓门禁** | - `grep -rn "prek\|\.pre-commit-config" llmanspec/AGENTS.md llmanspec/specs/ packages/ apps/ tests/ scripts/ package.json .github/ \| grep -v 'tests/bdd/assert/quality-gates.ts'` → **0 命中**（该断言文件保留 `.pre-commit-config.yaml` 字样用于防回流；历史 `migrations/v0.10-v0.11/` 与 `_INTERVIEW/` 保留原文，不纳入门禁）<br>- `bun run qa`（含 `bun run check` / `bun test` / `check:stc` / `check:skills-template-render` / `pending-gate` / `check:schema` / `check:theorems` / `qa-studio-e2e`）全绿<br>- `bun run build`（验证单二进制与双运行时正常）<br>- `llman-sdd validate --check` 与 `llman-sdd validate replace-prek-with-lefthook-hooks --strict` 全绿 |
| **L4 跨平台 CI 护栏** | 推送后由 GitHub Actions `check`、`test` 与 `windows-check` 三个 job 验证 `bun install --frozen-lockfile`（触发 `prepare` → CI 下静默跳过退出 0）在 Linux 与 Windows 均正常通过 |
