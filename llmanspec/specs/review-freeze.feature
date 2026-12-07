# language: zh-CN
# purpose: 定义 review 信号聚合审查与 capability 过滤合同。

功能: review-freeze

  @req:r23
  规则: review 四信号聚合合同
    `review` MUST 支持 `--output <toon|json|compact-json|human>` 且缺省(无输出 flag)输出 TOON(IR 与 json
    同载荷);`--json`/`--compact-json` 为兼容别名,其 JSON 输出与前代字节一致;`--output human` 输出前代人读行形态;退出码语义不随输出格式变化。
    `review` MUST 输出 signals 数组,元素字段 MUST 为 kind/capability/count/detail;kind MUST 覆盖 unbound(未绑定需求,即无 runnable
    嵌套场景的规则:0 场景或嵌套场景全部带 @skip/@experimental)、locked(恒 0)、
    validate(sweep FAIL 汇总;前代快照内部 sweep 的恒失败缺陷不复制);JSON MUST 含 summary{criticalCount,
    warningCount},warningCount MUST 等于 unbound 信号计数与在途 change 未勾任务警告数之和,criticalCount MUST 等于 sweep FAIL
    的 capability 数;在途 change 的未勾任务 MUST 计为 warning,MUST NOT 计入 criticalCount(开发期 review 不得因未勾任务恒失败);
    退出码 MUST 仅在 criticalCount > 0 时非零;`--capability` MUST 限定单一
    capability;`--export-html <path>` MUST 写出自包含 HTML 报告。
    `review` 的内部 sweep 与 `validate --all` MUST 对同一 specs 树判定一致
    (同绿同红):两者对同一文件分配的 spec id MUST 相同,sweep 的 validate
    信号 MUST NOT 因调用方装载路径形态(绝对/相对)不同而翻转——前代快照
    内部 sweep 的恒失败缺陷以任意路径形态都不复制。

    场景: review 信号形状合法
      假如 本仓库的真实 llmanspec 工作区
      当 运行 review
      那么 signals 覆盖三种 kind
      而且 summary 含 criticalCount 与 warningCount
      而且 退出码与 criticalCount 一致

    场景: review sweep 与 validate --all 同判定
      假如 一个已初始化且 specs 合法的临时仓库
      当 运行 review --json 与 validate --all
      那么 review 退出码 0 且 validate 信号无 FAIL
      而且 validate --all 退出码 0


    场景: review 兼容输出别名可用
      假如 本仓库的真实 llmanspec 工作区
      当 运行 review --compact-json 与 review --output compact-json
      那么 两输出均为单行 JSON 且可被 JSON.parse


    场景: export-html 产出自包含报告
      假如 本仓库的真实 llmanspec 工作区
      当 运行 review --export-html 到 llman-review.html
      那么 导出 HTML 报告存在且自包含

  @req:r33
  规则: review --capability 过滤口径
    `review --capability <C>` MUST 将 unbound 信号限定为 C(其余 capability 的同类信号 MUST NOT
    输出),locked 与 validate 汇总 MUST 保持全局口径,退出码语义不变;`--json` 输出 MUST 同样过滤;未提供 `--capability` 时 MUST 保持全量信号。

    场景: capability 过滤生效
      假如 本仓库的真实 llmanspec 工作区
      当 运行 review --json 并限定单一 capability
      那么 unbound 信号仅含该 capability 且 locked 与 validate 保持全局
