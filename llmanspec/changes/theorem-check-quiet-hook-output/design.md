# 设计方案：theorem check 静默门禁模式与 Hook 去噪

## 1. CLI 契约设计（`apps/cli/src/commands/theorem.ts`）

在 `registerCheck` 中为 `theorem check` 增加 `-q, --quiet` 选项：

| 组合 | 通过（`ok: true`） | 失败（`ok: false`） |
| --- | --- | --- |
| 默认（无 `--quiet`） | 保持既有行为（按 `--output` / `--json` / `--compact-json` 输出） | 保持既有行为 + 退出码 1 |
| `--quiet` / `-q` | **零输出**（stdout / stderr 均为 0 字节），退出码 0 | 完整输出所有 `failures` 诊断（human 走 stderr，TOON 走 stdout）+ 退出码 1 |
| `--quiet` + `--json` / `--compact-json` | 直接报错（`CliError`: `--quiet cannot be combined with --json or --compact-json`），退出码 1 | 同左 |

> 说明：之所以禁止 `--quiet` 与 `--json`/`--compact-json` 组合，是为了避免调用方在通过时拿到空串触发 `JSON.parse` 崩溃；Hook 场景天然只关心退出码与失败诊断，因此使用 `--quiet` 最清晰且无歧义。

## 2. Hook 模板与安装逻辑（`apps/cli/src/commands/theorem-write.ts`）

更新 `theorem hook print` 与 `theorem hook install` 生成的命令片段：

1. **原生 Git `pre-commit`**：
   - 锁校验模式：`llman-sdd theorem check --strict --require-locked --quiet`
   - 普通校验模式：`llman-sdd theorem check --strict --quiet`
2. **`prek` YAML 片段**：
   - `entry: llman-sdd theorem check --strict --require-locked --quiet`
3. **既有托管块升级兼容**：
   - `theorem hook install` 幂等覆盖 `LLMAN-SDD THEOREM HOOK` 托管块时，应能无缝将旧版无 `--quiet` 片段更新为新版带 `--quiet` 片段，不破坏用户自定义 hook 内容。

## 3. 规格变更落点（`llmanspec/specs/validation.feature`）

在 `validation.feature` 既有 `theorem check` / `theorem hook` 规则中补充以下约束与可执行场景：
- `theorem check` 支持 `-q, --quiet`：通过时零字节输出且退出码为 0；失败时输出完整失败详情且退出码非 0；与 `--json` / `--compact-json` 组合时拒绝报错。
- `theorem hook <install|print>` 生成的 `pre-commit` 与 `prek` 片段默认携带 `--quiet`，确保正常 `git commit` 零噪音输出。

## 4. 验证要点（供实施者参考）

1. 单测/BDD 覆盖：
   - `theorem check --strict --quiet` 通过时 `stdout === '' && stderr === '' && exitCode === 0`；
   - 写入非法 YAML 或未锁文件后，`theorem check --strict --require-locked --quiet` 退出码非 0 且完整输出失败原因；
   - `theorem check --quiet --json` 返回非 0 退出码与明确互斥提示；
   - `theorem hook print` 输出片段包含 `--quiet`。
2. CLI 旗标面变动后执行 `llman-sdd init --update` 检查 `.agents/skills/` 与 `tests/golden/`，最后跑通 `just qa` 与 `llman-sdd validate --strict --check`。
