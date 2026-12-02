// llman-sdd theorem human-only write commands (validation r190).
//
// Every write path requires a real interactive TTY (stdin and stdout) and has no
// --yes escape hatch: agents must stop and escalate instead. The edit transaction
// itself is driven by the pure r190 state machine; this module supplies the
// actors (TTY check, capability probe, wizard, diff confirmation, atomic
// unlock/write/relock) and the command surface.
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

import { THEOREMS_DIR_REL, discoverTheoremFiles, validateTheoremSet } from '@llman-sdd/core';
import type { Command } from 'commander';

import { CliError, resolveCommandRoot, type CliContext } from '../cli-shared.ts';
import { promptEditTheorem, promptNewTheorem, type TheoremDraft } from '../theorems/draft.ts';
import {
  applyStrongLock,
  applyWeakFallbackLock,
  inspectLock,
  joinCommands,
  nativeCommands,
  probeLockCapability,
  removeStrongLock,
  type CommandRunner,
  type TheoremPlatform,
} from '../theorems/os-lock.ts';
import {
  isPromptAborted,
  makeInquirerPromptPort,
  type TheoremPromptPort,
} from '../theorems/prompts.ts';
import { INTERACTIVE_TIMEOUT_MS, makeCommandRunner } from '../theorems/runner.ts';
import {
  OS_LOCK_NOTICE,
  editInTempCopy,
  runWriteTransaction,
  validateDraft,
  type TransactionContext,
  type TransactionPlan,
  type TransactionArgs,
} from '../theorems/transaction.ts';

// The non-TTY refusal text, verbatim from design 4.2 item 2.
export function nonTtyRefusal(subcommand: string): string {
  return [
    'Error: \u0060llman-sdd theorem ' +
      subcommand +
      '\u0060 requires an interactive human TTY and cannot be run non-interactively.',
    'Human Theorems are read-only for agents. Do NOT attempt to bypass this guard.',
    'Action required: stop modifying code, report the conflicting theorem ID, statement, and conflict details to the human, and ask the human to resolve the requirement or run \u0060llman-sdd theorem edit <id>\u0060 interactively.',
  ].join('\n');
}

// A real interactive terminal is required; there is no override flag by design.
export function isInteractiveTty(): boolean {
  return process.stdin.isTTY === true && process.stdout.isTTY === true;
}

function platformOf(): TheoremPlatform {
  const platform = process.platform;
  return platform === 'darwin' || platform === 'win32' ? platform : 'linux';
}

// The file mode reader used to recognize the explicit read-only fallback.
export function modeOf(file: string): number | null {
  try {
    return statSync(file).mode;
  } catch {
    return null;
  }
}

export interface WriteContext {
  root: string;
  directory: string;
  // Read-only runner: short timeout, captured output.
  run: CommandRunner;
  // Terminal-attached runner: sudo password entry must reach the human.
  interactiveRun: CommandRunner;
  platform: TheoremPlatform;
  prompt: TheoremPromptPort;
  io: CliContext['io'];
}

// Build the write context. The prompt port is injectable so unit tests drive the
// whole command surface with a scripted fake instead of a terminal.
export async function writeContext(
  ctx: CliContext,
  directory: string | undefined,
  prompt?: TheoremPromptPort,
): Promise<WriteContext> {
  const root = resolveCommandRoot(ctx, directory);
  return {
    root,
    directory: join(root, THEOREMS_DIR_REL),
    run: makeCommandRunner({ cwd: root }),
    // A human typing a sudo password must never be killed by a 30s timer.
    interactiveRun: makeCommandRunner({
      cwd: root,
      interactive: true,
      timeoutMs: INTERACTIVE_TIMEOUT_MS,
    }),
    platform: platformOf(),
    prompt: prompt ?? (await makeInquirerPromptPort()),
    io: ctx.io,
  };
}

