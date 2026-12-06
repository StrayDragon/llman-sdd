/**
 * Skill-surface version checks (`init --check` and the version notice).
 * A skill bundle ships with the CLI, so its `SKILL.md` frontmatter
 * `metadata.version` is the CLI version it was rendered from — one version
 * axis, compared at major.minor granularity so patch releases stay quiet.
 * No local stamp is read — `llmanspec/.sdd-state.json` is retired.
 *
 * `readInstalledSkillEntries` walks `.agents/skills` for every `llman-sdd-*`
 * entry (hub directories and legacy flat `.md` files), reading each in
 * isolation so one broken entry never hides the others.
 */
import { parse as parseYaml } from 'yaml';

import { compareSemver } from '../util/semver.ts';

const VERSION_RE = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*))?$/u;
const FRONTMATTER_START = '---';
const BOM = '\uFEFF';

export interface SkillMeta {
  version: string | null;
}

const EMPTY_META: SkillMeta = { version: null };

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/**
 * Parse the YAML frontmatter block and read `metadata.version`. Missing block,
 * malformed YAML, or a non-semver version all yield null rather than throwing.
 * A leading BOM is tolerated.
 */
export function readSkillMeta(markdown: string): SkillMeta {
  const text = markdown.startsWith(BOM) ? markdown.slice(1) : markdown;
  if (!text.startsWith(FRONTMATTER_START)) return EMPTY_META;
  const end = text.indexOf('\n---', 3);
  if (end < 0) return EMPTY_META;
  let doc: unknown;
  try {
    doc = parseYaml(text.slice(4, end));
  } catch {
    return EMPTY_META;
  }
  if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) return EMPTY_META;
  const metadata = (doc as Record<string, unknown>)['metadata'];
  if (metadata === null || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return EMPTY_META;
  }
  const rawVersion = asString((metadata as Record<string, unknown>)['version']);
  const version = rawVersion !== null && VERSION_RE.test(rawVersion) ? rawVersion : null;
  return { version };
}

/** Back-compat view of {@link readSkillMeta}: just the version. */
export function readSkillVersion(markdown: string): string | null {
  return readSkillMeta(markdown).version;
}

/** `"0.12.2"` → `"0.12"`: the comparison granularity for bundle versions. */
export function majorMinor(version: string): string {
  const [major = '0', minor = '0'] = version.split('.');
  return `${String(Number(major))}.${String(Number(minor))}`;
}

export type SkillVersionState =
  | 'ok'
  | 'ahead'
  | 'stale'
  | 'mixed'
  | 'missing'
  | 'incomplete'
  | 'unreadable';

export interface SkillVersionCheck {
  ok: boolean;
  state: SkillVersionState;
  message: string;
}

const UPDATE_HINT = 'run `llman-sdd init --update`';

/**
 * Judge the installed skill set against the running CLI version. Bundles from
 * the same major.minor pass; older or newer ones fail (an older CLI cannot
 * consume a bundle rendered by a newer one).
 */
