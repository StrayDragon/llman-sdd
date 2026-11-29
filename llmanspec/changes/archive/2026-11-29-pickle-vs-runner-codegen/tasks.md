# Tasks

> 验收：① specs-structure 技能写清「表格结构校验 ≠ 代码被测到」，且不再要求图大纲带 bun 步骤；② `spec transitions` 开头说明本命令不导出边、validate 通过不等于代码按表走；③ golden / ethics / `validate --check` 绿。在 change 分支相对 merge-base 看 diff。

- [x] T1 规格：改 `init-generators` 的 specs-structure 规则；改 `peripheral-commands` 的 `spec transitions` 规则；`spec-parsing` 写清「图 tag + 数据行算绑定」只表示形状。BDD 能断言技能和新输出里的说明句。

- [x] T2 `[blocked-by: T1]` 改技能模板、`TRANSITIONS_INTROSPECTION` 与 CLI 打印；`init --update` 刷新 `.agents/skills/` 与 golden。L1 定向单测/BDD → L3 `validate --check`。
