# v0.11 → v0.12 迁移指南

v0.12.0 包含技能体系收敛、图方言断代、统一需求引用坐标与人类定理（针对 0.12 开发期试用者）等破坏性变更。

> **AI Agent 一键升级**：直接复制 [UPGRADE_PROMPT.md](UPGRADE_PROMPT.md) 交给你的 AI Coding Agent，即可安全完成存量仓库检查与升级；机器可读跨版本手册也可通过 `llman-sdd project migrate prompt --from-version 0.11.0 --to-version 0.12.0` 获取。

---

## 一、技能体系与配置升级（所有存量仓必做）

1. 运行 `llman-sdd init --update`：
   - 将旧版 `llman-sdd-*` 技能原子替换为 5 个正交领域技能包（`llman-sdd-specs`、`llman-sdd-studio`、`llman-sdd-change`、`llman-sdd-review`、`llman-sdd-autopilot`，含嵌套 `playbooks/` 与 `references/`）。
   - **完整保留**用户自定义的非 `llman-sdd-` 前缀技能。
   - 刷新 `llmanspec/AGENTS.md` 托管块（并清除仓库根 `AGENTS.md` 遗留 `LLMANSPEC` 标记段）。
   - 若仓库根目录已存在 `.uncomment.toml`（或 `.uncommentrc.toml` / `uncomment.toml`），自动幂等补充 `@llmanspec:`、`LLMANSPEC:` 保留前缀与 `llmanspec/**`、`.llman-sdd/**`、`.agents/skills/llman-sdd-*/**` 排除规则；不存在时不主动新建。
2. 清理 `llmanspec/config.yaml` 中已废弃的历史键（如 `extra_skills`、`specs.check_transitions`），按需配置：
   - `review.handoff_mode`（`ask` 默认 / `inline` / `file`）与 `review.handoff_file`
   - `specs.check_dangling_bdd_command`（可选反向悬空 BDD 检查命令）
3. 运行 `llman-sdd init --check` 确认退出码为 `0`。

---

## 二、图方言断代迁移（含状态机/流程图/节点表/决策表的仓必做）

v0.12.0 起图方言只认白名单场景 tag、zh-Hans 中文列名与 0 步骤大纲，不再兼容旧写法（详细对照示例亦见归档 `llmanspec/changes/archive/2026-11-29-replace-graph-dsl-with-explicit-english-tags/migrate-dsl-syntax.md`）。

### 1. 白名单 Tag

| 旧 Tag                        | 新 Tag            | 说明                             |
| ----------------------------- | ----------------- | -------------------------------- |
| `@transitions`                | `@state`          | 状态机边表（执行 E1–E4 门禁）    |
| `@flow`                       | `@flow`           | 流程图边表（执行 E1–E3 + F3/F4） |
| `@states`                     | `@nodes`          | 节点属性表（执行 N1–N6 + A1）    |
| `@no-transitions` / `@ignore` | 删掉              | 无白名单 tag 的例子表不再抽图    |
| `@decision` / 独立决策表      | `@decision_table` | 决策表（执行 D1/D2 门禁）        |

同一场景只能挂一个白名单 tag。

### 2. 中文列名（无英文/旧别名）

| 角色       | 旧列名                                      | 新列名（zh-Hans）                                                          |
| ---------- | ------------------------------------------- | -------------------------------------------------------------------------- |
| 状态机边   | `from/event/to` 或 `初始状态/事件/目标状态` | `当前 \| 触发 \| 目标`                                                     |
| 流程图边   | 同上或英文                                  | `当前步骤 \| 分支 \| 下一步`                                               |
| 可选边列   | `guard/守卫`                                | `条件`；另可选 `动作 \| 执行方 \| 边类型 \| 元信息`（`@flow` 可加 `验证`） |
| 节点属性表 | `状态/子机/网关`、`落地锚点`                | `节点`；可选 `类型 \| 引用 \| 执行方 \| 人类说明 \| 完成标准`              |

- `from/event/to`、`初始状态/事件/目标状态` 会直接报 `unsupported column headers` ERROR，不再作别名嗅探。
- `@nodes` 的 `引用` 列单元格格式为 `@req:rN`、`@req:rN#场景名` 或 `@req:rN#"带空格 场景"`。
- `@nodes` 已移除旧 `落地锚点`（`bind`）列，出现即报未知列 ERROR；代码与规格映射统一由源码注释 `@llmanspec:req:rN[#场景名]` 反向建立。

