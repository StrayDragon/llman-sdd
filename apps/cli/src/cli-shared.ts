/**
 * Leaf module shared by every command group: version/templateIo wiring, config
 * readers, change-id resolution, output-mode helpers and misc constants.
 * Command modules depend one-way on this file; it must not import any of them.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

import {
  ChangeIdResolveError,
  collectChanges,
  compareSemver,
  discoverSpecs,
  embeddedTemplates,
  formatCliHint,
  loadConfig,
  loadConfigDetail,
  majorMinor,
  makeEmbeddedTemplateIo,
  resolveChangeId,
  resolveInstanceRoot,
  resolveModules,
  renderMachine,
  scanInstalledSkills,
  shouldEmitCliHint,
  specsPrefixOfInstance,
  type CliHint,
  type ModuleSurfaceId,
  type ResolvedModules,
  type TemplateIo,
} from '@llman-sdd/core';
import type { Command } from 'commander';

import pkg from '../package.json' with { type: 'json' };
import { makeCliGit, makeIo } from './io.ts';

export type { Command } from 'commander';

/**
 * T21 CliContext (cli r108): the per-run resolution injected into every
 * registerXxx — terminal IO, git port, instance root and working directory.
 * Constructed once by `makeCliContext` at assembly time; command bodies take
 * io/git/root from here instead of reading process state ad hoc.
 */
export interface CliContext {
  io: ReturnType<typeof makeIo>;
  git: ReturnType<typeof makeCliGit>;
  root: string;
  cwd: string;
}

/** Build the run context for `cwd` (defaults to the launch directory). */
export function makeCliContext(cwd: string = process.cwd()): CliContext {
  return { io: makeIo(cwd), git: makeCliGit(cwd), root: cwd, cwd };
}

const baseVersion = process.env.LLMAN_SDD_DEV_BUILD_VERSION ?? pkg.version;

/**
 * Dev-tree marker (`+dirty.N`): appended when the checkout has uncommitted
 * changes, so `--version` / drift notices distinguish "released build" from
 * "hacking on the library" at a glance. Best-effort — git failure keeps the
 * plain version; cached per process.
 */
let dirtySuffix: string | null | undefined;

function computeDirtySuffix(): string {
  // Dual-runtime surface: `node:child_process.spawnSync` (not `Bun.spawnSync`). ~keep
  // It reports a missing git binary through `error` and a non-zero exit through
  // `status` instead of throwing, so the degradation is explicit — a wide catch
  // around this block would also swallow ReferenceError from the parsing below.
  const probe = spawnSync('git', ['status', '--porcelain'], {
    cwd: import.meta.dirname,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  if (probe.error !== undefined || probe.status !== 0) return '';
  const lines = (probe.stdout?.toString() ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '');
  return lines.length > 0 ? `+dirty.${lines.length}` : '';
}

export function versionDisplay(): string {
  dirtySuffix ??= computeDirtySuffix();
  return `${baseVersion}${dirtySuffix}`;
}

/** Package version without the dirty suffix (drift comparison baseline). */
export const version: string = baseVersion;

// Compiled single-file binaries have no on-disk templates and Bun <= 1.4.x has ~keep
// no embedding mechanism, so scripts/build-binary.ts injects the template
// table through the literal define `process.env.LLMAN_SDD_DEV_BUILD_EMBEDDED_TEMPLATES`
// (define only rewrites literal member access — the read must stay here, not
// in core); every non-compiled run keeps reading the real filesystem (npm/
// source/Node). Both init and `review --export-html` resolve through this one
// seam.
const embedded = embeddedTemplates(process.env.LLMAN_SDD_DEV_BUILD_EMBEDDED_TEMPLATES);
export const templateIo: TemplateIo = embedded
  ? makeEmbeddedTemplateIo(embedded)
  : {
      exists: (p) => existsSync(p),
      readText: (p) => readFileSync(p, 'utf8'),
    };

/** CLI io rooted at the launch cwd; call at action time so cwd is read per command. */
export function newIo(): ReturnType<typeof makeIo> {
  return makeIo(process.cwd());
}

/**
 * D5: unified error export. Domain/usage errors thrown from command actions
 * surface as a single `Error: <message>` line via main.ts with the carried
 * exit code — commands must NOT set `process.exitCode` directly.
 */
export class CliError extends Error {
  readonly exitCode: number;
  constructor(message: string, exitCode = 1) {
    super(message);
    this.exitCode = exitCode;
  }
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    Array.from({ length: n + 1 }, () => 0),
  );
  for (let i = 0; i <= m; i++) dp[i]![0] = i;
  for (let j = 0; j <= n; j++) dp[0]![j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i]![j] = Math.min(dp[i - 1]![j]! + 1, dp[i]![j - 1]! + 1, dp[i - 1]![j - 1]! + cost);
    }
  }
  return dp[m]![n]!;
}

