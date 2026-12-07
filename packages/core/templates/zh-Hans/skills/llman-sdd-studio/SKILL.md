---
name: llman-sdd-studio
description: 启动 llman-sdd Studio 可视化审阅分层图谱、协商评论修订或核对代码漂移时使用。
metadata:
  version: "{{ llman_version }}"
  ethics.risk_level: medium
  ethics.prohibited_actions: 默认分支改写 specs；编造 studio 子命令；跳过漂移分流覆盖人类真源。
  ethics.required_evidence: 草稿或图规格落盘前须通过 `llman-sdd studio validate`。
  ethics.refusal_contract: 修订意图与人类定理冲突或存在未决分歧时停止写入并交人类裁决。
  ethics.escalation_policy: 遇写保护拦截或业务意图变更漂移时通知人类通过 Studio 审阅。
---

# llman-sdd-studio：可视化图谱协商与漂移对账

## 基础命令

- 启动可视化工作台（预览顶层主图与 `引用` 子图下钻）：`llman-sdd studio open`
- 校验图规格：`llman-sdd studio validate --specs`
- 查看草稿差异：`llman-sdd studio diff <draft-id>`

## 向人类汇报与引导审阅

- 同步或新建图谱并邀请人类审阅时，回复须同时附上**变动 `.feature` 文件的可点击路径链接**与 **Studio 目标图直跳入口**（优先给出当前 Studio 工作区指向目标图或高亮锚点的深链；无深链时给出 Studio 入口与目标图标识，具体链接形态以当前 Studio 版本为准）。

## 按需场景路由

| 场景 | 子手册 |
| --- | --- |
| 新项目接入 Studio 或从代码反向提炼业务图谱 | `playbooks/onboard.md` |
| 消费 Studio Prompt/深链、处理评论修订与写保护三出口 | `playbooks/collab.md` |
| 直改代码后核对 Runtime Trace 或 `@llmanspec:` 漂移切片 | `playbooks/drift.md` |