### 3. 0 步骤要求与验收命令

方言 `场景大纲:` 下直接接 `例子:`，删除所有 `假如 / 当 / 那么` 占位步骤行（否则报 E1 ERROR）。迁移完成后运行：

```bash
llman-sdd spec transitions
llman-sdd validate --specs --strict
llman-sdd studio validate --specs
```

---

## 三、统一需求引用坐标（`unify-req-ref`）

- 源码漂移注释统一收口为 `@llmanspec:req:rN`、`@llmanspec:req:rN#<场景名>` 或 `@llmanspec:req:rN#"带空格 场景"`；旧 `@llmanspec:machine:<key>` 与裸 `@llmanspec:rN` 不再被扫描。
- Studio 内部主键 `machineKey` 收口为 `rN#<场景名>`（新建草稿为 `draft:<capability>#<场景名>`）。若本地 `.llman-sdd/studio/states/*.json` 存在旧三段式草稿且无未应用改动，可执行 `llman-sdd studio state prune --all` 清理。

---

## 四、人类定理迁移（仅影响 0.12 开发期曾使用 Markdown 版定理的用户）

> **适用范围说明**：`v0.11.0` 正式版仓库若从未建立 `llmanspec/theorems/*.md`，**可直接跳过本节**；仅在 `v0.12.0` 开发期跟随 `main` 并写过 Markdown 人类定理与 `.theorems.lock.json` 的仓库需要执行此迁移。

人类定理从「Markdown 正文 + `.theorems.lock.json` 哈希封签 + `chmod 0444`」重写为「单文件单定理 YAML + 跨平台 OS 强锁」。旧格式不再被读取。

### 变更前后对照

| 面     | 旧格式（0.12 开发早期）                       | v0.12 正式形态                                                                   |
| ------ | --------------------------------------------- | -------------------------------------------------------------------------------- |
| 存储   | `llmanspec/theorems/*.md` 任意篇目            | `llmanspec/theorems/**/<id>.yaml` 单文件单定理，文件基名必等于 `id`              |
| 锁     | `.theorems.lock.json` 哈希封签 + `chmod 0444` | 无派生文件，仅对 `.yaml` 施加原生 OS 强锁                                        |
| 检测   | 封签比对                                      | `theorem check` 纯域校验 + `git diff <merge-base>...HEAD -- llmanspec/theorems/` |
| 写入口 | 直接改文件后 `theorem lock` 重封              | 仅人类 TTY 的 `theorem add/edit/remove/migrate`，无 `--yes` 绕过                 |

### 迁移步骤（须由人类在交互终端亲自执行）

```bash
llman-sdd theorem migrate
llman-sdd theorem lock --print-commands   # 先核对将要执行的强锁命令
llman-sdd theorem lock
llman-sdd theorem check --strict
```

### 字段映射

| 旧 Markdown                | 新 YAML                                 | 说明                                              |
| -------------------------- | --------------------------------------- | ------------------------------------------------- |
| `## theorem:<id> — <标题>` | `id` + `title`                          | `id` 为 kebab-case，与文件名一致                  |
| `- **statement**:`         | `statement`                             | 必填                                              |
| `- **rationale**:`         | `rationale`                             | 必填；旧版可缺省，迁移时缺失会报错                |
| `- **gate**:`              | `verify.command` + `verify.timeout_sec` | 门禁命令，强制超时上限                            |
| `- **scope**:`             | `scope`                                 | glob 数组，供 `theorem list --for/--changed` 召回 |
| `- **tags**:`              | `tags`                                  | 标签数组                                          |
| `owner`                    | 移除                                    | 人类归属由 OS 权限与门禁表达                      |

### 验收断言与 Git 遇锁处理

- `llmanspec/theorems/**` 下只剩 `.yaml`，无 `*.md` 与 `.theorems.lock.json`。
- `llman-sdd theorem status --json` 的 `stateCode` 为 `S2_LOCKED_STRONG`。
- `llman-sdd theorem check --strict` 退出码 `0`（`llman-sdd validate --check` 亦自动执行该检查）。
- 当远端修改已锁定理、或切换/删除含已锁定理的分支与 worktree 时，Git 可能报 `EPERM`；处置：`llman-sdd theorem unlock --for-git` → 完成 Git 操作 → `llman-sdd theorem lock`。
