---
depends_on: [ retire-studio-rag-proxy ]
title: Studio 放开非回环绑定与 LLMAN_SDD_STUDIO_AUTH_TOKEN 透明令牌
branch: sdd/studio-remote-bind-auth-token
base_branch: main
base_sha: 66a2cac3857280eab9cf53c5d915d7faccb6e9ff
---

## Why

`studio serve` 现硬拒非回环 host（`parseServeBind` 与 `createStudioHubApp` 双重 `isLoopbackHost` 校验），远程或容器场景无法使用 Studio。引入显式授权模型：`LLMAN_SDD_STUDIO_AUTH_TOKEN` 环境变量固定令牌优先；未设时回环默认关闭令牌检查、非回环随机生成并打印到 stdout 告知；浏览器经 bootstrap 一次性领取令牌存 sessionStorage，本次会话零重复检查。

## What Changes

- `apps/cli/src/commands/studio.ts`: `parseServeBind` 放开非回环 host；按决策流程解析令牌（env 固定值 > 回环关闭 > 非回环随机生成并 stdout 打印）
- `apps/cli/src/studio-server/server.ts`: `createStudioHubApp` 删除硬拒，接受 `authMode`（off/token）与固定令牌；bootstrap 仅在 token 模式下发令牌
- `apps/cli/src/studio-server/security.ts`: 中间件按 authMode 分支；token 模式逐请求比对；Host 校验非回环绑定时放行绑定地址
- `apps/cli/src/studio-server/hub.ts`: 新增绑定地址判定辅助，`isLoopbackHost` 保持纯回环语义
- `packages/core/src/studio/contracts.ts`: `bootstrapResponseSchema.token` 改可选（off 模式不下发）
- `apps/studio/src/api/client.ts`: 令牌读写走 sessionStorage，bootstrap 领取一次后本次会话复用
- `llmanspec/specs/studio-hub.feature`: @req:r144 改写为默认回环 + 显式授权非回环 + 三态令牌决策条款
- `tests/`: 反转 0.0.0.0 抛错断言；新增非回环随机令牌、env 固定令牌、回环免令牌写请求用例
