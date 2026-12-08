# language: zh-CN
# purpose: 定义 change archive 合入删盘、下游依赖自动剪枝、固定结构化提交模板、合并冲突原子回滚与 worktree 感知收口契约。

功能: change-archive

  @req:r15
  规则: change archive 合入删盘、自动剪枝、下游重栈与冲突原子回滚
    `change archive` MUST 以 squash(默认)或 ff 把特性分支合并到目标分支(into > base_branch > 默认分支),直接删除 `llmanspec/changes/<id>/`（不写入 `changes/archive/`）,自动从剩余活跃 change 的 `depends_on`/`blocks` 剪除 `<id>`,并以固定结构化 Git Trailer 模板（主题 `archive(sdd): <id>` 或 `archive(sdd): <id> — <title>`，附 `Change-Id`/`Title`/`Branch`/`Base`/`Specs`/`Reqs`/`Depends-On`/`Unblocked`）单条提交收口；提交后除非传 `--no-restack`，MUST 按 @req:r211 自动重栈下游栈式分支；分支清理策略 MUST 按合并方式区分：`squash` 模式默认保留原特性分支（便于审阅细粒度提交，传 `--delete-branch` 可显式清理），`ff` 模式默认清理未被引用的已合并特性分支（传 `--keep-branch` 可保留），且下游重栈冲突时 MUST 始终保活原特性分支；MUST 校验当前分支 == binding.branch,不满足 MUST 在任何写入前报错退出;合并冲突或无法 fast-forward 时 MUST 立即收集冲突文件清单、`git reset --merge` 原子回滚目标分支保持干净、保留 `llmanspec/changes/<id>/` 不删除、退出码非零并输出冲突现场与中文 `[hint] fix:` 指引。

    场景: squash 收口
      假如 一个已完成 start 并在特性分支有新提交的临时仓库
      当 对其运行 change archive
      那么 目标分支获得单条 archive(sdd) 提交
      而且 change 目录已自 changes 删除且无 archive 子目录
      而且 特性分支上的变更内容出现在目标分支

    场景: 收口自动剪枝下游活跃 depends_on
      假如 一个含活跃下游依赖的已 start 临时仓库
      当 对前置 change 运行 change archive
      那么 目标分支获得含结构化 trailer 的 archive(sdd) 提交
      而且 下游活跃 change 的 depends_on 已自动剪除前置 id

    场景: finalize 非绑定分支零写入
      假如 一个已完成 start 并在特性分支有新提交的临时仓库
      当 切到另一分支后运行 change archive
      那么 报错含 "must run on the bound branch" 且目标分支无新提交
      而且 change 目录未被删除

    场景: archive 合并冲突原子回滚并输出冲突现场与 hint
      假如 一个目标分支与特性分支修改同一文件同一行的已 start 临时仓库
      当 对其运行 change archive
      那么 报错且输出含冲突文件与修复 hint
      而且 目标分支无新提交且保持干净且 change 目录未被删除

    @flow
    场景大纲: change archive 合入删盘主流程
      例子:
        | 当前步骤       | 分支               | 下一步             | 执行方 | 验证      |
        | 门禁核验       | 守卫或校验门禁失败 | [结束:零写入中止]  | CLI    | @req:r40  |
        | 门禁核验       | 全部通过           | 合并特性分支       | CLI    | @req:r69  |
        | 合并特性分支   | 发生冲突或分叉     | [结束:零写入中止]  | CLI    | @req:r15  |
        | 合并特性分支   | 合并成功           | 删盘剪枝并提交     | CLI    | @req:r15  |
        | 删盘剪枝并提交 | 传--no-commit      | [结束:保留暂存态]  | CLI    | @req:r39  |
        | 删盘剪枝并提交 | 归档提交落盘       | 自动重栈下游       | CLI    | @req:r211 |
        | 自动重栈下游   | 重栈完成           | 清理原特性分支     | CLI    | @req:r211 |
        | 自动重栈下游   | 重栈有冲突         | [结束:合入删盘收口] | CLI    | @req:r211 |
        | 清理原特性分支 | 收口完成           | [结束:合入删盘收口] | CLI    | @req:r15  |

    @nodes
    场景大纲: change archive 主流程节点说明
      例子:
        | 节点               | 类型 | 引用                                 | 执行方 | 人类说明                                                                              |
        | 门禁核验           | 判断 |                                      | CLI    | 校验绑定/分支/洁净树/tasks 全勾、validate、定理改动门、check_command 与 dangling 检查  |
        | 合并特性分支       | 判断 |                                      | CLI    | 探测目标 worktree 洁净度并执行 squash/ff 合并；冲突时立即 git reset --merge 回滚保洁  |
        | 删盘剪枝并提交     | 判断 |                                      | CLI    | 删除 changes/<id>/、剪枝剩余活跃 change 依赖，并按固定 Git Trailer 模板落盘归档提交    |
        | 自动重栈下游       | 判断 | @req:r211#下游栈式分支自动重栈子流程 | CLI    | 归档提交后按拓扑序对 base_branch 指向原分支的下游栈执行 rebase --onto（--no-restack跳过） |
        | 清理原特性分支     |      |                                      | CLI    | squash 默认保留（--delete-branch 清理），ff 默认清理（--keep-branch 保留），冲突必保活 |
        | [结束:零写入中止]  |      |                                      | CLI    | 门禁未过或合并冲突已回滚，目标分支零提交且 change 目录完好保留                        |
        | [结束:保留暂存态]  |      |                                      | CLI    | --no-commit 模式下完成合并、删盘与剪枝并停在暂存态，输出手工提交指引                  |
        | [结束:合入删盘收口] |      |                                      | CLI    | 目标分支落盘单条结构化 archive(sdd) 提交，下游栈已重栈或保活原分支输出恢复指引        |

  @req:r39
  规则: change archive 独立收口
    `change archive` 是唯一收口,包含合并前校验、`--no-check`、`--no-commit`、`--keep-branch`、`--delete-branch`、`--no-restack`、harness 嵌套检查与目标 worktree 内执行。合并语义为 into > base_branch > 默认分支;method > config sdd.merge_method > squash;合并冲突原子回滚。MUST 要求绑定存在、当前在绑定分支、非默认分支且工作树干净,任一不满足 MUST 报错且零副作用。`--dry-run` MUST 仅输出收口、剪枝与拟重栈计划。`change finalize` MUST NOT 存在。

    场景: archive 独立收口
      假如 一个已 start 且任务全勾的临时仓库
      当 运行 change archive
      那么 目标分支获得 archive(sdd) 提交且 change 目录已删除


    场景: change archive 遗留兼容旗标为 unknown option
      假如 一个已 start 且任务全勾的临时仓库
      当 运行 change archive 并附加遗留兼容旗标
      那么 报 unknown option 且归档未产生


    场景: archive 门禁与 dry-run
      假如 一个已 start 且任务全勾的临时仓库
      当 运行 change archive --dry-run
      那么 输出收口计划且目标分支无新提交且 change 目录未被删除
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
      而且 目标分支无新提交且 change 目录未被删除

  @req:r69
  规则: finalize/archive worktree 感知目标执行
    `change archive` MUST 在合并前以 `git worktree list --porcelain` 检测目标分支的持有
    worktree:目标被其他 worktree 持有且该 worktree 工作树干净时,MUST 以该 worktree 为执行根完成合并、删盘、下游剪枝与收口提交,输出 MUST 含
    `executed in target worktree <path>` 执行位置行;持有且工作树脏时 MUST 报错(错误信息 MUST 含该 worktree 路径与处置指引:清理该
    worktree 或手动执行合并)且零写入;目标由当前 worktree 自己持有或未被任何 worktree 持有时 MUST 保持现行行为;`--into` 优先序(into >
    base_branch > 默认分支)与合并语义 MUST 不变。

    场景: finalize 目标被干净 worktree 持有时原地执行
      假如 一个目标分支被其他干净 worktree 持有且已完成 start 并有特性提交的临时仓库
      当 对其运行 change archive
      那么 目标分支获得 archive 提交
      而且 输出含 "executed in target worktree"
      而且 持有 worktree 内完成删盘收口与内容合并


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
    在 change 的 `needs_specs_change` 不为 false 时,`change archive` 在任何合并或删盘之前 MUST 处理验证命令
    `specs.check_command`(含经旧 `bdd.check_command` 兼容提升的等价配置):已配置(非空)时 MUST 在项目根执行该命令(与 validate 同一条),
    无论活规格是否含可执行场景;退出码非 0 或无法启动 MUST 以退出码 1 中止,输出含 `spec check failed`,且 MUST 不产生合并与删盘。
    未配置 `specs.check_command` 时 MUST 跳过执行并输出 WARNING 引导配置(非阻断,正常收口)。环境变量 `LLMAN_SDD_HARNESS_ACTIVE=1`
    导致未执行时 MUST 以退出码 1 中止,输出含 `nested invocation`,且零写入;该跳过 MUST NOT 视为通过。`needs_specs_change: false`
    时 MUST NOT 要求执行验证命令,也 MUST NOT 因缺少命令而失败。`--no-check` MUST 跳过结构检查与验证命令,且标准错误 MUST 含
    `spec check skipped: --no-check`。`archive --force` MUST NOT 跳过上述验收判定。

    场景: finalize 在合并前跑通验收命令
      假如 一个已完成 start、活规格含可执行场景且 check_command 写标记文件并成功的临时仓库
      当 对其运行 change archive
      那么 标记文件恰有 1 行
      而且 目标分支获得单条 archive(sdd) 提交


    场景: 验收命令失败则不合并不删盘
      假如 一个已完成 start、活规格含可执行场景且 check_command 以退出码 1 失败的临时仓库
      当 对其运行 change archive
      那么 报错含 "spec check failed" 且目标分支无新提交
      而且 change 目录未被删除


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
    `change archive` 解析出的合并目标等于绑定分支本身时 MUST 就地收口:跳过 switch 与合并(自合并恒为 no-op),经 warnings 通道输出含就地收口声明的提示行,删盘、下游剪枝与收口提交行为 MUST 与常规目标完全一致且保留当前分支;r69 的目标优先序(into > base_branch > 默认分支)与合并语义 MUST 不变。

    场景: 就地收口跳过合并
      假如 一个已完成 start 并在特性分支有新提交的临时仓库
      当 对其运行 change archive --into sdd/demo-add-feature
      那么 输出含就地收口提示且特性分支获得单条 archive(sdd) 提交
      而且 change 目录已自 changes 删除且无 archive 子目录

  @req:r182
  规则: archive 合并前可选执行反向检查
    在 change 的 needs_specs_change 不为 false 时,change archive 在任何合并或删盘之前、在 r81 的 check_command 处理之后,若配置了非空 specs.check_dangling_bdd_command MUST 在项目根执行该命令。退出码非 0 或无法启动 MUST 以退出码 1 中止,输出含 dangling bdd check failed,且 MUST 不产生合并与删盘。未配置时 MUST 跳过且 MUST NOT 因此失败或 WARNING。needs_specs_change: false 与 --no-check MUST 跳过反向命令。LLMAN_SDD_HARNESS_ACTIVE=1 导致未执行时 MUST 以退出码 1 中止(nested invocation),零写入。

    场景: archive 合并前执行反向检查命令
      假如 一个已完成 start、活规格含可执行场景且 check_dangling_bdd_command 写反向标记文件并成功的临时仓库
      当 对其运行 change archive
      那么 反向标记文件恰有 1 行
      而且 目标分支获得单条 archive(sdd) 提交

    场景: 反向检查失败则不合并不删盘
      假如 一个已完成 start、活规格含可执行场景且 check_dangling_bdd_command 以退出码 1 失败的临时仓库
      当 对其运行 change archive
      那么 报错含 "dangling bdd check failed" 且目标分支无新提交
      而且 change 目录未被删除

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

  @req:r211
  规则: 下游栈式分支自动重栈、独立 change restack 与分支清理防膨胀策略
    `change archive` 完成归档提交后，除非传入 `--no-restack` 或 `--no-commit`，MUST 在清理原特性分支前按拓扑序扫描所有 `base_branch` 指向该原分支的直接下游活跃栈式分支及其递归后代（跨已挂载 worktree 与本地分支），记录原分支归档前 SHA 并以 `merge-base(oldParentSha, childBranch)` 定位真实分叉边界后依次以 `git rebase --onto <newBase> <forkBoundary> <childBranch>` 执行无虚假冲突重栈（兼容上游在子分支分叉后继续追加提交并以 squash 归档的场景）；直接子代重栈成功后 MUST 将 `base_branch` 更新为归档目标、刷新 `base_sha` 并幂等剪枝 `depends_on`/`blocks` 中的已归档 id，传递后代仅刷新 `base_sha`；写回元数据提交时 MUST 采用栈顶复用策略——仅当分支栈顶独有提交主题以 `chore(sdd): restack ` 开头时就地 `--amend`，否则新增 1 条 `chore(sdd): restack <id> onto <newBase>`，保证任意活跃分支上至多存在 1 条 restack 元数据提交；任意节点重栈遇冲突时 MUST 立即执行 `git rebase --abort` 原子回滚保洁、跳过其更深层后代、绝不回滚已完成的归档提交，并输出冲突现场与中文 `[hint] fix:`；若目标分支被脏 worktree 持有则跳过并告警；CLI MUST 同时提供独立命令 `change restack [id]`（支持 `--onto <branch>` 与 `--dry-run`），支持手动重栈单条或整棵栈。

    @flow
    场景大纲: 下游栈式分支自动重栈子流程
      例子:
        | 当前步骤           | 分支                     | 下一步             | 执行方 | 验证      |
        | 发现下游栈式树     | 无下游或传--no-restack   | [结束:重栈完成]    | CLI    | @req:r211 |
        | 发现下游栈式树     | 存在下游栈式节点         | 检查目标worktree   | CLI    | @req:r211 |
        | 检查目标worktree   | 持有worktree脏           | 跳过该子树并告警   | CLI    | @req:r211 |
        | 检查目标worktree   | 干净或无挂载worktree     | 执行rebase--onto   | CLI    | @req:r211 |
        | 执行rebase--onto   | 发生冲突                 | 原子abort并跳过子树 | CLI    | @req:r211 |
        | 执行rebase--onto   | 重栈成功                 | 更新绑定并复用提交 | CLI    | @req:r211 |
        | 更新绑定并复用提交 | 仍有未处理下游节点       | 检查目标worktree   | CLI    | @req:r211 |
        | 更新绑定并复用提交 | 全部无冲突完成           | [结束:重栈完成]    | CLI    | @req:r211 |
        | 跳过该子树并告警   | 汇总存在跳过或冲突       | [结束:重栈有冲突]  | CLI    | @req:r211 |
        | 原子abort并跳过子树 | 汇总存在冲突             | [结束:重栈有冲突]  | CLI    | @req:r211 |

    @nodes
    场景大纲: 下游栈式分支自动重栈节点说明
      例子:
        | 节点               | 类型 | 引用 | 执行方 | 人类说明                                                                    |
        | 发现下游栈式树     | 判断 |      | CLI    | 扫描关联 worktree 与本地分支，沿 base_branch 链构建待重栈拓扑队列           |
        | 检查目标worktree   | 判断 |      | CLI    | 若子分支被其他 worktree 持有且存在未提交改动则跳过其子树，保护人类工作现场  |
        | 执行rebase--onto   | 判断 |      | CLI    | 以 merge-base(oldParentSha, child) 定位真实分叉边界搬移子分支独有提交，规避前驱追加提交后 squash 归档引发的虚假冲突 |
        | 原子abort并跳过子树 |      |      | CLI    | 立即 git rebase --abort 保洁，跳过其深层后代并保留原上游分支以维持精确边界   |
        | 更新绑定并复用提交 | 判断 |      | CLI    | 刷新 base_branch/base_sha 并幂等剪枝依赖；栈顶已是 restack 提交时就地 amend |
        | 跳过该子树并告警   |      |      | CLI    | 记录 skippedDirty 并在最终报告指引清理后执行 change restack                 |
        | [结束:重栈完成]    |      |      | CLI    | 全部下游节点重栈成功或无须重栈，允许按策略决定是否清理原上游分支            |
        | [结束:重栈有冲突]  |      |      | CLI    | 存在冲突已回滚或脏 worktree 跳过，保活原上游分支并输出中文 [hint] fix:      |

    场景: archive 自动递归重栈多级下游且栈顶复用防止提交膨胀
      假如 一个含三级栈式依赖 A -> B -> C 的临时仓库且均已 start 并各有提交
      当 依次对 A 与 B 运行 change archive
      那么 A 归档后 B 重栈到默认分支且 C 重栈到新 B，且 A 的特性分支在 squash 下默认保留
      而且 B 归档后 C 重栈到默认分支且 C 上至多只有 1 条 restack 元数据提交

    场景: archive 下游重栈冲突原子回滚并保留原特性分支与输出 hint
      假如 一个上游 A 与下游栈式 B 修改同一行且 A 归档前目标分支产生冲突变更的栈式临时仓库
      当 对 A 运行 change archive --delete-branch
      那么 A 归档成功提交到目标分支且 B 冲突已原子回滚保洁
      而且 A 的原特性分支被保活且输出含 restack 冲突与中文修复 hint

    场景: 独立 change restack 支持 dry-run 与手动重栈
      假如 一个已栈式启动 B 且上游主线已前进的临时仓库
      当 对 B 运行 change restack --dry-run
      那么 输出重栈预演计划且分支提交未变
      当 对 B 运行 change restack --onto main
      那么 B 成功重栈到 main 且 frontmatter base_branch 更新为 main
