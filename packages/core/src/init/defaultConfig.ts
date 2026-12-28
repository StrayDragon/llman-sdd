/**
 * Default llmanspec/config.yaml body (init-generators r19/r50): one built-in
 * locale (zh-Hans), ported from the predecessor (crates/llman-sdd/src/sdd/
 * project/config.rs DEFAULT_CONFIG_ZH_HANS).
 */
import { DEFAULT_LOCALE } from '../locale.ts';

export const LLMANSPEC_SCHEMA_URL =
  'https://raw.githubusercontent.com/StrayDragon/llman-sdd/main/artifacts/schema/configs/en/llmanspec-config.schema.json';

export const DEFAULT_CONFIG_ZH_HANS = `schema: spec-driven
locale: zh-Hans

# 内置技能由 llman-sdd init --update 全部写入 .agents/skills/。
# 无 llman-sdd- 前缀的自定义技能不会被删除。

# 可选模块配置（modules，缺省四项全启用；设为 false 即关闭该配置项的聚合校验、init 塑造与技能分发，存量文件保留）
# modules:
#   specs: true
#   changes: true
#   glossary: true
#   theorems: true

# Spec 验证（可选，取消注释以启用）
# specs:
#   framework: pytest-bdd
#   # 过滤型 runner：写 {feature_*}，validate --all/--specs 按 capability 分别执行。
#   # check_command: "pytest {feature_dir} -k {feature_name} -v"
#   # 项目级 runner（无占位符）：validate --all/--specs 整批只跑一次（batch-once）。
#   # check_command: "cargo test --features bdd"
#   # check_dangling_bdd_command: "cargo bdd unused"
#   # check_dangling_bdd_command: "cucumber --dry-run --format usage"
#   # verify_prompt: |
#   #   将测试失败映射到对应的 requirement ID。
`;

export function prependSchemaHeader(content: string, schemaUrl: string): string {
  const header = `# yaml-language-server: $schema=${schemaUrl}`;
  if (content === '') return `${header}\n`;
  return `${header}\n${content}`;
}

/**
 * Built-in default config bodies by normalized locale. The lookup keeps the
 * single-source shape of the locale chain (r18/r50): a locale is normalized
 * first, then resolved; no exact-string comparison on the raw input.
 */
export const DEFAULT_CONFIGS: Readonly<Record<string, string>> = {
  [DEFAULT_LOCALE]: DEFAULT_CONFIG_ZH_HANS,
};
