# llman-sdd 任务编排(基线对齐 ../crystalith)

# ---- QA verbosity 三档(issue #1,对标 scalim qa-step.sh) ----
# L0(默认,agent/CI):只显示错误+警告计数+每步一行 [check]/[pass] 摘要
# L1:与 L0 重合(bun/oxlint 的安静输出即一行摘要)
# L2:`just QA_VERBOSE=2 qa` 关闭全部安静旗标,全量输出排障
# 原则:只用工具自带安静开关(禁止 grep/sed 过滤管道作门禁主路径);
# 任何档位失败详情与 exit code 均完整(--only-failures 只藏 pass 行)。
QA_VERBOSE := ""
BUN_RUN := if QA_VERBOSE == "2" { "bun run" } else { "bun run --silent" }
BUN_TEST_FLAGS := if QA_VERBOSE == "2" { "" } else { "--only-failures" }
OXLINT_FLAGS := if QA_VERBOSE == "2" { "" } else { "--quiet" }

# 默认:列出全部 recipe
default:
    @just --list

# 本地注册命令面:bun link 只登记包名(不写 bin),故 bin symlink 手工补。
# 单一真源:PATH 上的 symlink 直指 src/main.ts —— 源码改动即时生效(单轨)。
# ELF 二进制只由 release 工作流产出,不进日常 link(双轨漂移教训:0.7.1 vs 0.7.2)。
# 先尽力卸载 npm/pnpm/bun 全局 CLI,避免全局包抢 PATH。
# (justfile_directory 定位仓库,从任意目录调用均正确)
link:
    #!/usr/bin/env bash
    set -euo pipefail
    root="{{justfile_directory()}}"
    timeout_cmd() {
      if command -v timeout >/dev/null 2>&1; then
        timeout 12 "$@"
      else
        "$@"
      fi
    }
    for mgr in npm pnpm; do
      if command -v "$mgr" >/dev/null 2>&1; then
        timeout_cmd env npm_config_fund=false npm_config_audit=false \
          "$mgr" uninstall -g @llman-sdd/cli llman-sdd >/dev/null 2>&1 || true
      fi
    done
    if command -v bun >/dev/null 2>&1; then
      timeout_cmd bun remove -g @llman-sdd/cli >/dev/null 2>&1 || true
      timeout_cmd bun remove -g llman-sdd >/dev/null 2>&1 || true
    fi
    bun link
    mkdir -p "$HOME/.bun/bin"
    src="$root/apps/cli/src/main.ts"
    ln -sfn "$src" "$HOME/.bun/bin/llman-sdd"
    ln -sfn "$src" "$HOME/.bun/bin/llmanspec"
    # ~/.local/bin 通常排在 fnm 之前; 同源 src symlink,不是 ELF 双轨。
    mkdir -p "$HOME/.local/bin"
    ln -sfn "$src" "$HOME/.local/bin/llman-sdd"
    ln -sfn "$src" "$HOME/.local/bin/llmanspec"
    # fnm 每个 shell 前缀会留下独立 bin stub,npm uninstall -g 只清当前 prefix。
    drop_shadow() {
      local f="$1"
      [[ -e "$f" || -L "$f" ]] || return 0
      local resolved
      resolved="$(readlink -f "$f" 2>/dev/null || true)"
      [[ -n "$resolved" && "$resolved" == "$src" ]] && return 0
      if [[ "$resolved" == *"@llman-sdd/cli"* || "$resolved" == *"/node_modules/llman-sdd/"* || "$resolved" == *"/node_modules/llman-sdd" ]]; then
        rm -f "$f"
        local pkg
        pkg="$(dirname "$(dirname "$f")")/lib/node_modules/@llman-sdd"
        rm -rf "$pkg" "$(dirname "$(dirname "$f")")/lib/node_modules/llman-sdd"
      fi
    }
    IFS=':' read -ra path_dirs <<< "${PATH}"
    for d in "${path_dirs[@]}"; do
      drop_shadow "$d/llman-sdd"
      drop_shadow "$d/llmanspec"
    done
    shopt -s nullglob
    for f in /run/user/"$(id -u)"/fnm_multishells/*/bin/llman-sdd /run/user/"$(id -u)"/fnm_multishells/*/bin/llmanspec; do
      drop_shadow "$f"
    done
    export PATH="$HOME/.bun/bin:$PATH"
    echo "linked: $(command -v llman-sdd || echo missing) -> $(readlink -f "$(command -v llman-sdd)" || true)"

