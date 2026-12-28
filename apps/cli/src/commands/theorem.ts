import { spawnSync } from 'node:child_process';

import {
  THEOREMS_DIR_REL,
  hintForTheoremCheckFailure,
  hintForTheoremDoctor,
  hintForTheoremListCompact,
  renderMachine,
  renderTheoremIndexTable,
  renderTheoremViolationBlock,
  selectTheoremsByTag,
  selectTheoremsForPaths,
  shouldEmitCliHint,
  toTheoremIndexRow,
  type TheoremEntry,
} from '@llman-sdd/core';
import type { Command } from 'commander';

import {
  CliError,
  addReportOutputOptions,
  addSpecDirOption,
  assertCompactJsonPairing,
  emitCliHint,
  formatNotFound,
  noteDisabledModuleRead,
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

export const THEOREM_READ_ONLY_NOTICE = [
  '项目定理（人类维护，只读）是全仓最高优先级的硬不变量，仅由人类独占维护。',
  '严禁修改、删除、解锁或绕过 llmanspec/theorems/ 下的定理文件。',
  '若需求、规划或实现与任意 `severity: hard` 项目定理冲突，立即停工并向人类汇报冲突细节等待裁决。',
].join('\n');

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

function currentPlatformFor(): 'linux' | 'darwin' | 'win32' {
  const platform = process.platform;
  return platform === 'darwin' || platform === 'win32' ? platform : 'linux';
}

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

function registerList(theorem: Command, ctx: CliContext): void {
  const list = theorem
    .command('list')
    .description('List Human Theorems as a compact index by default (--full for full details)')
    .option('--for <path...>', 'only theorems whose scope covers these paths')
    .option('--changed', 'only theorems whose scope covers files changed in this branch')
    .option('--tag <tag>', 'only theorems carrying this tag')
    .option('--full', 'include full statement, rationale, verify command, and lock details')
    .option('--include-deprecated', 'also show theorems with status: deprecated');
  addReportOutputOptions(list);
  addSpecDirOption(list);
  list.action(
    (options: {
      for?: string[];
      changed?: boolean;
      tag?: string;
      full?: boolean;
      includeDeprecated?: boolean;
      output?: string;
      json?: boolean;
      compactJson?: boolean;
      directory?: string;
    }) => {
      assertCompactJsonPairing(options);
      const mode = resolveOutMode(options.output, options.json, options.compactJson);
      noteDisabledModuleRead(resolveCommandRoot(ctx, options.directory), 'theorems', mode);
      const workspace = loadFor(ctx, options.directory);
      const forPaths = options.changed === true ? changedPaths(ctx) : options.for;
      const theorems = selectTheorems(workspace.theorems, {
        ...(forPaths !== undefined ? { forPaths } : {}),
        ...(options.tag !== undefined ? { tag: options.tag } : {}),
        ...(options.includeDeprecated !== undefined
          ? { includeDeprecated: options.includeDeprecated }
          : {}),
      });
      emitList(
        theorems,
        workspace,
        mode,
        options.full === true,
        options.includeDeprecated === true,
      );
    },
  );
}

function changedPaths(ctx: CliContext): string[] {
  const base = resolveBaseRef(ctx);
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
  full: boolean,
  includeStatus: boolean,
): void {
  const items = full
    ? theorems.map((theorem) =>
        theoremDto(theorem, workspace.lockStrengthByFile[theorem.filePath] ?? 'none'),
      )
    : theorems.map((theorem) => toTheoremIndexRow(theorem, { includeStatus }));
  if (mode === 'human') {
    console.log(THEOREM_READ_ONLY_NOTICE);
    console.log('');
    if (theorems.length === 0) {
      console.log('未匹配到任何项目定理。');
      return;
    }
    if (!full) {
      console.log(renderTheoremIndexTable(theorems, { includeStatus }));
      emitCliHint(hintForTheoremListCompact(), mode);
      return;
    }
    const lockLabel = (s: string): string =>
      s === 'strong' ? '强' : s === 'weak' ? '弱' : s === 'none' ? '无' : s;
    console.log(`项目定理（共 ${String(theorems.length)} 条，人类维护，只读）：`);
    for (const theorem of theorems) {
      const lock = workspace.lockStrengthByFile[theorem.filePath] ?? 'none';
      console.log(`  - 定理：${theorem.id}（${theorem.title}）[${theorem.severity}]`);
      console.log(`    状态：${theorem.status}`);
      console.log(`    文件：${theorem.filePath}（锁：${lockLabel(lock)}）`);
      if (theorem.scope !== undefined && theorem.scope.length > 0) {
        console.log(`    作用域：${theorem.scope.join(', ')}`);
      }
      if (theorem.tags.length > 0) {
        console.log(`    标签：${theorem.tags.join(', ')}`);
      }
      console.log(`    规则：${theorem.statement}`);
      if (theorem.rationale.trim() !== '') {
        console.log(`    依据：${theorem.rationale}`);
      }
      if (theorem.verify !== undefined) {
        console.log(`    校验命令：${theorem.verify.command}`);
      }
    }
    return;
  }
  console.log(
    renderMachine(
      { notice: THEOREM_READ_ONLY_NOTICE, stateCode: workspace.diagnosis.code, items },
      mode,
    ),
  );
  if (!full && theorems.length > 0) {
    emitCliHint(hintForTheoremListCompact(), mode);
  }
}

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
      noteDisabledModuleRead(resolveCommandRoot(ctx, options.directory), 'theorems', mode);
      const workspace = loadFor(ctx, options.directory);
      const theoremEntry = workspace.theorems.find((entry) => entry.id === id);
      if (theoremEntry === undefined) {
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
        const lockText =
          dto.lockStrength === 'strong'
            ? '强'
            : dto.lockStrength === 'weak'
              ? '弱'
              : dto.lockStrength === 'none'
                ? '无'
                : String(dto.lockStrength);
        console.log(`项目定理 (theorem)：${theoremEntry.id} — ${theoremEntry.title}`);
        console.log(`  严重度：${theoremEntry.severity}`);
        console.log(`  状态：${theoremEntry.status}`);
        console.log(`  文件：${theoremEntry.filePath}`);
        console.log(`  锁：${lockText}`);
        if (theoremEntry.scope !== undefined) {
          console.log(`  作用域：${theoremEntry.scope.join(', ')}`);
        }
        console.log('');
        console.log(`规则：${theoremEntry.statement}`);
        console.log(`依据：${theoremEntry.rationale}`);
        if (theoremEntry.verify !== undefined) {
          console.log(
            `校验命令：${theoremEntry.verify.command}（超时 ${String(theoremEntry.verify.timeout_sec)} 秒）`,
          );
        }
        return;
      }
      console.log(renderMachine(dto, mode));
    },
  );
}

