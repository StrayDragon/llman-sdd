<!-- LLMANSPEC:START -->

<!-- 由 `llman-sdd init [--update]` 自动维护 -->

# 项目术语表（`llmanspec/glossary/`）

本目录沉淀**本项目特有的复合概念、自造缩写与受控词条**，用于消除跨会话与子代理协作中的语义偏差；不施加 OS 强锁，走常规 Git Review（人类主导、允许 Agent 提议增补）。

## 收录与编写纪律

1. **只收项目特有概念**：不收录已有行业通用认知词（如 API、HTTP、CI），避免与先验认知冲突。
2. **`[[术语]]` 字面形态**：每条术语的 `name` 与 `aliases` 均须写成 `[[...]]` 形态（如 `name: "[[结算窗口]]"`、`aliases: ["[[Settlement Window]]"]`），以便全文检索 1:1 精确命中。
3. **用 `not` 消除“假懂”**：针对易与邻近概念混淆的边界，在 `not` 字段明确列出「不包含什么」。
4. **软锚点不阻断重构**：`anchors` 优先指向包/目录级边界、`@req` 锚点或稳定命令入口，避免硬编码易碎的内部源码叶子文件名；失效锚点仅报 `WARNING`，不阻断重构与 CI。
5. **保持紧凑摘要**：`summary` 控制在简短一句话（建议 ≤ 35 字），便于 `llman-sdd glossary list` 输出极简 L0 索引。

## 常用命令

- 查看 L0 紧凑词表：`llman-sdd glossary list`
- 按词条、id 或别名展开详情：`llman-sdd glossary show "[[术语]]"`（支持裸词与大小写不敏感别名）
- 校验 Schema、唯一性与软锚点：`llman-sdd glossary check`
- 补齐/刷新顶部 LSP `$schema` 头：`llman-sdd glossary init --refresh-schema`
<!-- LLMANSPEC:END -->

