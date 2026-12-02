# Design: 以 `lefthook` 全面替代 `prek`（零记忆自动安装 + 自研文件卫生门禁）

> 本设计文档面向后续独立实施者编写，覆盖**已确认决策、Clean-Slate 清理清单、确定性脚本与配置规格、CLI 合约与完整验证链路**，所有关键细节均已拍板定型，实施时无需二次猜测。

---

## 1. 已确认架构决策（不可随意偏离）

| 决策项 | 已确认定案 | 理由 |
| --- | --- | --- |
| **Hook 引擎与激活方式** | `lefthook`（`devDependencies`）+ `package.json` `"prepare": "bun scripts/setup-hooks.ts"` | `bun install` 自动下载 Go 原生二进制并激活，换机零记忆、后续 `git pull` 自动同步，跨 Linux/macOS/Windows CI |
| **`prek` 去留** | **彻底移除 `prek`**（删除 `.pre-commit-config.yaml`、同步移除 CLI `--format prek`，仅留 `git \| lefthook`） | 消灭双轨维护负担，工具链彻底统一 |
| **文件卫生检查模式** | **自动修复模式**：`scripts/check-file-hygiene.ts` 自动清理尾随空格与补尾换行，由 `lefthook` `stage_fixed: true` 自动重暂存 | 行为完全对齐原 `pre-commit-hooks`，开发提交最无感 |
| **本仓 `theorem-guard` 触发范围** | **仅当暂存区触及 `llmanspec/theorems/**`（含增/改/删）时触发** | 日常提交零额外耗时，同时确保 `git rm` 与未锁改动绝不漏网 |
| **Hook 命令复用原则** | **`lefthook.yml` 统一委托给 `justfile` 配方**（`just lint`、`just format`、`just qa-schema`、`just hygiene`、`just theorem-guard`） | 后续在 `justfile` 中叠加任何门禁/格式化逻辑自动透传至预提交钩子，避免多处重复写命令（若未来经独立草案 `retire-justfile-and-consolidate-all-task-orchestration-into` 退役 `justfile`，再统一切回 `bun run` 单源） |
| **实施顺序** | **先删后建（Clean Slate）** | 先清理 `.pre-commit-config.yaml` 与全部 `prek` 残留，再重建 `lefthook` 与自研门禁 |

---

## 2. 阶段一：Clean-Slate 清理清单（先删后建，精确到文件与行）

实施首个任务必须先清理以下全部活跃 `prek` 痕迹（**严禁修改 `llmanspec/changes/archive/**` 历史归档记录**）：

| # | 文件 | 清理动作 |
| --- | --- | --- |
| 1 | `.pre-commit-config.yaml` | **直接删除文件** |
| 2 | `apps/cli/src/commands/theorem-write.ts` | 删除 `prekSnippet()` 函数及 `--format prek` 枚举分支（准备由阶段四替换为 `lefthookSnippet()` 与 `git \| lefthook`） |
| 3 | `tests/unit/theorem-write.test.ts` | 移除 `prekSnippet` 导入与旧测试用例（准备由阶段四替换为 `lefthookSnippet` + `core.hooksPath` 测试） |
| 4 | `tests/bdd/assert/quality-gates.ts` | 移除 `.pre-commit-config.yaml` 读取与 `prek` 注释（准备由阶段五改为锁定 `lefthook.yml` + `prepare` + `check-file-hygiene.ts`） |
| 5 | `llmanspec/AGENTS.md` | 工具链表格中的 `prek` 替换为 `lefthook` |
| 6 | `scripts/gen-schema.ts` | 首部注释中的 `(prek/CI)` 替换为 `(lefthook/CI)` |
| 7 | `llmanspec/specs/monorepo-structure.feature` | 绑定特性分支后更新 `@req:r2`（去掉 `prek` 与 `pre-commit-hooks v5` 字面） |
| 8 | `llmanspec/specs/validation.feature` | 绑定特性分支后更新 `@req:r161`（`prek` → `lefthook` + `core.hooksPath` 感知） |

> **清理复查命令**（最终验收必跑）：
> `grep -rn "prek\|\.pre-commit-config" llmanspec/AGENTS.md llmanspec/specs/ packages/ apps/ tests/ scripts/ justfile package.json .github/` → **必须 0 命中**。

---

## 3. 阶段二：`lefthook` 编排与跨平台自动安装规格

