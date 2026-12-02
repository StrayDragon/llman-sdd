# v0.11 -> v0.12: Human Theorems

人类定理从「Markdown 正文 + `.theorems.lock.json` 哈希封签 + `chmod 0444`」重写为「单文件单定理 YAML + 跨平台 OS 强锁」。本条迁移是破坏性变更：旧格式不再被读取。

## 变更前后对照

| 面     | v0.11                                         | v0.12                                                                            |
| ------ | --------------------------------------------- | -------------------------------------------------------------------------------- |
| 存储   | `llmanspec/theorems/*.md` 任意篇目            | `llmanspec/theorems/**/<id>.yaml` 单文件单定理，文件基名必等于 `id`              |
| 锁     | `.theorems.lock.json` 哈希封签 + `chmod 0444` | 无派生文件，仅对 `.yaml` 施加原生 OS 强锁                                        |
| 检测   | 封签比对                                      | `theorem check` 纯域校验 + `git diff <merge-base>...HEAD -- llmanspec/theorems/` |
| 写入口 | 直接改文件后 `theorem lock` 重封              | 仅人类 TTY 的 `theorem add/edit/remove/migrate`，无 `--yes` 绕过                 |

## 迁移步骤

```bash
llman-sdd theorem migrate
llman-sdd theorem lock --print-commands   # 先核对将要执行的强锁命令
llman-sdd theorem lock
llman-sdd theorem check --strict
```

## 字段映射

| 旧 Markdown                | 新 YAML                                 | 说明                                              |
| -------------------------- | --------------------------------------- | ------------------------------------------------- |
| `## theorem:<id> — <标题>` | `id` + `title`                          | `id` 为 kebab-case，与文件名一致                  |
| `- **statement**:`         | `statement`                             | 必填                                              |
| `- **rationale**:`         | `rationale`                             | 必填；v0.11 可缺省，迁移时缺失会报错              |
| `- **gate**:`              | `verify.command` + `verify.timeout_sec` | 门禁命令，强制超时上限                            |
| `- **scope**:`             | `scope`                                 | glob 数组，供 `theorem list --for/--changed` 召回 |
| `- **tags**:`              | `tags`                                  | 标签数组                                          |
| `owner`                    | 移除                                    | 人类归属由 OS 权限与门禁表达                      |

## 验收断言

- `llmanspec/theorems/**` 下只剩 `.yaml`，无 `*.md` 与 `.theorems.lock.json`。
- `llman-sdd theorem status --json` 的 `stateCode` 为 `S2_LOCKED_STRONG`。
- `llman-sdd theorem check --strict` 退出码 0。
- `just qa` 中的 `theorem check --strict` 门为绿。

## Git 遇锁

当远端修改了已锁定理、或切换/删除含已锁定理的分支与 worktree 时，Git 可能报 `EPERM`。处置：`llman-sdd theorem unlock --for-git` → 完成 Git 操作 → `llman-sdd theorem lock`。日常不改定理的 `git pull` / `git checkout` 不受影响。
