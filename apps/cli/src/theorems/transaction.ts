// Interactive write transaction driver for Human Theorems (validation r190).
//
// The pure r190 machine owns the topology (TTY gate, capability probe, draft
// validation loop, diff confirmation, millisecond unlock/write/relock, rollback).
// This module supplies the real actors. Two properties matter more than anything
// else here:
// - the original file is only unlocked after the human confirms the diff;
// - the wait for the terminal state is event driven, so a human who spends five
//   minutes in the editor is never cut off by a polling deadline.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import {
  discoverTheoremFiles,
  renderTheoremUnifiedDiff,
  validateTheoremSet,
  type TheoremTransactionSpecState,
} from '@llman-sdd/core';
import { createActor, createAsyncLogic } from 'xstate';

import type { CliContext } from '../cli-shared.ts';
import {
  applyStrongLock,
  inspectLock,
  probeLockCapability,
  removeStrongLock,
  type CommandRunner,
  type TheoremPlatform,
} from './os-lock.ts';
import { PromptAborted, type TheoremPromptPort } from './prompts.ts';

// Everything an interactive write needs from the outside world.
export interface TransactionContext {
  root: string;
  // Absolute path of llmanspec/theorems/.
  directory: string;
  // Read-only runner (probes, inspection).
  run: CommandRunner;
  // Terminal-attached runner (sudo password entry, chflags, icacls writes).
  interactiveRun: CommandRunner;
  platform: TheoremPlatform;
  io: CliContext['io'];
  prompt: TheoremPromptPort;
  // File mode reader, so the read-only fallback reports as weak.
  modeOf?: (file: string) => number | null;
  // Terminal check seam: production passes the real TTY probe, tests a stub.
  isTty?: () => boolean;
  /** Diagnostic printer (tests inject a no-op); defaults to console.log. */
  out?: (text: string) => void;
  /** Error printer (tests inject a no-op); defaults to console.error. */
  err?: (text: string) => void;
}

// Mutable draft state shared with the wizard and the diff renderer.
export interface TransactionPlan {
  // Instance-relative path of the target file. The add wizard sets it once the
  // id is known, so validation always sees the real file name.
  targetFile: string;
  // Draft YAML body under edit (ignored when deleteInstead is true).
  yaml: string;
  deleteInstead: boolean;
}

// One editing round: returns the pure-domain issues found (empty when valid).
export type CollectDraftFn = (plan: TransactionPlan) => Promise<string[]>;

export interface TransactionArgs {
  plan: TransactionPlan;
  collectDraft: CollectDraftFn;
  // One-line description printed above the diff.
  summary: string;
}

// Instance-relative POSIX path for an absolute path inside the instance.
function relPath(root: string, absolute: string): string {
  const normalizedRoot = root.replace(/\\/gu, '/').replace(/\/+$/u, '');
  const normalized = absolute.replace(/\\/gu, '/');
  return normalized.startsWith(normalizedRoot + '/')
    ? normalized.slice(normalizedRoot.length + 1)
    : normalized;
}

// Validate the draft as part of the whole workspace: id vs file name, duplicate
// ids and schema errors are all pure-domain checks, and pre-existing breakage is
// surfaced instead of being silently overwritten.
export function validateDraft(context: TransactionContext, plan: TransactionPlan): string[] {
  const targetAbs = join(context.root, plan.targetFile);
  const sources = discoverTheoremFiles(context.directory, context.io)
    .filter((file) => file !== targetAbs)
    .map((file) => ({ filePath: relPath(context.root, file), content: context.io.readText(file) }));
  sources.push({ filePath: plan.targetFile, content: plan.yaml });
  return validateTheoremSet(sources).issues.map((issue) => issue.filePath + ': ' + issue.message);
}

