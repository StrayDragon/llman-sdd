# language: zh-CN
# purpose: 定义 change stage 单调推断、next-id 编号计数、change diff 结构化输出与多实例根解析/specs-landed 判据。

功能: change-inspection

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

  @req:r118
  规则: change/archive 命令的实例根解析
    `change`(new/start/attach/next-id/diff/finalize)与 `archive`(freeze/thaw)命令 MUST 经 cli-surface r109 的同一根发现算子解析实例根,不得以 cwd 字面量为根:在向上存在有效实例的子目录调用时 MUST 归位最近实例根,落盘与读写目标随之锚定该根;向上无有效实例时 MUST 报域错误(消息形如 `no llmanspec root at or above <path>`,退出码 1),MUST NOT 就地新建 `llmanspec/`。命中实例根后的输出文本 MUST 与单根时代逐字节一致(cwd 字面量归位到实例根属有意修正,随迁移窗口提示)。change 分支的创建、合并与归档仍是 git 级操作,不因 per-root 的 `changes/` 树而拆分。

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
