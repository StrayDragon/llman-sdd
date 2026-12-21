# 技术设计：Studio 全局单实例 Hub 与双栏工作区切换器

## 1. 数据与契约层（`packages/core/`）

- **持久化文件**：`~/.llman-sdd/studio-workspaces.json`（旁车独立于随时删盘的进程锁 `~/.llman-sdd/studio-hub.json`）。
- **精简结构**：
  ```json
  {
    "recent": [
      { "path": "/abs/repo/root", "lastOpenedAt": "2026-12-21T11:00:00.000Z" }
    ]
  }
  ```
- **纯域函数**：
  - `recentWorkspacesFileSchema`：校验持久化 JSON。
  - `upsertRecentWorkspace(list, normalizedPath, nowIso, maxEntries)`：幂等去重、更新时间戳、按 `lastOpenedAt` 倒序并截断上限（默认 30）。
  - `removeRecentWorkspace(list, normalizedPath)`：从列表移除指定路径。
- **API 契约扩展**：
  - `workspacesResponseSchema`：`activeWsKey: z.string().min(1).nullable()`、`workspaces: WorkspaceItem[]`、`projects: StudioProjectSummary[]`（含 `projectId`、`name`、`repoRoot`、`lastOpenedAt`、`missing`、`active`、`targets?: WorkspaceItem[]`）。
  - `projectTargetsResponseSchema`：`{ projectId, name, repoRoot, missing, targets: WorkspaceItem[] }`。
  - `studioFocusContextSchema`：`wsKey` 允许 `null`（全局首页态），`targetKind` 增加 `'home'`。
  - `studioSseEventSchema`：新增 `{ type: 'workspaces-updated' }`。

## 2. Hub 服务端与 CLI 层（`apps/cli/`）

- **工作区有效判定**：使用 `resolveInstanceRoot` / `discoverRoots` 判断目标目录是否命中有效 `llmanspec/`；仅 `--demo` 模式允许无规格目录载入自举样例。
- **全局模式启动**：
  - 目标目录命中工作区：注册当前项目及其同仓 worktree/子实例，写入 `studio-workspaces.json`，`activeWsKey` 指向主命中实例，`--open` 打开 `/p/<wsKey>/`。
  - 目标目录非工作区：`workspaces` 初始为空、`activeWsKey = null`，`--open` 打开 `/`。
- **已有活 Hub 处理**：
  - `studio serve`（无 `--open`）：保持退出码 1 与 `studio stop` 提示。
  - `studio serve --open`：
    - 若目标目录是有效工作区：向活 Hub 发 `POST /api/workspaces`（通配绑定 `0.0.0.0`/`::` 自动映射回环连接，有令牌时附带 `X-Studio-Token`），拿到 `wsKey` 后浏览器打开 `/p/<wsKey>/`（启用令牌时附 `?auth=`），中文提示已复用运行中 Hub 并退出 0。
    - 若目标目录非工作区：直接打开活 Hub 全局首页 `/`（启用令牌时附 `?auth=`），中文提示已复用运行中 Hub 并退出 0。
- **按需项目目标枚举与冷链自愈**：
  - `GET /api/projects/:projectId/targets`：实时对目标 `repoRoot` 执行 `worktreeList × discoverRoots` 枚举全量 `branch / worktree / sub-llmanspec` 实例，不阻塞 Hub 启动。
  - `DELETE /api/projects/:projectId`：从 `studio-workspaces.json` 移除历史条目并广播 `workspaces-updated`，不触碰用户磁盘文件。
  - `POST /api/workspaces`：校验目录存在且为有效 `llmanspec/` 工作区，挂载至内存、归一化 Git 主仓根写入 `studio-workspaces.json`、附加文件监听并广播 `workspaces-updated`。
  - `resolveWs(wsKey)` 冷链兜底：内存未命中时扫描 `studio-workspaces.json` 现存项目按需懒挂载匹配目标。

## 3. Studio Web 前端（`apps/studio/`）

- **路由语义**：
  - `/` 固定为全局工作区首页（`WorkspaceHomePage`），顶部展示精简导航栏（品牌标识 + 添加工作区入口，不渲染单工作区画布控件）。
  - `/p/:wsKey/*` 为具体工作区工作台；切换工作区时同步更新 URL 为 `/p/<wsKey>/`。
- **双栏 `WorkspaceSwitcherPopover`**：
  - 锚定右上角既有工作区胶囊（收起态零改动）。
  - 顶行全宽搜索输入框（过滤项目名、路径、分支/worktree、子目录）；支持键盘 `↑/↓/Enter/Esc`。
  - 左栏（约 150px 文字栏）：展示全部项目名（当前活跃项置顶高亮 + 其余最近项目按最近打开排序），底部固定「全局工作区首页」跳转按钮。
  - 右栏（详情列表）：头部显示项目名、缩写路径、移除按钮；主体实时列出该项目的 `branch / worktree / sub-llmanspec` 列表（分支/子目录图标、保护分支徽章、规格数、当前态）；点击未挂载目标自动 `POST /api/workspaces` 懒注册后切换；底栏提供内联「添加本地工作区」展开表单。
  - 监听 SSE `workspaces-updated` 静默刷新项目列表，不影响当前标签页所在画布。
