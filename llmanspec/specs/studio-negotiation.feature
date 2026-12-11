# language: zh-CN
# purpose: 定义 Studio CLI-first 双向协商子命令面——纯父分组、原子存储、缺省消歧、只读 Diff/预检/Prompt、评论修订写回与默认分支护栏落盘契约。

功能: studio-negotiation

  @req:r134
  规则: 纯父分组、原子存储、缺省 state-id 消歧与会话管理
    `llman-sdd studio` MUST 作为纯父分组挂载于 CLI 根命令，裸调不带子命令 MUST 向 stderr 输出用法并以退出码 2 退出，MUST NOT 输出空的 `Error:` 行；所有 Studio 子命令 MUST 声明并接受 `--directory <path>` 经统一实例根发现解析工作区。
    本地草稿持久化 MUST 经 `makeNodeStudioStateIo(instanceRoot)` 读写 `<instanceRoot>/.llman-sdd/studio/states/<id>.json`，写盘 MUST 走同目录临时文件加原子 `rename`，只读命令 MUST NOT 惰性创建该目录。
    接受可选 `[state-id]` 的子命令在省略参数时 MUST 按精确消歧规则解析：恰好 1 份草稿时自动选中，多于 1 份 MUST 报域错误（退出码 1）并列出全部草稿 ID；0 份时 `studio validate` MUST 按 `--specs` 路径执行，其余可选 state-id 子命令 MUST 报域错误（退出码 1）且 stderr 含 Next 建议行。
    `studio state list` MUST 支持简洁人读文本、`--json` 与 `--compact-json` 输出草稿摘要（无新 TOON 耦合）；`studio state prune` MUST 支持 `--id <state-id>` 删除单条或 `--all` 清空，缺参或互斥组合 MUST 报用法错误（退出码 2）。

    场景: studio 纯父分组裸调、会话列表清理与多草稿消歧
      假如 一个包含多份 Studio 本地草稿的临时仓库
      当 依次运行 studio 裸调、studio state list、缺省 state-id 的 studio diff 与 studio state prune
      那么 studio 裸调退出码为 2 且 stderr 含用法提示且不含空的 Error 行
      而且 state list 在 --directory 与 --compact-json 下返回一致草稿摘要
      而且 多草稿省略 state-id 报域错误退出码 1 并列出全部草稿 ID
      而且 state prune 按 --id 与 --all 正确清理本地草稿

  @req:r135
  规则: 只读语义 Diff、图校验预检与结构化 Prompt
    `studio diff [state-id]` MUST 输出各状态机的语义 Diff、未解决评论与基于 `jsdiff` 的内存 Unified Diff 预览，支持 `--json`、`--compact-json`、`--no-unified` 与 `--directory`，MUST NOT 新增 TOON 耦合。
    `studio validate [state-id]` MUST 对草稿内全部活跃状态机执行全量图校验（machine E1–E4/W1–W2 与 flow F 系列），存在阻断错时 MUST 以退出码 1 退出，支持 `--json`、`--compact-json`、`--specs` 与 `--directory`；传入 `--patch <path|->` 时 MUST 仅在内存预检假设修订补丁而不修改磁盘草稿；`--specs` 与 `--patch` 同用 MUST 报用法错误退出码 2。
    `studio prompt [state-id]` MUST 向 stdout 输出高信噪比结构化 Agent 协商 Prompt（含草稿 ID、语义 Diff、未解决评论与 CLI 写回回调命令），支持可选 `--copy` 尝试写入系统剪贴板与 `--directory`。

    场景: 只读 diff、validate --patch 预检与 prompt 输出
      假如 一个包含状态机修改草稿与评论的临时仓库
      当 运行 studio diff、studio validate --patch - 与 studio prompt
      那么 studio diff 同时输出语义 Diff、未解决评论与 Unified Diff 且支持 --json
      而且 studio validate --patch - 在不改写磁盘草稿的前提下验证假设修订
      而且 studio prompt 输出含草稿 ID 与 CLI 回调指引的结构化文本

  @req:r136
  规则: 评论回复与非破坏性 Agent 修订建议写回
    `studio comment reply <state-id> <comment-id> --body <text>` MUST 将 Agent 回复原子追加到目标草稿并关联 `replyTo`，传入 `--resolve` 时 MUST 同时将目标评论置为 `resolved`。
    `studio revise <state-id>` MUST 支持从 `--file <path>` 或标准输入读取 JSON 修订载荷（`RevisionOp[]` 或含 `machineKey`/`ops`/`rationale` 的对象）并支持 `--rationale <text>` 与 `--machine <key>`，MUST 仅以 `pending` 状态追加到 `revisions` 建议层而不得覆盖人类草稿 `machines.*.current`；非法 JSON 或非法修订操作 MUST 报用法错误并以退出码 2 退出。

    场景: 评论回复与 revise 建议写回不覆盖人类草稿
      假如 一个包含人类状态机草稿与待回复评论的临时仓库
      当 运行 studio comment reply --resolve、studio revise --file 与非法 JSON 的 studio revise
      那么 目标评论收到 Agent 回复并标记为 resolved
      而且 revise 仅追加 pending 建议层且人类草稿内容零改动
      而且 非法 JSON 载荷报用法错误退出码 2

  @req:r137
  规则: studio apply 语义直写与默认分支强护栏
    `studio apply <state-id>` MUST 先对草稿中全部非移除状态机运行 E1–E4 图校验，存在阻断错时 MUST 拒绝落盘并以退出码 1 退出。
    传入 `--dry-run` 时 MUST 在任意分支（含默认分支）零副作用地输出各目标 `.feature` 的内存 Unified Diff 并以退出码 0 退出。
    未传入 `--dry-run` 时若当前位于默认分支（如 `main`/`master`），MUST 强拦截拒写并以退出码 1 报错提示先执行 `llman-sdd change start <id>` 或使用 `--dry-run`；在绑定的非默认特性分支上 MUST 语义定位目标 `例子:` 表格直写 `.feature`（对文件上方新增行导致的偏移完全免疫），且对 `mode: 'create'` 且缺少 `reqId` 的新建机器 MUST 经 `nextReqId` 分配真实全局 `@req:rN`，落盘后的规格 MUST 通过 `llman-sdd validate`。

    场景: 默认分支拒写、dry-run 预览与特性分支抗行号偏移语义写回
      假如 一个含状态机草稿与新建草稿的临时 git 仓库
      当 在默认分支执行 studio apply 与 --dry-run，再切到特性分支插入 20 行打乱行号后执行 studio apply
      那么 默认分支直接 apply 被拒写退出码 1 且 .feature 零修改
      而且 默认分支 --dry-run 返回 Unified Diff 退出码 0 且 .feature 零修改
      而且 特性分支 apply 在行号偏移 20 行后精准替换例子表、为新建草稿分配真实 reqId 且通过 llman-sdd validate

  @req:r167
  规则: Hub 同步预览与落草稿、studio diff 过期条目
    `POST /api/states/:id/sync-preview` MUST 读磁盘重解析 theirs 并返回 `SyncItem[]` 与是否 stale，MUST NOT 写盘。
    `POST /api/states/:id/sync-apply` MUST 按 picks 调用 `applySyncPicks`，写入草稿与世界线（若尚未拍过本次冲突格），MUST NOT 写 `llmanspec/specs/`。全选文件侧后 `current` 的状态与转移与磁盘重解析语义等价时，MUST 将该文件 `baseHashes` 更新为当前磁盘哈希；结果缺少磁盘仍持有的边或仍残留仅画布的类型/摘要时 MUST NOT 刷新该文件哈希。
    `llman-sdd studio diff` 在目标文件相对 `baseHashes` 过期时，人读模式 MUST 增加「文件和画布对不上」及条目短句；`--json` / `--compact-json` MUST 额外输出 `syncItems`。`studio apply` 护栏不变，同步只改草稿。

    场景: sync-preview 给出条目、sync-apply 只改草稿且 studio diff 报告文件和画布对不上
      假如 一个含状态机草稿且磁盘规格哈希已前进的临时仓库
      当 依次请求 sync-preview、sync-apply 与 studio diff --json
      那么 preview 返回 stale 条目、apply 后 specs 目录零修改且 baseHashes 更新
      而且 studio diff 人读含「文件和画布对不上」、JSON 含 syncItems

    场景: 画布改守卫后全选文件 apply 则草稿含原守卫并刷新哈希
      假如 一个含状态机草稿只改了守卫且磁盘规格哈希已前进的临时仓库
      当 请求 sync-apply 且全部勾选文件
      那么 apply 后草稿含磁盘原守卫、specs 零修改且该文件 baseHashes 已更新

  @req:r170
  规则: 无草稿降级、--specs 与错误下一步
    `studio validate --specs` MUST 不读草稿，对 `extractStudioMachines` 结果跑机器校验，并对全部规格运行与 `validate --specs --strict` 相同的图大纲校验（`@state`/`@flow`/`@decision_table`/`@nodes`），将图大纲结论与机器诊断合并；图大纲 ERROR MUST 使 `valid` 为 false（镜像 `validate --specs --strict` 的图大纲结论），WARNING MUST 只计数；输出 MUST 含来源标记（JSON 含 `source: "specs"`，human 含 `来源：规格 (specs)`）、`stateId` 为空与 `graphs` 数组，MUST NOT 写 `.llman-sdd`。无草稿且未给 `--specs` 时 MUST 自动按 `--specs` 执行。
    无草稿时 `studio diff`/`prompt` MUST 以 `Error:` 开头、含 `Next:` 建议行，退出码仍为 1；`studio apply`/`revise` 对未知 id MUST 以 `Error:` 开头，退出码 1；存在候选草稿时 MUST 列出候选。`studio serve --help` 的 `--port`/`--host` 默认值 MUST NOT 重复显示。`studio serve` 启动成功 MUST 向 stdout 打印一行 `Studio: http://<host>:<port>/ (workspace <name>)`（启用鉴权时打印含 `?auth=<token>` 的入口 URL）；`serve` MUST 恒前台常驻、缺省不打开浏览器，仅在显式 `--open` 时打开浏览器；`studio open` 子命令与 `--no-open`/`--foreground` 旗标 MUST NOT 存在。

    场景: 无草稿 studio validate 从规格校验
      假如 一个仅含一份带转移表规格且无 Studio 草稿的临时仓库
      当 运行 studio validate
      那么 退出码为 0 且输出含 来源：规格 (specs)

    场景: studio validate --specs 与 strict 的图大纲结论一致
      假如 一个含坏决策表与坏节点表且无 Studio 草稿的临时仓库
      当 运行 studio validate --specs 与 validate --specs --strict --json
      那么 两者均退出码 1 且图大纲诊断逐条一致

    场景: studio validate --specs 镜像嵌套规格目录图大纲结论
      假如 一个含嵌套规格目录坏决策表且无 Studio 草稿的临时仓库
      当 运行 studio validate --specs 与 validate --specs --strict --json（嵌套样本）
      那么 两者均退出码 1 且图大纲诊断逐条一致

    场景: studio validate --specs 对图大纲 WARNING 与 strict 同口径
      假如 一个含图大纲 WARNING 且无 Studio 草稿的临时仓库
      当 运行 studio validate --specs 与 validate --specs --strict --json（警告样本）
      那么 两者均退出码 0 且图大纲诊断逐条一致

    场景: 无草稿 studio diff 给出 Next 行
      假如 一个仅含一份带转移表规格且无 Studio 草稿的临时仓库
      当 运行 studio diff
      那么 stderr 以 "Error:" 开头且含 "Next:" 且退出码为 1

    场景: studio apply 未知 id 列出候选
      假如 一个含 Studio 草稿 alpha-draft 与 beta-draft 的临时仓库
      当 运行 studio apply nope
      那么 stderr 含 "studio state not found: nope" 且含 "Available:" 且含 alpha-draft

    场景: studio serve help 默认值不重复
      假如 本仓库的真实 llmanspec 工作区
      当 运行 studio serve --help
      那么 stdout 不含重复的 port 默认值标注

    场景: studio serve help 暴露 --open 且不含已退役旗标
      假如 本仓库的真实 llmanspec 工作区
      当 运行 studio serve --help
      那么 stdout 含 --open 且不含 --no-open 与 --foreground

    场景: studio open 子命令已不可用
      假如 本仓库的真实 llmanspec 工作区
      当 运行 studio open
      那么 退出码为 2 且 stderr 含 too many arguments
