# 任务清单

## 1. 规格与图谱先行

- [ ] 在绑定特性分支更新 `llmanspec/specs/studio-hub.feature`（`@req:r144` 与新增全局工作区注册表/路由规则）与 `llmanspec/specs/studio-workbench.feature`（`@req:r143` 自举 `@state` 补充 `全局工作区选择态`）
- [ ] 运行 `llman-sdd validate --specs --strict` 与 `llman-sdd studio validate --specs` 验证规格与图谱门禁全绿

## 2. 核心契约与纯域逻辑（`packages/core/`）

- [ ] 扩展 Studio Zod 契约（`recentWorkspacesFileSchema`、`StudioProjectSummary`、`projectTargetsResponseSchema`、可空 `activeWsKey`、`home` focus、`workspaces-updated` SSE 事件）
- [ ] 实现零 I/O 的最近工作区归并/去重/移除纯函数并补充单元测试

## 3. Hub 服务端与 CLI（`apps/cli/`）

- [ ] 实现 `~/.llman-sdd/studio-workspaces.json` 原子读写、Git 主仓根归一化去重与目录有效探测
- [ ] 支持全局模式启动（非工作区目录进入 `/`）、`GET /api/projects/:projectId/targets`、`DELETE /api/projects/:projectId`、冷链 `/p/:wsKey` 懒挂载与 `workspaces-updated` SSE 广播
- [ ] 实现 `studio serve --open` 复用活 Hub 自动路由（工作区注册直达 `/p/<wsKey>/`、非工作区直达 `/`，退出码 0），保留不带 `--open` 的 `serve` 退出码 1 冲突拒绝

## 4. Studio Web 前端（`apps/studio/`）

- [ ] 实现全局工作区首页 `/`（最近项目卡片分组、搜索、移除失效项、内联添加工作区）
- [ ] 重构右上角工作区切换器为双栏 `WorkspaceSwitcherPopover`（顶行搜索 + 约 150px 带项目名左栏 + 右栏 `branch/worktree/sub-llmanspec` 按需懒加载与内联添加）
- [ ] 对接状态存储、`/` 与 `/p/:wsKey` 路由切换以及 `workspaces-updated` SSE 实时刷新

## 5. 测试与门禁验收

- [ ] 补充单元、集成与 BDD 场景测试（覆盖全局启动、`serve --open` 复用、`studio-workspaces.json` 持久化、项目目标枚举、冷链自愈与前端组件/卫生检查）
- [ ] 构建 Studio 前端并执行 `bun run qa` 与 `llman-sdd validate studio-global-workspace-hub --check --strict`