### 3.1 `package.json` 改动
- `devDependencies` 新增：`"lefthook": "^2.2.4"`（经 `bun add -d lefthook` 写入并提交更新后的 `bun.lock`）。
- `scripts` 新增：
  ```json
  "prepare": "bun scripts/setup-hooks.ts"
  ```
- **为什么不直接写 `"prepare": "lefthook install"`**：
  本仓 CI 包含 `ubuntu-latest` 与 `windows-latest`（[ci.yml](../../.github/workflows/ci.yml)），且包安装也可能发生在无 `.git` 的容器/发布解压目录；直接写 bash 风格的 `command -v ... && ... || true` 会在 Windows cmd 失败，而无条件跑 `lefthook install` 在 CI 浪费时间或在无 `.git` 目录报错。统一通过跨平台 TypeScript 脚本 `scripts/setup-hooks.ts` 控制，行为 100% 确定。

### 3.2 `scripts/setup-hooks.ts` 精确行为规格
- 首行模块注释声明用途（遵守 `llmanspec/AGENTS.md` 仓库组织规范）。
- 仅使用标准 `node:*` API（`node:fs`、`node:path`、`node:child_process`），跨 Linux / macOS / Windows 通用。
- 执行逻辑（导出纯逻辑判定函数 `shouldSkipHookSetup(env, hasGitDir)` 以便单测）：
  1. 若 `process.env.CI` 为真值（非空且不为 `'0'`/`'false'`）或 `process.env.LEFTHOOK === '0'` → 静默退出码 `0`。
  2. 若仓库根无 `.git`（文件或目录，需兼容 git worktree 下 `.git` 为文件的情况，故用 `existsSync('.git')` 而非 `isDirectory`）→ 静默退出码 `0`。
  3. 检查 `git config --local --get core.hooksPath`：
     - 若存在且非空，向 stderr 输出一条明确提示（说明 `core.hooksPath` 正在覆盖 `.git/hooks`，若需切由 `lefthook` 接管可运行 `git config --unset core.hooksPath && bunx lefthook install`），但继续尝试安装或按退出码反馈。
  4. 调用本地 `lefthook install --force`（使用 `--force` 自动接管旧 `prek` 或旧 `theorem hook install` 留下的 `.git/hooks/pre-commit`，彻底免除协作者手动删旧 hook！）。
  5. 若命令失败，输出完整 stderr 并以**非零退出码**失败（绝不静默吞错）。

### 3.3 `justfile` 配方复用与 `lefthook.yml` 定稿配置

为避免在 `lefthook.yml` 中重复拼写底层命令，`lefthook.yml` **统一调用 `justfile` 配方**；在 `justfile` 中复用既有配方（`format`、`qa-schema`），并补充 3 个非 `qa-*` 配方（遵守 `monorepo-structure @req:r2`：非 `qa-*` 配方不进入 `qa` 聚合，不破坏 `qa-*` 覆盖断言）：

```just
# 代码静态检查（供 lefthook 复用）
lint:
    @{{BUN_RUN}} lint {{OXLINT_FLAGS}}

# 文件卫生检查与自动修复（尾空格/尾换行/严格单文档 YAML/大文件；供 lefthook 与人工复用）
hygiene *files:
    bun scripts/check-file-hygiene.ts {{files}}

# 人类定理提交守卫（拦截删定理与未锁定理提交；供 lefthook 复用）
theorem-guard:
    bun scripts/check-theorem-hook.ts
```

对应 `lefthook.yml` 定稿形态（采用 `group` 串行写盘子组消除 `oxfmt` 与 `hygiene` 并发写竞态，只读门禁与该组并发）：

```yaml
# lefthook 驱动的 git hooks（随 `bun install` 经 `prepare` 自动激活）。
# 所有命令统一复用 justfile 配方，避免多处维护；手动全量演练：bunx lefthook run pre-commit --all-files。
pre-commit:
  parallel: true
  jobs:
    - name: lint
      run: just lint
    - name: check-schema
      run: just qa-schema
    - name: theorem-guard
      # 关键：lefthook 默认 {staged_files} 过滤了已删除文件(D)，必须用自定义 files 列表
      # 才能同时捕获新增(A)、修改(M)与删除(D)暂存；日常不碰定理时返回空列表直接跳过（~5ms）。
      files: git diff --cached --name-only -- llmanspec/theorems/
      run: just theorem-guard
    - name: format-and-hygiene
      group:
        parallel: false
        jobs:
          - name: oxfmt
            run: just format
            stage_fixed: true
          - name: file-hygiene
            run: just hygiene {staged_files}
            stage_fixed: true
```