/**
 * Deterministic not-found candidates: prefix (lexicographic), then substring
 * (non-prefix, lexicographic), then edit distance <= 2 (distance then lex).
 * Case-sensitive. At most `limit` entries. Same input always same output.
 */
export function pickNotFoundCandidates(query: string, ids: readonly string[], limit = 5): string[] {
  const unique = [...new Set(ids)];
  const byLex = (a: string, b: string): number => a.localeCompare(b);
  const prefix = unique.filter((id) => id.startsWith(query)).toSorted(byLex);
  const used = new Set(prefix);
  const substr = unique.filter((id) => !used.has(id) && id.includes(query)).toSorted(byLex);
  for (const id of substr) used.add(id);
  const fuzzy = unique
    .filter((id) => !used.has(id) && levenshtein(query, id) <= 2)
    .toSorted((a, b) => {
      const da = levenshtein(query, a);
      const db = levenshtein(query, b);
      return da !== db ? da - db : byLex(a, b);
    });
  for (const id of fuzzy) used.add(id);
  const rest = unique.filter((id) => !used.has(id)).toSorted(byLex);
  return [...prefix, ...substr, ...fuzzy, ...rest].slice(0, limit);
}

export function formatNotFound(kind: string, query: string, ids: readonly string[]): string {
  const picks = pickNotFoundCandidates(query, ids);
  if (picks.length === 0) return `${kind} not found: ${query}`;
  return `${kind} not found: ${query}. Available: ${picks.join(', ')}`;
}

/** Single exit-code write point for non-error result paths (e.g. sweep verdicts). */
export function exitWith(code: number): void {
  process.exitCode = code;
}

/**
 * Per-root specs dir (r94): the nearest llmanspec/ instance at or above the
 * start dir (--directory override). Identity 'llmanspec/specs' when the cwd
 * is itself the instance root — legacy relative output paths stay
 * byte-identical there.
 */
export function resolveRootSpecsDir(
  directory?: string,
  io: ReturnType<typeof makeIo> = newIo(),
): string {
  const start = directory ?? io.root;
  const root = resolveInstanceRoot(start, io);
  if (root === null) {
    throw new CliError(`no llmanspec root at or above: ${start}`);
  }
  const absolute = isAbsolute(root) ? root : resolve(io.root, root);
  return sameDir(absolute, io.root) ? 'llmanspec/specs' : join(absolute, 'llmanspec', 'specs');
}

/** Path identity by absolute resolution (`a` and `b` denote the same directory). */
function sameDir(a: string, b: string): boolean {
  return resolve(a) === resolve(b);
}

/** Spec entries of the resolved instance root (per-root registry, r94). */
export function loadRootSpecEntries(
  directory?: string,
  io: ReturnType<typeof makeIo> = newIo(),
): ReturnType<typeof discoverSpecs> {
  return discoverSpecs(resolveRootSpecsDir(directory, io), io);
}

/** One-time legacy `bdd:` migration warning — printed to stderr by the first
 * config-reading command of a process (specs-check-config-and-unbound-feed). */
let legacyBddWarningShown = false;

function warnLegacyBdd(elevated: boolean): void {
  if (!elevated || legacyBddWarningShown) return;
  legacyBddWarningShown = true;
  console.error(
    '[WARNING] llmanspec/config.yaml uses the legacy `bdd:` section — migrate to `specs:` (`bdd.run_command` → `specs.check_command`). Run `llman-sdd project migrate prompt --from-version 0.5.0 --to-version 0.6.0`.',
  );
}

