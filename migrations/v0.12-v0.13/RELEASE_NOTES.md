## llman-sdd v0.13.0

引导面重构、变更生命周期收敛、受控目录与终端可视化。完整条目见 [CHANGELOG.md](../../CHANGELOG.md)。

### 亮点

- **引导面重构**：`llmanspec/AGENTS.md` 托管块与 5 个技能按首因/近因重排，模板内所有 `llman-sdd ...` 示例由真实命令树门禁校验。
- **受控目录**：各 `llmanspec/` 子目录自带托管 `AGENTS.md`；新增 `changes_deferred/`（只移目录、不改原稿）与项目术语表 `glossary/`。
- **变更生命周期**：`change start` 自动栈式分叉；`change archive` 合入、删盘、自动剪枝与重栈，冲突原子回滚；新增 `change restack`；退役 `changes/archive/`、`freeze`/`thaw`、`project migrate frozen-cards-unfence` 与 `graph --scope archived|all`（Breaking）。
- **`graph --output human`**：终端框线图。
- **门禁**：`validate --check` 纳入定理 `verify` 与 `glossary check`，`validate <id> --check` 运行项目检查命令；`theorem list` 默认紧凑索引（`--full` 看完整字段，Breaking）；`show` 不再强制 `## Why` / `## What Changes`。
- **Studio**：`studio open --no-open` 后台启动并退出 0；修复宏连线、图例 Solo 与深链聚焦。

### 一键升级（复制给 AI Coding Agent）

完整提示词：[UPGRADE_PROMPT.md](UPGRADE_PROMPT.md)。机器可读手册：

```bash
llman-sdd project migrate prompt --from-version 0.12.2 --to-version 0.13.0
```

### 安装

```bash
bun add -g @llman-sdd/cli@0.13.0
```

需 PATH 具备 Bun >= 1.4.0。v0.13.0 起不再提供 GitHub Releases 单文件二进制，统一通过 npm registry 安装（`bun add -g` 或 `npm i -g` 均可）。

**Full Changelog**: https://github.com/StrayDragon/llman-sdd/compare/v0.12.2...v0.13.0
