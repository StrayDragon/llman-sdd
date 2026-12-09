# language: zh-CN
# purpose: 定义人类定理（Human Theorems）结构化 YAML、跨平台 OS 强锁、9 态文件防护状态机、事务故障恢复与 Agent 冲突写入门禁契约。

功能: theorem-guard

  @req:r161
  规则: 人类定理（Human Theorems）结构化 YAML、跨平台 OS 强锁与纵深门禁
    项目 MAY 在 `llmanspec/theorems/` 下以单文件单定理（`llmanspec/theorems/**/<id>.yaml`，支持可选子目录递归扫描）沉淀少量由人类维护的硬不变量；目录内 MUST NOT 存放 `.theorems.lock.json` 等派生锁文件；缺失该目录或目录为空时缺省与 `check --strict` 均 MUST 视为健康零定理态（`S0_ABSENT`/`S1_EMPTY`）并保持零报错向后兼容；`check --strict` 仅在目录含定理文件时 MUST 要求至少一条合法 `active` 定理，`check --require-theorems` 则 MUST 要求目录存在且至少含一条合法 `active` 定理。
    每条定理 YAML MUST 经纯域 Zod 契约校验（零 I/O）：必填 `id`（kebab-case、全工作区唯一且与文件基名一致）、`title`、`statement`、`rationale`，可选 `severity`（`hard | advisory`，缺省 `hard`）、`status`（`active | deprecated`，缺省 `active`）、`scope`（glob 数组，供按路径召回）、`tags` 与 `verify`（`{ command, timeout_sec }`，缺省 60 秒超时上限）；检测到除受控目录说明 `AGENTS.md` 之外的旧版 `*.md` 或 `.theorems.lock.json` 时 MUST 报 `S7_LEGACY_CONFLICT` 迁移提示而非静默忽略（`llmanspec/theorems/AGENTS.md` 为合法目录引导说明，MUST 被遗留扫描与定理变动阻断门禁豁免，不参与定理校验也不施加 OS 强锁）。
    CLI MUST 严格区分只读面与人类专属写面（语义提示语种与「项目定理（人类维护，只读）」口径见 cli-surface r218，保留机器字段键名与 `S0_ABSENT`–`S8_UNSUPPORTED_FS` 状态码英文稳定）：只读命令 `theorem list [--for <path>...] [--changed] [--tag <tag>] [--full] [--include-deprecated]`（缺省输出中文只读声明 `notice` 与全量紧凑索引表，含 `id`/`severity`/`scope`/`tags`/`title`/`filePath` 并在非 JSON 模式附 `[hint] next:` 指引，传 `--full` 输出含 `statement`/`rationale`/`verify`/`lockStrength` 的完整信息）、`theorem show <id>`、`theorem check [--strict] [--require-theorems] [--require-locked] [--run-verify] [--base <ref>] [--deny-changes] [-q|--quiet]`（非 JSON 模式失败时向 stderr 输出中文违背定理详情与 `[hint] fix:` 修复指引）与 `theorem status`/`doctor`（输出 9 态诊断 `S0_ABSENT`–`S8_UNSUPPORTED_FS`）供 Agent 与人类调用；写命令 `theorem add`/`edit`/`remove`/`lock`/`unlock`/`migrate` MUST 强制 TTY 门禁（非交互终端直接以退出码 1 拒绝并输出中文人类升级指引，且 MUST NOT 提供 `--yes` 绕过），采用「内存/临时副本编辑 → 校验 → Unified Diff 预演与免责声明确认 → 毫秒级解锁/原子覆写/重锁事务」防中断破坏。`theorem check` MAY 支持 `-q|--quiet` 静默门禁模式：健康态（`S0_ABSENT`/`S1_EMPTY`/`S2_LOCKED_STRONG`）零输出且退出码 0；降级锁态（`S3_LOCKED_WEAK`/`S4_UNLOCKED`/`S5_SPLIT_BRAIN`/`S8_UNSUPPORTED_FS`）向 stderr 输出锁提醒且退出码 0；失败时保留完整诊断且退出码非 0；与 `--json`、`--compact-json` 或 `--output json|compact-json` 互斥并以退出码 2 拒绝。
    跨平台 OS 文件强锁 MUST 仅施加于 `.yaml` 文件（不锁目录，避免阻塞新增与 Git/worktree 协同）：Linux 使用 `sudo chattr +i`/`lsattr -d`，macOS 使用 `sudo chflags schg`/`stat -f '%Sf'`，Windows 使用基于 SID 的 `icacls`（Owner 设为 `*S-1-5-18` 且显式拒绝当前用户 `(W,D,WDAC,WO)`）/`takeown`；环境不支持强锁时 MUST 报 `S8_UNSUPPORTED_FS`（仅显式 `--fallback-readonly` 才降级为 `weak` 锁并持续告警），并提供 `--print-commands` 纯原生命令输出。
    `theorem hook` 命令 MUST NOT 存在；定理守卫 MUST 由 `lefthook.yml` 的 `theorem-guard` 调用 `scripts/check-theorem-hook.ts` 承担（拦截未锁提交、非法 YAML 与重复 ID）；`theorem check` MUST 接入 `bun run qa`、CI、`validate --check` 与 `change archive`，其中相对 `merge-base` 触及 `llmanspec/theorems/**` 的变更在 `--deny-changes` 或非交互 `change archive` 中 MUST 被阻断，`--run-verify` MUST 按 `verify.timeout_sec` 强制限时执行；`validate --check`（在非 `LLMAN_SDD_HARNESS_ACTIVE=1` 下）MUST 启用 `--run-verify` 并在失败时输出中文 `[hint] fix:` 修复指引，`theorem check` 任意非 JSON 失败态同样 MUST 输出 `[hint] fix:`。

    场景: theorem hook 命令不存在
      假如 工作目录是仓库根
      当 执行命令 "bun apps/cli/src/main.ts theorem hook install"
      那么 退出码为 2

    场景: 合法单文件 YAML 定理通过校验并支持按 scope 召回与非法文件拦截
      假如 一个包含按子目录组织的结构化 YAML 人类定理的临时仓库
      当 依次运行 theorem check --strict、theorem list --for 匹配路径 --json，再写入文件名与 id 不符或非法 YAML 后运行 theorem check
      那么 合法定理校验退出码为 0 且按 scope 仅召回匹配条目，非法定理被 check 以非零退出码拒绝

    场景: 非交互终端调用人类写入命令被 TTY 门禁拒绝且 --deny-changes 拦截定理改动
      假如 一个含人类定理且在特性分支修改了定理文件的临时仓库
      当 在非 TTY 环境下运行 theorem add，以及在特性分支运行 theorem check --deny-changes
      那么 非 TTY 写命令以退出码 1 拒绝并输出人类升级提示，且 --deny-changes 检出定理改动并以非零退出码阻断

    场景: 特性分支修改定理后追加普通提交，--deny-changes 仍拦截
      假如 一个含人类定理且在特性分支修改定理后又追加一次普通提交的临时仓库
      当 在特性分支运行 theorem check --deny-changes
      那么 --deny-changes 仍以非零退出码阻断并指出被改动的定理文件

    场景: 旧版 Markdown 与 lock 文件触发迁移冲突诊断并可经纯域迁移转换
      假如 一个包含旧版 architecture.md 与 .theorems.lock.json 的临时仓库
      当 运行 theorem status --json 与 theorem check
      那么 status 报告 S7_LEGACY_CONFLICT 并指引执行 theorem migrate 且 check 以非零退出码拒绝

    场景: theorem check --quiet 在无可锁定理时静默
      假如 一个不含 llmanspec/theorems 目录的临时仓库
      当 运行 theorem check --quiet
      那么 退出码为 0 且 stdout 与 stderr 均为空

    场景: theorem check 在零定理仓库放行且 --require-theorems 拒绝
      假如 一个不含 llmanspec/theorems 目录的临时仓库
      当 运行 theorem check --strict 与 theorem check --require-theorems
      那么 theorem check --strict 退出码为 0 且 --require-theorems 以非零退出码拒绝并提示目录必须存在

    场景: theorem check --strict 在空定理目录跳过
      假如 一个含空 llmanspec/theorems 目录的临时仓库
      当 运行 theorem check --strict 与 theorem check --require-theorems
      那么 theorem check --strict 退出码为 0 且 --require-theorems 以非零退出码拒绝并提示至少一条 active 定理

    场景: theorem check --strict 要求存在 active 定理
      假如 一个仅含 deprecated 人类定理的临时仓库
      当 运行 theorem check --strict
      那么 退出码为 1 且提示至少需要一条 active 定理

    场景: theorem check --require-theorems --quiet 在零定理仓库保留失败诊断
      假如 一个不含 llmanspec/theorems 目录的临时仓库
      当 运行 theorem check --require-theorems --quiet
      那么 退出码为 1 且 stdout 含 "ok: false" 且 stderr 含 "theorem check failed"

    场景: theorem check --quiet 在定理未锁时输出锁提醒
      假如 一个含未锁人类定理的临时仓库
      当 运行 theorem check --strict --quiet
      那么 退出码为 0 且 stdout 为空且 stderr 含定理锁状态提醒

    场景: theorem check --quiet 与机器输出互斥
      假如 一个不含 llmanspec/theorems 目录的临时仓库
      当 运行 theorem check --quiet --json
      那么 退出码为 2 且 stderr 含 "--quiet cannot be combined"

    场景: theorem check --quiet 失败时保留完整诊断
      假如 一个含非法 YAML 人类定理的临时仓库
      当 运行 theorem check --strict --quiet
      那么 退出码为 1 且 stdout 含 "ok: false" 且 stderr 含 "theorem check failed"

    @flow
    场景大纲: 人类定理全生命周期与协作主流程
      例子:
        | 当前步骤             | 分支                         | 下一步               | 执行方  | 验证      |
        | 工作区定理诊断       | 需要人工新增或修复           | 人类维护定理         | 人类    | @req:r189 |
        | 工作区定理诊断       | 状态健康进入会话             | 写前全量核对定理     | Agent   | @req:r161 |
        | 工作区定理诊断       | Git同步遇EPERM               | Git同步遇锁解锁      | 人类    | @req:r161 |
        | 人类维护定理         | 已安全重锁                   | 工作区定理诊断       | CLI     | @req:r190 |
        | 人类维护定理         | 取消或待人工恢复             | 工作区定理诊断       | 人类    | @req:r190 |
        | Git同步遇锁解锁      | 完成Git同步并重锁            | 工作区定理诊断       | 人类    | @req:r161 |
        | 写前全量核对定理     | 获取紧凑索引并按需深读       | 是否与定理冲突       | Agent   | @req:r163 |
        | 是否与定理冲突       | 与硬定理冲突                 | 停工并升级问人       | Agent   | @req:r191 |
        | 是否与定理冲突       | 无冲突                       | 按约束编码与测试     | Agent   | @req:r191 |
        | 停工并升级问人       | 人类决定调整定理             | 人类维护定理         | 人类    | @req:r190 |
        | 停工并升级问人       | 人类决定修改需求             | 写前全量核对定理     | 人类    | @req:r163 |
        | 按约束编码与测试     | 完成实现并进入独立审查       | 独立裁判定理深度核验 | Agent   | @req:r201 |
        | 独立裁判定理深度核验 | 检出直接或语义违背           | 停工并升级问人       | Agent   | @req:r191 |
        | 独立裁判定理深度核验 | 无定理违背                   | 本地与CI纵深门禁     | Agent   | @req:r161 |
        | 本地与CI纵深门禁     | 检出未锁或违背并输出[hint]   | 停工并升级问人       | Git门禁 | @req:r191 |
        | 本地与CI纵深门禁     | 门禁全绿                     | [结束:安全合入]      | Git门禁 | @req:r161 |

    @nodes
    场景大纲: 人类定理主流程节点说明
      例子:
        | 节点                 | 类型 | 引用      | 执行方  | 人类说明                                                                                  |
        | 工作区定理诊断       |      | @req:r189 | CLI     | 运行 theorem status/doctor 识别 S0–S8 防护态，点入查看 9 态状态机                         |
        | 人类维护定理         |      | @req:r190 | 人类    | 仅人类 TTY 可执行 add/edit/remove/migrate，点入查看副本事务与恢复子流程                   |
        | Git同步遇锁解锁      |      |           | 人类    | 仅当远端改动了已锁定理或切老分支报 EPERM 时执行 unlock --for-git→操作→lock                |
        | 写前全量核对定理     |      |           | Agent   | 规划、批量立项与写码前先跑全量紧凑 theorem list（覆盖路径外语义约束），命中则 show/读 yaml |
        | 是否与定理冲突       | 判断 |           | Agent   | 在写第一行代码前对照 @req:r191 决策表判定是否与 severity=hard 定理冲突                    |
        | 停工并升级问人       |      |           | Agent   | 立即停止改动，报告定理 id、原文、冲突点与可选方案，等待人类最终裁决                       |
        | 按约束编码与测试     |      |           | Agent   | 遵守全部命中定理推进实现与常规测试，严禁触碰 llmanspec/theorems/                          |
        | 独立裁判定理深度核验 | 判断 |           | Agent   | 独立只读裁判亲自跑 theorem list --full 与 theorem check，穿透排查脚本查不出的语义与隐性违背 |
        | 本地与CI纵深门禁     | 判断 |           | Git门禁 | 执行 lefthook theorem-guard、bun run qa、validate --check，失败时输出违背块与 [hint] fix  |
        | [结束:安全合入]      |      |           | Git门禁 | 定理未被擅改且前中后三道防线全绿，变更安全合入                                            |

  @req:r189
  规则: 人类定理文件防护 9 态状态机
    `theorem status` 与 `theorem doctor` MUST 将工作区 `llmanspec/theorems/` 归类为 `S0_ABSENT` 至 `S8_UNSUPPORTED_FS` 九种可观测物理状态之一，并为每种非健康态提供确定性的人类恢复指令；任意异常态 MUST 可经清晰人类动作回到 `已强锁(S2)`，零死锁陷阱。

    @state
    场景大纲: 定理防护 9 态流转
      例子:
        | 当前             | 触发                       | 目标             | 动作                                    |
        | 未启用(S0)       | 首次add创建并加锁          | 已强锁(S2)       | 创建 YAML 并施加 OS 文件强锁            |
        | 未启用(S0)       | 仅建空目录                 | 空目录(S1)       | 提示运行 theorem add                    |
        | 未启用(S0)       | 检测到旧md或lock文件       | 旧版待迁(S7)     | 提示运行 theorem migrate                |
        | 空目录(S1)       | 运行add创建并加锁          | 已强锁(S2)       | 写入单文件 YAML 并强锁                  |
        | 空目录(S1)       | 移除空目录                 | 未启用(S0)       | 恢复向后兼容缺省态                      |
        | 旧版待迁(S7)     | 运行migrate迁移并加锁      | 已强锁(S2)       | 转写单文件 YAML、删旧 md 与 lock 并强锁 |
        | 已强锁(S2)       | 新clone或worktree或unlock  | 未加锁(S4)       | 提示本机尚未施加 OS 强锁                |
        | 已强锁(S2)       | 部分未锁或检出野文件       | 裂脑或野文件(S5) | 标出 untracked 与锁态差异要求人工审计   |
        | 已强锁(S2)       | 删除最后一条定理           | 空目录(S1)       | 更新目录为空态                          |
        | 未加锁(S4)       | 运行lock施加OS强锁         | 已强锁(S2)       | 按平台执行 chattr/chflags/icacls 强锁   |
        | 未加锁(S4)       | 探针不支持OS强锁           | 环境不支持强锁(S8) | 报告底层文件系统或权限原因            |
        | 未加锁(S4)       | 手改破坏YAML或重ID         | 格式损坏(S6)     | 定位错误行列阻断 check                  |
        | 裂脑或野文件(S5) | 人类审计删野文件并lock     | 已强锁(S2)       | 统一恢复全量强锁                        |
        | 格式损坏(S6)     | 运行edit修复并重锁         | 已强锁(S2)       | 副本校验通过后覆写重锁                  |
        | 环境不支持强锁(S8) | 显式fallback降级只读     | 弱只读降级(S3)   | 施加 chmod 0444 或 attrib +R 并持续告警 |
        | 环境不支持强锁(S8) | 切换至支持强锁环境       | 未加锁(S4)       | 重新探测后可施加 OS 强锁                |
        | 弱只读降级(S3)   | 切换至支持环境并lock       | 已强锁(S2)       | 升级为 OS 强锁                          |
        | 弱只读降级(S3)   | 解除降级只读               | 未加锁(S4)       | 回到可写态等待后续处置                  |

    @nodes
    场景大纲: 定理防护 9 态节点说明
      例子:
        | 节点               | 人类说明                                                             |
        | 未启用(S0)         | 无 llmanspec/theorems/ 目录；缺省与 check --strict 零报错，--require-theorems 才要求存在 |
        | 空目录(S1)         | 目录存在但无合法 .yaml；运行 llman-sdd theorem add 新增首条定理      |
        | 已强锁(S2)         | 目标健康态：全部 .yaml 合法且 OS 强锁生效，日常不改定理的 git pull 顺畅 |
        | 弱只读降级(S3)     | 仅显式 --fallback-readonly 触发的弱只读态，同用户可绕需靠 Hook+CI    |
        | 未加锁(S4)         | 刚 clone/worktree/unlock 后可写态；主工作区建议运行 theorem lock     |
        | 裂脑或野文件(S5)   | 锁态不一致或出现 untracked 野文件；高度疑似未授权写入，须人类审计    |
        | 格式损坏(S6)       | YAML 语法错、Zod 失败、文件名与 id 不符或重 ID；即使强锁也阻断门禁   |
        | 旧版待迁(S7)       | 残留旧版 *.md 或 .theorems.lock.json；运行 theorem migrate 无损迁移  |
        | 环境不支持强锁(S8) | tmpfs/WSL1/缺权限容器等不支持强锁；不假装成功，须降级或换环境        |

  @req:r190
  规则: 人类交互写入与事务故障恢复状态机
    `theorem add`/`edit`/`remove`/`migrate` MUST 仅允许人类交互 TTY 执行，并在内存中或临时副本完成编辑、Zod/ID 校验与 Unified Diff 及免责声明预演；在人类最终确认前 MUST NOT 解锁磁盘原文件，将 OS 解锁窗口压缩为毫秒级原子事务，并对提权取消、IO 失败与重锁失败提供确定性回滚或单行原生恢复命令。

    @state
    场景大纲: 人类交互写入事务状态机
      例子:
        | 当前                     | 触发                   | 目标                     | 动作                                   |
        | [开始]                   | 人类触发写命令         | TTY交互门禁检查          | 校验 stdin/stdout TTY                  |
        | TTY交互门禁检查          | 非TTY或Agent脚本调用   | 拒绝并输出升级提示       | 输出人类写入口拒答与冲突升级提示       |
        | TTY交互门禁检查          | 人类交互TTY            | 环境探针与预演           | 运行 probeLockCapability 与 9 态诊断   |
        | 拒绝并输出升级提示       | 退出码1终止            | [结束:取消或待人工恢复]  | 非零退出，磁盘零改动                   |
        | 环境探针与预演           | 不支持强锁且未降级     | 报告S8并打印原生建议     | 展示不支持原因与降级/手工命令选项      |
        | 环境探针与预演           | 探测通过               | 副本编辑与向导录入       | 启动向导或临时副本 $EDITOR             |
        | 报告S8并打印原生建议     | 退出码1终止            | [结束:取消或待人工恢复]  | 非零退出，拒绝静默假锁                 |
        | 副本编辑与向导录入       | 提交草稿               | 纯域YAML与ID校验         | 校验 YAML、Zod、文件名与全局 ID 唯一性 |
        | 纯域YAML与ID校验         | 校验失败继续编辑       | 副本编辑与向导录入       | 保留副本供人类修正，原文件未解锁       |
        | 纯域YAML与ID校验         | 校验失败放弃           | 放弃草稿原锁未动         | 清理临时副本                           |
        | 纯域YAML与ID校验         | 校验通过               | Diff与免责声明确认       | 展示 Unified Diff、引用面与免责声明    |
        | 放弃草稿原锁未动         | 原文件零触碰           | [结束:取消或待人工恢复]  | 安全退出，保持原 S2 强锁               |
        | Diff与免责声明确认       | 人类取消               | 放弃草稿原锁未动         | 清理临时副本                           |
        | Diff与免责声明确认       | 人类确认写入           | 提权解锁并原子覆写       | 提权解锁目标单文件并原子覆写           |
        | 提权解锁并原子覆写       | 提权取消或sudo失败     | 放弃草稿原锁未动         | 原文件保持强锁零破坏                   |
        | 提权解锁并原子覆写       | 写入IO失败             | 回滚自动重锁原文件       | 触发异常回滚重锁并核对原文件完整       |
        | 提权解锁并原子覆写       | 写入成功               | 立即重锁并复核锁态       | 施加 OS 强锁并调用 inspect 复核        |
        | 回滚自动重锁原文件       | 原文件已复锁           | [结束:取消或待人工恢复]  | 退出码 1 并报告写入失败                |
        | 立即重锁并复核锁态       | 重锁复核成功           | [结束:已安全重锁]        | 打印脱离工具可用的原生解锁命令         |
        | 立即重锁并复核锁态       | 重锁失败落入S4         | 高危告警并打印原生锁命令 | 标红已落盘但未加锁，打印单行原生锁命令 |
        | 高危告警并打印原生锁命令 | 待人类手动补锁         | [结束:取消或待人工恢复]  | 退出码 1，指引运行 theorem doctor      |

    @nodes
    场景大纲: 人类交互写入状态机节点说明
      例子:
        | 节点                     | 类型 | 执行方 | 人类说明                                                               |
        | [开始]                   |      | CLI    | 人类运行 theorem add / edit / remove / migrate                         |
        | TTY交互门禁检查          | 判断 | CLI    | 校验 stdin.isTTY && stdout.isTTY，无 --yes 绕过，阻断 Agent 脚本写入   |
        | 拒绝并输出升级提示       |      | CLI    | 明确告知 Agent 此为人类写入口，要求停工向人类汇报冲突                  |
        | 环境探针与预演           | 判断 | CLI    | 跑 probeLockCapability() 与 9 态诊断，提前暴露容器/WSL 限制            |
        | 报告S8并打印原生建议     |      | CLI    | 拒绝静默假锁，展示不支持原因与 --fallback-readonly / --print-commands  |
        | 副本编辑与向导录入       |      | 人类   | 使用 @inquirer/prompts 向导或临时副本 $EDITOR 编辑，原文件全程未解锁   |
        | 纯域YAML与ID校验         | 判断 | CLI    | 校验 YAML 语法、Zod 字段、文件名与 id 一致及跨文件 ID 唯一性           |
        | 放弃草稿原锁未动         |      | CLI    | 清理临时副本，磁盘原文件全程保持 S2 强锁零破坏                         |
        | Diff与免责声明确认       | 判断 | 人类   | 展示 Unified Diff、引用影响面、Git 遇锁说明与原生解锁命令后请人类确认  |
        | 提权解锁并原子覆写       | 判断 | CLI    | 毫秒级事务：提权解锁目标单文件并原子覆写（未确认前拓扑不可达）         |
        | 回滚自动重锁原文件       |      | CLI    | 写入失败时强制回滚重锁原文件并核对内容完好                             |
        | 立即重锁并复核锁态       | 判断 | CLI    | 写入后立刻重新加锁并调用 inspect() 二次确认强锁已生效                  |
        | 高危告警并打印原生锁命令 |      | CLI    | 内容已落盘但处于未锁态，退出码 1 并打印单行 sudo chattr/chflags/icacls |
        | [结束:已安全重锁]        |      | CLI    | 定理更新落盘且强锁验证通过，同时打印脱离工具可用的原生解锁命令         |
        | [结束:取消或待人工恢复]  |      | 人类   | 操作中止或需人类按指引补锁，建议运行 theorem doctor 核验               |

  @req:r191
  规则: Agent 定理冲突与写入门禁决策表
    系统与 Agent 在面对定理冲突或定理目录变更请求时 MUST 按下表决策，杜绝越权改写与静默绕过。

    @decision_table
    场景大纲: 定理冲突与写入判定
      例子:
        | 触发场景         | 规则级别 | 是否人类TTY | 处理动作                                       |
        | 实现与定理冲突   | hard     | 否          | Agent立刻停工并向人类输出冲突报告等待裁决      |
        | 实现与定理冲突   | advisory | 否          | 允许偏离但须在方案与报告中显式说明理由         |
        | 请求改写定理文件 | hard     | 否          | CLI与OS锁与门禁拒绝写入并提示人类亲自操作      |
        | 请求改写定理文件 | advisory | 否          | CLI与OS锁与门禁拒绝写入并提示人类亲自操作      |
        | 请求改写定理文件 | hard     | 是          | 进入人类副本事务流程经Diff与免责声明确认后重锁 |
        | 请求改写定理文件 | advisory | 是          | 进入人类副本事务流程经Diff与免责声明确认后重锁 |