/** One-time removed-key warning (config-schema r102): `specs.check_transitions`
 * is stripped at load; transition validation is tag-scoped (validation r104). */
let legacyCheckTransitionsWarningShown = false;

function warnLegacyCheckTransitions(stripped: boolean): void {
  if (!stripped || legacyCheckTransitionsWarningShown) return;
  legacyCheckTransitionsWarningShown = true;
  console.error(
    '[WARNING] llmanspec/config.yaml `specs.check_transitions` was removed — graph validation is whitelist tag-scoped per scenario (@flow / @state / @nodes / @decision_table). Delete the key. Run `llman-sdd project migrate prompt --from-version 0.8.0 --to-version 0.9.0`.',
  );
}

/** One-time unknown `modules:` key warning (config-modules r227). */
let unknownModuleKeysWarningShown = false;

function warnUnknownModuleKeys(keys: readonly string[]): void {
  if (keys.length === 0 || unknownModuleKeysWarningShown) return;
  unknownModuleKeysWarningShown = true;
  console.error(
    `[WARNING] llmanspec/config.yaml modules 含未知配置键（${keys.join('、')}），已忽略；合法键为 specs/changes/glossary/theorems`,
  );
}

/** One-time ignored-`specs:`-segment warning (config-modules r227). */
let specsSegmentIgnoredWarningShown = false;

function warnSpecsSegmentIgnored(keys: readonly string[]): void {
  if (keys.length === 0 || specsSegmentIgnoredWarningShown) return;
  specsSegmentIgnoredWarningShown = true;
  console.error(
    `[WARNING] llmanspec/config.yaml modules.specs 为 false，specs 段配置项（${keys.join('、')}）将被忽略；如需恢复规格校验请在 modules 中同时启用 specs`,
  );
}

/** Surface the legacy-section warnings from a raw config source (config command). */
export function warnLegacyBddOnce(source: string): void {
  if (
    legacyBddWarningShown &&
    legacyCheckTransitionsWarningShown &&
    unknownModuleKeysWarningShown &&
    specsSegmentIgnoredWarningShown
  )
    return;
  const detail = loadConfigDetail(source);
  warnLegacyBdd(detail.legacyBddElevated);
  warnLegacyCheckTransitions(detail.legacyCheckTransitionsStripped);
  warnUnknownModuleKeys(detail.unknownModuleKeys);
  warnSpecsSegmentIgnored(detail.specsSegmentIgnoredKeys);
}

/**
 * Skill-surface notice (version-awareness): the installed `llman-sdd-*` skills'
 * frontmatter is the only version source — the retired local stamp
 * (`llmanspec/.sdd-state.json`) is never read. The surface lives at the git
 * toplevel so sub-root instances share it; the instance root is the fallback
 * when the toplevel carries no readable skills. One stderr line per process
 * per signal; silent-OK when the surface is present and current.
 */
let skillSurfaceShown = false;

export function skillSurfaceRoot(root: string): string {
  const toplevel = makeCliGit(root).runOpt(['rev-parse', '--show-toplevel']);
  return toplevel === null ? root : resolve(toplevel);
}

const MANAGED_BLOCK_START = '<!-- LLMANSPEC:START -->';

/**
 * An instance is "initialized" when `init` wrote the managed AGENTS block.
 * Bare `llmanspec/` directories (config only, hand-made fixtures) never had a
 * skill surface to lose, so they stay silent instead of nagging every command.
 */
function hasManagedBlock(root: string): boolean {
  try {
    const io = makeIo(root);
    return (
      io.exists('llmanspec/AGENTS.md') &&
      io.readText('llmanspec/AGENTS.md').includes(MANAGED_BLOCK_START)
    );
  } catch {
    return false;
  }
}