export function transactionContext(context: WriteContext): TransactionContext {
  return {
    root: context.root,
    directory: context.directory,
    run: context.run,
    interactiveRun: context.interactiveRun,
    platform: context.platform,
    io: context.io,
    prompt: context.prompt,
    modeOf,
    isTty: isInteractiveTty,
  };
}

// Every write command funnels through here; throwing CliError yields rc 1.
export function demandTty(subcommand: string): void {
  if (isInteractiveTty()) return;
  throw new CliError(nonTtyRefusal(subcommand));
}

// Resolve the theorem .yaml files to protect (never the directory itself).
export function theoremFiles(context: WriteContext): string[] {
  if (!context.io.exists(context.directory)) return [];
  return discoverTheoremFiles(context.directory, context.io);
}

// Exact file match by base name: a suffix match would also hit a longer id.
export function pickTheoremFile(context: WriteContext, id: string): string[] {
  return theoremFiles(context).filter((file) => basename(file) === id + '.yaml');
}

// Print the native commands without touching anything (--print-commands).
export function printCommands(context: WriteContext, files: readonly string[]): void {
  const commands = nativeCommands(context.platform, files);
  console.log(OS_LOCK_NOTICE);
  console.log('');
  console.log('# lock:    ' + joinCommands(commands.lock));
  console.log('# unlock:  ' + joinCommands(commands.unlock));
  console.log('# inspect: ' + (commands.inspect[0] ?? ''));
}

export interface LockOutcomeReport {
  ok: boolean;
  strength: string;
  detail: string;
}

export function reportLockOutcome(
  outcome: LockOutcomeReport,
  count: number,
  platform: TheoremPlatform,
): void {
  if (!outcome.ok) throw new CliError('lock failed: ' + outcome.detail);
  console.log(
    'Locked ' +
      String(count) +
      ' theorem file(s) with native OS protection (' +
      outcome.detail +
      ').',
  );
  console.log('Native manual unlock command (works without llman-sdd):');
  console.log('  ' + joinCommands(nativeCommands(platform, ['<file>']).unlock));
}

// Probe capability with the theorem directory so a tmpfs is detected as S8.
export function probeCapability(context: WriteContext): { supported: boolean; reason?: string } {
  return probeLockCapability(context.platform, context.run, context.directory);
}

// Generated pre-commit guard body. A staged theorem change must be locked and
// valid before it can be committed, otherwise the whole point of the OS lock is
// lost at the only step an agent actually controls.
export function preCommitSnippet(): string {
  return (
    [
      '#!/bin/sh',
      '# Human Theorems guard (installed by llman-sdd theorem hook install).',
      'set -eu',
      'changed=\u0024(git diff --cached --name-only --diff-filter=AM -- ' + THEOREMS_DIR_REL + '/)',
      'deleted=\u0024(git diff --cached --name-only --diff-filter=D -- ' + THEOREMS_DIR_REL + '/)',
      'if [ -n "\u0024deleted" ]; then',
      '  echo "theorem guard: deleting theorem files requires human review" >&2',
      '  echo "\u0024deleted" >&2',
      '  echo "Restore the file, or ask a human to run \u0060llman-sdd theorem remove <id>\u0060 interactively." >&2',
      '  exit 1',
      'fi',
      '# --strict fails on bad YAML, duplicate ids and legacy leftovers;',
      '# --require-locked refuses a staged theorem that is natively unlocked.',
      'if [ -n "\u0024changed" ]; then',
      '  llman-sdd theorem check --strict --require-locked',
      'else',
      '  llman-sdd theorem check --strict',
      'fi',
    ].join('\n') + '\n'
  );
}

// The prek fragment. prek has no per-file conditional, so the hook always runs
// the locked form: the file filter already scopes it to theorem YAML changes.
export function prekSnippet(): string {
  return (
    [
      'repos:',
      '  - repo: local',
      '    hooks:',
      '      - id: theorem-guard',
      '        name: Human Theorems guard',
      '        entry: llman-sdd theorem check --strict --require-locked',
      '        language: system',
      '        files: ^' + THEOREMS_DIR_REL + '/.+\\\\.ya?ml\u0024',
    ].join('\n') + '\n'
  );
}

