import { enabledModuleIds, resolveModules, surfaceSkillNames } from '../config/modules.ts';
import type { SddConfig } from '../config/schema.ts';
/**
 * Skills rendering + init orchestration (init-generators capability, r19).
 * Port of predecessor templates.rs / update_skills.rs / init.rs semantics.
 */
import { localeFallbacks } from '../locale.ts';
import { renderTemplate, type UnitRegistry } from './engine.ts';

export interface SkillPackageSpec {
  readonly name: string;
  /** Relative paths under `skills/<name>/` (always includes `SKILL.md`). */
  readonly files: readonly string[];
  /** True for skills that must not be auto-invoked by the model. */
  readonly manualOnly?: boolean;
}

export const SKILL_PACKAGES: readonly SkillPackageSpec[] = [
  {
    name: 'llman-sdd-specs',
    files: [
      'SKILL.md',
      'references/graph-dsl.md',
      'references/graph-hygiene.md',
      'playbooks/doctor.md',
      'playbooks/compact.md',
    ],
  },
  {
    name: 'llman-sdd-studio',
    files: ['SKILL.md', 'playbooks/onboard.md', 'playbooks/collab.md', 'playbooks/drift.md'],
  },
  {
    name: 'llman-sdd-change',
    files: ['SKILL.md', 'playbooks/draft.md', 'playbooks/archive.md'],
  },
  {
    name: 'llman-sdd-review',
    files: ['SKILL.md'],
  },
  {
    name: 'llman-sdd-autopilot',
    files: ['SKILL.md'],
    manualOnly: true,
  },
];

export const DEFAULT_SKILL_FILES: readonly string[] = SKILL_PACKAGES.map((p) => p.name);

export const OPTIONAL_SKILL_FILES: readonly string[] = [];

export const UNIT_FILES: readonly string[] = [
  'spec-tags.md',
  'spec-tag-index.md',
  'gate-evidence.md',
];

export const ETHICS_KEYS: readonly string[] = [
  'ethics.risk_level',
  'ethics.prohibited_actions',
  'ethics.required_evidence',
  'ethics.refusal_contract',
  'ethics.escalation_policy',
];

/** Skills the model must not load on its own. Init writes the Codex policy file for these. */
export const MANUAL_INVOCATION_SKILLS: readonly string[] = SKILL_PACKAGES.filter(
  (p) => p.manualOnly === true,
).map((p) => p.name);

export const OPENAI_EXPLICIT_POLICY = `policy:\n  allow_implicit_invocation: false\n`;

function joinZhList(items: readonly string[], finalConj = '与'): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0]!;
  if (items.length === 2) return `${items[0]!}${finalConj}${items[1]!}`;
  return `${items.slice(0, -1).join('、')}${finalConj}${items[items.length - 1]!}`;
}