// Wait for a terminal state without polling: the subscription resolves the
// promise exactly when the machine stops being active.
export function waitForFinal(actor: {
  getSnapshot(): { status: string; value: unknown };
  subscribe(listener: (snapshot: { status: string; value: unknown }) => void): {
    unsubscribe(): void;
  };
}): Promise<string> {
  const read = (snapshot: { status: string; value: unknown }): string =>
    typeof snapshot.value === 'string' ? snapshot.value : '';
  const current = actor.getSnapshot();
  if (current.status !== 'active') return Promise.resolve(read(current));
  return new Promise((resolve) => {
    const subscription = actor.subscribe((snapshot) => {
      if (snapshot.status === 'active') return;
      subscription.unsubscribe();
      resolve(read(snapshot));
    });
  });
}

// The OS lock disclaimer, kept beside the confirmation it explains.
export const OS_LOCK_NOTICE = [
  '[OS Immutable Lock Notice]',
  '- Locking applies native OS file immutability/ACL to .yaml files only (directory remains unlocked).',
  '- Routine git pull / git checkout without theorem changes works normally.',
  '- If a remote commit modifies a locked theorem or you remove a locked worktree, Git may report EPERM; run llman-sdd theorem unlock --for-git, finish the Git operation, then run llman-sdd theorem lock.',
  '- Zero vendor lock-in: you can always unlock manually without llman-sdd using the native command printed below.',
  '- Security boundary: OS locks stop non-privileged writes; if an agent runs as root/Admin or has passwordless sudo, rely on least-privilege execution plus Git hook and CI gates.',
].join('\n');

// The unified diff of the pending change (empty when nothing changed).
export function renderDiff(plan: TransactionPlan, original: string): string {
  const diff = renderTheoremUnifiedDiff({
    filePath: plan.targetFile,
    before: original,
    after: plan.yaml,
  });
  return diff === '' ? '(no textual change)' : diff;
}

// A deleted file has no textual diff; the notice states the real effect.
export function renderDeleteNotice(filePath: string): string {
  return ['--- a/' + filePath, '+++ /dev/null', '@@ delete this theorem @@', '-' + filePath].join(
    '\n',
  );
}