// The managed hook path inside the git dir.
function hookPath(root: string): string {
  return join(root, '.git', 'hooks', 'pre-commit');
}

export interface HookOptions {
  format?: string;
  directory?: string;
}

// \u0060theorem hook <install|status|print>\u0060: non-destructive hook management.
export function registerHook(theorem: Command, ctx: CliContext): void {
  theorem
    .command('hook')
    .description('Manage the Git pre-commit theorem guard')
    .argument('<action>', 'install | status | print')
    .option('--format <format>', 'git (native hook) | prek (config fragment)')
    .option('--directory <path>', 'instance root resolution start')
    .action(async (action: string, options: HookOptions) => {
      const format = options.format ?? 'git';
      if (format !== 'git' && format !== 'prek') {
        throw new CliError('invalid --format: ' + format + ' (git | prek)', 2);
      }
      const context = await writeContext(ctx, options.directory);
      const snippet = format === 'prek' ? prekSnippet() : preCommitSnippet();
      if (action === 'print') {
        console.log(snippet);
        return;
      }
      const path = hookPath(context.root);
      if (action === 'status') {
        const present = context.io.exists(path);
        console.log(
          present ? 'theorem guard hook: present (' + path + ')' : 'theorem guard hook: absent',
        );
        return;
      }
      if (action !== 'install') {
        throw new CliError('invalid hook action: ' + action + ' (install | status | print)', 2);
      }
      // Non-destructive: never overwrite a hook we do not own.
      if (context.io.exists(path)) {
        const existing = context.io.readText(path);
        if (!existing.includes('Human Theorems guard')) {
          throw new CliError(
            'a foreign pre-commit hook already exists at ' +
              path +
              '; merge the guard manually (run \u0060llman-sdd theorem hook print\u0060).',
          );
        }
      }
      writeFileSync(path, snippet, { mode: 0o755 });
      console.log('Installed theorem guard hook at ' + path + '.');
    });
}

// \u0060theorem lock\u0060: apply native OS locks, printing the manual escape hatches.
export function registerLock(theorem: Command, ctx: CliContext): void {
  theorem
    .command('lock')
    .description('Apply native OS locks to theorem .yaml files (human-only)')
    .argument('[id]', 'lock only this theorem id')
    .option('--print-commands', 'print the native commands without executing them')
    .option('--fallback-readonly', 'explicit weak fallback when strong locks are unsupported')
    .option('--directory <path>', 'instance root resolution start')
    .action(
      async (
        id: string | undefined,
        options: { printCommands?: boolean; fallbackReadonly?: boolean; directory?: string },
      ) => {
        const context = await writeContext(ctx, options.directory);
        const files = id === undefined ? theoremFiles(context) : pickTheoremFile(context, id);
        // --print-commands is a read-only escape hatch: no TTY needed.
        if (options.printCommands === true) {
          printCommands(context, files);
          return;
        }
        demandTty('lock');
        console.log(OS_LOCK_NOTICE);
        const capability = probeCapability(context);
        if (!capability.supported) {
          if (options.fallbackReadonly === true) {
            const weak = applyWeakFallbackLock(files, {
              platform: context.platform,
              run: context.run,
            });
            reportLockOutcome(weak, files.length, context.platform);
            console.error(
              'WARNING: weak read-only fallback in effect; same-user writes remain possible.',
            );
            return;
          }
          throw new CliError(
            'native strong locks unsupported: ' +
              (capability.reason ?? 'unknown reason') +
              '. Re-run with --fallback-readonly or move to a supporting filesystem.',
          );
        }
        const outcome = applyStrongLock(files, {
          platform: context.platform,
          run: context.interactiveRun,
        });
        reportLockOutcome(outcome, files.length, context.platform);
      },
    );
}