export function noteSkillSurfaceOnce(root: string = process.cwd()): void {
  if (skillSurfaceShown) return;
  skillSurfaceShown = true;
  const surfaceRoot = skillSurfaceRoot(root);
  let scan = scanInstalledSkills(makeIo(surfaceRoot));
  if (scan.readable === 0 && surfaceRoot !== root) {
    scan = scanInstalledSkills(makeIo(root));
  }
  if (scan.readable === 0) {
    if (!hasManagedBlock(root)) return;
    const subRootHint = root === surfaceRoot ? '' : ' (sub-root instances need `init --skills`)';
    console.error(
      `[WARNING] no readable llman-sdd skills under ${surfaceRoot}/.agents/skills; run \`llman-sdd init --update\`${subRootHint}.`,
    );
    return;
  }
  if (scan.minorVersions.length > 1) {
    console.error(
      `[WARNING] installed llman-sdd skills disagree on version (${scan.minorVersions.join(', ')}); run \`llman-sdd init --update\`.`,
    );
    return;
  }
  if (scan.version === null) return;
  const installed = scan.version;
  const installedMinor = majorMinor(installed);
  const cliMinor = majorMinor(version);
  const cmp = compareSemver(`${installedMinor}.0`, `${cliMinor}.0`);
  if (cmp < 0) {
    console.error(
      `[NOTE] installed llman-sdd skills are ${installedMinor}.x, older than CLI ${version}. Run \`llman-sdd init --check\` and, if it reports a mismatch, \`llman-sdd init --update\`.`,
    );
    return;
  }
  if (cmp > 0) {
    console.error(
      `[WARNING] installed llman-sdd skills are ${installedMinor}.x, newer than CLI ${version}. Upgrade the CLI or run \`llman-sdd init --update\` to downgrade.`,
    );
  }
}

export function loadCliConfig(root: string = process.cwd()): ReturnType<typeof loadConfig> | null {
  const configPath = join(root, 'llmanspec', 'config.yaml');
  if (!existsSync(configPath)) return null;
  const detail = loadConfigDetail(readFileSync(configPath, 'utf8'));
  warnLegacyBdd(detail.legacyBddElevated);
  warnLegacyCheckTransitions(detail.legacyCheckTransitionsStripped);
  warnUnknownModuleKeys(detail.unknownModuleKeys);
  warnSpecsSegmentIgnored(detail.specsSegmentIgnoredKeys);
  if (root === process.cwd()) noteSkillSurfaceOnce();
  return detail.config;
}

/** Resolved optional-module switches for one instance root (config-modules). */
export function loadCliModules(root: string = process.cwd()): ResolvedModules {
  return resolveModules(loadCliConfig(root));
}

export const MODULE_SURFACE_CN_LABELS: Record<string, string> = {
  specs: '规格 (specs)',
  changes: '变更 (changes)',
  glossary: '术语表 (glossary)',
  theorems: '项目定理 (theorems)',
};

export function assertModuleEnabledForWrite(root: string, id: ModuleSurfaceId): void {
  if (loadCliModules(root)[id]) return;
  throw new CliError(
    `可选模块配置 ${MODULE_SURFACE_CN_LABELS[id] ?? id} 已关闭，写入被拒绝；如需写入请先在 llmanspec/config.yaml 的 modules 段启用 ${id}（改为 true 或删除该键）`,
    1,
  );
}

export function noteDisabledModuleRead(
  root: string,
  id: ModuleSurfaceId,
  mode: OutMode = 'human',
): void {
  if (loadCliModules(root)[id]) return;
  emitCliNote(
    `可选模块配置 ${MODULE_SURFACE_CN_LABELS[id] ?? id} 已关闭；显式作用域优先，本次按磁盘存量读取/检查`,
    mode,
  );
}

export function cliMaxScanDepth(program: Command): number {
  const raw = program.opts().maxScanDepth as string | undefined;
  const n = raw !== undefined ? Number(raw) : 8;
  if (!Number.isInteger(n) || n < 1) {
    throw new CliError(`--max-scan-depth must be >= 1 (got ${raw})`, 2);
  }
  return n;
}

/**
 * r61: shared predecessor r112 change id resolution for every change-taking command.
 * Emits the `(prefix match)` hint on stderr; fails by throwing CliError (the
 * unified exit renders the single `Error: <message>` line and exit code 1).
 */