export function checkSkillVersions(
  skills: readonly { name: string; markdown: string }[],
  cliVersion: string,
  expectedNames?: readonly string[],
): SkillVersionCheck {
  if (skills.length === 0) {
    return {
      ok: false,
      state: 'missing',
      message: `no llman-sdd skills installed; ${UPDATE_HINT}`,
    };
  }
  const metas = skills.map((skill) => ({ name: skill.name, meta: readSkillMeta(skill.markdown) }));
  const unreadable = metas.filter((entry) => entry.meta.version === null);
  if (unreadable.length > 0) {
    const names = unreadable.map((entry) => entry.name).join(', ');
    return {
      ok: false,
      state: 'unreadable',
      message: `${names}: metadata.version missing; ${UPDATE_HINT}`,
    };
  }
  const minors: string[] = [];
  for (const entry of metas) {
    const minor = majorMinor(entry.meta.version!);
    if (!minors.includes(minor)) minors.push(minor);
  }
  if (expectedNames !== undefined) {
    const present = new Set(skills.map((skill) => skill.name.replace(/\.md$/u, '')));
    const missing = expectedNames.filter((name) => !present.has(name));
    if (missing.length > 0) {
      return {
        ok: false,
        state: 'incomplete',
        message: `missing bundled skills: ${missing.join(', ')}; ${UPDATE_HINT}`,
      };
    }
  }
  if (minors.length > 1) {
    const ordered = minors.toSorted((a, b) => compareSemver(`${a}.0`, `${b}.0`));
    return {
      ok: false,
      state: 'mixed',
      message: `skills disagree on version (${ordered.join(', ')}); ${UPDATE_HINT}`,
    };
  }
  const installed = minors[0]!;
  const cli = majorMinor(cliVersion);
  const cmp = compareSemver(`${installed}.0`, `${cli}.0`);
  if (cmp < 0) {
    return {
      ok: false,
      state: 'stale',
      message: `skills ${installed}.x are older than CLI ${cliVersion}; ${UPDATE_HINT}`,
    };
  }
  if (cmp > 0) {
    return {
      ok: false,
      state: 'ahead',
      message: `skills ${installed}.x are newer than CLI ${cliVersion}; upgrade the CLI or run \`llman-sdd init --update\` to downgrade`,
    };
  }
  return { ok: true, state: 'ok', message: `skills ${installed}.x match CLI ${cliVersion}` };
}

/** Minimal listing + read port; satisfied by CliIo and makeNodeIo. */
type SkillScanIo = { listDir(path: string): string[]; readText(path: string): string };

const SKILLS_BASE = '.agents/skills';

export interface InstalledSkillEntry {
  name: string;
  /** Null when the entry exists but its `SKILL.md` / flat `.md` is unreadable. */
  markdown: string | null;
}

/**
 * Every `llman-sdd-*` entry under `.agents/skills`, read in isolation.
 * Hub directories use `<name>/SKILL.md`; legacy flat files use `<name>.md`.
 */
export function readInstalledSkillEntries(io: SkillScanIo): InstalledSkillEntry[] {
  let names: string[];
  try {
    names = io.listDir(SKILLS_BASE);
  } catch {
    return [];
  }
  const entries: InstalledSkillEntry[] = [];
  for (const name of names.toSorted()) {
    if (!name.startsWith('llman-sdd-')) continue;
    let markdown: string | null = null;
    try {
      markdown = io.readText(
        name.endsWith('.md') ? `${SKILLS_BASE}/${name}` : `${SKILLS_BASE}/${name}/SKILL.md`,
      );
    } catch {
      markdown = null;
    }
    entries.push({ name, markdown });
  }
  return entries;
}

export interface SkillSurfaceScan {
  /** Highest readable `metadata.version`, or null when none is readable. */
  version: string | null;
  /** Distinct major.minor values across readable entries, ascending. */
  minorVersions: string[];
  /** `llman-sdd-*` entries found (directories and legacy flat files). */
  entries: number;
  /** Entries whose frontmatter carried a readable version. */
  readable: number;
}

/** Scan the skill surface for the version notice. */
export function scanInstalledSkills(io: SkillScanIo): SkillSurfaceScan {
  const entries = readInstalledSkillEntries(io);
  let version: string | null = null;
  let readable = 0;
  const minors: string[] = [];
  for (const entry of entries) {
    if (entry.markdown === null) continue;
    const meta = readSkillMeta(entry.markdown);
    if (meta.version === null) continue;
    readable += 1;
    const minor = majorMinor(meta.version);
    if (!minors.includes(minor)) minors.push(minor);
    if (version === null || compareSemver(meta.version, version) > 0) version = meta.version;
  }
  return {
    version,
    minorVersions: minors.toSorted((a, b) => compareSemver(`${a}.0`, `${b}.0`)),
    entries: entries.length,
    readable,
  };
}

/** Highest readable skill version, or null. Thin view of {@link scanInstalledSkills}. */
export function detectInstalledSkillVersion(io: SkillScanIo): string | null {
  return scanInstalledSkills(io).version;
}