// \u0060theorem unlock\u0060: human privilege unlock, with --for-git guidance.
export function registerUnlock(theorem: Command, ctx: CliContext): void {
  theorem
    .command('unlock')
    .description('Remove native OS locks from theorem files (human-only)')
    .argument('[id]', 'unlock only this theorem id')
    .option('--all', 'unlock every theorem file')
    .option('--for-git', 'print the post-git-operation relock reminder')
    .option('--print-commands', 'print the native commands without executing them')
    .option('--directory <path>', 'instance root resolution start')
    .action(
      async (
        id: string | undefined,
        options: {
          all?: boolean;
          forGit?: boolean;
          printCommands?: boolean;
          directory?: string;
        },
      ) => {
        const context = await writeContext(ctx, options.directory);
        const all = theoremFiles(context);
        const files =
          options.all === true ? all : id === undefined ? all : pickTheoremFile(context, id);
        if (options.printCommands === true) {
          printCommands(context, files);
          return;
        }
        demandTty('unlock');
        const outcome = removeStrongLock(files, {
          platform: context.platform,
          run: context.interactiveRun,
        });
        if (!outcome.ok) throw new CliError('unlock failed: ' + outcome.detail);
        console.log('Unlocked ' + String(files.length) + ' theorem file(s).');
        if (options.forGit === true) {
          console.log(
            'Finish the Git operation, then immediately run \u0060llman-sdd theorem lock\u0060.',
          );
        }
      },
    );
}

// Every id currently declared, plus the group directories already in use.
interface WorkspaceShape {
  ids: string[];
  groups: string[];
}

function workspaceShape(context: WriteContext): WorkspaceShape {
  const files = theoremFiles(context);
  const sources = files.map((file) => ({
    filePath: file,
    content: context.io.readText(file),
  }));
  const ids = validateTheoremSet(sources).theorems.map((entry) => entry.id);
  const groups = new Set<string>();
  for (const file of files) {
    const parent = file.slice(0, file.lastIndexOf('/'));
    if (parent !== context.directory) {
      groups.add(parent.slice(context.directory.length + 1));
    }
  }
  return { ids, groups: [...groups].toSorted() };
}

// The shared options of every draft-producing command.
interface DraftOptions {
  printCommands?: boolean;
  fallbackReadonly?: boolean;
  editor?: boolean;
  directory?: string;
}

// \u0060theorem add\u0060: wizard-driven creation of one new single-file theorem.
// The wizard collects the fields once and returns the real target path, so the
// transaction validates a genuine <id>.yaml instead of a placeholder name.
export function registerAdd(theorem: Command, ctx: CliContext): void {
  theorem
    .command('add')
    .description('Create a new Human Theorem (human TTY only)')
    .option('--print-commands', 'print the native lock commands only')
    .option('--fallback-readonly', 'allow the explicit weak fallback')
    .option('--directory <path>', 'instance root resolution start')
    .action(async (options: DraftOptions) => {
      const context = await writeContext(ctx, options.directory);
      if (options.printCommands === true) {
        printCommands(context, theoremFiles(context));
        return;
      }
      demandTty('add');
      const shape = workspaceShape(context);
      const plan: TransactionPlan = { targetFile: '', yaml: '', deleteInstead: false };
      const args: TransactionArgs = {
        plan,
        summary: 'Write the new theorem',
        collectDraft: async () => {
          try {
            const draft = await promptNewTheorem(context.prompt, {
              existingIds: shape.ids,
              groups: shape.groups,
            });
            plan.targetFile = draft.filePath;
            plan.yaml = draft.yaml;
          } catch (error) {
            if (isPromptAborted(error)) return ['aborted by human'];
            throw error;
          }
          return validateDraft(transactionContext(context), plan);
        },
      };
      const ok = await runWriteTransaction(transactionContext(context), args);
      if (!ok) throw new CliError('theorem add cancelled');
      console.log('Wrote ' + plan.targetFile + '.');
    });
}

