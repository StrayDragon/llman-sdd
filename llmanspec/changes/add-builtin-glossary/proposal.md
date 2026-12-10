---
depends_on: []
title: 内置术语表与引导面注入
---

## Why

llman-sdd 自身的开放术语（尤其 `[[图谱标签]]`）分散在 4 处模板与 1 处运行时常量中，没有单一真源。用户项目无法通过 `glossary show` 查询这些术语，引导面手写表与代码白名单容易漂移。

## What Changes

- 新增 `packages/core/src/glossary/builtin.ts`，承载 `BUILTIN_GLOSSARY`（domain `llman-sdd`）；标签集合从 `DIALECT_TAGS` 派生，列名从 `TRANSITIONS_INTROSPECTION` 派生。
- `glossary show` 未命中项目词条时回退内置词条并输出 `[NOTE]`；`glossary list` 增加 `--include-builtin`。
- 新增 `scripts/gen-guidance-terms.ts`，从内置表生成 `units/spec-tags.md` 与 `units/spec-tag-index.md`；`--check` 纳入 `bun run qa`。
- `llman-sdd-specs` 的 `SKILL.md` 与 `references/graph-dsl.md` 引用同一单元；托管块与 `llmanspec/specs/AGENTS.md` 注入标签口径。
- `llmanspec/glossary/sdd.yaml` 的三个标签词条迁入内置表，仓库术语表保留 `[[引导面]]`。
- 规格面：新增 `glossary-builtin`，更新 `glossary-management`、`skills-distribution`、`init-templates`。

## 设计要点

- 内置表是只读数据，不写入用户项目目录，升级自动生效且不与项目术语唯一性冲突。
- 生成单元只放代码可派生的列（标签、形态、必需列、可选列、校验边界）；使用场景留在散文，避免第二份编辑源。
- 托管块与子目录 AGENTS 当前渲染传入空单元表；本次同时接入 `loadUnitRegistry`，保证注入面一致。
