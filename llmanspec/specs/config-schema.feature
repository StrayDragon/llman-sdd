# language: zh-CN
# purpose: 定义 llmanspec/config.yaml 的字段契约、校验与 schema artifact 漂移门禁以及 config 命令面只读概览合同。

功能: config-schema

  @req:r5
  规则: 顶层字段域
    llmanspec/config.yaml MUST 位于项目根 llmanspec/ 目录;顶层字段 MUST 仅由
    schema/locale/archive/specs/sdd/change_id/review/modules 组成(specs 承接前代 bdd 段的 spec 验证配置角色;旧 bdd 段在兼容期经兼容提升消费,见旧配置兼容条),未知字段 SHALL 宽松放行(不报错)。schema 字段必填且 MUST 为
    "spec-driven"。遗留顶层键 extra_skills SHALL 按未知键放行,不进入解析结果。可选顶层 `modules` 段仅由 specs、changes、glossary、theorems 四个布尔可选模块配置项组成,其解析缺省、派生与子段忽略口径见 config-modules @req:r227/r228。
    specs 段 MUST 仅由 framework/check_command/verify_prompt/check_dangling_bdd_command/attestation_ignore/anchors 组成(其中可选 anchors 子段含 enabled/roots/ignore, 控制全仓锚点校验默认行为, 见 @req:r224)(语义为「整个 spec 验证」的 harness:check_command 承接前代
    run_command,支持占位符与 batch-once,由 validate 执行且缺省跳过、经 `--check` 显式执行;可选 check_dangling_bdd_command 为项目自备 dangling BDD 检查,见 @req:r180;可选 verify_prompt 为项目自备附加核验要求,由 review 裁判直接读取 `specs.verify_prompt`,缺省忽略,渲染期 MUST NOT 注入模板;图方言校验不经配置开关,由场景级白名单 @flow/@state/@nodes/@decision_table tag 定界,列名合法集随顶层 locale(经 r18 归一,本产品为 zh-Hans 中文列族)锁定,见 @req:r102 与 spec-graph-validation @req:r104/@req:r124);specs 段 MUST NOT 声明无消费方的字段(bindings、default_language、feature_dir 已移除或归入兼容处理;check_transitions 已移除,遗留键经宽松剥离消费,见 @req:r102)。
    旧配置的 bdd 段(framework/run_command/verify_prompt)在加载期 MUST 被识别并兼容提升为新 specs 语义(run_command → check_command 字段级映射,framework/verify_prompt 同名随迁):解析结果 MUST 以 specs 呈现、旧 bdd 段内无消费方字段 SHALL 保持宽松剥离/忽略,且 MUST 向 stderr 输出 WARNING 提示改用新形。

    场景: 顶层字段域与未知字段宽松
      假如 一个含全部顶层字段与未知字段的 config 内容
      当 加载该 config
      那么 加载成功且未知字段宽松放行
      而且 schema 非法值报错


    场景: 遗留已删除的 bdd 键被宽松剥离
      假如 一个 config 内容 bdd 段含已删除的旧键
      当 加载该 config
      那么 加载成功且解析结果的 bdd 段不含未经声明的键


    场景: bdd 段已移除字段被宽松忽略
      假如 一个 config 内容 bdd 段含 default_language 与 feature_dir
      当 加载该 config
      那么 加载成功且解析结果的 bdd 段不含 default_language 与 feature_dir

  @req:r6
  规则: 校验失败报告与 artifact 漂移门
    config 校验失败 MUST 报错且错误明细 MUST 截断至前 5 条;locale 缺省 MUST 为 "zh-Hans"(显式写 en 亦按 init-templates r18
    归一为 zh-Hans)。schema
    artifact(artifacts/schema/configs/en/llmanspec-config.schema.json)MUST 可由 zod schema 确定性再生成,漂移 MUST
    被 gen-schema --check 以非零退出码拒绝。

    场景: 非法配置被拒绝
      假如 一个 config 内容 schema 为 "bogus"
      当 加载该 config
      那么 报错信息包含 "schema"
      而且 报错条数至多 5


    场景: schema artifact 漂移被 check 拒绝
      假如 一个复制到临时目录的 schema artifact 副本
      当 以该副本路径运行 gen-schema --check
      那么 check 退出码为 0
      当 篡改该副本后再次以其路径运行 gen-schema --check
      那么 check 退出码非零
      而且 仓库内 schema artifact 未被修改

  @req:r59
  规则: change_id pattern 契约
    config `change_id.pattern` MUST 在加载期编译校验(非法正则 MUST 报错;该编译 MUST 由 core
    配置加载完成,读取配置的所有命令路径均受其约束);pattern 的强制点 MUST 为 validate 的 change 域(对活跃 change 目录名违反 pattern 者判
    ERROR,归档/legacy 不回溯,与前代一致);`change new` 对显式 id 与派生 id MUST NOT 因 pattern 拒绝;pattern 缺省 MUST 为宽松
    kebab 兼容(等价 ^[a-z0-9][a-z0-9-]*$)。

    场景: pattern 在 validate 域强制
      假如 一个配置了纯数字前缀 pattern 的临时仓库
      当 创建不匹配的 change 并运行 validate
      那么 该 change 判 ERROR 且报错含 "change_id.pattern"


    场景: 非法 pattern 加载即报错
      假如 一个 config 内容 change_id.pattern 为 "[unclosed"
      当 加载该 config
      那么 报错信息包含 "change_id.pattern"

  @req:r102
  规则: specs.check_transitions 遗留键剥离契约
    已移除的 specs 段布尔字段 check_transitions 在加载期 MUST 被宽松剥离(不进解析结果、不报结构错,任意取值含非布尔值同径处理)并向 stderr 输出 WARNING 指引改用 @flow/@state/@nodes/@decision_table tag;JSON Schema artifact MUST 不再包含该字段定义。


    场景: 遗留 check_transitions 键被宽松剥离并提示
      假如 一个 specs 段分别配置 check_transitions 为 true、false 与非布尔值的 config 样本集
      当 依次加载这些 config
      那么 均加载成功且解析结果不含 check_transitions 且 stderr 各输出一条含 tag 指引的 WARNING

  @req:r180
  规则: specs.check_dangling_bdd_command 字段域
    specs 段 MAY 含可选字符串 check_dangling_bdd_command(项目自备 dangling BDD 检查:unused/usage/自写脚本)。缺省未配置。占位符与 check_command 相同({feature_path}/{feature_dir}/{feature_name});无占位符则整批至多一次(batch-once)。MUST NOT 由 specs.framework 派生。JSON Schema artifact MUST 含该字段。旧配置不加该键 MUST 仍可加载。

    场景: 含 check_dangling_bdd_command 的 config 加载成功
      假如 一个 specs 段含 check_dangling_bdd_command 的 config 内容
      当 加载该 config
      那么 加载成功且解析结果含 check_dangling_bdd_command

    场景: 无 check_dangling_bdd_command 的旧 config 仍可加载
      假如 一个含全部顶层字段与未知字段的 config 内容
      当 加载该 config
      那么 加载成功且未知字段宽松放行

  @req:r222
  规则: specs.attestation_ignore 字段域
    specs 段 MAY 含可选非空字符串数组 attestation_ignore（用于扩展 spec 检查只读工作区哈希计算的忽略路径模式，与内置默认排除 `llmanspec/changes/**`、`llmanspec/changes_deferred/**` 合并生效，且忽略列表本身参与凭证指纹计算）。缺省未配置。JSON Schema artifact MUST 含该字段定义；旧配置不加该键 MUST 仍可加载。

  @req:r188
  规则: 人类定理 YAML JSON Schema artifact 确定性生成与漂移门
    人类定理结构化 YAML 的 JSON Schema artifact（`artifacts/schema/theorems/llmanspec-theorem.schema.json`）MUST 可由 `packages/core` 的 Zod schema 确定性再生成，并纳入 `scripts/gen-schema.ts --check` 与 `bun run check:schema` 门禁；任何漂移 MUST 以非零退出码拒绝。

    场景: 人类定理 schema artifact 漂移被 check 拒绝
      假如 一个复制到临时目录的 theorem schema artifact 副本
      当 以该副本路径运行 theorem gen-schema 检查
      那么 theorem schema 检查退出码为 0
      当 篡改该副本后再次以该路径运行 theorem gen-schema 检查
      那么 theorem schema 检查退出码非零
      而且 仓库内 theorem schema artifact 未被修改

  @req:r202
  规则: review.handoff_mode 与 review.handoff_file 字段域
    顶层可选 `review` 段 MAY 包含 `handoff_mode`（枚举 `'ask' | 'inline' | 'file'`，缺省 `'ask'`）与 `handoff_file`（可选字符串路径，缺省 `.llman-sdd/review-handoff.md`，在 `handoff_mode: file` 时生效），用于控制单会话无子代理环境终止自审时的独立审查提示词交接方式。JSON Schema artifact MUST 包含该字段定义；旧配置不含 `review` 段 MUST 仍可加载。

    场景: 含 review 交接偏好的 config 加载成功
      假如 一个含 review.handoff_mode 与 review.handoff_file 的 config 内容
      当 加载该 config
      那么 加载成功且解析结果含 review.handoff_mode 与 review.handoff_file

  @req:r37
  规则: config 只读概览
    `config`(无子命令)MUST 只读输出 llmanspec/config.yaml 概览,内容 MUST 覆盖
    schema/locale/specs(开或关,含经旧 bdd 兼容提升)/archive/modules(已启用可选模块配置清单或全开缺省)五要素;config 缺失或非法 MUST 报错且退出码非零;本命令 MUST NOT
    修改任何文件。

    场景: config 概览只读
      假如 一个带注释与 extra_skills 的 llmanspec config
      当 运行 config 概览
      那么 概览五要素输出且文件未被修改

  @req:r38
  规则: config 不提供 skills 子命令
    `config skills` MUST NOT 存在。调用它 MUST 以未知命令失败,退出码为 2,且 MUST NOT 修改 config.yaml。

    场景: config skills 不是命令
      假如 一个带注释与 extra_skills 的 llmanspec config
      当 运行 config skills
      那么 退出码为 2 且 config 文件未被修改
