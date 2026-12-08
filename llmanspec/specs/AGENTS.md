<!-- LLMANSPEC:START -->

<!-- 由 `llman-sdd init [--update]` 自动维护 -->

# 高层行为规格（`llmanspec/specs/`）

本目录存放项目的**活行为合约与图谱锚点**（`*.feature`），聚焦核心状态机、业务主流程与系统边界；具体实现细节由源码与常规测试承载。

## 编写与协作纪律

1. **禁止默认分支直改**：任何规格新增或修订必须在非默认特性分支完成并提交。
2. **受控规格标签**：
   - **锚点标签**：每条 `规则:` 挂载唯一 `@req:rN`（通过 `llman-sdd spec next-req-id` 分配）。
   - **图谱标签**：涉及状态流转或复杂业务主干时，使用 0 步 `@state`、`@flow`、`@decision_table` 与 `@nodes` 表达机器可解析图谱，并经人类在 Studio 确认主干与子图下钻粒度后再大规模编码。
3. **稳定锚点引用**：规则正文与 `@nodes` 人类说明优先指向包/目录边界、能力 `@req` 锚点或稳定 CLI 入口，避免硬编码易碎的内部实现叶子文件名。
4. **可执行场景与就地改绑定**：可自动化判定的行为优先写成嵌套 `场景:`（GWT），修改标题或步骤时就地更新测试绑定，严禁为过测试倒改规格。
5. **图谱变更可观测**：新增或修改图谱标签后，结束语前先确认后台已拉起 Studio（`llman-sdd studio open --no-open`），并在回复中附上变动 `.feature` 链接与可点击的目标图 Studio 地址。

## 常用命令

- 列出规格能力：`llman-sdd list --specs`
- 结构化新增与反查：`llman-sdd spec next-req-id`、`llman-sdd spec new <capability>`、`llman-sdd spec add-req`、`llman-sdd spec resolve-req <rN>`
- 校验结构与图拓扑：`llman-sdd validate --specs --strict`、`llman-sdd studio validate --specs`
- 全量验收：`llman-sdd validate --specs --check --strict`
<!-- LLMANSPEC:END -->