function registerCheck(theorem: Command, ctx: CliContext): void {
  const check = theorem
    .command('check')
    .description('Validate theorems (YAML/Zod/id, legacy leftovers, locks, verify)')
    .option(
      '--strict',
      'require at least one active theorem when llmanspec/theorems/ holds theorem files',
    )
    .option(
      '--require-theorems',
      'require llmanspec/theorems/ to exist with at least one active theorem',
    )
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
      requireTheorems?: boolean;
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
      noteDisabledModuleRead(resolveCommandRoot(ctx, options.directory), 'theorems', mode);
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
            ? `项目定理 (theorem) 校验通过（共 ${String(result.theoremCount)} 条，状态 ${result.stateCode}）。`
            : `项目定理 (theorem) 校验失败（${String(result.failures.length)} 项问题，状态 ${result.stateCode}）。`,
        );
      } else {
        console.log(renderMachine(result, mode));
      }
      if (!result.ok) {
        if (shouldEmitCliHint(mode)) {
          if (outcome.violations.length > 0 || outcome.deniedChanges) {
            for (const violation of outcome.violations) {
              console.error(renderTheoremViolationBlock(violation.theorem, violation.detail));
            }
            emitCliHint(hintForTheoremCheckFailure(), mode);
          } else {
            emitCliHint(hintForTheoremDoctor(), mode);
          }
        }
        throw new CliError('theorem check failed');
      }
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
  requireTheorems?: boolean;
  requireLocked?: boolean;
  runVerify?: boolean;
  base?: string;
  denyChanges?: boolean;
  directory?: string;
}

export interface TheoremViolationDetail {
  theorem: TheoremEntry;
  detail: string;
}

export interface TheoremCheckOutcome {
  result: TheoremCheckResult;
  culprits: string[];
  violations: TheoremViolationDetail[];
  deniedChanges: boolean;
}

