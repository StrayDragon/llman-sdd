/**
 * init / --update orchestration (init-generators capability, r19).
 * Scaffold llmanspec/, write managed AGENTS.md blocks, render skills into
 * the .agents/skills namespace (SKILL.md per skill dir), and clean the
 * managed namespace. Pure: all paths are ROOT-RELATIVE strings resolved by
 * the injected InitIo; template resources load through the injected
 * TemplateIo (runtimes point it at TEMPLATES_ROOT).
 */
import { join } from 'node:path';

import { CHANGES_DIR, SPECS_DIR } from '../change/lifecycle.ts';
import { loadConfigDetail } from '../config/load.ts';
import type { SddConfig } from '../config/schema.ts';
import { DEFAULT_LOCALE, localeFallbacks, normalizeLocale } from '../locale.ts';
import { renderTemplate } from '../templates/engine.ts';
import {
  MANUAL_INVOCATION_SKILLS,
  OPENAI_EXPLICIT_POLICY,
  SKILLS_VERSION,
  buildTemplateVars,
  enforceEthicsGovernance,
  loadLocaleResource,
  loadSkillTemplates,
  skillCandidates,
  type TemplateIo,
} from '../templates/skills.ts';
import { type FsPort } from '../util/fsPort.ts';
import { compareSemver } from '../util/semver.ts';
import { DEFAULT_CONFIGS, LLMANSPEC_SCHEMA_URL, prependSchemaHeader } from './defaultConfig.ts';
import { scanInstalledSkills } from './skillCheck.ts';
import {
  findUncommentConfig,
  patchUncommentConfig,
  type UncommentPatchResult,
} from './uncommentConfig.ts';

const MARKER_START = '<!-- LLMANSPEC:START -->';
const MARKER_END = '<!-- LLMANSPEC:END -->';

/**
 * Marker-block update: replace block body if present, else prepend the block.
 * Formatter-friendly (0.0.78 parity): exactly one blank line after START and
 * after END; on the END boundary an existing blank line is preserved verbatim
 * and a missing one is inserted, so repeated updates never accumulate blanks.
 */
export function updateFileWithMarkers(content: string, body: string): string {
  if (content === '') {
    return `${MARKER_START}\n\n${body}\n${MARKER_END}\n`;
  }
  const start = content.indexOf(MARKER_START);
  const end = content.indexOf(MARKER_END);
  if (start !== -1 && end !== -1) {
    if (end < start)
      throw new Error('Invalid marker state: end marker appears before start marker.');
    const suffix = content.slice(end + MARKER_END.length);
    return `${content.slice(0, start)}${MARKER_START}\n\n${body}\n${MARKER_END}${separatorAfterEndMarker(suffix)}`;
  }
  return `${MARKER_START}\n\n${body}\n${MARKER_END}\n\n${content}`;
}

/** Drop a root AGENTS.md managed block. `null` means the file should be removed. */
export function stripManagedBlock(content: string): string | null {
  const start = content.indexOf(MARKER_START);
  const end = content.indexOf(MARKER_END);
  if (start === -1 && end === -1) return content;
  if (start === -1 || end === -1 || end < start) {
    if (start !== -1 && end !== -1 && end < start) {
      throw new Error('Invalid marker state: end marker appears before start marker.');
    }
    return content;
  }
  const before = content.slice(0, start);
  let after = content.slice(end + MARKER_END.length);
  if (before === '') after = after.replace(/^(?:\r?\n)+/u, '');
  else after = after.replace(/^(?:\r?\n)/u, '');
  const rest = before + after;
  if (rest.trim() === '') return null;
  return rest.endsWith('\n') ? rest : `${rest}\n`;
}

function stripRootAgents(io: InitIo): void {
  if (!io.exists('AGENTS.md')) return;
  const next = stripManagedBlock(io.readText('AGENTS.md'));
  if (next === null) io.remove('AGENTS.md');
  else if (next !== io.readText('AGENTS.md')) io.writeText('AGENTS.md', next);
}
function separatorAfterEndMarker(suffix: string): string {
  const br = /^\r?\n/u.exec(suffix);
  if (br === null) return suffix === '' ? '\n' : `\n\n${suffix}`;
  const rest = suffix.slice(br[0].length);
  if (rest === '' || /^\r?\n/u.test(rest)) return suffix;
  return `${br[0]}${suffix}`;
}

export const TEMPLATES_ROOT = join(import.meta.dirname, '..', '..', 'templates');

