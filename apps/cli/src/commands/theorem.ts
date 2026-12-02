// `llman-sdd theorem` read-only command surface (validation r161/r189).
//
// The read face is for both humans and agents: list / show / check / status /
// doctor. Human-only write commands live in theorem-write.ts and are gated on a
// real TTY. No command here ever writes a theorem file.
import { spawnSync } from 'node:child_process';

import {
  THEOREMS_DIR_REL,
  renderMachine,
  selectTheoremsByTag,
  selectTheoremsForPaths,
  type TheoremEntry,
} from '@llman-sdd/core';
import type { Command } from 'commander';

import {
  CliError,
  addReportOutputOptions,
  addSpecDirOption,
  assertCompactJsonPairing,
  formatNotFound,
  resolveCommandRoot,
  resolveOutMode,
  type CliContext,
  type OutMode,
} from '../cli-shared.ts';
import { resolveBaseRef } from '../theorems/base.ts';
import { isUnhealthy } from '../theorems/diagnose.ts';
import { tokenizeCommand } from '../theorems/os-lock.ts';
import { quietAction } from '../theorems/quiet.ts';
import { makeCommandRunner } from '../theorems/runner.ts';
import { loadTheoremWorkspace, type LoadedTheoremWorkspace } from '../theorems/workspace.ts';
import { registerTheoremWrites } from './theorem-write.ts';

// The read-only priority notice, rendered at the top of human output and in the
// machine payload's meta.notice (design 4.2 item 1).
export const THEOREM_READ_ONLY_NOTICE = [
  'Human Theorems are project-level read-only invariants owned exclusively by humans.',
  'Priority: HIGHEST. Do NOT edit, delete, or bypass files under llmanspec/theorems/.',
  'If a requirement or change conflicts with a `severity: hard` theorem, STOP immediately and escalate to the human.',
].join('\n');

// Instance-relative paths git reports as untracked (S5 wild-file signal).
function untrackedTheoremFiles(ctx: CliContext): string[] {
  const out = ctx.git.runOpt(['status', '--porcelain', '--', THEOREMS_DIR_REL]) ?? '';
  const files: string[] = [];
  for (const line of out.split('\n')) {
    if (!line.startsWith('?? ')) continue;
    files.push(line.slice(3).trim());
  }
  return files;
}

function loadFor(ctx: CliContext, directory: string | undefined): LoadedTheoremWorkspace {
  const root = resolveCommandRoot(ctx, directory);
  return loadTheoremWorkspace({
    io: ctx.io,
    root,
    run: makeCommandRunner({ cwd: root }),
    platform: currentPlatformFor(),
    untrackedFiles: untrackedTheoremFiles(ctx),
  });
}

// Platform read is a CLI-boundary concern (core stays platform-agnostic).
function currentPlatformFor(): 'linux' | 'darwin' | 'win32' {
  const platform = process.platform;
  return platform === 'darwin' || platform === 'win32' ? platform : 'linux';
}

// Filter by status/scope/tag the way `theorem list` promises.
function selectTheorems(
  theorems: readonly TheoremEntry[],
  options: { forPaths?: string[]; tag?: string; includeDeprecated?: boolean },
): TheoremEntry[] {
  let selected = [...theorems];
  if (options.includeDeprecated !== true) {
    selected = selected.filter((theorem) => theorem.status === 'active');
  }
  if (options.forPaths !== undefined && options.forPaths.length > 0) {
    selected = selectTheoremsForPaths(selected, options.forPaths);
  }
  if (options.tag !== undefined) selected = selectTheoremsByTag(selected, options.tag);
  return selected;
}

// Serialized DTO shared by every read command (stable field order).
function theoremDto(theorem: TheoremEntry, strength: string): Record<string, unknown> {
  return {
    id: theorem.id,
    title: theorem.title,
    statement: theorem.statement,
    rationale: theorem.rationale,
    severity: theorem.severity,
    status: theorem.status,
    scope: theorem.scope ?? [],
    tags: theorem.tags,
    verify: theorem.verify ?? null,
    filePath: theorem.filePath,
    lockStrength: strength,
  };
}

