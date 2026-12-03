# language: zh-CN
# purpose: 定义 change finalize 与 archive 的任务门禁、合并前验证/反向检查、worktree 感知目标执行、就地收口与归档契约。

功能: change-archive

  @req:r15
  规则: finalize 合并与归档收口
    `change archive` MUST 以 squash(默认)或 ff 把特性分支合并到目标分支(into > base_branch > 默认分支),将 `changes/<id>`
    重命名为 `changes/archive/<YYYY-MM-DD>-<id>`,并以单条提交 `archive(sdd): <id>` 收口;finalize MUST 校验当前分支 ==
    binding.branch,不满足 MUST 在任何写入前报错退出(非默认分支由绑定语义保证,前代 r94 语义);合并冲突时 MUST best-effort:输出 WARNING
    与手工命令提示,仍完成归档改名与提交。

    场景: squash 收口
      假如 一个已完成 start 并在特性分支有新提交的临时仓库
      当 对其运行 change archive
      那么 目标分支获得单条 archive(sdd) 提交
      而且 changes 目录下只剩 archive 改名产物
      而且 特性分支上的变更内容出现在目标分支


    场景: finalize 非绑定分支零写入
      假如 一个已完成 start 并在特性分支有新提交的临时仓库
      当 切到另一分支后运行 change archive
      那么 报错含 "must run on the bound branch" 且目标分支无新提交
      而且 change 目录未被改名


    场景: finalize 合并冲突 best-effort
      假如 一个目标分支与特性分支修改同一文件同一行的已 start 临时仓库
      当 对其运行 change archive
      那么 输出含合并冲突 WARNING 与手工命令提示
      而且 目标分支获得 archive 提交
      而且 changes 目录下只剩 archive 改名产物

  @req:r39
  规则: change archive 独立收口
    `change archive` 是唯一收口,吸收原 finalize 的合并前校验、`--no-check`、`--no-commit`、harness 嵌套检查与目标 worktree 内执行。合并语义为 into > base_branch > 默认分支;method > config sdd.merge_method > squash;合并失败 best-effort 不回滚。MUST 要求绑定存在、当前在绑定分支、非默认分支且工作树干净,任一不满足 MUST 报错且零副作用。`--dry-run` MUST 仅输出改名计划。`change finalize` MUST NOT 存在。

    场景: archive 独立收口
      假如 一个已 start 且任务全勾的临时仓库
      当 运行 change archive
      那么 目标分支获得 archive(sdd) 提交且目录改名


    场景: change archive 遗留兼容旗标为 unknown option
      假如 一个已 start 且任务全勾的临时仓库
      当 运行 change archive 并附加遗留兼容旗标
      那么 报 unknown option 且归档未产生


    场景: archive 门禁与 dry-run
      假如 一个已 start 且任务全勾的临时仓库
      当 运行 change archive --dry-run
      那么 输出改名计划且目标分支无新提交且 change 目录未被改名
      当 弄脏工作树后运行 change archive
      那么 报错含 "requires a clean working tree" 且目标分支无新提交
      当 清理工作树并切到默认分支后运行 change archive
      那么 报错且目标分支无新提交

  @req:r40
  规则: change archive 任务门禁
    `change archive` MUST 在 tasks.md 存在未勾选任务时报错并列出全部未勾项(无条件阻断,strict_defer 不参与本门,其升级语义属 validate
    域);任务门判定 MUST 只有一处实现(core),CLI 仅负责呈现。`--force` MUST NOT 存在于该命令(未知选项,退出码 2),不得借它跳过任务门或 git 门。

    场景: archive 任务门禁
      假如 一个带未勾任务的已绑定 change 仓库
      当 运行 change archive
      那么 报错列出未勾任务且不产生归档
      当 运行 change archive --force
      那么 退出码为 2 且不产生归档

  @req:r79
  规则: change archive 任务门收口伪任务点名
    `change archive` 的任务门被拒(存在未勾选任务)时,若未勾项中存在去掉 `T<n>[a-z]?:`
    编号前缀后以收口动词开头(`/^(收口|归档|finalize\b|archive\b)/` 只匹配开头)的标题,MUST 在报错末尾追加与 validation WARNING
    同一文案常量的提示(含 `finalize is a pipeline step`),指明该任务是流水线步骤应从 tasks.md 移除;提示文案 MUST 与 validate 域单一定义、
    两处复用。tasks.md 存在时该任务门 MUST 要求全部任务已勾选,tasks.md 缺失 MUST NOT 阻断收口。

    场景: 任务门拒绝时点名收口伪任务
      假如 一个已完成 start 且 tasks.md 含未勾选任务「- [ ] T6: 收口——finalize」的临时仓库
      当 对其运行 change archive
      那么 报错列出未勾任务且含 "finalize is a pipeline step"
      而且 目标分支无新提交且 change 目录未被改名

  @req:r69
  规则: finalize/archive worktree 感知目标执行
    `change archive` MUST 在合并前以 `git worktree list --porcelain` 检测目标分支的持有
    worktree:目标被其他 worktree 持有且该 worktree 工作树干净时,MUST 以该 worktree 为执行根完成合并、归档改名与收口提交,输出 MUST 含
    `executed in target worktree <path>` 执行位置行;持有且工作树脏时 MUST 报错(错误信息 MUST 含该 worktree 路径与处置指引:清理该
    worktree 或手动执行合并)且零写入;目标由当前 worktree 自己持有或未被任何 worktree 持有时 MUST 保持现行行为;`--into` 优先序(into >
    base_branch > 默认分支)与合并语义 MUST 不变。

    场景: finalize 目标被干净 worktree 持有时原地执行
      假如 一个目标分支被其他干净 worktree 持有且已完成 start 并有特性提交的临时仓库
      当 对其运行 change archive
      那么 目标分支获得 archive 提交
      而且 输出含 "executed in target worktree"
      而且 持有 worktree 内完成归档改名与内容合并


    场景: finalize 目标被脏 worktree 持有时零写入报错
      假如 一个目标分支被其他脏 worktree 持有且已完成 start 并有特性提交的临时仓库
      当 对其运行 change archive
      那么 报错含持有 worktree 路径且目标分支无新提交


    场景: 目标未被其他 worktree 持有时保持现行行为
      假如 一个已完成 start 并在特性分支有新提交的临时仓库
      当 对其运行 change archive
      那么 输出不含 "executed in target worktree"
      而且 目标分支获得单条 archive(sdd) 提交

  @req:r81
  规则: 收口合并前执行 spec 验证命令
    在 change 的 `needs_specs_change` 不为 false 时,`change archive` 在任何合并或改名之前 MUST 处理验证命令
    `specs.check_command`(含经旧 `bdd.check_command` 兼容提升的等价配置):已配置(非空)时 MUST 在项目根执行该命令(与 validate 同一条),
    无论活规格是否含可执行场景;退出码非 0 或无法启动 MUST 以退出码 1 中止,输出含 `spec check failed`,且 MUST 不产生合并与改名。
    未配置 `specs.check_command` 时 MUST 跳过执行并输出 WARNING 引导配置(非阻断,正常收口)。环境变量 `LLMAN_SDD_HARNESS_ACTIVE=1`
    导致未执行时 MUST 以退出码 1 中止,输出含 `nested invocation`,且零写入;该跳过 MUST NOT 视为通过。`needs_specs_change: false`
    时 MUST NOT 要求执行验证命令,也 MUST NOT 因缺少命令而失败。`--no-check` MUST 跳过结构检查与验证命令,且标准错误 MUST 含
    `spec check skipped: --no-check`。`archive --force` MUST NOT 跳过上述验收判定。

    场景: finalize 在合并前跑通验收命令
      假如 一个已完成 start、活规格含可执行场景且 check_command 写标记文件并成功的临时仓库
      当 对其运行 change archive
      那么 标记文件恰有 1 行
      而且 目标分支获得单条 archive(sdd) 提交


    场景: 验收命令失败则不合并不改名
      假如 一个已完成 start、活规格含可执行场景且 check_command 以退出码 1 失败的临时仓库
      当 对其运行 change archive
      那么 报错含 "spec check failed" 且目标分支无新提交
      而且 change 目录未被改名


    场景: 未配置验证命令时跳过并引导收口
      假如 一个已完成 start、活规格含可执行场景且未配置 check_command 的临时仓库
      当 对其运行 change archive
      那么 标准错误含 "specs.check_command"
      而且 标准错误不含 "spec check skipped: --no-check"
      而且 目标分支获得单条 archive(sdd) 提交


    场景: 声明不改规格时不要求验收命令
      假如 一个已完成 start、needs_specs_change 为 false、活规格含可执行场景且未配置 check_command 的临时仓库
      当 对其运行 change archive
      那么 目标分支获得单条 archive(sdd) 提交


    场景: no-check 写明跳过验收并仍可收口
      假如 一个已完成 start、活规格含可执行场景且 check_command 以退出码 1 失败的临时仓库
      当 运行 change archive --no-check
      那么 标准错误含 "spec check skipped: --no-check"
      而且 目标分支获得单条 archive(sdd) 提交


    场景: 嵌套跳过不得当成通过
      假如 一个已完成 start、活规格含可执行场景且 check_command 写标记文件并成功的临时仓库
      当 在设置 LLMAN_SDD_HARNESS_ACTIVE=1 的环境下运行 change archive
      那么 报错含 "nested invocation" 且目标分支无新提交
      而且 标记文件不存在


    场景: archive 同样在合并前执行验收命令
      假如 一个已完成 start、活规格含可执行场景且 check_command 写标记文件并成功的临时仓库
      当 对其运行 change archive
      那么 标记文件恰有 1 行
      而且 目标分支获得单条 archive(sdd) 提交

  @req:r96
  规则: finalize/archive 就地收口
    change archive 与 change archive 解析出的合并目标等于绑定分支本身时 MUST 就地收口:跳过 switch 与合并(自合并恒为 no-op),经 warnings 通道输出含就地收口声明的提示行,归档改名与收口提交行为 MUST 与常规目标完全一致;r69 的目标优先序(into > base_branch > 默认分支)与合并语义 MUST 不变。

    场景: 就地收口跳过合并
      假如 一个已完成 start 并在特性分支有新提交的临时仓库
      当 对其运行 change archive --into sdd/demo-add-feature
      那么 输出含就地收口提示且特性分支获得单条 archive(sdd) 提交
      而且 changes 目录下只剩 archive 改名产物

  @req:r182
  规则: archive 合并前可选执行反向检查
    在 change 的 needs_specs_change 不为 false 时,change archive 在任何合并或改名之前、在 r81 的 check_command 处理之后,若配置了非空 specs.check_dangling_bdd_command MUST 在项目根执行该命令。退出码非 0 或无法启动 MUST 以退出码 1 中止,输出含 dangling bdd check failed,且 MUST 不产生合并与改名。未配置时 MUST 跳过且 MUST NOT 因此失败或 WARNING。needs_specs_change: false 与 --no-check MUST 跳过反向命令。LLMAN_SDD_HARNESS_ACTIVE=1 导致未执行时 MUST 以退出码 1 中止(nested invocation),零写入。

    场景: archive 合并前执行反向检查命令
      假如 一个已完成 start、活规格含可执行场景且 check_dangling_bdd_command 写反向标记文件并成功的临时仓库
      当 对其运行 change archive
      那么 反向标记文件恰有 1 行
      而且 目标分支获得单条 archive(sdd) 提交

    场景: 反向检查失败则不合并不改名
      假如 一个已完成 start、活规格含可执行场景且 check_dangling_bdd_command 以退出码 1 失败的临时仓库
      当 对其运行 change archive
      那么 报错含 "dangling bdd check failed" 且目标分支无新提交
      而且 change 目录未被改名

    场景: 不改规格时不执行反向检查命令
      假如 一个已完成 start、needs_specs_change 为 false、活规格含可执行场景且 check_dangling_bdd_command 写反向标记文件并成功的临时仓库
      当 对其运行 change archive
      那么 反向标记文件不存在
      而且 目标分支获得单条 archive(sdd) 提交

    场景: no-check 跳过反向检查并仍可收口
      假如 一个已完成 start、活规格含可执行场景且 check_dangling_bdd_command 以退出码 1 失败的临时仓库
      当 运行 change archive --no-check
      那么 标准错误含 "spec check skipped: --no-check"
      而且 目标分支获得单条 archive(sdd) 提交