// Drive the pure machine with real actors. The only disk mutation happens inside
// unlockAndWrite, after validation and explicit human confirmation.
export async function runWriteTransaction(
  context: TransactionContext,
  args: TransactionArgs,
): Promise<boolean> {
  const { theoremTransactionMachine } = await import('@llman-sdd/core');
  const plan = args.plan;
  const exists = !plan.deleteInstead && context.io.exists(plan.targetFile);
  const original = exists ? context.io.readText(plan.targetFile) : '';
  const out = context.out ?? console.log;
  const err = context.err ?? console.error;

  const actors = {
    checkTty: async () =>
      context.isTty === undefined
        ? process.stdin.isTTY === true && process.stdout.isTTY === true
        : context.isTty(),
    probeLockCapability: async () =>
      probeLockCapability(context.platform, context.run, context.directory).supported,
    collectDraft: async () => {
      try {
        return await args.collectDraft(plan);
      } catch (error) {
        // A human interrupt is not a bug: it abandons the draft safely.
        if (error instanceof PromptAborted) return ['aborted by human'];
        throw error;
      }
    },
    confirmDiff: async () => {
      out('');
      out(plan.deleteInstead ? renderDeleteNotice(plan.targetFile) : renderDiff(plan, original));
      out('');
      out(OS_LOCK_NOTICE);
      out('');
      out('Target: ' + plan.targetFile);
      out('Action: ' + (plan.deleteInstead ? 'DELETE this theorem file' : args.summary));
      out('');
      try {
        return await context.prompt.confirm('Apply this change?');
      } catch (error) {
        if (error instanceof PromptAborted) return false;
        throw error;
      }
    },
    unlockAndWrite: async () => {
      const target = join(context.root, plan.targetFile);
      const unlock = removeStrongLock([target], {
        platform: context.platform,
        run: context.interactiveRun,
      });
      // A brand-new file has nothing to unlock; only a real failure aborts.
      if (!unlock.ok && exists) {
        err('unlock failed: ' + unlock.detail);
        return false;
      }
      if (plan.deleteInstead) {
        context.io.remove(target);
        return true;
      }
      context.io.writeText(target, plan.yaml);
      return true;
    },
    rollbackAndRelock: async () => {
      const target = join(context.root, plan.targetFile);
      if (context.io.exists(plan.targetFile)) {
        applyStrongLock([target], { platform: context.platform, run: context.interactiveRun });
      }
      return true;
    },
    relockAndInspect: async () => {
      // A deleted file must not be re-locked (and cannot be).
      if (plan.deleteInstead) return true;
      const target = join(context.root, plan.targetFile);
      const locked = applyStrongLock([target], {
        platform: context.platform,
        run: context.interactiveRun,
      });
      if (!locked.ok) return false;
      return (
        inspectLock(target, {
          platform: context.platform,
          run: context.run,
          ...(context.modeOf === undefined ? {} : { modeOf: context.modeOf }),
        }) === 'strong'
      );
    },
  };

  const machine = theoremTransactionMachine.provide({
    actors: {
      checkTty: createAsyncLogic({ run: actors.checkTty }),
      probeLockCapability: createAsyncLogic({ run: actors.probeLockCapability }),
      collectDraft: createAsyncLogic({ run: actors.collectDraft }),
      confirmDiff: createAsyncLogic({ run: actors.confirmDiff }),
      unlockAndWrite: createAsyncLogic({ run: actors.unlockAndWrite }),
      rollbackAndRelock: createAsyncLogic({ run: actors.rollbackAndRelock }),
      relockAndInspect: createAsyncLogic({ run: actors.relockAndInspect }),
    },
  });
  const actor = createActor(machine);
  actor.start();
  let finalState = '';
  try {
    finalState = await waitForFinal(actor);
  } finally {
    actor.stop();
  }
  if (finalState === '[结束:已安全重锁]') return true;
  if (finalState === '[结束:取消或待人工恢复]') return false;
  throw new Error('transaction ended in an unexpected state: ' + (finalState || '<unknown>'));
}

// Copy the theorem into a temp directory, hand it to the configured editor, and
// validate what comes back. Returns the accepted YAML, or null when the human
// abandons. The original file is never unlocked during this loop.
export async function editInTempCopy(
  context: TransactionContext,
  filePath: string,
  currentYaml: string,
  validate: (yaml: string) => string[],
): Promise<string | null> {
  const dir = mkdtempSync(join(tmpdir(), 'llman-theorem-'));
  const copy = join(dir, basename(filePath));
  try {
    context.io.writeText(copy, currentYaml);
    for (;;) {
      openEditor(copy);
      const candidate = context.io.readText(copy);
      const issues = validate(candidate);
      if (issues.length === 0) return candidate;
      const err = context.err ?? console.error;
      err('The edited copy is not valid:');
      for (const issue of issues) err('  - ' + issue);
      err('The original file is still locked and unchanged.');
      let next: string;
      try {
        next = await context.prompt.select(
          'What next?',
          [
            { name: 'Continue editing the temp copy', value: 'edit' },
            { name: 'Abandon (original file untouched)', value: 'abandon' },
          ],
          { default: 'edit' },
        );
      } catch (error) {
        if (error instanceof PromptAborted) return null;
        throw error;
      }
      if (next === 'abandon') return null;
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Resolve the editor binary the way every POSIX tool does.
export function resolveEditor(): string {
  const configured = process.env.EDITOR ?? process.env.VISUAL ?? '';
  return configured.trim() === '' ? 'vi' : configured.trim();
}

// Hand the terminal to the editor; nothing is captured or timed out.
function openEditor(file: string): void {
  const result = spawnSync(resolveEditor(), [file], { stdio: 'inherit' });
  if (result.status !== 0) {
    throw new Error('editor exited with code ' + String(result.status ?? 1));
  }
}

export type { TheoremPlatform, TheoremTransactionSpecState };
