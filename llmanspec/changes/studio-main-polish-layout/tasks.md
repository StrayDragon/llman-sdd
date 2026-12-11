# 实施与验证清单

- [ ] 1. 在 `sdd/studio-main-polish-layout` 分支同步更新 `llmanspec/specs/studio-workbench.feature`（`@req:r147` / `@req:r156` / `@req:r157` / `@req:r193`）并通过 `validate --specs --strict` 与 `studio validate --specs`
- [ ] 2. 在 `apps/studio/` 接入 `@dagrejs/dagre` 并将子图自动布局重构为支持 LR/TB 方向与长链折行（每行/列最多节点数）的纯布局模块
- [ ] 3. 实现主视图视觉精修：展开组顶栏去重与单列加宽、未连线端口点默认隐藏、子卡片去常驻「打开」并加宽支持双行标题、单行展开组高度对齐 158px、折叠卡移除 `#doc`/`#group` 回退占位
- [ ] 4. 实现主视图宏连线通道分轨（lane offset）与静息降噪/hover 1 跳高亮显现 `@req` 标签，同时保持双皮肤 3.0:1 非文本对比度基线
- [ ] 5. 在左下角「画布」设置面板新增主视图与状态机/流程图布局配置（仅写本地/冷表，不污染语义 Diff，子图方向单图记忆）
- [ ] 6. 补充单元测试与 `qa-studio-e2e` 视觉门禁回归，运行全量门禁（`typecheck`、`lint`、`check:comments`、`studio build`、`unit`、`qa-studio-e2e`、`validate studio-main-polish-layout --check --strict`、`theorem check --deny-changes --run-verify`）