export function runTheoremCheckDetailed(
  ctx: CliContext,
  options: TheoremCheckOptions,
): TheoremCheckOutcome {
  const workspace = loadFor(ctx, options.directory);
  const failures: string[] = workspace.validation.issues.map(
    (issue) => `${issue.filePath}: ${issue.message}`,
  );
  const violations: TheoremViolationDetail[] = [];
  let deniedChanges = false;

  for (const legacy of workspace.legacyFiles) {
    failures.push(`${legacy}: legacy theorem file detected — run \`llman-sdd theorem migrate\``);
  }

  if (options.strict === true) {
    if (
      workspace.directoryExists &&
      workspace.theorems.length > 0 &&
      !workspace.theorems.some((entry) => entry.status === 'active')
    ) {
      failures.push('strict mode requires at least one active theorem');
    }
  }

  if (options.requireTheorems === true) {
    if (!workspace.directoryExists) {
      failures.push(`--require-theorems requires ${THEOREMS_DIR_REL}/ to exist`);
    } else if (!workspace.theorems.some((entry) => entry.status === 'active')) {
      failures.push('--require-theorems requires at least one active theorem');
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
      deniedChanges = true;
      failures.push(
        `changes under \`${THEOREMS_DIR_REL}/\` detected relative to ${options.base ?? 'merge-base'}: ${changed.join(', ')}`,
      );
    }
  }

  if (options.runVerify === true) {
    for (const entry of workspace.theorems) {
      if (entry.status !== 'active' || entry.verify === undefined) continue;
      const outcome = runVerifyCommand(ctx, entry.verify.command, entry.verify.timeout_sec * 1000);
      if (outcome.timedOut) {
        const detail = `verify timed out after ${String(entry.verify.timeout_sec)}s (${entry.verify.command})`;
        failures.push(
          `${entry.filePath}: verify timed out after ${String(entry.verify.timeout_sec)}s`,
        );
        violations.push({ theorem: entry, detail });
      } else if (outcome.status !== 0) {
        const detail = `verify failed with exit ${String(outcome.status)} (${entry.verify.command})`;
        failures.push(`${entry.filePath}: verify failed (exit ${String(outcome.status)})`);
        violations.push({ theorem: entry, detail });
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
    violations,
    deniedChanges,
  };
}

export function runTheoremCheck(ctx: CliContext, options: TheoremCheckOptions): TheoremCheckResult {
  return runTheoremCheckDetailed(ctx, options).result;
}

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

function isManagedTheoremsAgentsDoc(filePath: string): boolean {
  const norm = filePath.replaceAll('\\', '/');
  return (
    norm === `${THEOREMS_DIR_REL}/AGENTS.md` || norm.endsWith(`/${THEOREMS_DIR_REL}/AGENTS.md`)
  );
}

export function changedTheoremFiles(ctx: CliContext, base: string | undefined): string[] {
  const ref = resolveBaseRef(ctx, base);
  if (ref === null) return [];
  const committed =
    ctx.git.runOpt(['diff', '--no-renames', '--name-only', ref, 'HEAD', '--', THEOREMS_DIR_REL]) ??
    '';
  const dirty = ctx.git.runOpt(['status', '--porcelain', '--', THEOREMS_DIR_REL]) ?? '';
  const files = new Set<string>();
  const record = (raw: string): void => {
    const trimmed = raw.trim();
    if (trimmed !== '' && !isManagedTheoremsAgentsDoc(trimmed)) files.add(trimmed);
  };
  for (const line of committed.split('\n')) record(line);
  for (const line of dirty.split('\n')) {
    const payload = line.slice(3).trim();
    if (payload === '') continue;
    for (const segment of payload.split(' -> ')) record(segment);
  }
  return [...files].toSorted();
}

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
        const lockText = (s: string): string =>
          s === 'strong' ? '强' : s === 'weak' ? '弱' : s === 'none' ? '无' : s;
        console.log(`平台：${String(payload.platform)}（${String(payload.mechanism)}）`);
        console.log(`状态码：${String(payload.stateCode)}`);
        console.log(`项目定理 (theorems) 数：${String(payload.theoremCount)}`);
        console.log(`恢复建议：${String(payload.recovery)}`);
        for (const file of payload.files as Array<{ filePath: string; lockStrength: string }>) {
          console.log(`  - ${file.filePath}（锁：${lockText(file.lockStrength)}）`);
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