> **实施自检**：
> 1. 实施前跑一次 `bunx lefthook validate` 确认 `lefthook@2.2.4` 对 `jobs` / `group` 与 `files` 字段 100% 通过；
> 2. 确认 `just hygiene` 不带参数时默认校验空集（安全无操作），带 `--all --check` 时扫描全仓；
> 3. `scripts/setup-hooks.ts` 在本地安装完成时可顺带探测 `just` 是否在 PATH（缺 `just` 时给出清晰告警提示，不阻塞 CI）。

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
| **规则 4：严格单文档 YAML** | 对 `.yaml` / `.yml` 文件（**严禁豁免 `llmanspec/changes/archive/` 归档冻结卡**，守护 `review-freeze r24/r121`）：<br>- 使用 `parseAllDocuments(content)`（来自 `yaml` 包）；<br>- 若 `docs.length !== 1`（空文件或多文档 `---`）→ 报错 `[yaml] <file>: expected single YAML document, got <N>`；<br>- 若 `docs[0].errors.length > 0` → 逐条输出解析错误；<br>- 任一命中判失败（退出码 `1`）。 |

### 4.2 `scripts/check-theorem-hook.ts`

专供 `lefthook.yml` 的 `theorem-guard` 调用（跨 Linux / macOS / Windows，零 POSIX shell 语法依赖）：

1. 执行 `git diff --cached --name-only --diff-filter=D -- llmanspec/theorems/`：
   - 若非空：向 stderr 打印删除阻断提示（`theorem guard: deleting theorem files requires human review` + 文件列表 + `Restore the file, or ask a human to run 'llman-sdd theorem remove <id>' interactively.`）并以退出码 `1` 退出。
2. 执行 `git diff --cached --name-only --diff-filter=AM -- llmanspec/theorems/`：
   - 若非空：执行 `bun apps/cli/src/main.ts theorem check --strict --require-locked`，透传 stdout/stderr 并原样返回其退出码。
3. 若两者皆空：退出码 `0`。

---

## 5. 阶段四：CLI `llman-sdd theorem hook` 合约升级规格

改动文件：`apps/cli/src/commands/theorem-write.ts`（同步更新 `validation.feature @req:r161`）。

1. **移除 `prekSnippet()`，新增 `lefthookSnippet()`**：
   - `--format` 选项合法枚举改为 `git | lefthook`（缺省 `git`）；传入 `prek` 等非法值抛出 `CliError('invalid --format: <v> (git | lefthook)', 2)`。
   - `lefthookSnippet()` 输出可直接贴入任意用户仓库 `lefthook.yml` 的标准片段（仅调用已安装的 `llman-sdd` 命令，不耦合本仓 `scripts/`）：
     ```yaml
     pre-commit:
       jobs:
         - name: theorem-guard
           files: git diff --cached --name-only -- llmanspec/theorems/
           run: |
             deleted=$(git diff --cached --name-only --diff-filter=D -- llmanspec/theorems/)
             if [ -n "$deleted" ]; then
               echo "theorem guard: deleting theorem files requires human review" >&2
               echo "$deleted" >&2
               exit 1
             fi
             llman-sdd theorem check --strict --require-locked
     ```
2. **`core.hooksPath` 与 `lefthook.yml` 感知（解决隐藏盲区）**：
   - 新增辅助函数 `resolveGitHooksState(ctx)`：读取 `git config --get core.hooksPath` 与工作区 `lefthook.yml` 是否存在。
   - `theorem hook status`：
     - 若 `lefthook.yml` 存在且含 `theorem-guard` → 报告 `theorem guard hook: managed by lefthook (lefthook.yml)`；
     - 否则若 `core.hooksPath` 非空 → 报告实际生效路径 `<hooksPath>/pre-commit` 的存在状态，并提示当前仓库已配置 `core.hooksPath`；
     - 否则检查 `.git/hooks/pre-commit`。
   - `theorem hook install`：
     - 若工作区已存在 `lefthook.yml`：拒绝写入可能被 `lefthook install` 覆盖的 `.git/hooks/pre-commit`，报 `CliError` 提示运行 `llman-sdd theorem hook print --format lefthook` 合并至 `lefthook.yml`；
     - 若 `core.hooksPath` 非空且指向自定义/外部目录（如 `.husky/_`）：拒绝盲写被 Git 忽略的 `.git/hooks/pre-commit`，明确报出当前 `core.hooksPath` 值并指引用户手动合并 `theorem hook print`；
     - 否则保留原有非破坏写入 `.git/hooks/pre-commit`（`mode: 0o755`）。

