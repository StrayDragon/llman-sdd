/**
 * llmanspec/config.yaml contract (config-schema capability): field-for-field
 * alignment with predecessor (crates/llman-sdd/src/sdd/project/config.rs). Unknown
 * keys are tolerated (predecessor schema sets no additionalProperties:false); field
 * names stay snake_case for predecessor-config readability.
 */
import { z } from 'zod';

import { DEFAULT_LOCALE } from '../locale.ts';

export const specsSchema = z.object({
  framework: z
    .string()
    .default('')
    .describe(
      'BDD framework identifier (optional). Only used to derive a default check_command when check_command is unset.',
    ),
  check_command: z
    .string()
    .nullish()
    .describe(
      'Spec verification command executed by validate for spec targets (opt-in via --check; default skips). Placeholders: {feature_path}, {feature_dir}, {feature_name}; without placeholders it runs once per validate invocation (batch-once). Legacy `bdd.run_command` is elevated onto this key at load time.',
    ),
  verify_prompt: z
    .string()
    .nullish()
    .describe(
      'Project-owned extra verification requirements read directly by the review skill from llmanspec/config.yaml; never baked into rendered skill templates.',
    ),
  check_dangling_bdd_command: z
    .string()
    .nullish()
    .describe(
      'Optional project-owned dangling-BDD check (unused step/scenario glue). Same placeholders and batch-once as check_command. Executed by validate --check and change archive when set; unset skips with no warning. Not derived from framework.',
    ),
  attestation_ignore: z
    .array(z.string().trim().min(1))
    .nullish()
    .describe(
      'Optional path glob patterns excluded when computing the read-only Git workspace fingerprint for spec-check attestation reuse (merged with built-in defaults llmanspec/changes/** and llmanspec/changes_deferred/**).',
    ),
  anchors: z
    .object({
      enabled: z
        .boolean()
        .default(false)
        .describe(
          'When true, `validate --check` automatically runs workspace-wide @llmanspec:req: anchor validation.',
        ),
      roots: z
        .array(z.string().trim().min(1))
        .nullish()
        .describe(
          'Optional workspace-relative root directories to scan for @llmanspec:req: anchors (default: workspace root).',
        ),
      ignore: z
        .array(z.string().trim().min(1))
        .nullish()
        .describe(
          'Optional workspace-relative path prefixes to skip during workspace anchor scanning (matches the prefix and its descendants).',
        ),
    })
    .nullish()
    .describe('Optional workspace-wide @llmanspec:req: anchor validation defaults.'),
});

export const archiveSchema = z.object({
  strict_defer: z
    .boolean()
    .nullish()
    .describe(
      'When true, unchecked tasks without a defer link are errors (not just warnings). Default: false.',
    ),
});

export const sddSchema = z.object({
  branch_prefix: z
    .string()
    .nullish()
    .describe('Prefix for feature branches created by `change start`. Default: "sdd/".'),
  worktree_root: z
    .string()
    .nullish()
    .describe('Root directory for worktrees created by `change start --worktree`.'),
  worktree_naming: z
    .enum(['id', 'hash'])
    .nullish()
    .describe(
      'Worktree directory naming: "id" (default) or "hash" (base32(sha256(change_id))[:8]).',
    ),
  merge_method: z
    .enum(['squash', 'ff'])
    .nullish()
    .describe('Default merge method for finalize/archive close-out. "squash" (default) or "ff".'),
});

export const changeIdSchema = z.object({
  pattern: z
    .string()
    .nullish()
    .describe('Regex active change ids MUST fully match (anchored full-match).'),
  template: z
    .string()
    .nullish()
    .describe('Template rendered by `change new --from` with preset vars.'),
});

export const reviewSchema = z.object({
  handoff_mode: z
    .enum(['ask', 'inline', 'file'])
    .default('ask')
    .describe(
      'Independent review prompt handoff mode when subagent dispatch is unavailable: "ask" (default), "inline", or "file".',
    ),
  handoff_file: z
    .string()
    .nullish()
    .describe(
      'Target file path written when review.handoff_mode is "file". Default: ".llman-sdd/review-handoff.md".',
    ),
});

export const modulesSchema = z.object({
  specs: z
    .boolean()
    .nullish()
    .describe(
      'Optional module switch for llmanspec/specs/ (spec harness, anchors, studio). Default: enabled.',
    ),
  changes: z
    .boolean()
    .nullish()
    .describe(
      'Optional module switch for llmanspec/changes/ (incl. changes_deferred). Default: enabled.',
    ),
  glossary: z
    .boolean()
    .nullish()
    .describe('Optional module switch for llmanspec/glossary/. Default: enabled.'),
  theorems: z
    .boolean()
    .nullish()
    .describe('Optional module switch for llmanspec/theorems/. Default: enabled.'),
});

export const sddConfigSchema = z.object({
  schema: z.literal('spec-driven').describe('Schema identifier. Must be "spec-driven".'),
  locale: z.string().default(DEFAULT_LOCALE).describe('Locale used for SDD templates and skills.'),
  archive: archiveSchema
    .nullish()
    .describe('Archive behaviour settings (defer tracking, completion gates).'),
  specs: specsSchema
    .nullish()
    .describe(
      'Spec verification integration settings. When defined, enables feature-as-spec mode and verification-aware verify prompts. Legacy `bdd` section is elevated onto this field at load time.',
    ),
  sdd: sddSchema
    .nullish()
    .describe('Unified Git-native flow tuning (branch prefix, worktree, merge method).'),
  change_id: changeIdSchema
    .nullish()
    .describe('Optional machine-readable change id naming convention.'),
  review: reviewSchema
    .nullish()
    .describe('Independent review handoff preferences for single-session environments.'),
  modules: modulesSchema
    .nullish()
    .describe(
      'Optional module switches (specs/changes/glossary/theorems). Absent means all enabled; false disables that surface in aggregate validation, init shaping, and skill distribution (config-modules capability).',
    ),
});

export type SddConfig = z.output<typeof sddConfigSchema>;
export type SddConfigInput = z.input<typeof sddConfigSchema>;
