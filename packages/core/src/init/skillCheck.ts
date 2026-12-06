/**
 * Skill-surface version checks (`init --check` and the version notice).
 * The installed `llman-sdd-*` skills' YAML frontmatter is the only version
 * source: `metadata.version` carries the skills bundle version and
 * `metadata.requires_cli` the CLI range the bundle needs. No local stamp is
 * read — `llmanspec/.sdd-state.json` is retired.
 *
 * `readInstalledSkillEntries` walks `.agents/skills` for every `llman-sdd-*`
 * entry (hub directories and legacy flat `.md` files), reading each in
 * isolation so one broken entry never hides the others.
 */
import { parse as parseYaml } from 'yaml';

import { SKILLS_REQUIRES_CLI } from '../templates/skills.ts';
import { compareSemver } from '../util/semver.ts';

const VERSION_RE = /^\d+\.\d+(?:\.\d+)?$/u;
const CONSTRAINT_RE = /^(>=|<=|>|<|=)?(\d+\.\d+(?:\.\d+)?)$/u;
const FRONTMATTER_START = '---';
const BOM = '\uFEFF';

export interface SkillMeta {
  version: string | null;
  requiresCli: string | null;
}

const EMPTY_META: SkillMeta = { version: null, requiresCli: null };

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/**
 * Parse the YAML frontmatter block and read `metadata.version` /
 * `metadata.requires_cli`. Missing block, malformed YAML, or a non-semver
 * version all yield nulls rather than throwing. A leading BOM is tolerated.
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
  const meta = metadata as Record<string, unknown>;
  const rawVersion = asString(meta['version']);
  const version = rawVersion !== null && VERSION_RE.test(rawVersion) ? rawVersion : null;
  return { version, requiresCli: asString(meta['requires_cli']) };
}

/** Back-compat view of {@link readSkillMeta}: just the bundle version. */
export function readSkillVersion(markdown: string): string | null {
  return readSkillMeta(markdown).version;
}

export interface CliConstraint {
  op: '>=' | '<=' | '>' | '<' | '=';
  version: string;
}

/**
 * Parse a whitespace-separated constraint list (`">=0.12.0 <1.0.0"`). A bare
 * version means equality. Returns null when any token is not understood.
 */
export function parseCliRange(expr: string): CliConstraint[] | null {
  const tokens = expr
    .trim()
    .split(/\s+/u)
    .filter((token) => token !== '');
  if (tokens.length === 0) return null;
  const constraints: CliConstraint[] = [];
  for (const token of tokens) {
    const match = CONSTRAINT_RE.exec(token);
    if (match === null) return null;
    constraints.push({ op: (match[1] ?? '=') as CliConstraint['op'], version: match[2]! });
  }
  return constraints;
}

/** True when `cliVersion` satisfies every constraint; unparsable ranges fail closed. */
export function satisfiesCliRange(cliVersion: string, expr: string | null): boolean {
  if (expr === null || expr.trim() === '') return true;
  const constraints = parseCliRange(expr);
  if (constraints === null) return false;
  return constraints.every(({ op, version: bound }) => {
    const cmp = compareSemver(cliVersion, bound);
    switch (op) {
      case '>=':
        return cmp >= 0;
      case '>':
        return cmp > 0;
      case '<':
        return cmp < 0;
      case '<=':
        return cmp <= 0;
      case '=':
        return cmp === 0;
    }
  });
}

export type SkillVersionState =
  | 'ok'
  | 'ahead'
  | 'stale'
  | 'incompatible'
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
 * Judge the installed skill set against `cliVersion` and the bundled skills
 * version. Stale, mixed, incomplete, incompatible, missing and unreadable sets
 * fail; a set newer than the bundle is allowed (independent installation).
 */
export function checkSkillVersions(
  skills: readonly { name: string; markdown: string }[],
  cliVersion: string,
  bundledVersion: string,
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
  const versions: string[] = [];
  for (const entry of metas) {
    const version = entry.meta.version!;
    if (!versions.some((known) => compareSemver(known, version) === 0)) versions.push(version);
  }
  const highest = versions.reduce(
    (best, version) => (compareSemver(version, best) > 0 ? version : best),
    versions[0]!,
  );
  const aheadOfBundle = compareSemver(highest, bundledVersion) > 0;
  const updateHint = aheadOfBundle
    ? 'run `llman-sdd init --update --force` to downgrade, or align the skills manually'
    : UPDATE_HINT;
  if (expectedNames !== undefined) {
    const present = new Set(skills.map((skill) => skill.name.replace(/\.md$/u, '')));
    const missing = expectedNames.filter((name) => !present.has(name));
    if (missing.length > 0) {
      return {
        ok: false,
        state: 'incomplete',
        message: `missing bundled skills: ${missing.join(', ')}; ${updateHint}`,
      };
    }
  }
  if (versions.length > 1) {
    return {
      ok: false,
      state: 'mixed',
      message: `skills disagree on version (${versions.join(', ')}); ${updateHint}`,
    };
  }
  const installed = versions[0]!;
  const ranges = [
    ...new Set(
      metas.flatMap((entry) => (entry.meta.requiresCli === null ? [] : [entry.meta.requiresCli])),
    ),
  ];
  const unmet = ranges.filter((expr) => !satisfiesCliRange(cliVersion, expr));
  if (unmet.length > 0) {
    return {
      ok: false,
      state: 'incompatible',
      message: `skills ${installed} require CLI ${unmet.join(' and ')}; installed CLI is ${cliVersion}. Upgrade the CLI or install a matching skills bundle`,
    };
  }
  const cmp = compareSemver(installed, bundledVersion);
  if (cmp < 0) {
    return {
      ok: false,
      state: 'stale',
      message: `skills ${installed} are older than bundled ${bundledVersion}; ${UPDATE_HINT}`,
    };
  }
  if (cmp > 0) {
    return {
      ok: true,
      state: 'ahead',
      message: `skills ${installed} are newer than bundled ${bundledVersion} (allowed)`,
    };
  }
  const declared = ranges.length > 0 ? ranges.join(' and ') : SKILLS_REQUIRES_CLI;
  return {
    ok: true,
    state: 'ok',
    message: `skills ${installed} match bundled (requires CLI ${declared})`,
  };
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
  /** `llman-sdd-*` entries found (directories and legacy flat files). */
  entries: number;
  /** Entries whose frontmatter carried a readable version. */
  readable: number;
  /** Every distinct `requires_cli` range declared by readable skills. */
  requiresCli: string[];
}

/**
 * Scan the skill surface. `requires_cli` is collected even from entries whose
 * version is unreadable, so a broken version field cannot hide a range
 * violation.
 */
export function scanInstalledSkills(io: SkillScanIo): SkillSurfaceScan {
  const entries = readInstalledSkillEntries(io);
  let version: string | null = null;
  let readable = 0;
  const requiresCli = new Set<string>();
  for (const entry of entries) {
    if (entry.markdown === null) continue;
    const meta = readSkillMeta(entry.markdown);
    if (meta.requiresCli !== null) requiresCli.add(meta.requiresCli);
    if (meta.version === null) continue;
    readable += 1;
    if (version === null || compareSemver(meta.version, version) > 0) version = meta.version;
  }
  return {
    version,
    entries: entries.length,
    readable,
    requiresCli: [...requiresCli].toSorted(),
  };
}

/** Highest readable skill version, or null. Thin view of {@link scanInstalledSkills}. */
export function detectInstalledSkillVersion(io: SkillScanIo): string | null {
  return scanInstalledSkills(io).version;
}