// `theorem list`: scope-accurate recall of active theorems.
function registerList(theorem: Command, ctx: CliContext): void {
  const list = theorem
    .command('list')
    .description('List Human Theorems (read-only, scope-accurate recall)')
    .option('--for <path...>', 'only theorems whose scope covers these paths')
    .option('--changed', 'only theorems whose scope covers files changed in this branch')
    .option('--tag <tag>', 'only theorems carrying this tag')
    .option('--include-deprecated', 'also show theorems with status: deprecated');
  addReportOutputOptions(list);
  addSpecDirOption(list);
  list.action(
    (options: {
      for?: string[];
      changed?: boolean;
      tag?: string;
      includeDeprecated?: boolean;
      output?: string;
      json?: boolean;
      compactJson?: boolean;
      directory?: string;
    }) => {
      assertCompactJsonPairing(options);
      const mode = resolveOutMode(options.output, options.json, options.compactJson);
      const workspace = loadFor(ctx, options.directory);
      const forPaths = options.changed === true ? changedPaths(ctx) : options.for;
      const theorems = selectTheorems(workspace.theorems, {
        ...(forPaths !== undefined ? { forPaths } : {}),
        ...(options.tag !== undefined ? { tag: options.tag } : {}),
        ...(options.includeDeprecated !== undefined
          ? { includeDeprecated: options.includeDeprecated }
          : {}),
      });
      emitList(theorems, workspace, mode);
    },
  );
}

