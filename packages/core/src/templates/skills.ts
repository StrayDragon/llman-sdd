import type { SddConfig } from '../config/schema.ts';
/**
 * Skills rendering + init orchestration (init-generators capability, r19).
 * Port of predecessor templates.rs / update_skills.rs / init.rs semantics.
 */
import { localeFallbacks } from '../locale.ts';
import { renderTemplate, type UnitRegistry } from './engine.ts';

export const DEFAULT_SKILL_FILES: readonly string[] = [
  'llman-sdd-explore.md',
  'llman-sdd-propose.md',
  'llman-sdd-draft.md',
  'llman-sdd-apply.md',
  'llman-sdd-verify.md',
  'llman-sdd-quick.md',
  'llman-sdd-specs-compact.md',
  'llman-sdd-archive.md',
  'llman-sdd-graph.md',
  'llman-sdd-apply-cycle.md',
];

export const OPTIONAL_SKILL_FILES: readonly string[] = [
  'llman-sdd-continue.md',
  'llman-sdd-ff.md',
  'llman-sdd-validate.md',
  'llman-sdd-arch-review.md',
  'llman-sdd-wayfinder.md',
  'llman-sdd-research.md',
  'llman-sdd-studio-drift.md',
  'llman-sdd-studio-onboard.md',
  'llman-sdd-studio-collab.md',
  'llman-sdd-specs-structure.md',
  'llman-sdd-specs-doctor.md',
];

export const UNIT_FILES: readonly string[] = [
  'skills/validation-hints.md',
  'skills/human-readable-summary.md',
  'skills/git-native-flow.md',
  'skills/stage-guard.md',
  'skills/ethics-governance.md',
  'skills/version-drift.md',
  'spec/feature-contract.md',
  'skills/structured-protocol.md',
  'skills/cli-footer.md',
];

export const ETHICS_KEYS: readonly string[] = [
  'ethics.risk_level',
  'ethics.prohibited_actions',
  'ethics.required_evidence',
  'ethics.refusal_contract',
  'ethics.escalation_policy',
];

/** All-string globals (predecessor BTreeMap<String, String> semantics). */
/** Skills the model must not load on its own. Init writes the Codex policy file for these. */
export const MANUAL_INVOCATION_SKILLS: readonly string[] = [
  'llman-sdd-apply-cycle',
  'llman-sdd-wayfinder',
  'llman-sdd-specs-compact',
  'llman-sdd-ff',
];

export const OPENAI_EXPLICIT_POLICY = `policy:\n  allow_implicit_invocation: false\n`;

export function buildTemplateVars(config: SddConfig, version: string): Record<string, string> {
  const vars: Record<string, string> = { llman_version: version };
  if (config.specs) {
    vars['specs_enabled'] = 'true';
    if (config.specs.verify_prompt) vars['specs_verify_prompt'] = config.specs.verify_prompt;
  }
  // Every optional skill is installed. Template conditionals that used to
  // follow extra_skills therefore always see the skill as present.
  for (const name of OPTIONAL_SKILL_FILES) {
    const stem = name.replace(/\.md$/u, '');
    const key = `extra_skill_${stem.replace(/^llman-sdd-/u, '').replaceAll('-', '_')}`;
    vars[key] = 'true';
  }
  return vars;
}

export interface TemplateIo {
  exists(path: string): boolean;
  readText(path: string): string;
}

/** Locale-fallback resource load: first locale in the chain that has the file. */
export function loadLocaleResource(
  io: TemplateIo,
  templatesRoot: string,
  locales: readonly string[],
  relativePath: string,
): string | null {
  for (const locale of locales) {
    const path = `${templatesRoot}/${locale}/${relativePath}`;
    if (io.exists(path)) return io.readText(path);
  }
  return null;
}

export function loadUnitRegistry(
  io: TemplateIo,
  templatesRoot: string,
  locales: readonly string[],
): UnitRegistry {
  const units: UnitRegistry = new Map();
  for (const unitFile of UNIT_FILES) {
    const id = unitFile.replace(/\.md$/u, '');
    const content = loadLocaleResource(io, templatesRoot, locales, `units/${unitFile}`);
    if (content !== null) units.set(id, content);
  }
  return units;
}

export interface SkillTemplate {
  name: string;
  content: string;
}

export function skillCandidates(_config: SddConfig): string[] {
  return [...DEFAULT_SKILL_FILES, ...OPTIONAL_SKILL_FILES];
}

export function loadSkillTemplates(
  io: TemplateIo,
  templatesRoot: string,
  config: SddConfig,
  vars: Record<string, string>,
): SkillTemplate[] {
  const locales = localeFallbacks(config.locale);
  const units = loadUnitRegistry(io, templatesRoot, locales);
  const templates: SkillTemplate[] = [];
  for (const skillFile of skillCandidates(config)) {
    const raw = loadLocaleResource(io, templatesRoot, locales, `skills/${skillFile}`);
    if (raw === null) {
      throw new Error(`template not found: skills/${skillFile}`);
    }
    templates.push({ name: skillFile, content: renderTemplate(raw, units, vars) });
  }
  return templates;
}

/** Ethics gate: every rendered skill must carry all five governance keys. */
export function enforceEthicsGovernance(templates: readonly SkillTemplate[]): void {
  for (const t of templates) {
    for (const key of ETHICS_KEYS) {
      if (!t.content.includes(key)) {
        throw new Error(`missing required ethics governance key '${key}' in template '${t.name}'`);
      }
    }
  }
}