// \u0060theorem edit [id]\u0060: change fields interactively or in $EDITOR.
export function registerEdit(theorem: Command, ctx: CliContext): void {
  theorem
    .command('edit')
    .description('Edit an existing Human Theorem (human TTY only)')
    .argument('[id]', 'theorem id (prompted when omitted)')
    .option('--editor', 'edit a temp copy in $EDITOR instead of field by field')
    .option('--print-commands', 'print the native lock commands only')
    .option('--directory <path>', 'instance root resolution start')
    .action(async (id: string | undefined, options: DraftOptions) => {
      const context = await writeContext(ctx, options.directory);
      if (options.printCommands === true) {
        printCommands(context, theoremFiles(context));
        return;
      }
      demandTty('edit');
      const shape = workspaceShape(context);
      if (shape.ids.length === 0)
        throw new CliError('no theorem to edit; run \u0060theorem add\u0060 first');
      const targetId =
        id ??
        (await context.prompt.select(
          'Which theorem do you want to edit?',
          shape.ids.map((entry) => ({ name: entry, value: entry })),
        ));
      const target = pickTheoremFile(context, targetId)[0];
      if (target === undefined) {
        throw new CliError(
          'theorem not found: ' + targetId + ' (known ids: ' + shape.ids.join(', ') + ')',
        );
      }
      const relTarget = target.slice(context.root.length + 1);
      const currentYaml = context.io.readText(target);
      const current = validateTheoremSet([{ filePath: relTarget, content: currentYaml }]);
      const docs = current.theorems;
      if (docs.length !== 1 || docs[0] === undefined) {
        const detail = current.issues.map((issue) => issue.message).join('; ') || 'no document';
        throw new CliError('theorem ' + targetId + ' is not valid; fix it first: ' + detail);
      }
      const plan: TransactionPlan = {
        targetFile: relTarget,
        yaml: currentYaml,
        deleteInstead: false,
      };
      const txContext = transactionContext(context);

      if (options.editor === true) {
        // Validate the whole workspace on each editor round-trip, then commit.
        const accepted = await editInTempCopy(context, relTarget, currentYaml, (candidate) =>
          validateDraft(txContext, { ...plan, yaml: candidate }),
        );
        if (accepted === null) throw new CliError('theorem edit cancelled');
        plan.yaml = accepted;
        const ok = await runWriteTransaction(txContext, {
          plan,
          summary: 'Write the edited theorem',
          collectDraft: async () => [],
        });
        if (!ok) throw new CliError('theorem edit cancelled');
        console.log('Updated ' + relTarget + '.');
        return;
      }

      const ok = await runWriteTransaction(txContext, {
        plan,
        summary: 'Write the edited theorem',
        collectDraft: async () => {
          try {
            const draft: TheoremDraft = await promptEditTheorem(
              context.prompt,
              current.theorems[0]!,
              relTarget,
            );
            plan.yaml = draft.yaml;
          } catch (error) {
            if (isPromptAborted(error)) return ['aborted by human'];
            throw error;
          }
          return validateDraft(txContext, plan);
        },
      });
      if (!ok) throw new CliError('theorem edit cancelled');
      console.log('Updated ' + relTarget + '.');
    });
}

// Every file under the scanned roots that mentions the id, as a review list.
// Deleting a theorem silently orphans these mentions, so the human must see them
// before confirming.
export function scanTheoremReferences(
  context: WriteContext,
  id: string,
  roots: readonly string[] = ['llmanspec', 'tests'],
): string[] {
  const needle = id;
  const hits: string[] = [];
  const walk = (absDir: string): void => {
    if (!context.io.exists(absDir) || !context.io.isDirectory(absDir)) return;
    for (const name of context.io.listDir(absDir).toSorted()) {
      if (name.startsWith('.') || name === 'node_modules') continue;
      const abs = join(absDir, name);
      if (context.io.isDirectory(abs)) {
        walk(abs);
        continue;
      }
      let text: string;
      try {
        text = readFileSync(abs, 'utf8');
      } catch {
        continue;
      }
      if (text.includes(needle)) hits.push(abs.slice(context.root.length + 1));
    }
  };
  for (const rel of roots) walk(join(context.root, rel));
  return hits.toSorted();
}