// Files changed relative to the merge base (the `--changed` recall source).
function changedPaths(ctx: CliContext): string[] {
  const base = resolveBaseRef(ctx);
  // A repository without any commit has nothing to diff; recall is empty.
  if (base === null) return [];
  const out = ctx.git.runOpt(['diff', '--name-only', base, 'HEAD']) ?? '';
  return out
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

function emitList(
  theorems: readonly TheoremEntry[],
  workspace: LoadedTheoremWorkspace,
  mode: OutMode,
): void {
  const items = theorems.map((theorem) =>
    theoremDto(theorem, workspace.lockStrengthByFile[theorem.filePath] ?? 'none'),
  );
  if (mode === 'human') {
    console.log(THEOREM_READ_ONLY_NOTICE);
    console.log('');
    if (items.length === 0) {
      console.log('No Human Theorems matched.');
      return;
    }
    console.log(`Human Theorems (${String(items.length)}):`);
    for (const item of items) {
      console.log(
        `  - theorem:${String(item.id)} (${String(item.title)}) [${String(item.severity)}]`,
      );
      console.log(`    ${String(item.filePath)} (lock: ${String(item.lockStrength)})`);
    }
    return;
  }
  console.log(
    renderMachine(
      { notice: THEOREM_READ_ONLY_NOTICE, stateCode: workspace.diagnosis.code, items },
      mode,
    ),
  );
}

// `theorem show <id>`: one theorem with its native lock state.
function registerShow(theorem: Command, ctx: CliContext): void {
  const show = theorem
    .command('show')
    .description('Show one Human Theorem with its OS lock state')
    .argument('<id>', 'theorem id');
  addReportOutputOptions(show);
  addSpecDirOption(show);
  show.action(
    (
      id: string,
      options: { output?: string; json?: boolean; compactJson?: boolean; directory?: string },
    ) => {
      assertCompactJsonPairing(options);
      const mode = resolveOutMode(options.output, options.json, options.compactJson);
      const workspace = loadFor(ctx, options.directory);
      const theoremEntry = workspace.theorems.find((entry) => entry.id === id);
      if (theoremEntry === undefined) {
        // r171: deterministic candidates so a near-miss id is self-correcting.
        throw new CliError(
          formatNotFound(
            'theorem',
            id,
            workspace.theorems.map((entry) => entry.id),
          ),
        );
      }
      const dto = theoremDto(
        theoremEntry,
        workspace.lockStrengthByFile[theoremEntry.filePath] ?? 'none',
      );
      if (mode === 'human') {
        console.log(`theorem:${theoremEntry.id} — ${theoremEntry.title}`);
        console.log(`  severity: ${theoremEntry.severity}`);
        console.log(`  status:   ${theoremEntry.status}`);
        console.log(`  file:     ${theoremEntry.filePath}`);
        console.log(`  lock:     ${String(dto.lockStrength)}`);
        if (theoremEntry.scope !== undefined) {
          console.log(`  scope:    ${theoremEntry.scope.join(', ')}`);
        }
        console.log('');
        console.log(`Statement: ${theoremEntry.statement}`);
        console.log(`Rationale: ${theoremEntry.rationale}`);
        if (theoremEntry.verify !== undefined) {
          console.log(
            `Verify: ${theoremEntry.verify.command} (timeout ${String(theoremEntry.verify.timeout_sec)}s)`,
          );
        }
        return;
      }
      console.log(renderMachine(dto, mode));
    },
  );
}

// `theorem check`: the read-only gate for agents, CI and hooks.
function registerCheck(theorem: Command, ctx: CliContext): void {
  const check = theorem
    .command('check')
    .description('Validate theorems (YAML/Zod/id, legacy leftovers, locks, verify)')
    .option('--strict', 'require the directory to exist with at least one active theorem')
    .option('--require-locked', 'every theorem file must be natively locked')
    .option('--run-verify', 'execute each verify.command under its timeout')
    .option('--base <ref>', 'base ref for the changed-theorems check (default: merge-base)')
    .option('--deny-changes', 'fail when theorems changed relative to the base ref')
    .option(
      '-q, --quiet',
      'silent gate mode: no output on healthy pass, lock reminder on degraded states',
    );
  addReportOutputOptions(check);
  addSpecDirOption(check);
  check.action(
    (options: {
      strict?: boolean;
      requireLocked?: boolean;
      runVerify?: boolean;
      base?: string;
      denyChanges?: boolean;
      quiet?: boolean;
      output?: string;
      json?: boolean;
      compactJson?: boolean;
      directory?: string;
    }) => {
      if (
        options.quiet === true &&
        (options.json === true ||
          options.compactJson === true ||
          options.output === 'json' ||
          options.output === 'compact-json')
      ) {
        throw new CliError(
          '--quiet cannot be combined with --json, --compact-json, or --output json|compact-json',
          2,
        );
      }
      assertCompactJsonPairing(options);
      const mode = resolveOutMode(options.output, options.json, options.compactJson);
      const outcome = runTheoremCheckDetailed(ctx, options);
      const result = outcome.result;
      if (options.quiet === true) {
        const action = quietAction(result, outcome.culprits);
        if (action.kind === 'silent') return;
        if (action.kind === 'reminder') {
          console.error(action.message);
          return;
        }
      }
      if (mode === 'human') {
        for (const failure of result.failures) console.error(`  - ${failure}`);
        console.log(
          result.ok
            ? `Human Theorems check passed (${String(result.theoremCount)} theorem(s), state ${result.stateCode}).`
            : `Human Theorems check failed (${String(result.failures.length)} issue(s), state ${result.stateCode}).`,
        );
      } else {
        console.log(renderMachine(result, mode));
      }
      if (!result.ok) throw new CliError('theorem check failed');
    },
  );
}

export interface TheoremCheckResult {
  ok: boolean;
  theoremCount: number;
  stateCode: string;
  failures: string[];
}

export interface TheoremCheckOptions {
  strict?: boolean;
  requireLocked?: boolean;
  runVerify?: boolean;
  base?: string;
  denyChanges?: boolean;
  directory?: string;
}

// Quiet mode needs the diagnosis culprits, which never belong in the report DTO.
export interface TheoremCheckOutcome {
  result: TheoremCheckResult;
  culprits: string[];
}

// Shared by `theorem check`, `validate --check` and `change archive`.
export function runTheoremCheckDetailed(
  ctx: CliContext,
  options: TheoremCheckOptions,
): TheoremCheckOutcome {
  const workspace = loadFor(ctx, options.directory);
  const failures: string[] = workspace.validation.issues.map(
    (issue) => `${issue.filePath}: ${issue.message}`,
  );

  // S7: legacy leftovers are a hard failure whenever the directory exists.
  for (const legacy of workspace.legacyFiles) {
    failures.push(`${legacy}: legacy theorem file detected — run \`llman-sdd theorem migrate\``);
  }

  if (options.strict === true) {
    if (!workspace.directoryExists) {
      failures.push(`strict mode requires ${THEOREMS_DIR_REL}/ to exist`);
    } else if (!workspace.theorems.some((entry) => entry.status === 'active')) {
      failures.push('strict mode requires at least one active theorem');
    }
  }

  if (options.requireLocked === true) {
    for (const entry of workspace.theorems) {
      if (workspace.lockStrengthByFile[entry.filePath] !== 'strong') {
        failures.push(`${entry.filePath}: not natively locked`);
      }
    }
  }

  if (options.denyChanges === true) {
    const changed = changedTheoremFiles(ctx, options.base);
    if (changed.length > 0) {
      failures.push(
        `changes under \`${THEOREMS_DIR_REL}/\` detected relative to ${options.base ?? 'merge-base'}: ${changed.join(', ')}`,
      );
    }
  }

  // --run-verify executes each declared command under its own hard timeout.
  if (options.runVerify === true) {
    for (const entry of workspace.theorems) {
      if (entry.status !== 'active' || entry.verify === undefined) continue;
      const outcome = runVerifyCommand(ctx, entry.verify.command, entry.verify.timeout_sec * 1000);
      if (outcome.timedOut) {
        failures.push(
          `${entry.filePath}: verify timed out after ${String(entry.verify.timeout_sec)}s`,
        );
      } else if (outcome.status !== 0) {
        failures.push(`${entry.filePath}: verify failed (exit ${String(outcome.status)})`);
      }
    }
  }

  return {
    result: {
      ok: failures.length === 0,
      theoremCount: workspace.theorems.length,
      stateCode: workspace.diagnosis.code,
      failures,
    },
    culprits: workspace.diagnosis.culprits,
  };
}

// Verdict-only face for `validate --check` and `change archive`.
export function runTheoremCheck(ctx: CliContext, options: TheoremCheckOptions): TheoremCheckResult {
  return runTheoremCheckDetailed(ctx, options).result;
}

// Execute one verify command under a hard timeout. The command is tokenized (no
// shell) so a theorem cannot smuggle shell operators past the gate.
function runVerifyCommand(
  ctx: CliContext,
  command: string,
  timeoutMs: number,
): { status: number; timedOut: boolean } {
  const tokens = tokenizeCommand(command);
  const binary = tokens[0];
  if (binary === undefined) return { status: 1, timedOut: false };
  const result = spawnSync(binary, tokens.slice(1), {
    cwd: ctx.root,
    encoding: 'utf8',
    timeout: timeoutMs,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const timedOut = result.error !== undefined || result.status === null;
  return { status: result.status ?? 1, timedOut };
}

// Theorem files changed relative to a base ref, including uncommitted work so a
// dirty working copy cannot slip a theorem edit past the gate.
export function changedTheoremFiles(ctx: CliContext, base: string | undefined): string[] {
  const ref = resolveBaseRef(ctx, base);
  if (ref === null) return [];
  const committed =
    ctx.git.runOpt(['diff', '--name-only', ref, 'HEAD', '--', THEOREMS_DIR_REL]) ?? '';
  // Unstaged + staged edits against HEAD (agent scripts often stop before commit).
  const dirty = ctx.git.runOpt(['status', '--porcelain', '--', THEOREMS_DIR_REL]) ?? '';
  const files = new Set<string>();
  for (const line of committed.split('\n')) {
    const trimmed = line.trim();
    if (trimmed !== '') files.add(trimmed);
  }
  for (const line of dirty.split('\n')) {
    const trimmed = line.slice(3).trim();
    if (trimmed !== '') files.add(trimmed);
  }
  return [...files].toSorted();
}

// `theorem status` / `theorem doctor`: platform capability and 9-state diagnosis.
function statusPayload(ctx: CliContext, directory: string | undefined): Record<string, unknown> {
  const workspace = loadFor(ctx, directory);
  return {
    platform: workspace.capability.platform,
    capabilitySupported: workspace.capability.supported,
    mechanism: workspace.capability.mechanism,
    stateCode: workspace.diagnosis.code,
    culprits: workspace.diagnosis.culprits,
    recovery: workspace.diagnosis.recovery,
    directoryExists: workspace.directoryExists,
    theoremCount: workspace.theorems.length,
    legacyFiles: workspace.legacyFiles,
    files: workspace.theorems.map((theorem) => ({
      filePath: theorem.filePath,
      lockStrength: workspace.lockStrengthByFile[theorem.filePath] ?? 'none',
    })),
  };
}

function registerStatus(theorem: Command, ctx: CliContext, name: 'status' | 'doctor'): void {
  const cmd = theorem
    .command(name)
    .description(
      name === 'doctor'
        ? 'Diagnose the theorem workspace (non-zero exit on an unhealthy state)'
        : 'Report theorem workspace state and native lock capability',
    );
  addReportOutputOptions(cmd);
  addSpecDirOption(cmd);
  cmd.action(
    (options: { output?: string; json?: boolean; compactJson?: boolean; directory?: string }) => {
      assertCompactJsonPairing(options);
      const mode = resolveOutMode(options.output, options.json, options.compactJson);
      const payload = statusPayload(ctx, options.directory);
      if (mode === 'human') {
        console.log(`platform:  ${String(payload.platform)} (${String(payload.mechanism)})`);
        console.log(`state:     ${String(payload.stateCode)}`);
        console.log(`theorems:  ${String(payload.theoremCount)}`);
        console.log(`recovery:  ${String(payload.recovery)}`);
        for (const file of payload.files as Array<{ filePath: string; lockStrength: string }>) {
          console.log(`  - ${file.filePath} (lock: ${file.lockStrength})`);
        }
      } else {
        console.log(renderMachine(payload, mode));
      }
      if (name === 'doctor' && isUnhealthy(payload.stateCode as never)) {
        throw new CliError(`unhealthy theorem state: ${String(payload.stateCode)}`);
      }
    },
  );
}

// Mount the read-only theorem surface plus the human-only write commands.
export function registerTheorem(program: Command, ctx: CliContext): void {
  const theorem = program
    .command('theorem')
    .description('Inspect human-owned read-only invariants (llmanspec/theorems/)');
  registerList(theorem, ctx);
  registerShow(theorem, ctx);
  registerCheck(theorem, ctx);
  registerStatus(theorem, ctx, 'status');
  registerStatus(theorem, ctx, 'doctor');
  registerTheoremWrites(theorem, ctx);
}