export function buildTemplateVars(config: SddConfig, version: string): Record<string, string> {
  const vars: Record<string, string> = { llman_version: version };
  if (config.specs) {
    vars['specs_enabled'] = 'true';
  }
  const modules = resolveModules(config);
  if (modules.specs) vars['modules_specs'] = 'true';
  if (modules.changes) vars['modules_changes'] = 'true';
  if (modules.glossary) vars['modules_glossary'] = 'true';
  if (modules.theorems) vars['modules_theorems'] = 'true';
  vars['modules_enabled_list'] = enabledModuleIds(modules).join('、') || '无（全部关闭）';

  const introSurfaces: string[] = [];
  if (modules.theorems) introSurfaces.push('项目定理');
  if (modules.specs) introSurfaces.push('高层规格');
  if (modules.glossary) introSurfaces.push('术语表');
  if (modules.changes) introSurfaces.push('变更规划');
  vars['modules_intro_surfaces'] =
    introSurfaces.length > 0 ? joinZhList(introSurfaces) : '受控工作流配置';

  const initDirs: string[] = [];
  if (modules.specs) initDirs.push('`llmanspec/specs/`（行为与图谱锚点）');
  if (modules.changes) initDirs.push('`llmanspec/changes/`（活跃规划工作区）');
  if (modules.glossary) initDirs.push('`llmanspec/glossary/`（项目术语表）');
  if (modules.theorems) initDirs.push('`llmanspec/theorems/`（项目定理）');
  vars['modules_init_dirs'] = initDirs.join('、');

  const reviewPointers: string[] = ['diff 范围'];
  if (modules.specs) reviewPointers.push('相关 `specs/`');
  if (modules.theorems) reviewPointers.push('`theorems/`');
  if (modules.changes) reviewPointers.push('change id');
  vars['review_artifact_pointers'] = joinZhList(reviewPointers);

  const facet1Names: string[] = [];
  if (modules.theorems) facet1Names.push('项目定理');
  if (modules.specs) facet1Names.push('规格');
  if (modules.glossary) facet1Names.push('术语');
  vars['review_facet1_title'] = facet1Names.length > 0 ? joinZhList(facet1Names) : '项目约束与语义';

  const facet1Targets: string[] = [];
  if (modules.specs) facet1Targets.push('`specs/` 合约');
  if (modules.glossary) facet1Targets.push('`llmanspec/glossary/` 的 `not` 排除边界');
  vars['review_facet1_targets'] = joinZhList(facet1Targets);

  const criticalClauses: string[] = [];
  if (modules.theorems) criticalClauses.push('直接或语义违背 `hard` 定理');
  if (modules.specs) criticalClauses.push('违背规格');
  criticalClauses.push('门禁复跑失败', '伪造证据');
  vars['review_critical_clauses'] = `${criticalClauses.join('、')}或严重缺陷`;

  if (config.review?.handoff_mode) {
    vars['review_handoff_mode'] = config.review.handoff_mode;
  }
  if (config.review?.handoff_file) {
    vars['review_handoff_file'] = config.review.handoff_file;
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
  unitFiles: readonly string[] = UNIT_FILES,
): UnitRegistry {
  const units: UnitRegistry = new Map();
  for (const unitFile of unitFiles) {
    const id = unitFile.replace(/\.md$/u, '');
    const content = loadLocaleResource(io, templatesRoot, locales, `units/${unitFile}`);
    if (content !== null) units.set(id, content);
  }
  return units;
}

export interface SkillTemplateFile {
  /** Relative path inside the skill directory, e.g. 'playbooks/doctor.md'. */
  relativePath: string;
  content: string;
}

export interface SkillTemplate {
  /** Skill directory name, e.g. 'llman-sdd-specs'. */
  name: string;
  /** Rendered top-level SKILL.md content. */
  content: string;
  /** Rendered nested files inside the skill directory (excluding SKILL.md). */
  files: SkillTemplateFile[];
}

export function skillCandidates(config: SddConfig): string[] {
  const allowed = new Set(surfaceSkillNames(resolveModules(config)));
  allowed.add('llman-sdd-review');
  return SKILL_PACKAGES.map((p) => p.name).filter((name) => allowed.has(name));
}

export function loadSkillTemplates(
  io: TemplateIo,
  templatesRoot: string,
  config: SddConfig,
  vars: Record<string, string>,
): SkillTemplate[] {
  const locales = localeFallbacks(config.locale);
  const units = loadUnitRegistry(io, templatesRoot, locales);
  const candidates = new Set(skillCandidates(config));
  const templates: SkillTemplate[] = [];
  for (const pkg of SKILL_PACKAGES) {
    if (!candidates.has(pkg.name)) continue;
    const mainRaw = loadLocaleResource(io, templatesRoot, locales, `skills/${pkg.name}/SKILL.md`);
    if (mainRaw === null) {
      throw new Error(`template not found: skills/${pkg.name}/SKILL.md`);
    }
    const nested: SkillTemplateFile[] = [];
    for (const rel of pkg.files) {
      if (rel === 'SKILL.md') continue;
      const raw = loadLocaleResource(io, templatesRoot, locales, `skills/${pkg.name}/${rel}`);
      if (raw === null) {
        throw new Error(`template not found: skills/${pkg.name}/${rel}`);
      }
      nested.push({ relativePath: rel, content: renderTemplate(raw, units, vars) });
    }
    templates.push({
      name: pkg.name,
      content: renderTemplate(mainRaw, units, vars),
      files: nested,
    });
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
