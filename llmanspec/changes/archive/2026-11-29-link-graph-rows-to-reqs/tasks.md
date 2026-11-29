# Tasks

> 验收：① `@flow` 可带 `验证` 列，悬空 `@req` 红、空格子绿、`@state` 带该列红；② 抽出/写回不丢列；③ 属性面板流程图边可编辑；④ 技能写清 `引用` 和 `验证` 不同。在 change 分支相对 merge-base 看 diff。

- [x] T1 规格：`validation` 增加 r184；`studio-core` r168 边可选列含 `验证`；`init-generators` 技能写清两列差别；`peripheral-commands` r105 的 flow 可选列含 `验证`。BDD 覆盖红绿与写回。

- [x] T2 `[blocked-by: T1]` 列族、指针门禁、IR/写回、Studio 属性面板、技能与 golden。L1 定向单测/BDD → L3 `validate --check`。
