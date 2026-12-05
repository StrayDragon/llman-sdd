---
depends_on: []
title: 退役 Studio 外部 RAG 搜索代理，召回收敛纯本地 BM25
branch: sdd/retire-studio-rag-proxy
base_branch: main
base_sha: eed1a0203211fd16ea7b553440883792759b7799
---

## Why

外部 RAG 代理自 add-studio-search-recall 起只是预留槽位：仓库内外均无配套 RAG 服务端实现，`LLMAN_SDD_STUDIO_RAG_URL` / `LLMAN_SDD_STUDIO_RAG_TOKEN` 两个环境变量与约 90 行代理、缓存、降级代码从未在真实链路中启用，属死代码。移除后 `/api/search` 收敛为纯本地 BM25 零依赖召回，缩小攻击面（SSRF 守卫分支随之消失）并降低维护成本。

## What Changes

- `apps/cli/src/studio-server/server.ts`: 删除 `handleWorkspaceSearch` 的 RAG 代理分支、`ragCache`、`degradedReason` 与 `LLMAN_SDD_STUDIO_RAG_URL` / `LLMAN_SDD_STUDIO_RAG_TOKEN` 消费点；textfold 外部端点（`LLMAN_SDD_TEXTFOLD_URL`）保留
- `packages/core/src/studio/contracts.ts`: `studioSearchRequestSchema` 删除 `endpoint` 字段并改 `strictObject`（未知字段返回 400）；`source` / `provider` 枚举收窄为 `local-bm25`；删除 `degradedReason` 字段
- `packages/core/src/studio/search.ts`: `StudioSearchHit.source` 类型收窄为 `local-bm25`
- `apps/studio/src`: `Modals.tsx` 与 `NewTabQuickPage.tsx` 删除「RAG 语义」徽标与配色分支，统一显示「本地全文」；`api/client.ts` 删除 `searchWorkspace` 的 `endpoint` 透传
- `llmanspec/specs/studio-hub.feature`: @req:r159 改写为纯本地 BM25 召回条款，场景改为拒绝未知 `endpoint` 字段
- `tests/`: BDD r159 步骤与 unit 搜索测试同步改写
