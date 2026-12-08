# language: zh-CN
# purpose: 定义 change 创建派生、模板渲染、默认分支 local-first 解析、分支绑定门、attach 推导与 worktree 分叉契约。

功能: change-branching

  @req:r14
  规则: 分支绑定门
    `change start` MUST 要求干净工作树。当前在默认分支时创建 `<branch_prefix><id>` 分支(默认前缀 sdd/)并绑定;当前在其他本地分支且尚未绑定时绑定当前分支,不得另建 `sdd/<id>`。已绑定且未给 `--force` MUST 拒绝。branch/base_branch/base_sha 三键以注释保留方式写入 proposal.md frontmatter;不满足门条件 MUST 报错且不产生任何变更。

    场景: start 全链路
      假如 一个已提交的临时 git 仓库含 change "demo-add-feature" 的 proposal
      当 对其运行 change start
      那么 分支 sdd/demo-add-feature 被创建且被检出
      而且 frontmatter 含 branch 与 base_branch
      而且 frontmatter base_sha 等于默认分支与新分支的 merge-base


    场景: start 门失败零写入
      假如 一个已提交的临时 git 仓库含 change "demo-dirty" 的 proposal
      当 弄脏工作树后对其运行 change start
      那么 报错含 "requires a clean working tree" 且未创建分支 sdd/demo-dirty
      而且 proposal 内容未变


    场景: start 在非默认分支绑定当前分支
      假如 一个已提交的临时 git 仓库切到非默认分支且含已提交 change 的 proposal
      当 在非默认分支对其运行 change start
      那么 绑定写入当前分支且未创建 sdd 分支

  @req:r16
  规则: 默认分支 local-first 解析
    默认分支 MUST 依次取 init.defaultBranch 配置值(仅当其为存在的本地分支时采信)→ main → master → origin/HEAD →
    origin/* 的第一个可用者;五者皆缺 MUST 报错。

    场景: 默认分支解析顺序与皆缺报错
      假如 一个默认分支布局为 main+master 的临时仓库
      当 运行 change start
      那么 base_branch 记录为 main
      假如 一个默认分支布局为 master-only 的临时仓库
      当 运行 change start
      那么 base_branch 记录为 master
      假如 一个默认分支布局为 origin-head 的临时仓库
      当 运行 change start
      那么 base_branch 记录为 devel
      假如 一个默认分支布局为 origin-branch 的临时仓库
      当 运行 change start
      那么 base_branch 记录为 zside
      假如 一个默认分支布局为 none 的临时仓库
      当 运行 change start
      那么 报错提示缺少默认分支

    场景: init.defaultBranch 偏好破 main+master 平局
      假如 一个默认分支布局为 main+master-pref 的临时仓库
      当 运行 change start
      那么 base_branch 记录为 master

  @req:r31
  规则: start 按检出分流
    在默认分支上 `change start` MUST 创建并绑定 `sdd/<id>`,不得把 change 绑到默认分支本身。在其他本地分支上 MUST 绑定当前分支。detached HEAD MUST 报错且不写绑定。

    场景: 默认分支创建 sdd 分支
      假如 一个已提交的临时 git 仓库含 change "demo-attach" 的 proposal
      当 在默认分支上对其运行 change start
      那么 默认分支上 start 创建 sdd 分支

    场景: 特性分支绑定当前分支
      假如 一个已提交的临时 git 仓库切到 feat/attach 分支且含 change "demo-bind" 的 proposal
      当 对其运行 change start
      那么 attach 绑定写入当前分支

    场景: detached HEAD 被拒
      假如 一个已提交的临时 git 仓库含 change "demo-attach2" 的 proposal
      当 在 detached HEAD 上对其运行 change start
      那么 报错含 "refuses a detached HEAD" 且不写绑定

  @req:r36
  规则: change new --dry-run 派生预览
    `change new --from <描述> --dry-run` MUST 仅输出将派生的 change id 并成功退出,MUST NOT 创建任何文件;`<id>` 与 `--from`
    的互斥规则 MUST NOT 因 `--dry-run` 改变。

    场景: dry-run 零副作用
      假如 一个已初始化的临时 llmanspec 工作区
      当 运行 change new --from "port the importer" --dry-run
      那么 输出派生 id 且不创建 changes 目录


    场景: dry-run 不改变 id 与 --from 互斥
      假如 一个已初始化的临时 llmanspec 工作区
      当 同时给出 id 与 --from 并带 --dry-run 运行 change new
      那么 报错且不创建 changes 目录

  @req:r44
  规则: change new/attach 兼容 flag
    `change new` MUST 支持 `--force`(覆盖已存在 proposal,前代文案
    `change proposal already exists: ... (pass --force to overwrite)`)与 `--verb <V>`(前代语义:显式覆盖
    verb,无显式时按描述自动识别 add/update/remove/refactor/fix 动词前缀,subject 为剥离该动词前缀后的描述主体);`change start` MUST
    支持 `--force`(已绑定 change 重绑到当前分支)与 `--base <branch>`(显式记录 fork 源分支,该分支 MUST 存在且 MUST NOT 等于当前分支)。

    场景: attach 重绑与显式 base
      假如 一个已 attach 的 feature 分支仓库
      当 无 force 再次运行 change start
      那么 报错提示已绑定
      当 带 --force --base main 运行 change start
      那么 重绑成功且 base_branch 记录为 main


    场景: change new 覆盖与显式 verb
      假如 一个已初始化的临时 llmanspec 工作区
      当 对已存在的 change id 运行 change new
      那么 报错含 "pass --force to overwrite" 且原 proposal 未变
      当 带 --force 再次运行 change new
      那么 proposal 被覆盖为骨架
      当 运行 change new --from "the importer" --verb fix --dry-run
      那么 派生 id 以 "fix-" 开头


    场景: attach 显式 base 校验
      假如 一个已切到特性分支且已提交 change 的临时仓库(无绑定)
      当 对其运行 change start --base ghost
      那么 attach 报错含 "does not exist" 且不写绑定
      当 对其运行 change start --base topic/base
      那么 attach 报错含 "--base must differ" 且不写绑定

  @req:r45
  规则: start 前缀与 archive 校验/收口的取值序
    `change start` 分支前缀 MUST 依次取 CLI `--branch-prefix`、config `sdd.branch_prefix`、缺省
    `sdd/`;`change archive` MUST 在合并前执行一次 specs 与 change 文档校验 sweep,失败 MUST 中止且不产生合并与删盘,`--no-check`
    MUST 跳过该 sweep;合并方式 MUST 依次取 `--method`、config `sdd.merge_method`、缺省 squash;`--no-commit` MUST
    完成合并、删盘与剪枝但跳过自动提交并输出手工收尾指引。收口 MUST 另过收口门(与 `show` 的 `specs-landed`/`tasks-done` 判据同源复用):
    MUST 要求 `specsLanded || !needsSpecsChange`,tasks.md 存在时 MUST 要求全部任务已勾选,MUST NOT 要求 design.md
    存在;门不过时 MUST 中止且零写入。

    场景: finalize no-commit 收口
      假如 一个已完成 start 并在特性分支有新提交的临时仓库
      当 运行 change archive --no-commit
      那么 目录删盘完成且工作区留有未提交改动


    场景: start 前缀取值序
      假如 一个已提交的临时 git 仓库含 change "demo-prefix" 的 proposal 且 config sdd.branch_prefix 为 "cfg/"
      当 对其运行 change start
      那么 分支 cfg/demo-prefix 被创建且被检出
      当 回到默认分支并以 --branch-prefix "cli/" 对新 change "demo-prefix2" 运行 change start
      那么 分支 cli/demo-prefix2 被创建且被检出


    场景: finalize 预合并校验 sweep
      假如 一个已完成 start 并在特性分支有新提交且 live specs 含种子缺陷的临时仓库
      当 对其运行 change archive
      那么 报错含 "validation sweep failed" 且目标分支无新提交
      而且 change 目录未被删除
      当 运行 change archive --no-check
      那么 目标分支获得单条 archive(sdd) 提交


    场景: 合并方式取值序
      假如 一个已完成 start 并在特性分支有两个新提交且 config sdd.merge_method 为 "ff" 的临时仓库
      当 对其运行 change archive
      那么 目标分支包含特性分支的两个原始提交
      当 以 --method bogus 运行 change archive
      那么 报错含 "invalid --method"

  @req:r60
  规则: change_id template 渲染
    config `change_id.template` 存在时,`change new --from` 的 id MUST 由模板渲染生成(nunjucks Strict:未定义变量引用 MUST
    报错);内置变量 MUST 为 llman_sdd_unique_id(全 worktree 并集勘察范围已用号的 max+1(空集为一),与 `change next-id` 消费
    同一收集器)、verb(--verb 显式覆盖或按五动词表自动识别,描述无动词且模板引用 {{ verb }}
    时 MUST 报 unprovided variable)、subject(描述派生 id 剥离检测到的动词前缀)与 date(YYYY-MM-DD);渲染 id 派生遵循前代纯 slug
    语义(无动词强制);未配置 template 时 MUST 保持启发式派生不变。

    场景: template 渲染派生 id
      假如 一个配置了 change_id.template 的临时仓库
      当 运行 change new --from 并带 --verb
      那么 派生 id 由模板渲染生成


    场景: template 未定义变量报错
      假如 一个 change_id.template 引用未定义变量 "{{ nope }}" 的临时仓库
      当 运行 change new --from "add thing" --dry-run
      那么 报错含 "nope" 且不创建 changes 目录
      当 把 template 改为引用 "{{ verb }}" 后以无动词描述 "the thing" 运行 change new --from --dry-run
      那么 报错含 "verb"

    场景: 模板变量与 change next-id 消费同一收集器
      假如 一个配置模板且主树含 c1 与链接 worktree 含 c50 的临时仓库
      当 运行 change next-id --json
      那么 maxNumber 为 50 且 nextNumber 为 51
      当 运行 change new --from "port the importer" --dry-run
      那么 派生 id 以 "c51-" 开头

  @req:r68
  规则: start 分叉保真与 worktree 模式
    `change start` MUST 支持 `--base <branch>` 显式记录分叉源:base_branch MUST 记录该分支,该分支 MUST 存在且 MUST NOT
    等于新建分支;`--base` 或 `--worktree` 给定时 MUST 豁免「当前在默认分支」门(干净树门保持)。`change start` MUST 支持
    `--worktree`:MUST NOT 切换当前检出,而 MUST 在 `sdd.worktree_root`(缺省为仓库根的父目录,相对路径按仓库根解析)下以
    `worktree_naming`(id → 分支 `/` 换 `-`;hash → base32(sha256(change_id))[:8];缺省 id)命名的目录创建 worktree
    并在其中检出新分支,当前 checkout MUST 保持原分支,输出 MUST 含 worktree 路径;分叉源判定 MUST 依次取 --base 显式
    > 当前分支(如实记录,可为非默认分支) > 默认分支解析;分支或 worktree 路径已存在 MUST 报错且零写入;无旗标经典路径行为 MUST 逐字节保持(前代 parity)。
    `--worktree` 模式下 binding(branch/base_branch/base_sha)MUST 写入新 worktree 内的 proposal.md,发起检出 MUST
    字节不变(工作树保持干净);新 worktree 内 proposal 不存在(未提交)MUST 报错,并 MUST 移除已创建的 worktree 与分支。

    场景: start --worktree 建树不劫持检出
      假如 一个已提交的临时 git 仓库切到 feature/src 分支且含 change "demo-wt" 的 proposal
      当 对其运行 change start --worktree
      那么 当前检出保持 feature/src
      而且 worktree 目录存在且检出 sdd/demo-wt
      而且 worktree 内 frontmatter 含 branch sdd/demo-wt 且 base_branch 记录 feature/src
      而且 发起检出工作树干净且 proposal 未变


    场景: 子根实例上 start --worktree 绑定落在该 worktree 的子根实例
      假如 一个根与子根双实例且子根含未绑定 change 的临时仓库
      当 在子包源码子目录运行 change start 该 change --worktree
      那么 绑定写入新 worktree 的子根实例 proposal 且发起检出逐字节不变

    场景: start --worktree 目标路径已存在零写入
      假如 一个已提交的临时 git 仓库切到 feature/src 分支且含 change "demo-wt2" 的 proposal
      当 预先创建其 worktree 目标目录后运行 change start --worktree
      那么 报错含 "worktree path already exists" 且未创建分支 sdd/demo-wt2
      而且 git worktree 条目数不变


    场景: start 在当前分支上用 --base 记录分叉源
      假如 一个已提交的临时 git 仓库切到 feature/src 分支且含 change "demo-fork" 的 proposal
      当 对其运行 change start --base main
      那么 当前分支保持 feature/src
      而且 frontmatter base_branch 记录 main

  @req:r95
  规则: attach 分叉源运行时推导与偏离警告
    change start 缺省记录的 base_branch MUST 按运行时信号推导,优先序 MUST 为 --base 显式 > git config branch.<当前分支>.base(值 MUST 为存在的本地分支,非法值作废该信号)> 本地 upstream(branch.<当前分支>.remote = ".",@{upstream} 解析为 refs/heads/* 且不等于绑定分支)> 默认分支解析;信号皆不可推导时 MUST 回退默认分支并 MUST NOT 输出偏离警告。推导结果不等于默认分支时 CLI MUST 向标准错误输出 WARNING,内容 MUST 含解析到的分支、信号来源与 --base 覆盖提示,非交互模式同样输出。change start 以 --base 或 --worktree 记录非默认分叉源时 MUST 输出同一警告(r68 记录语义不变)。--base(start/attach 同语义)MUST 仅接受本地分支:refs/remotes/* 形态 MUST 报错并提示改用本地分支名。

    场景: attach 按 branch.<name>.base 推导
      假如 一个已提交的临时 git 仓库切到 topic 分支且含 change "demo-cfg" 的 proposal
      假如 topic 分支配置 branch.<name>.base 为 feature/src
      当 对其运行 change start
      那么 attach 后 frontmatter base_branch 记录 feature/src
      而且 标准错误含偏离 WARNING 且来源为 branch.<name>.base

    场景: attach 按本地 upstream 推导
      假如 一个已提交的临时 git 仓库切到 topic 分支且含 change "demo-up" 的 proposal
      假如 topic 分支以 set-upstream-to 跟踪本地分支 feature/src
      当 对其运行 change start
      那么 attach 后 frontmatter base_branch 记录 feature/src
      而且 标准错误含偏离 WARNING 且来源为 local upstream

    场景: attach 无信号回退默认且不告警
      假如 一个已提交的临时 git 仓库切到 topic 分支且含 change "demo-plain" 的 proposal
      当 对其运行 change start
      那么 attach 后 frontmatter base_branch 记录 main
      而且 标准错误不含偏离 WARNING

    场景: remote-tracking upstream 不作为分叉源
      假如 一个已提交的临时 git 仓库切到 topic 分支且含 change "demo-rt" 的 proposal
      假如 topic 分支的 upstream 为 remote-tracking 引用 origin/topic
      当 对其运行 change start
      那么 attach 后 frontmatter base_branch 记录 main
      而且 标准错误不含偏离 WARNING

    场景: --base 仅接受本地分支
      假如 一个已切到特性分支且已提交 change 的临时仓库(无绑定)
      当 对其运行 change start --base origin/main
      那么 attach 报错含 "must name a local branch" 且不写绑定

    场景: start --base 记录非默认分叉源时输出偏离警告
      假如 一个已提交的临时 git 仓库切到 topic 分支且含 change "demo-warn" 的 proposal
      假如 topic 之外存在本地分支 feature/src
      当 对其运行 change start --base feature/src
      那么 frontmatter base_branch 记录 feature/src
      而且 标准错误含偏离 WARNING 且来源为 --base

  @req:r210
  规则: change start 自动栈式前驱检测、--no-stack 与 --dry-run
    `change start <id>` 在默认分支、`--worktree` 模式或当前分支已被其他活跃 change 绑定时，若未显式提供 `--base` 且未提供 `--no-stack`，MUST 自动探测 `depends_on` 中已绑定活跃本地分支的前驱集合（跨当前树、关联 worktree 与本地分支探测，零远端依赖、`--depth=1` 安全）：命中唯一前驱 `P` 时 MUST 自动从其绑定分支分叉创建新分支并将 `base_branch` 记为 `P` 的分支，且当父分支尚未包含当前 `HEAD` 下的 `changes/<id>/` 时 MUST 自动携带该草案目录再写绑定；仅当位于未绑定任何活跃 change 的手工特性分支且非 `--worktree` 时沿用 attach 绑定当前分支；命中两个及以上已绑定活跃前驱（菱形多前驱）时 MUST 零写入拒绝并输出中文 `[hint] fix:`；前驱均未绑定时回退默认基线并在 stderr 提示非阻断 WARNING；`--no-stack` MUST 跳过前驱栈探测；`--dry-run` MUST 仅输出基线解析、栈式父节点与同级并发 specs 提示且零写入。

    @state
    场景大纲: change 栈式生命周期主图
      例子:
        | 当前   | 触发         | 目标          | 动作                     | 执行方 |
        | 草案   | 已绑定就绪   | 开发中        | change start 绑定特性分支 | CLI    |
        | 草案   | 零写入中止   | 草案          | 守卫未过、菱形拒或dry-run | CLI    |
        | 开发中 | 上游重栈冲突 | 待重栈        | rebase --abort回滚保洁   | CLI    |
        | 开发中 | 合入删盘收口 | [结束:已归档] | change archive 合并删盘  | CLI    |
        | 开发中 | 零写入中止   | 开发中        | 归档门禁未过或冲突回滚   | CLI    |
        | 开发中 | 保留暂存态   | 开发中        | --no-commit 停在暂存态   | CLI    |
        | 待重栈 | 重栈完成     | 开发中        | change restack 刷新基线  | 人类   |
        | 待重栈 | 重栈有冲突   | 待重栈        | 仍存冲突保洁等待修复     | CLI    |

    @nodes
    场景大纲: change 栈式生命周期主图节点说明
      例子:
        | 节点          | 类型 | 引用                                           | 执行方 | 人类说明                                                             |
        | 草案          |      | @req:r210#"change start 自动栈式基线决策流"    | CLI    | 轻量备忘态（仅 proposal.md，零分支）；执行 change start 进入基线决策 |
        | 开发中        |      | @req:r15#"change archive 合入删盘主流程"       | 人类   | 已绑定特性分支（独立或栈式）；可先改 specs 在 Studio 预览，完工归档  |
        | 待重栈        |      | @req:r211#下游栈式分支自动重栈子流程           | CLI    | 上游归档重栈遇冲突已自动回滚保洁，修复冲突后执行 change restack 恢复 |
        | [结束:已归档] |      |                                                | CLI    | 已通过全量门禁与独立裁判合入目标分支、删盘剪枝并按需重栈下游         |

    @flow
    场景大纲: change start 自动栈式基线决策流
      例子:
        | 当前步骤     | 分支                     | 下一步            | 执行方 | 验证      |
        | 前置守卫校验 | 不合格                   | [结束:零写入中止] | CLI    | @req:r14  |
        | 前置守卫校验 | 通过                     | 检出模式判定      | CLI    | @req:r31  |
        | 检出模式判定 | 非worktree且在未绑定手工分支 | [结束:已绑定就绪] | CLI    | @req:r95  |
        | 检出模式判定 | 默认分支或已绑分支或worktree | 解析基线与前驱栈  | CLI    | @req:r210 |
        | 解析基线与前驱栈 | 命中菱形多前驱           | [结束:零写入中止] | CLI    | @req:r210 |
        | 解析基线与前驱栈 | 解析出唯一基线           | 同级并发specs预检 | CLI    | @req:r212 |
        | 同级并发specs预检 | 传--dry-run              | [结束:零写入中止] | CLI    | @req:r210 |
        | 同级并发specs预检 | 正常执行                 | 创建分支并写入绑定 | CLI    | @req:r210 |
        | 创建分支并写入绑定 | 完成                     | [结束:已绑定就绪] | CLI    | @req:r68  |

    @nodes
    场景大纲: change start 基线决策流节点说明
      例子:
        | 节点               | 类型 | 引用 | 执行方 | 人类说明                                                                    |
        | 前置守卫校验       | 判断 |      | CLI    | 校验 proposal 存在、工作树干净、非 detached HEAD 且未重复绑定（或传 --force） |
        | 检出模式判定       | 判断 |      | CLI    | 非 --worktree 且在未绑定其他 change 的手工特性分支时走 attach；若当前分支已绑定另一活跃 change 则进入新建与自动栈式分叉 |
        | 解析基线与前驱栈   | 判断 |      | CLI    | 优先级：--base > --no-stack > 自动探测 depends_on 已绑定活跃前驱            |
        | 同级并发specs预检  | 判断 |      | CLI    | 若同级活跃兄弟分支已改 specs/*.feature，输出非阻断提醒；--dry-run 仅预演    |
        | 创建分支并写入绑定 |      |      | CLI    | 从目标基线建分支/worktree；父分支缺 changes/<id>/ 时自 HEAD 自动携带后写绑定 |
        | [结束:零写入中止]  |      |      | CLI    | 守卫失败、菱形多前驱拒绝或 --dry-run 预演，均保持零写入退出                 |
        | [结束:已绑定就绪]  |      |      | CLI    | 分支或 worktree 就绪，Studio 打开后自动以 base_branch 做增量规格对比        |

    @decision_table
    场景大纲: change start 基线与栈式分流矩阵
      例子:
        | 显式base | 显式no-stack | 已绑活跃前驱数 | 存在未绑draft前驱 | 解析结果           | 行为与提示                           |
        | 有       | 任意         | 任意           | 任意              | 采用显式base       | 校验本地分支，非默认输出偏离WARNING  |
        | 无       | 有           | 任意           | 任意              | 默认或worktree基线 | 跳过自动前驱栈探测                   |
        | 无       | 无           | 0              | 否                | 默认或worktree基线 | 与经典路径一致                       |
        | 无       | 无           | 0              | 是                | 默认或worktree基线 | stderr输出非阻断前驱未绑定WARNING    |
        | 无       | 无           | 1              | 任意              | 栈式分叉自前驱分支 | 写base_branch为前驱分支并按需携草案  |
        | 无       | 无           | >=2            | 任意              | 零写入拒绝         | 输出冲突前驱列表与中文[hint] fix:    |

    场景: 单前驱已绑定时 change start 自动栈式分叉并携带草案
      假如 一个已提交并已完成前置 change "dep-a" start 的临时仓库，以及依赖 "dep-a" 的新草案 "dep-b"
      当 在默认分支运行 change start dep-b
      那么 分支 sdd/dep-b 从 sdd/dep-a 分叉且 frontmatter base_branch 记录为 sdd/dep-a
      而且 sdd/dep-b 包含 dep-b 的 proposal 绑定

    场景: 菱形多前驱已绑定时 change start 零写入拒绝且 --no-stack 可跳过
      假如 一个已绑定两个活跃前驱 "dep-a" 与 "dep-b" 且含菱形依赖草案 "dep-c" 的临时仓库
      当 在默认分支运行 change start dep-c
      那么 报错提示菱形多前驱冲突且未创建分支 sdd/dep-c
      当 运行 change start dep-c --no-stack
      那么 分支 sdd/dep-c 从默认分支创建且 base_branch 为默认分支

    场景: change start --dry-run 预演栈式解析且零写入
      假如 一个已提交并已完成前置 change "dep-a" start 的临时仓库，以及依赖 "dep-a" 的新草案 "dep-b"
      当 在默认分支运行 change start dep-b --dry-run
      那么 输出含栈式基线 sdd/dep-a 且未创建分支 sdd/dep-b
