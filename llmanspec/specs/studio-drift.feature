# language: zh-CN
# purpose: 定义跨语言 Runtime Trace 与 @llmanspec: 语义锚点切片、studio drift 离线对账命令与 Web 逻辑漂移校准裁决的端到端契约。

功能: studio-drift

  @req:r149
  规则: 跨语言 Runtime Trace 对账与 @llmanspec: 最小切片提取
    Studio 纯域 MUST 提供 `parseRuntimeTraceJsonl`、`reconcileRuntimeTrace`、`scanLlmanspecAnchors`（复用 `packages/core/src/spec/` 共享扫描内核，与 `validate --anchors` @req:r224 同源）、`buildDriftSlicePacket` 与 `buildDriftRevisionProposals`（零 I/O、0 Token、100% 离线确定性）。
    JSONL Trace 解析 MUST 经 `zod` 逐行校验，遇到损坏 JSON 或缺少必填字段时 MUST 明确报出行号与错误原因而不静默跳过；对账引擎 MUST 检出 `shadowTransitions`（附出现次数与样例行号）、`uncoveredTransitions` 与 `unknownMachines`，并支持完整 `machineKey` 或无歧义短名匹配。
    `machine` 字段匹配 MUST 优先精确命中新 `machineKey`（`rN#<场景名>`），短别名 `capability`、`scenarioName`、`ruleTitle`、`rN` 与 `capability/rN` 仅在该别名唯一命中一台机器时放行，歧义时 MUST 归入 `unknownMachines`。
    `@llmanspec:` 语义锚点扫描 MUST 覆盖 TS/JS、Rust、Python、Shell、SQL 与 HTML 注释风格（按文件扩展名识别注释语法；字符串字面量、跨行模板字符串、JS 正则字面量、Rust lifetime、Shell heredoc、YAML 块标量、`.md` 围栏/行内代码示例与反引号文档示例不计为注释；HTML 类文件的 `<script>` 内按脚本注释语法扫描；无扩展名脚本按 shebang 识别；跨行块注释闭合行的后续注释 MUST 继续扫描），只识别 `@llmanspec:req:rN`、`@llmanspec:req:rN#<场景名>` 与 `@llmanspec:req:rN#"带空格 场景"`；`rN` MUST 匹配唯一 `REQ_ID_RE = /^r\d+$/`，场景名含空白时 MUST 以双引号包裹（双引号内不得含换行或未转义双引号）。扫描 MUST 先完整捕获 `@llmanspec:req:` 之后的整条目标 token（含 `#` 与引号内空白），再交由唯一解析器严格校验；`r12-sub`、`r12abc`、`r1#`、`r1# foo` 等不合法 token MUST 整条忽略，MUST NOT 前缀回退成 `r12`/`r1`。命中锚点 MUST 可解析到规则、图方言场景（`@flow`/`@state`/`@nodes`/`@decision_table`）或普通场景摘要，并按 diff hunk 行号交集打包最小切片 `DriftSlicePacket`；`shadowTransitions` 转 `StudioRevisionProposal` MUST 标注 `source: 'drift-trace'` 且保持 `status: 'pending'`。

    场景: Runtime Trace 漂移对账与跨语言 @llmanspec: 最小切片提取
      假如 一份状态机规范、含未登记后门转移与损坏行的 JSONL Trace 及带 @llmanspec:req: 注释的多语言代码改动
      当 调用纯域解析对账、生成反向建议层与构建最小切片裁决包
      那么 损坏行精确报出行号、后门转移与未覆盖边准确检出且反向建议带 drift-trace 标记
      而且 最小切片仅包含命中 @llmanspec:req: 锚点的 hunk 与对应规则原文
      而且 锚点扫描识别带双引号空格的场景名与裸规则引用

  @req:r150
  规则: studio drift 离线对账、切片包与非破坏反向建议写入
    `llman-sdd studio drift` MUST 挂载于 `studio` 父分组下，支持 `--trace <path>`、`--since <git-ref>`、`--write-state`、`--fail-on-shadow`、`--json`、`--compact-json` 与 `--directory <path>`，全流程保持 100% 离线确定性且零内置外部大模型调用。
    传入 `--write-state` 时 MUST 仅将检出的 `shadowTransitions` 以 `source: 'drift-trace'` 的 `pending` 修订建议原子写入 `<instanceRoot>/.llman-sdd/studio/states/<id>.json`，绝不得静默改写 `llmanspec/specs/` 任何字节。
    传入 `--fail-on-shadow` 时 MUST 仅在 `--trace` 检出非空 `shadowTransitions` 时返回退出码 1；纯 `--since` 最小切片生成模式（未传 `--trace`）退出码 MUST 恒为 0。

    场景: studio drift 检出后门转移、原子写建议层且零改写 specs
      假如 一个含状态机规格、@llmanspec: 代码改动提交与 JSONL Trace 文件的临时 git 仓库
      当 依次运行 studio drift --since --fail-on-shadow 与 studio drift --trace --write-state --fail-on-shadow --json
      那么 纯 --since 切片模式退出码为 0 并输出命中锚点的最小切片包
      而且 --trace --write-state --fail-on-shadow 退出码为 1、向本地草稿写入 drift-trace 建议且 specs 目录零修改

  @req:r151
  规则: 逻辑漂移校准与反向红绿对账裁决交互
    当 Studio Web 检测到 `source: 'drift-trace'` 的 `pending` 修订建议时，MUST 使用正式术语「逻辑漂移校准」，严禁在生产界面合入任何 `[DEMO-SIM]` 模拟触发器；MUST 遵守 6 条设计真言，在顶栏单槽互斥区提示未登记转移数量，在左侧 1:1 可交互画布以绿色虚线边叠加展示 Trace 观测转移，并记入右侧世界线抽屉。
    人类 MUST 能显式执行二选一裁决：「真理胜出」打开可视化预编辑「生成调整 Prompt」大窗（附 Trace 证据与精确对象锚点，零盲复制）；「追认新意图」将建议原子采纳进草稿与世界线、触发防抖保存并运行图方言 Linter，最终经底栏「保存变更」分支护栏补录规格。

    场景: 逻辑漂移校准在画布叠加虚线绿边并完成真理胜出与追认新意图双出口
      假如 一份包含 drift-trace 待审建议的 Studio 会话文档
      当 分别生成逻辑漂移画布叠加、真理胜出修正 Prompt 与执行追认新意图采纳
      那么 漂移叠加包含新增状态与虚线绿边、真理胜出 Prompt 含 Trace 证据与锚点
      而且 追认新意图原子写入草稿与 agent 世界线节点且标记建议已采纳