// \u0060theorem remove <id>\u0060: delete after reference review and confirmation.
// No YAML is requested: deletion is the whole draft, so the old flow that asked
// the human to retype a document was pure friction and a guaranteed retry loop.
export function registerRemove(theorem: Command, ctx: CliContext): void {
  theorem
    .command('remove')
    .description('Delete a Human Theorem (human TTY only; deprecating is preferred)')
    .argument('<id>', 'theorem id')
    .option('--print-commands', 'print the native lock commands only')
    .option('--directory <path>', 'instance root resolution start')
    .action(async (id: string, options: DraftOptions) => {
      const context = await writeContext(ctx, options.directory);
      if (options.printCommands === true) {
        printCommands(context, theoremFiles(context));
        return;
      }
      demandTty('remove');
      const shape = workspaceShape(context);
      const target = pickTheoremFile(context, id)[0];
      if (target === undefined) {
        throw new CliError(
          'theorem not found: ' + id + ' (known ids: ' + shape.ids.join(', ') + ')',
        );
      }
      const relTarget = target.slice(context.root.length + 1);
      const references = scanTheoremReferences(context, id);
      console.log('Deleting a theorem loses its recorded rationale.');
      console.log(
        'Prefer \u0060status: deprecated\u0060 via \u0060llman-sdd theorem edit ' +
          id +
          '\u0060 unless it must go.',
      );
      if (references.length > 0) {
        console.log('');
        console.log(
          'References to \u0060' +
            id +
            '\u0060 found in ' +
            String(references.length) +
            ' file(s):',
        );
        for (const file of references) console.log('  - ' + file);
        console.log('Deprecating keeps these references meaningful.');
      }
      const ok = await runWriteTransaction(transactionContext(context), {
        plan: { targetFile: relTarget, yaml: '', deleteInstead: true },
        summary: 'Delete this theorem file',
        collectDraft: async () => [],
      });
      if (!ok) throw new CliError('theorem remove cancelled');
      console.log('Removed ' + relTarget + '.');
    });
}

