# language: zh-CN
# purpose: 规范本仓的 Bun workspaces 布局、oxc 工具链门禁、core 纯域纪律、BDD runner 就绪要求、模板/依赖对账与 specs capability DDD 命名门禁。

功能: monorepo-architecture

  @req:r1
  规则: 工作区布局
    仓库 MUST 采用 Bun workspaces 单仓布局:根 package.json 声明 workspaces 且 MUST 包含 packages/core 与 apps/cli
    两个工作区(包 exports 直指 .ts 源码,core 无构建步骤);可选引入基于 rsbuild 的 Web 工作区 apps/studio(构建静态产物 apps/studio/dist)。packages/core MUST NOT 依赖任何 apps/* 工作区。.bun-version MUST 存在且
    CI MUST 以同一文件钉版(bun-version-file);bun.lock MUST 入库并使用 --frozen-lockfile 安装。

    场景: 工作区布局合约对账通过
      假如 工作目录是仓库根
      当 执行命令 "bun tests/bdd/assert/monorepo-layout.ts"
      那么 退出码为 0

  @req:r2
  规则: 质量门禁
    scripts/qa.ts MUST 提供 check 聚合门禁(typecheck = tsc --noEmit、oxlint、oxfmt --check 三项全过)与 qa 聚合门禁;qa MUST
    依次聚合 check、bun test、check:skills-template-render(skills 模板渲染基线门)、pending-gate(未绑定需求门)、
    check:schema(config schema 产物漂移)、check:comments(uncomment 全仓注释清零门)与 qa-studio-e2e(Studio 真实浏览器门)。根 package.json 的 check 与 qa 脚本 MUST 调用该脚本;CI MUST 运行同一集合,不得多于或少于本地 qa。
    上述接线一致性 MUST 由只读对账断言锁定,缺项 MUST 逐项报出。门禁默认 MUST 静默:成功只输出每步一行摘要,失败 MUST 输出完整详情且退出码非零;QA_VERBOSE 非空且非 `0` 时 MUST 展开全量。预提交门禁 MUST 由 lefthook 承担:根 `lefthook.yml` MUST 至少包含 oxlint、oxfmt --write、check:schema、自研文件卫生、uncomment-check 与 theorem-guard;uncomment-check MUST 以 `--check --staged --changed-lines` 只拦暂存区改动行注释;`package.json` 的 `prepare` MUST 在 `bun install` 时安装 hooks(CI、无 `.git` 或非空 `core.hooksPath` 时跳过);文件卫生 MUST 覆盖尾随空格、尾换行、严格单文档 YAML 与大文件,archive 不豁免 YAML。package.json MAY 另含不进入 qa 聚合的非 qa 脚本(如外部剧本 `eval`);该脚本 MUST
    NOT 被 qa 调用。

    场景: 质量门禁合约对账通过
      假如 工作目录是仓库根
      当 执行命令 "bun tests/bdd/assert/quality-gates.ts"
      那么 退出码为 0

  @req:r3
  规则: core 纯域纪律
    packages/core MUST 保持纯域逻辑:文件系统、git 子进程、终端副作用 MUST 经接口(ports)注入,不得在域逻辑内直连;对进程环境(process.* 读取,含环境变量与
    pid)与墙钟(无参 Date 构造、Date.now)的访问同属副作用,MUST 经注入或参数传入。纯度门禁 MUST 检出上述全部类别(无过渡白名单条目)。nunjucks 调用 MUST
    收敛在 templates/engine.ts,且 MUST 无 loader、autoescape:false;终端交互 MUST 留在 CLI 适配层,core 域逻辑 MUST NOT 发起终端交互。oxlint
    ignorePatterns MUST 忽略生成物与 .agents/skills/。apps/cli/src 与 packages/*/src 同属双运行时面:代码 MUST 只用 `node:` 与 Web
    标准 API,MUST NOT 使用 Bun 专属 API(Bun.$、Bun.file、Bun.Glob 等)与 `import.meta.dir`(目录需归一为 `import.meta.dirname`);
    该断言 MUST 由只读扫描纳入 bun test 套件(随 qa 运行),违例 MUST 报出来源文件与命中片段。

    场景: core 纯域纪律合约对账通过
      假如 工作目录是仓库根
      当 执行命令 "bun tests/bdd/assert/core-purity.ts"
      那么 退出码为 0

  @req:r4
  规则: BDD runner 就绪
    tests/bdd MUST 提供 Gherkin→bun:test 桥接 runner(移植自 crystalith),MUST 支持 zh-CN 关键字(假如/当/那么/而且)与
    {param}/{param:d} 占位符语义。config.yaml 的 bdd.run_command MUST 指向 bun test tests/bdd。带步骤的 `场景:`
    场景(含 `规则:` 内嵌套)MUST 可被该 runner 发现并执行。

    场景: BDD runner 就绪合约对账通过
      假如 工作目录是仓库根
      当 执行命令 "bun tests/bdd/assert/bdd-runner.ts"
      那么 退出码为 0

  @req:r67
  规则: 模板命令对账
    模板 skills 与 units(内置 zh-Hans)中对 CLI 命令与旗标的字面引用 MUST 与 CLI 实际命令面对账:引用的命令路径 MUST
    存在,引用的每个旗标 MUST 为该命令已注册旗标;对账 MUST 以自动门禁纳入 bun test 套件(随 qa 运行),违例 MUST 致门禁失败并逐条报出来源模板与违例原因。对账面为
    packages/core/templates/** 模板源头;渲染产物与 golden 基线为下游,模板字面对账不在下游重复设门(仓库自带产物新鲜度比对是独立门禁,合约在
    skills-distribution r80)。姊妹语义对齐门禁 tests/unit/template-guidance-parity.test.ts(值域/行为陈述,合约在
    skills-distribution r70)与之同随 qa 运行。

    场景: 模板命令对账门禁通过
      假如 工作目录是仓库根
      当 执行命令 "bun test tests/unit/template-command-parity.test.ts"
      那么 退出码为 0

  @req:r72
  规则: core 模块依赖对账
    packages/core/src 顶层模块间的跨模块相对导入 MUST 落在门禁测试内声明的允许边表内(节点为顶层目录与根文件;公共 barrel src/index.ts 豁免;import
    type 与值导入同权;同模块内部导入不计);新增边 MUST 先在声明表中显式登记并说明理由,收窄(断环/搬移)MUST 同步删表防漂移;对账 MUST 以自动门禁纳入 bun test 套件(随
    qa 运行),违例 MUST 逐条报出来源文件与违例边,且声明表中无对应实现的边 MUST 同报(表漂移)。

    场景: 模块依赖对账门禁通过
      假如 工作目录是仓库根
      当 执行命令 "bun test tests/unit/module-dependency-parity.test.ts"
      那么 退出码为 0

  @req:r204
  规则: specs capability DDD 命名与域前缀门禁
    本仓 llmanspec/specs/*.feature 的全部 capability id MUST 遵守平铺 DDD 有界上下文命名契约:采用至少两段小写 kebab-case（`<domain>-<subject>`，禁止单词名）、首段 `<domain>` MUST 属于本仓已登记域前缀白名单（`spec`/`change`/`cli`/`init`/`skills`/`studio`/`theorem`/`glossary`/`config`/`scope`/`review`/`eval`/`monorepo`），且 MUST NOT 使用无主题筐名或实现层杂糅名（禁止整名为 `validation`/`utils`/`misc`/`common`/`helpers`/`core`/`cli`/`completion`，禁止 `<subject>` 为 `utils`/`misc`/`common`/`helpers`/`core`）；该门禁 MUST 仅约束本仓自身（纳入 `bun test` 与 `bun run qa`），MUST NOT 强加给外部用户项目。

    场景: 本仓全部现有 capability 均满足 DDD 命名与域前缀门禁
      假如 扫描当前仓库 llmanspec/specs 下全部 .feature 的 specId
      当 运行本仓 capability DDD 命名门禁校验
      那么 全部 capability 校验通过且违规清单为空

    场景: 单词名、未登记域前缀或禁用筐名被命名门禁拒绝
      假如 一组包含单词名 "validation"、未登记前缀 "foo-bar" 与禁用主题 "spec-utils" 的 capability 列表
      当 运行本仓 capability DDD 命名门禁校验
      那么 门禁失败并逐条报告违规 capability id 与原因