# 静态门禁:typecheck + lint + format(缺一不可)
check:
    @{{BUN_RUN}} typecheck && echo "[check] typecheck"
    @{{BUN_RUN}} lint {{OXLINT_FLAGS}} && echo "[check] lint"
    @{{BUN_RUN}} format:check && echo "[check] format"

# 门名真源 = 根 package.json scripts(monorepo-structure r2 用语),qa body 直呼脚本不走 just 中转;
# 三处(justfile/package.json/ci.yml)接线一致由 tests/bdd/assert/quality-gates.ts 对账锁定;
# 单门 just 入口按 qa- 前缀且须被 qa 聚合,check/qa 合约钉名、test 供 skill 文案引用保持原名。
# 主门禁(等价 CI):check + test + check:stc + skills 渲染 + pending + schema + qa-studio-e2e。
qa: check
    @{{BUN_RUN}} test {{BUN_TEST_FLAGS}} && echo "[pass] test"
    @{{BUN_RUN}} check:stc && echo "[pass] check:stc"
    @{{BUN_RUN}} check:skills-template-render && echo "[pass] check:skills-template-render"
    @{{BUN_RUN}} pending-gate && echo "[pass] pending-gate"
    @{{BUN_RUN}} check:schema && echo "[pass] check:schema"
    @{{BUN_RUN}} check:theorems && echo "[pass] check:theorems"
    @{{BUN_RUN}} qa-studio-e2e && echo "[pass] qa-studio-e2e"

# 测试:单元 + BDD runner(tests/bdd)
test:
    @{{BUN_RUN}} test {{BUN_TEST_FLAGS}} && echo "[pass] test"

# lint 自动修复
lint-fix:
    bun run lint:fix

# 格式化写回
format:
    bun run format:write

# pending 计量门:无配对 @executable 验收的规则数不得高于基线(阶段 QA,随 executable 化批次下调)
qa-pending:
    bun run pending-gate

# skills 模板渲染门:runInit 产物 vs tests/golden/baseline(版本号归一化)+ 本仓 .agents/skills 新鲜度
generate-skills-template-baseline:
    bun run generate:skills-template-baseline

# 模板中文文风门:STC 检查器 errors 计数对照基线(只许下调),合约 init-generators r97
qa-stc:
    bun run check:stc

# skills 模板渲染门单门入口(qa body 直呼脚本,此处仅供人单独触发)
qa-skills-render:
    bun run check:skills-template-render

# 人类定理硬不变量门:YAML/Zod/ID 校验 + 遗留 S7 检测 + 缺目录/零 active 拒绝
qa-theorems:
    bun run check:theorems

# 单文件二进制冒烟:先构建再跑 tests/integration/binary.test.ts
smoke-binary:
    bun run build
    bun test tests/integration/binary.test.ts

# 性能冒烟基线(不进 qa):参照计时;量级回归由 check-perf 捕获
perf:
    bun scripts/perf-baseline.ts

# 性能回归冒烟门(不进 qa):任一 op 均值超量级阈值即红;精确基准另行观测
check-perf:
    bun scripts/perf-baseline.ts --check

# Studio 真实浏览器 E2E(单门;qa 聚合同名脚本,合约 studio-web r156/r165/r166)
qa-studio-e2e:
    bun run qa-studio-e2e

# 单元测试覆盖率报告(不进 qa):仅 unit 直接导入面可归因;BDD 以真实 CLI
# 子进程执行,覆盖率不归因到 runner 进程,故不纳入
coverage:
    bun test tests/unit --coverage

# 本仓 BDD 死胶水(validate --check / archive 经 specs.check_dangling_bdd_command;不进 qa)
dangling-bdd:
    bun scripts/check-dangling-bdd.ts

# config schema artifact:生成 / 漂移门
gen-schema:
    bun run gen:schema

qa-schema:
    bun run check:schema

# 外部影响面剧本 eval（默认 Pi）。不进 qa。先 `cp eval/groups.yaml.example eval/groups.yaml` 并替换 FILL。
eval *args:
    bun eval/run.ts {{args}}

# 从 eval/groups-schema.ts 重生 groups.yaml.example（勿手改 example）
eval-example:
    bun eval/render-groups-example.ts

# 清理构建产物
clean:
    rm -rf apps/cli/dist