export function resolveChangeIdOrExit(
  ctx: CliContext,
  program: Command,
  input: string,
  opts: { suppressHint?: boolean } = {},
): { id: string; viaPrefix: boolean } {
  const maxScanDepth = cliMaxScanDepth(program);
  try {
    const resolved = resolveChangeId(ctx.io, ctx.root, input, { maxScanDepth });
    if (resolved.viaPrefix && opts.suppressHint !== true) {
      console.error(`'${input}' -> '${resolved.id}' (prefix match)`);
    }
    return resolved;
  } catch (error) {
    if (error instanceof ChangeIdResolveError && error.message.startsWith('change not found:')) {
      const ids = collectChanges(ctx.io, ctx.root, new Date(0), { maxScanDepth }).map(
        (c) => c.name,
      );
      throw new CliError(formatNotFound('change', input, ids), 1);
    }
    throw error;
  }
}

export type OutMode = 'toon' | 'json' | 'compact-json' | 'human';

/**
 * D4: shared output-flag surface for every report command. Mounts the unified
 * `--output <toon|json|compact-json|human>` plus the predecessor-compatibility alias
 * flags (`--json` / `--compact-json`), so report commands no longer duplicate
 * `.option('--output', ...)` registrations. `outputHint` lets a command keep a
 * richer value-domain description (show's legacy JSON modifiers).
 */
export function addReportOutputOptions(cmd: Command, opts: { outputHint?: string } = {}): void {
  cmd
    .option(
      '--output <mode>',
      opts.outputHint ?? 'report format: toon (default) | json | compact-json | human',
    )
    .option('--json', 'emit structured JSON (v1 compatibility alias)')
    .option(
      '--compact-json',
      'single-line JSON alias; must pair with --json (not with --output toon|human)',
    );
}

/**
 * toon-default-output: explicit `--output` wins, then the predecessor-parity legacy
 * flags, then the toon default. Legacy `--compact-json` keeps its predecessor guard
 * (must pair with `--json`) — standalone compact goes through `--output`.
 * Invalid `--output` values are usage errors (exit 2) and throw CliError.
 */
export function resolveOutMode(
  output: string | undefined,
  legacyJson: boolean | undefined,
  legacyCompact: boolean | undefined,
): OutMode {
  const modes: readonly string[] = ['toon', 'json', 'compact-json', 'human'];
  if (output !== undefined) {
    if (!modes.includes(output)) {
      throw new CliError(`invalid --output: ${output} (toon | json | compact-json | human)`, 2);
    }
    return output as OutMode;
  }
  if (legacyCompact) return 'compact-json';
  if (legacyJson) return 'json';
  return 'toon';
}

/**
 * Legacy `--compact-json` guard (see resolveOutMode): standalone compact is
 * rejected (usage error, exit 2) unless paired with `--json` or an explicit
 * `--output`.
 */
export function assertCompactJsonPairing(options: {
  compactJson?: boolean;
  json?: boolean;
  output?: string;
}): void {
  if (options.compactJson === true && options.json !== true) {
    if (options.output === undefined || options.output === 'toon' || options.output === 'human') {
      throw new CliError('--compact-json requires --json', 2);
    }
  }
}

export const SKILL_DESCRIPTIONS: Record<string, string> = {
  'llman-sdd-specs': 'Author, evolve, and validate llmanspec/specs/*.feature behavior specs',
  'llman-sdd-studio':
    'Visual spec negotiation, onboarding, and code-drift reconciliation in Studio',
  'llman-sdd-change': 'Optional cross-session change scaffolding, branch binding, and archiving',
  'llman-sdd-review': 'Independent read-only multi-perspective review with preflight enforcement',
  'llman-sdd-autopilot': 'Manual-only controlled implementation, gate, and independent review loop',
};
export const skillDesc = (name: string): string => SKILL_DESCRIPTIONS[name] ?? '';

/**
 * Emit a single-line JIT hint (`[hint] next:` / `[hint] fix:`) to stderr in non-JSON modes.
 * Keeps stdout 100% pure for JSON / compact-json / TOON consumers (cli r203).
 */
export function emitCliHint(hint: CliHint | null | undefined, mode: OutMode = 'human'): void {
  if (!hint || !shouldEmitCliHint(mode)) return;
  console.error(formatCliHint(hint));
}

/**
 * Emit a single-line `[NOTE]` to stderr in non-JSON modes.
 * Keeps stdout 100% pure for JSON / compact-json consumers.
 */