/** Repo-root-relative filesystem effects needed by the init flow. */
export type InitIo = Pick<
  FsPort,
  'exists' | 'readText' | 'writeText' | 'mkdirp' | 'listDir' | 'removeDir' | 'remove'
>;

function writeDefaultConfig(io: InitIo, locale: string): void {
  const raw = DEFAULT_CONFIGS[normalizeLocale(locale)] ?? DEFAULT_CONFIGS[DEFAULT_LOCALE]!;
  io.mkdirp('llmanspec');
  io.writeText('llmanspec/config.yaml', prependSchemaHeader(raw, LLMANSPEC_SCHEMA_URL));
}

/**
 * Effective-locale precedence (init-generators r50): an explicit `locale` key
 * in the workspace config wins; a CLI option fills a missing key; the built-in
 * default (r18-normalized `zh-Hans`, already baked into config.locale here) is
 * the floor. Per-instance: callers resolve per workspace root, no
 * cross-instance inheritance.
 */
export function resolveEffectiveLocale(input: {
  configLocale: string;
  configLocaleExplicit: boolean;
  optionLocale?: string;
}): string {
  if (input.configLocaleExplicit) return input.configLocale;
  return input.optionLocale ?? input.configLocale;
}

/**
 * Config as rendered: resolve the effective locale per r50 and attach the
 * missing-key WARNING when an existing config lacks the key (a freshly
 * written default config always carries the key, so no warning there).
 */
function withEffectiveLocale(
  detail: ReturnType<typeof loadConfigDetail>,
  optionLocale: string | undefined,
  configExisted: boolean,
  onWarning: ((message: string) => void) | undefined,
): SddConfig {
  const { config, localeExplicit } = detail;
  if (localeExplicit) return config;
  const effective = resolveEffectiveLocale({
    configLocale: config.locale,
    configLocaleExplicit: false,
    optionLocale,
  });
  if (configExisted) {
    onWarning?.(
      `WARNING: config.yaml has no explicit 'locale' key; rendering fell back to '${effective}' (set locale: in config.yaml or pass --locale)`,
    );
  }
  return { ...config, locale: effective };
}

export interface InitResult {
  /** Skill dirs written, in render order ([] when skills injection is off). */
  skills: string[];
  /** llman-sdd-* directories removed by --update namespace cleanup. */
  removed: string[];
  configPath: string;
  /** Set when --update kept a newer-than-bundled skill surface untouched. */
  skillsSkipped?: { installed: string; bundled: string };
  /** Outcome of the idempotent uncomment-config patch (absent when no config file exists). */
  uncomment?: UncommentConfigOutcome;
}

export interface UncommentConfigOutcome {
  path: string;
  changed: boolean;
  addedPreserve: string[];
  addedExclude: string[];
  warning?: string;
}

const SKILLS_BASE = '.agents/skills';

/** Managed llmanspec/AGENTS.md block, plus removal of a root AGENTS.md block. */
function writeManagedBlocks(io: InitIo, templates: TemplateIo, config: SddConfig): void {
  const vars = buildTemplateVars(config);
  const locales = localeFallbacks(config.locale);
  const stubRaw = loadLocaleResource(
    templates,
    TEMPLATES_ROOT,
    locales,
    'llmanspec-agents-stub.md',
  );
  if (stubRaw === null) {
    throw new Error(
      `template resource missing: llmanspec-agents-stub.md (locales tried: ${locales.join(', ')})`,
    );
  }
  const agentsPath = 'llmanspec/AGENTS.md';
  const existing = io.exists(agentsPath) ? io.readText(agentsPath) : '';
  const body = renderTemplate(stubRaw, new Map(), vars);
  io.writeText(agentsPath, updateFileWithMarkers(existing, body));
  stripRootAgents(io);
}