---

## 6. 阶段五：对账断言与行为合约更新要点

1. **`tests/bdd/assert/quality-gates.ts`**（锁定 r2 质量门禁对账）：
   - 断言 `.pre-commit-config.yaml` **不再存在**（防回流）；
   - 断言根 `lefthook.yml` 存在，且通过 `just` 配方接入 `lint`（`just lint`）、`oxfmt`（`just format` + `stage_fixed: true`）、`check-schema`（`just qa-schema`）、`file-hygiene`（`just hygiene {staged_files}` + `stage_fixed: true`）与 `theorem-guard`（`just theorem-guard`）；
   - 断言 `justfile` 含上述复用配方（且非 `qa-*` 配方未破坏 `qa-*` 聚合约束）；
   - 断言根 `package.json` 的 `devDependencies` 含 `lefthook` 且 `scripts.prepare` 为 `bun scripts/setup-hooks.ts`；
   - 断言 `scripts/check-file-hygiene.ts` 存在且**不含**多文档放宽或归档路径豁免。
2. **`.feature` 规格修订（仅在绑定分支提交）**：
   - `llmanspec/specs/monorepo-structure.feature` `@req:r2`：将 `pre-commit(prek)` 条款更新为 `lefthook` + `prepare` 自动安装 + 4 项文件卫生与 `theorem-guard` 合约。
   - `llmanspec/specs/validation.feature` `@req:r161`：将 `theorem hook` 格式契约从 `git|prek` 更新为 `git|lefthook` 并补入 `core.hooksPath` / `lefthook.yml` 感知条款。

---

## 7. 确定性验证链路（L1 → L4，实施者验收清单）

| 层级 | 必跑命令与预期结果 |
| --- | --- |
| **L1 单元测试** | - `bun test tests/unit/check-file-hygiene.test.ts`（覆盖：尾空格自动清理、`.md` 双空格硬换行保留、缺尾换行补全、空文件不动、二进制跳过文本改写但大文件拦截、`>1000KB` 阻断、多文档 YAML 与坏 YAML 阻断、归档冻结卡不豁免、`.agents/skills/` 排除、`--check` 模式不写盘）<br>- `bun test tests/unit/setup-hooks.test.ts`（覆盖：`CI=true` 跳过、`LEFTHOOK=0` 跳过、无 `.git` 跳过、有 `.git` 正常触发）<br>- `bun test tests/unit/theorem-write.test.ts`（覆盖：`lefthookSnippet` 合法性、`--format prek` 退出码 2、`core.hooksPath` 与 `lefthook.yml` 感知拒绝盲写） |
| **L2 对账与真机 Hook 演练** | - `bunx lefthook validate`（退出码 0，确认 `lefthook.yml` 语法合法）<br>- `bun tests/bdd/assert/quality-gates.ts`（退出码 0）<br>- `bun scripts/check-file-hygiene.ts --all --check`（退出码 0，全仓现存文件无违例）<br>- **独立临时 git 仓库实测**：模拟 `bun scripts/setup-hooks.ts` 安装 → 暂存带尾空格文件自动修并重暂存通过 → 暂存多文档 YAML 被拒 → 暂存未锁定理被 `theorem-guard` 拒 → 暂存 `git rm` 定理被 `theorem-guard` 拒 → 普通改动跳过 `theorem-guard` 放行 |
| **L3 残留与全仓门禁** | - `grep -rn "prek\|\.pre-commit-config" llmanspec/AGENTS.md llmanspec/specs/ packages/ apps/ tests/ scripts/ justfile package.json .github/` → **0 命中**<br>- `just qa`（含 `bun run check` / `bun test` / `check:stc` / `check:skills-template-render` / `pending-gate` / `check:schema` / `check:theorems` / `qa-studio-e2e`）全绿<br>- `bun run build`（验证单二进制与双运行时正常）<br>- `llman-sdd validate --check` 与 `llman-sdd validate replace-prek-with-lefthook-hooks --strict` 全绿 |
| **L4 跨平台 CI 护栏** | 推送后由 GitHub Actions `check`、`test` 与 `windows-check` 三个 job 验证 `bun install --frozen-lockfile`（触发 `prepare` → CI 下静默跳过退出 0）在 Linux 与 Windows 均正常通过 |