export function emitCliNote(note: string, mode: OutMode = 'human'): void {
  if (!note || !shouldEmitCliHint(mode)) return;
  console.error(`[NOTE] ${note}`);
}

/**
 * Tolerant specs-dir half of the root fork (show gates trailer): bare
 * changes-only workspaces have no resolvable instance root; there the legacy
 * relative identity is kept so discovery yields an empty set (predecessor
 * behavior) instead of failing the change path.
 *
 * r115: the dir is derived from the ALREADY re-anchored context alone. The
 * resolved instance root decides the registry, so the two output faces of one
 * command cannot disagree; re-resolving `--directory` from the launch context
 * would return a launch-relative path that the re-anchored io re-joins into a
 * non-existent directory, silently emptying the gate.
 */
export function resolveRootSpecsDirTolerant(ctx: CliContext): string {
  try {
    return resolveRootSpecsDir(undefined, ctx.io);
  } catch {
    return 'llmanspec/specs';
  }
}

/**
 * r115/r116/r118: re-root a command context onto the resolved instance root.
 * Start = `--directory` when given, else the launch root, through the shared
 * operator (nearest valid instance at or above it). The returned io/git are
 * anchored at that root, so root-relative read AND write paths (e.g. the
 * `llmanspec/.context` index store) stay inside the resolved instance instead
 * of the launch directory. When the launch directory already is the instance
 * — every single-root invocation — the original context is returned untouched,
 * so byte parity holds by construction.
 */
export function reRootContext(ctx: CliContext, directory?: string): CliContext {
  const resolved = resolveCommandRoot(ctx, directory);
  const root = isAbsolute(resolved) ? resolved : resolve(ctx.cwd, resolved);
  if (root === ctx.root) return ctx;
  return { io: makeIo(root), git: makeCliGit(root), root, cwd: ctx.cwd };
}

/**
 * r108/r109: the single root-resolution operator. Start = `--directory` when
 * given, else the launch root; resolves the nearest instance at or above it
 * (the launch root itself when it already is one — single-root byte parity).
 * Throws the shared domain error when no instance exists at or above start.
 */
export function resolveCommandRoot(ctx: CliContext, directory?: string): string {
  const given = directory ?? ctx.root;
  const root = resolveInstanceRoot(resolve(given), ctx.io);
  if (root === null) throw new CliError(`no llmanspec root at or above: ${given}`);
  return root;
}

/**
 * r109: the shared `--directory <path>` instance-root override, one declared
 * surface mounted on every command that resolves a root.
 */
export function addSpecDirOption(cmd: Command): void {
  cmd.option(
    '--directory <path>',
    'instance root resolution start (default: nearest llmanspec/ at or above cwd)',
  );
}

/**
 * r119: the specs-landed prefix for ctx's instance root — the same
 * git-toplevel-relative derivation as the r118 number harvest
 * (`harvestForRoot`), so the close-out gate and the harvest can never
 * disagree about which `llmanspec/` tree a change belongs to. Forward slashes
 * always: git diff --name-only emits them on every platform.
 */
export function instanceDirRelFor(ctx: CliContext): string {
  const top = ctx.git.runOpt(['rev-parse', '--show-toplevel']) ?? ctx.root;
  return relative(top, resolve(ctx.root)).split(sep).join('/');
}

export function specsPrefixFor(ctx: CliContext): string {
  return specsPrefixOfInstance(instanceDirRelFor(ctx));
}

/**
 * T18 emitReport (design 2.2): the single output pipeline for report commands
 * — pairing guard, out-mode resolution, machine render, human fallback. The
 * machine branch always `console.log`s the rendered payload; `humanFn` (when
 * given) produces the human text instead. Byte-for-byte identical to the
 * per-command logic it replaces.
 */
export function emitReport(
  ir: unknown,
  options: { output?: string; json?: boolean; compactJson?: boolean },
  humanFn?: () => string,
): void {
  assertCompactJsonPairing(options);
  const mode = resolveOutMode(options.output, options.json, options.compactJson);
  if (mode === 'human') {
    if (humanFn === undefined) throw new CliError('human renderer missing for human mode', 2);
    console.log(humanFn());
    return;
  }
  console.log(renderMachine(ir, mode));
}