export function runInit(
  io: InitIo,
  templates: TemplateIo,
  opts: {
    update: boolean;
    locale?: string;
    skills: boolean;
    /** Allow --update to overwrite a skill surface newer than the bundle. */
    force?: boolean;
    uncomment?: boolean;
    onWarning?: (message: string) => void;
  },
): InitResult {
  io.mkdirp('llmanspec');

  const configPath = 'llmanspec/config.yaml';
  const configExisted = io.exists(configPath);
  if (!configExisted) writeDefaultConfig(io, opts.locale ?? DEFAULT_LOCALE);
  const config = withEffectiveLocale(
    loadConfigDetail(io.readText(configPath)),
    opts.locale,
    configExisted,
    opts.onWarning,
  );

  const uncomment =
    opts.uncomment === false ? undefined : patchExistingUncommentConfig(io, opts.onWarning);

  io.mkdirp(SPECS_DIR);
  io.mkdirp(`${CHANGES_DIR}/archive`);
  if (!io.exists('llmanspec/specs/.gitkeep')) io.writeText('llmanspec/specs/.gitkeep', '');
  if (!io.exists(`${CHANGES_DIR}/archive/.gitkeep`)) {
    io.writeText(`${CHANGES_DIR}/archive/.gitkeep`, '');
  }

  writeManagedBlocks(io, templates, config);
  const vars = buildTemplateVars(config);
  const skillTemplates = loadSkillTemplates(templates, TEMPLATES_ROOT, config, vars);
  enforceEthicsGovernance(skillTemplates);

  const installedSkills = scanInstalledSkills(io);
  const skillsAhead =
    installedSkills.version !== null && compareSemver(installedSkills.version, SKILLS_VERSION) > 0;
  const keepInstalledSkills = opts.skills && opts.update && skillsAhead && opts.force !== true;

  const removed: string[] = [];
  if (opts.skills && opts.update && !keepInstalledSkills && io.exists(SKILLS_BASE)) {
    const candidates = new Set(skillCandidates(config));
    for (const entry of io.listDir(SKILLS_BASE).toSorted()) {
      if (entry.startsWith('llman-sdd-') && !candidates.has(entry)) {
        io.removeDir(`${SKILLS_BASE}/${entry}`);
        removed.push(entry);
      }
    }
  }

  if (!opts.skills) {
    return { skills: [], removed, configPath, ...(uncomment === undefined ? {} : { uncomment }) };
  }
  if (keepInstalledSkills) {
    return {
      skills: [],
      removed,
      configPath,
      skillsSkipped: { installed: installedSkills.version!, bundled: SKILLS_VERSION },
      ...(uncomment === undefined ? {} : { uncomment }),
    };
  }
  for (const t of skillTemplates) {
    const dirName = t.name;
    const skillDir = `${SKILLS_BASE}/${dirName}`;
    if (opts.update && io.exists(skillDir)) {
      io.removeDir(skillDir);
    }
    io.mkdirp(skillDir);
    io.writeText(`${skillDir}/SKILL.md`, `${t.content.trimEnd()}\n`);
    for (const nested of t.files) {
      const target = `${skillDir}/${nested.relativePath}`;
      const slashIdx = target.lastIndexOf('/');
      if (slashIdx > 0) io.mkdirp(target.slice(0, slashIdx));
      io.writeText(target, `${nested.content.trimEnd()}\n`);
    }
    if (MANUAL_INVOCATION_SKILLS.includes(dirName)) {
      io.mkdirp(`${skillDir}/agents`);
      io.writeText(`${skillDir}/agents/openai.yaml`, OPENAI_EXPLICIT_POLICY);
    }
  }

  return {
    skills: skillTemplates.map((t) => t.name),
    removed,
    configPath,
    ...(uncomment === undefined ? {} : { uncomment }),
  };
}

function patchExistingUncommentConfig(
  io: InitIo,
  onWarning: ((message: string) => void) | undefined,
): UncommentConfigOutcome | undefined {
  const path = findUncommentConfig((candidate) => io.exists(candidate));
  if (path === null) return undefined;
  const patched: UncommentPatchResult = patchUncommentConfig(io.readText(path));
  if (patched.warning !== undefined) onWarning?.(`WARNING: ${path}: ${patched.warning}`);
  if (patched.changed) io.writeText(path, patched.content);
  return {
    path,
    changed: patched.changed,
    addedPreserve: patched.addedPreserve,
    addedExclude: patched.addedExclude,
    ...(patched.warning === undefined ? {} : { warning: patched.warning }),
  };
}

/**
 * r93 --update sweep: refresh the managed blocks of one discovered sub-root
 * (blocks only — no scaffold, no config touch, no skills). Returns false for
 * a missing config (discovery guarantees validity; a race is not fatal).
 */
export function refreshSubRootBlocks(
  io: InitIo,
  templates: TemplateIo,
  onWarning?: (message: string) => void,
): boolean {
  const configPath = 'llmanspec/config.yaml';
  if (!io.exists(configPath)) return false;
  const config = withEffectiveLocale(
    loadConfigDetail(io.readText(configPath)),
    undefined,
    true,
    onWarning,
  );
  writeManagedBlocks(io, templates, config);
  return true;
}
