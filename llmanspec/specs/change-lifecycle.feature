# language: zh-CN
# purpose: 定义 change 生命周期的 git-native 合同:分支绑定、frontmatter、finalize 合并与归档收口。

功能: change-lifecycle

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

  @req:r34
  规则: stage 单调推断规则
    change stage MUST 只由三样东西推断,并且 MUST NOT 写入任何文件:有 design.md 且有 tasks.md 且 proposal 已绑定分支时为 full;
    有 design.md 且有 tasks.md 时为 planned;仅有 design.md 时为 designed;其余为 draft。
    分支绑定指 proposal frontmatter 同时具有 branch、base_branch、base_sha。只有 tasks.md、只有绑定、或绑定了但没有 design.md,都仍是 draft。
    有 design.md 和绑定但没有 tasks.md 时仍是 designed。

    场景: tasks-only 判 draft
      假如 一个只有 proposal 与 tasks 的 change 工作区
      当 运行 list --json
      那么 该 change 的 stage 为 draft


    场景: stage 单调推断全阶段
      假如 一个含仅 proposal、含 design、含 design 与 tasks、已绑定四种形态 change 的临时仓库
      当 运行 list --json
      那么 四个 change 的 stage 依次为 draft、designed、planned、full
      而且 各 proposal 均不含 stage 字段


    场景大纲: 文件组合推断 stage
      假如 一个设计文件 "<design>"、任务文件 "<tasks>"、分支绑定 "<binding>" 的 change
      当 运行 list --json
      那么 文件组合推断的 stage 为 "<stage>"

      例子:
        | design | tasks | binding | stage    |
        | 无     | 无    | 无      | draft    |
        | 有     | 无    | 无      | designed |
        | 无     | 有    | 无      | draft    |
        | 有     | 有    | 无      | planned  |
        | 有     | 有    | 有      | full     |
        | 有     | 无    | 有      | designed |
        | 无     | 有    | 有      | draft    |
        | 无     | 无    | 有      | draft    |

  @req:r35
  规则: next-id 数字编号计数
    `change next-id` MUST 无参数执行,递归扫描 `llmanspec/` 全树目录名(任意深度,跳过符号链接与点目录)提取编号:内置启发式 MUST 取 token 边界上的
    `c<数字>` 串(大小写不敏感,匹配 c2790、c10-active 与 2026-01-01-c20-slug 等形态),纯前导数字名(如 3-third)MUST NOT 计入;人读输出
    MUST 为 `max number in tree: N`(无编号时 `no numbered change dirs found in tree`)加 `next free number: M`
    两行;`--json` MUST 输出 {maxNumber, nextNumber, warnings},无编号时 maxNumber MUST 为 null 且 nextNumber MUST
    为 1;本命令 MUST 为只读,不创建任何目录;归档内条目扫描 SHALL 为 best-effort 扩展,当前最小实现不进入冻结包。
    扫描范围 MUST 为当前工作树加全部关联 git worktree(`git worktree list --porcelain`,路径去重)各自的 `llmanspec/`
    全树;`prunable`(目录已失效)的 worktree 条目 MUST 静默跳过,保留条目的 `llmanspec/` 目录缺席时 MUST 视为空树静默跳过(均不产生
    warning);worktree list 失败 SHALL 退化为仅当前树(best-effort,与归档扫描同级)并在 warnings 记录退化;同一编号出现于多个 worktree 时
    `--json` 的 warnings MUST 给出提示(含该编号与 worktree 路径);human 两行输出形态 MUST 不变。

    场景: 编号扫描与 next free
      假如 一个含 c10-active 与嵌套 c2620 目录的 llmanspec 树
      当 运行 change next-id --json
      那么 maxNumber 为 2620 且 nextNumber 为 2621


    场景: next-id 吸收关联 worktree 的更大编号
      假如 一个主检出含 c10 且关联 worktree 含更高编号目录的临时仓库
      当 在主检出运行 change next-id --json
      那么 跨 worktree maxNumber 为 2620 且 nextNumber 为 2621


    场景: 同编号跨 worktree 提示
      假如 一个主检出与关联 worktree 均含相同编号目录的临时仓库
      当 在主检出运行 change next-id --json
      那么 warnings 提示编号 2620 出现在多个 worktree

    场景: prunable worktree 静默跳过
      假如 一个关联 worktree 目录已被删除(git worktree list 标注 prunable)的临时仓库
      当 在主检出运行 change next-id --json
      那么 warnings 为空且编号统计与无残留 worktree 时一致


    场景: 纯前导数字目录不计编号
      假如 一个仅含 3-third 与 2026-01-01-slug 目录的 llmanspec 树
      当 运行 change next-id --json
      那么 maxNumber 为 null 且 nextNumber 为 1
      当 运行 change next-id
      那么 stdout 恰为 "no numbered change dirs found in tree" 与 "next free number: 1" 两行


    场景: 符号链接目录不计编号
      假如 一个含符号链接目录与真实编号目录的 llmanspec 树
      当 运行 change next-id --json
      那么 maxNumber 为 30 且 nextNumber 为 31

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
  规则: start 前缀与 finalize 校验/收口的取值序
    `change start` 分支前缀 MUST 依次取 CLI `--branch-prefix`、config `sdd.branch_prefix`、缺省
    `sdd/`;`change archive` MUST 在合并前执行一次 specs 与 change 文档校验 sweep,失败 MUST 中止且不产生合并与改名,`--no-check`
    MUST 跳过该 sweep;合并方式 MUST 依次取 `--method`、config `sdd.merge_method`、缺省 squash;`--no-commit` MUST
    完成改名但跳过自动提交并输出手工收尾指引。收口 MUST 另过收口门(与 `show` 的 `specs-landed`/`tasks-done` 判据同源复用):
    MUST 要求 `specsLanded || !needsSpecsChange`,tasks.md 存在时 MUST 要求全部任务已勾选,MUST NOT 要求 design.md
    存在;门不过时 MUST 中止且零写入。

    场景: finalize no-commit 收口
      假如 一个已完成 start 并在特性分支有新提交的临时仓库
      当 运行 change archive --no-commit
      那么 目录改名完成且工作区留有未提交改动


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
      而且 change 目录未被改名
      当 运行 change archive --no-check
      那么 目标分支获得单条 archive(sdd) 提交


    场景: 合并方式取值序
      假如 一个已完成 start 并在特性分支有两个新提交且 config sdd.merge_method 为 "ff" 的临时仓库
      当 对其运行 change archive
      那么 目标分支包含特性分支的两个原始提交
      当 以 --method bogus 运行 change archive
      那么 报错含 "invalid --method"

  @req:r46
  规则: change diff 结构化输出
    `change diff <id>` MUST 支持 `--json`(输出 {change, branch, base, commitCount})与
    `--export-patch <path>`(diff 内容写文件而非 stdout,路径不作为 SSOT);`commitCount` MUST 为
    `merge-base(base_branch, branch)..branch` 的提交数(base_branch 缺键回退默认分支),MUST NOT 依赖 frontmatter
    `base_sha`;`base` 字段 MUST 回显 frontmatter `base_sha`(前代输出形状,仅审计)。

    场景: diff 结构化输出
      假如 一个已完成 start 并在特性分支有新提交的临时仓库
      当 运行 change diff --json
      那么 commitCount 为 1 且 change 与 branch 字段正确


    场景: diff 计数不受基线前进与 base_sha 影响
      假如 一个已完成 start 并在特性分支有新提交的临时仓库
      当 在默认分支追加 2 个提交后运行 change diff --json
      那么 commitCount 为 1 且 change 与 branch 字段正确
      当 把 frontmatter base_sha 改写为默认分支最新提交后运行 change diff --json
      那么 commitCount 为 1 且 base 字段回显改写后的 base_sha


    场景: diff 导出补丁文件
      假如 一个已完成 start 并在特性分支有新提交的临时仓库
      当 运行 change diff --export-patch out/change.patch
      那么 out/change.patch 含特性提交的 diff 且 stdout 不含 diff 正文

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

  @req:r96
  规则: finalize/archive 就地收口
    change archive 与 change archive 解析出的合并目标等于绑定分支本身时 MUST 就地收口:跳过 switch 与合并(自合并恒为 no-op),经 warnings 通道输出含就地收口声明的提示行,归档改名与收口提交行为 MUST 与常规目标完全一致;r69 的目标优先序(into > base_branch > 默认分支)与合并语义 MUST 不变。

    场景: 就地收口跳过合并
      假如 一个已完成 start 并在特性分支有新提交的临时仓库
      当 对其运行 change archive --into sdd/demo-add-feature
      那么 输出含就地收口提示且特性分支获得单条 archive(sdd) 提交
      而且 changes 目录下只剩 archive 改名产物

  @req:r118
  规则: change/archive 命令的实例根解析
    `change`(new/start/attach/next-id/diff/finalize)与 `archive`(freeze/thaw)命令 MUST 经 cli r109 的同一根发现算子解析实例根,不得以 cwd 字面量为根:在向上存在有效实例的子目录调用时 MUST 归位最近实例根,落盘与读写目标随之锚定该根;向上无有效实例时 MUST 报域错误(消息形如 `no llmanspec root at or above <path>`,退出码 1),MUST NOT 就地新建 `llmanspec/`。命中实例根后的输出文本 MUST 与单根时代逐字节一致(cwd 字面量归位到实例根属有意修正,随迁移窗口提示)。change 分支的创建、合并与归档仍是 git 级操作,不因 per-root 的 `changes/` 树而拆分。

    场景: 子包源码子目录下 change new 归位最近实例根
      假如 一个含根与子根双 llmanspec 的临时仓库
      当 在子包源码子目录运行 change new
      那么 proposal 落在子根实例且根实例与该子目录均无新建 llmanspec

    场景: 无有效实例时 change new 报域错误且不就地新建
      假如 一个无任何 llmanspec 实例的空目录
      当 在该空目录运行 change new
      那么 stderr 含 "no llmanspec root at or above" 且退出码为 1
      而且 该空目录下未创建 llmanspec

    场景: change next-id 只清点命中实例根的编号树
      假如 一个根与子根各含编号 change 目录的临时仓库
      当 分别在仓库根与子包源码子目录运行 change next-id
      那么 两次清点分别只见各自实例根下的编号目录

    场景: 链接 worktree 缺实例目录时编号清点跳过而不泄漏 ENOENT
      假如 一个含链接 worktree 且该 worktree 无 llmanspec 的临时仓库
      当 在主检出运行 change next-id
      那么 退出码为 0 且输出不含 ENOENT

    场景: 单根仓库按实例根归位的输出零漂移
      假如 一个含活跃 change 与 specs 的临时仓库
      当 分别在仓库根与其子目录运行 change new --dry-run
      那么 两次 change new 派生输出逐字节一致
      而且 在子目录真实落盘的 change 归位仓库根的 llmanspec

    场景: 子包源码子目录下 freeze 归位子根归档目录
      假如 一个根与子根各含归档 change 的临时仓库
      当 在子包源码子目录运行 freeze --dry-run
      那么 只列出子根实例的归档目录名

    场景: 子包源码子目录下 freeze/thaw 归位子根实例
      假如 一个根与子根各含归档 change 的临时仓库
      当 在子包源码子目录运行 freeze 与 thaw --dest restored
      那么 冷备与被解冻条目都只落在子根实例且根实例零新增

    场景: 子根 change 在持有其分支的链接 worktree 内 finalize 归档成功
      假如 一个根与子根双实例且子根 change 分支由链接 worktree 持有并已在该 worktree 落地子根 specs 的临时仓库
      当 在该 worktree 的子包目录运行 change archive 该 change
      那么 退出码为 0 且归档目录落在主检出的子根实例而不再报 ENOENT

  @req:r119
  规则: specs-landed 判据按 change 所属实例根
    收口门(`specsLanded || !needs_specs_change`,r45)中 `specsLanded` 的判据 MUST 按 change 被解析出的实例根
    判定:以 `relative(git toplevel, 实例根)` 为实例前缀,`git diff --name-only <base>...<branch>`(diff 范围现算
    merge-base,既有算法不变)的行命中该前缀下 `llmanspec/specs/` 即为 landed;根实例前缀退化为字面量
    `llmanspec/specs/`(判定语义与 validate/finalize 的消息文本在单根与根实例逐字节不变;show 红态 hint 统一含实例前缀,根实例为字面量 `llmanspec/specs/`)。仿冒路径(如 `docs/llmanspec/specs/x` 或
    `<前缀>/docs/llmanspec/specs/x`)MUST NOT 计为命中;分支只改动其他实例根的 specs 时 MUST NOT 计为命中
    (严格本实例,与 scope-boundaries r116 写面约束同精神)。`show` 的 specs-landed 门、`validate` 的收口
    校验与 `change archive` 的收口门 MUST 共用该判据。

    场景: 子根 change 落地子根 specs 即过收口门
      假如 一个根与子根双实例且子根 change 已绑定分支并提交子根 specs 的临时仓库
      当 在子根实例上运行 show 该 change 与 change archive 该 change
      那么 show 的 specs-landed 门为通过且 finalize 收口不再被 specs 落地门拦截

    场景: 子根 change 只动根实例 specs 不过收口门
      假如 一个根与子根双实例且子根 change 已绑定分支但只提交了根实例 specs 的临时仓库
      当 在子根实例上运行 show 该 change
      那么 show 的 specs-landed 门为不通过且提示落在本实例 llmanspec/specs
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