// \u0060theorem migrate\u0060: convert legacy Markdown theorems into single-file YAML.
// Every converted file is previewed as a unified diff and confirmed before a
// single byte lands on disk; the lock is verified afterwards instead of assumed.
export function registerMigrate(theorem: Command, ctx: CliContext): void {
  theorem
    .command('migrate')
    .description('Migrate legacy Markdown theorems to single-file YAML (human TTY only)')
    .option('--print-commands', 'print the native lock commands only')
    .option('--fallback-readonly', 'allow the explicit weak fallback')
    .option('--directory <path>', 'instance root resolution start')
    .action(async (options: DraftOptions) => {
      const context = await writeContext(ctx, options.directory);
      if (options.printCommands === true) {
        printCommands(context, theoremFiles(context));
        return;
      }
      demandTty('migrate');
      if (!context.io.exists(context.directory)) {
        console.log('No theorem directory found; nothing to migrate.');
        return;
      }
      const { findLegacyTheoremFiles, migrateLegacyTheoremMarkdown, renderTheoremUnifiedDiff } =
        await import('@llman-sdd/core');
      const legacy = findLegacyTheoremFiles(context.directory, context.io).filter((file) =>
        file.endsWith('.md'),
      );
      if (legacy.length === 0) {
        console.log('No legacy Markdown theorems found.');
        return;
      }
      // Build every converted document in memory first: nothing is written
      // until the human has seen the full preview.
      const planned: Array<{ filePath: string; yaml: string; source: string }> = [];
      for (const file of legacy) {
        const result = migrateLegacyTheoremMarkdown(file, context.io.readText(file));
        if (!result.ok) {
          throw new CliError('migration failed for ' + file + ': ' + result.issues.join('; '));
        }
        for (const migrated of result.theorems) {
          planned.push({ filePath: migrated.filePath, yaml: migrated.yaml, source: file });
        }
      }
      console.log('');
      for (const item of planned) {
        const before =
          context.io.exists(item.filePath) && !context.io.isDirectory(item.filePath)
            ? context.io.readText(item.filePath)
            : '';
        const diff = renderTheoremUnifiedDiff({
          filePath: item.filePath,
          before,
          after: item.yaml,
        });
        console.log(diff === '' ? '(unchanged) ' + item.filePath : diff);
      }
      console.log('');
      console.log(OS_LOCK_NOTICE);
      console.log('');
      console.log(
        'This will write ' +
          String(planned.length) +
          ' theorem file(s), delete ' +
          String(legacy.length) +
          ' legacy Markdown file(s) and retire .theorems.lock.json.',
      );
      console.log('');
      let confirmed: boolean;
      try {
        confirmed = await context.prompt.confirm('Apply this migration?');
      } catch (error) {
        if (isPromptAborted(error)) confirmed = false;
        else throw error;
      }
      if (!confirmed) throw new CliError('theorem migrate cancelled');

      // The whole converted set must be valid before anything is persisted.
      const written = planned.map((item) => ({ filePath: item.filePath, content: item.yaml }));
      const validation = validateTheoremSet(written);
      if (!validation.ok) {
        const detail = validation.issues.map((issue) => issue.message).join('; ');
        throw new CliError('migrated theorems are invalid: ' + detail);
      }
      const targets = planned.map((item) => join(context.root, item.filePath));
      removeStrongLock(targets, { platform: context.platform, run: context.interactiveRun });
      for (const item of planned) context.io.writeText(item.filePath, item.yaml);
      for (const file of legacy) context.io.remove(file);
      // The derived manifest is retired entirely: the directory is the truth now.
      const lockFile = join(context.directory, '.theorems.lock.json');
      if (context.io.exists(lockFile)) context.io.remove(lockFile);

      const files = theoremFiles(context);
      const locked = applyStrongLock(files, {
        platform: context.platform,
        run: context.interactiveRun,
      });
      if (!locked.ok && options.fallbackReadonly === true) {
        const weak = applyWeakFallbackLock(files, { platform: context.platform, run: context.run });
        console.error('WARNING: weak read-only fallback in effect; ' + weak.detail);
      }
      // Verify instead of assuming: report what the filesystem actually says.
      const strengths = files.map((file) =>
        inspectLock(file, { platform: context.platform, run: context.run, modeOf }),
      );
      const strong = strengths.filter((strength) => strength === 'strong').length;
      const weak = strengths.filter((strength) => strength === 'weak').length;
      console.log('Migrated ' + String(planned.length) + ' theorem(s) to single-file YAML.');
      for (const item of written) console.log('  - ' + item.filePath);
      console.log(
        'Lock state: ' +
          String(strong) +
          ' strong, ' +
          String(weak) +
          ' weak, ' +
          String(files.length - strong - weak) +
          ' none.',
      );
      if (strong < files.length) {
        console.error(
          'WARNING: not every migrated theorem is natively locked; run \u0060theorem lock\u0060.',
        );
      }
    });
}

// The single registration point for every human-only write command.
export function registerTheoremWrites(theorem: Command, ctx: CliContext): void {
  registerLock(theorem, ctx);
  registerUnlock(theorem, ctx);
  registerHook(theorem, ctx);
  registerAdd(theorem, ctx);
  registerEdit(theorem, ctx);
  registerRemove(theorem, ctx);
  registerMigrate(theorem, ctx);
}
