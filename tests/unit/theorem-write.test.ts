// Human-only theorem write layer (r190 fixes): wizard, diff, editor loop,
// transaction driver, hook snippets and reference scanning. Every interactive
// path is driven by a scripted fake prompt port; no test needs a terminal.
import { describe, expect, test } from 'bun:test';
import type { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { renderTheoremUnifiedDiff, validateTheoremSet } from '@llman-sdd/core';
import { createActor, fromPromise, setup } from 'xstate';

import { enforceArchiveTheoremGate } from '../../apps/cli/src/commands/change.ts';
import {
  nonTtyRefusal,
  pickTheoremFile,
  preCommitSnippet,
  prekSnippet,
  scanTheoremReferences,
  type WriteContext,
} from '../../apps/cli/src/commands/theorem-write.ts';
import { makeIo } from '../../apps/cli/src/io.ts';
import {
  idValidator,
  promptEditTheorem,
  promptNewTheorem,
  splitList,
  theoremPathOf,
  timeoutValidator,
} from '../../apps/cli/src/theorems/draft.ts';
import type { CommandResult } from '../../apps/cli/src/theorems/os-lock.ts';
import type { PromptChoice, TheoremPromptPort } from '../../apps/cli/src/theorems/prompts.ts';
import { INTERACTIVE_TIMEOUT_MS, makeCommandRunner } from '../../apps/cli/src/theorems/runner.ts';
import {
  editInTempCopy,
  renderDeleteNotice,
  renderDiff,
  runWriteTransaction,
  waitForFinal,
  type TransactionContext,
} from '../../apps/cli/src/theorems/transaction.ts';

// A scripted prompt: answers are consumed in call order, so a wizard run is a
// plain list of strings and a mis-ordered prompt fails loudly.
interface ScriptedPrompt extends TheoremPromptPort {
  readonly calls: string[];
}

function scriptedPrompt(script: {
  inputs?: string[];
  selects?: string[];
  confirms?: boolean[];
  editors?: string[];
}): ScriptedPrompt {
  const inputs = [...(script.inputs ?? [])];
  const selects = [...(script.selects ?? [])];
  const confirms = [...(script.confirms ?? [])];
  const editors = [...(script.editors ?? [])];
  const calls: string[] = [];
  const take = (bucket: string[], kind: string): string => {
    const value = bucket.shift();
    if (value === undefined) throw new Error('script exhausted at ' + kind);
    calls.push(kind + ':' + value);
    return value;
  };
  return {
    calls,
    input: async (message) => {
      calls.push('input:' + message);
      return take(inputs, 'input');
    },
    select: async <T extends string>(message: string, choices: readonly PromptChoice<T>[]) => {
      const value = take(selects, 'select') as T;
      if (!choices.some((choice) => choice.value === value)) {
        throw new Error('scripted select value not offered: ' + value);
      }
      return value;
    },
    confirm: async () => take(confirms.map(String), 'confirm') === 'true',
    editor: async () => take(editors, 'editor'),
  };
}

const ok = (stdout = ''): CommandResult => ({ status: 0, stdout, stderr: '' });

// A read-only runner that answers every probe as a healthy locked filesystem.
const healthyRun = (command: string): CommandResult => {
  if (command === 'lsattr') return ok('----i---------e---- llmanspec/theorems');
  if (command === 'stat') return ok('schg');
  return ok('');
};

function tempRepo(): string {
  return mkdtempSync(join(tmpdir(), 'llman-sdd-theorem-write-'));
}

function theoremBody(title: string): string {
  return [
    'id: guard',
    'title: ' + title,
    'statement: The invariant.',
    'rationale: Because.',
    'severity: hard',
    'status: active',
    'tags: []',
    '',
  ].join('\n');
}

function writeContextOf(root: string): WriteContext {
  return {
    root,
    directory: join(root, 'llmanspec/theorems'),
    run: healthyRun,
    interactiveRun: healthyRun,
    platform: 'linux',
    prompt: scriptedPrompt({}),
    io: makeIo(root),
  };
}

describe('interactive draft wizard (C1)', () => {
  test('a new theorem is written to its real id.yaml, never a draft placeholder', async () => {
    const prompt = scriptedPrompt({
      inputs: ['guard', 'Guard the boundary', 'packages/core/src/**', 'safety', 'bun test', '60'],
      selects: ['', 'hard', 'active'],
      editors: ['The invariant holds.', 'Because it must.'],
    });
    const draft = await promptNewTheorem(prompt, { existingIds: [], groups: [] });
    // The old flow validated the whole YAML under a placeholder file name, whose
    // base name can never equal any id, so every draft failed by construction.
    expect(draft.filePath).toBe('llmanspec/theorems/guard.yaml');
    const validation = validateTheoremSet([{ filePath: draft.filePath, content: draft.yaml }]);
    expect(validation.ok).toBe(true);
    expect(validation.theorems[0]?.id).toBe('guard');
    expect(validation.theorems[0]?.verify).toEqual({ command: 'bun test', timeout_sec: 60 });
  });

  test('an existing group keeps the theorem in its subdirectory', async () => {
    const prompt = scriptedPrompt({
      inputs: ['guard', 'Guard', '', '', ''],
      selects: ['core', 'advisory', 'deprecated'],
      editors: ['S', 'R'],
    });
    const draft = await promptNewTheorem(prompt, { existingIds: [], groups: ['core'] });
    expect(draft.filePath).toBe('llmanspec/theorems/core/guard.yaml');
    expect(draft.doc.severity).toBe('advisory');
    expect(draft.doc.status).toBe('deprecated');
    expect(draft.doc.scope).toBeUndefined();
    expect(draft.doc.tags).toBeUndefined();
  });

  test('id and timeout validators reject what the schema would reject', () => {
    expect(idValidator(['guard'])('guard')).toContain('already exists');
    expect(idValidator([])('Bad_Id')).toContain('kebab-case');
    expect(idValidator([])('guard')).toBe(true);
    expect(timeoutValidator('0')).toContain('between 1 and 600');
    expect(timeoutValidator('601')).toContain('between 1 and 600');
    expect(timeoutValidator('60')).toBe(true);
    expect(timeoutValidator('')).toBe(true);
  });

  test('list fields split on commas and newlines and drop blanks', () => {
    expect(splitList('a, b\nc')).toEqual(['a', 'b', 'c']);
    expect(splitList(' , ')).toEqual([]);
  });

  test('the path helper never double-slashes a group', () => {
    expect(theoremPathOf('guard', '')).toBe('llmanspec/theorems/guard.yaml');
    expect(theoremPathOf('guard', '/core/')).toBe('llmanspec/theorems/core/guard.yaml');
  });

  test('a field edit keeps the id and the grouped path', async () => {
    const current = {
      id: 'guard',
      title: 'Old',
      statement: 'S',
      rationale: 'R',
      severity: 'hard' as const,
      status: 'active' as const,
      tags: ['t'],
    };
    const prompt = scriptedPrompt({
      selects: ['title', 'done'],
      inputs: ['New title'],
    });
    const draft = await promptEditTheorem(prompt, current, 'llmanspec/theorems/core/guard.yaml');
    expect(draft.filePath).toBe('llmanspec/theorems/core/guard.yaml');
    expect(draft.doc.id).toBe('guard');
    expect(draft.doc.title).toBe('New title');
  });

  test('removing every scope and tag drops the optional keys entirely', async () => {
    const current = {
      id: 'guard',
      title: 'T',
      statement: 'S',
      rationale: 'R',
      severity: 'hard' as const,
      status: 'active' as const,
      scope: ['a/**'],
      tags: ['t'],
    };
    const prompt = scriptedPrompt({
      selects: ['scope', 'tags', 'done'],
      inputs: ['', ''],
    });
    const draft = await promptEditTheorem(prompt, current, 'llmanspec/theorems/guard.yaml');
    expect(draft.doc.scope).toBeUndefined();
    expect(draft.doc.tags).toBeUndefined();
  });
});

describe('unified diff preview (C1)', () => {
  test('the repo diff package produces a real unified diff', () => {
    const diff = renderTheoremUnifiedDiff({
      filePath: 'llmanspec/theorems/guard.yaml',
      before: theoremBody('Old'),
      after: theoremBody('New'),
    });
    expect(diff).toContain('--- a/llmanspec/theorems/guard.yaml');
    expect(diff).toContain('+++ b/llmanspec/theorems/guard.yaml');
    expect(diff).toContain('-title: Old');
    expect(diff).toContain('+title: New');
  });

  test('an unchanged body yields no diff text', () => {
    const body = theoremBody('Same');
    expect(renderTheoremUnifiedDiff({ filePath: 'a.yaml', before: body, after: body })).toBe('');
    expect(renderDiff({ targetFile: 'a.yaml', yaml: body, deleteInstead: false }, body)).toBe(
      '(no textual change)',
    );
  });

  test('a delete is described instead of pretending to be a text diff', () => {
    const notice = renderDeleteNotice('llmanspec/theorems/guard.yaml');
    expect(notice).toContain('+++ /dev/null');
    expect(notice).toContain('-llmanspec/theorems/guard.yaml');
  });
});

describe('editor temp-copy loop (C1)', () => {
  test('an invalid round-trip reopens the copy and the accepted YAML is returned', async () => {
    const root = tempRepo();
    try {
      const io = makeIo(root);
      const counter = join(root, 'counter');
      const editor = join(root, 'fake-editor.sh');
      // First run writes garbage, second run writes a valid document.
      writeFileSync(
        editor,
        [
          '#!/bin/sh',
          'n=$(cat "$COUNTER" 2>/dev/null || echo 0)',
          'echo $((n+1)) > "$COUNTER"',
          'if [ "$n" -eq 0 ]; then',
          '  printf "not: a theorem\\n" > "$1"',
          'else',
          '  printf "id: guard\\ntitle: Guard\\nstatement: S\\nrationale: R\\n" > "$1"',
          'fi',
          '',
        ].join('\n'),
        { mode: 0o755 },
      );
      const previousEditor = process.env.EDITOR;
      const previousCounter = process.env.COUNTER;
      process.env.EDITOR = editor;
      process.env.COUNTER = counter;
      const prompt = scriptedPrompt({ selects: ['edit'] });
      const context: TransactionContext = {
        root,
        directory: join(root, 'llmanspec/theorems'),
        run: healthyRun,
        interactiveRun: healthyRun,
        platform: 'linux',
        io,
        prompt,
        isTty: () => true,
        out: () => {},
        err: () => {},
      };
      try {
        const accepted = await editInTempCopy(
          context,
          'llmanspec/theorems/guard.yaml',
          theoremBody('Old'),
          (candidate) => {
            const result = validateTheoremSet([
              { filePath: 'llmanspec/theorems/guard.yaml', content: candidate },
            ]);
            return result.ok ? [] : ['invalid'];
          },
        );
        expect(accepted).toContain('title: Guard');
        // The retry prompt must have been offered exactly once.
        expect(prompt.calls.filter((call) => call.startsWith('select:'))).toHaveLength(1);
      } finally {
        process.env.EDITOR = previousEditor;
        process.env.COUNTER = previousCounter;
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('abandoning the loop returns null and leaves the original untouched', async () => {
    const root = tempRepo();
    try {
      const io = makeIo(root);
      const editor = join(root, 'fake-editor.sh');
      writeFileSync(editor, ['#!/bin/sh', 'printf "broken\\n" > "$1"', ''].join('\n'), {
        mode: 0o755,
      });
      const previousEditor = process.env.EDITOR;
      process.env.EDITOR = editor;
      const prompt = scriptedPrompt({ selects: ['abandon'] });
      try {
        const accepted = await editInTempCopy(
          {
            root,
            directory: join(root, 'llmanspec/theorems'),
            run: healthyRun,
            interactiveRun: healthyRun,
            platform: 'linux',
            io,
            prompt,
            isTty: () => true,
            out: () => {},
            err: () => {},
          },
          'llmanspec/theorems/guard.yaml',
          theoremBody('Old'),
          () => ['always invalid'],
        );
        expect(accepted).toBeNull();
      } finally {
        process.env.EDITOR = previousEditor;
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('event-driven transaction wait (C1)', () => {
  test('waitForFinal resolves on the terminal snapshot without polling', async () => {
    const machine = setup({
      types: {} as { context: Record<string, never>; events: { type: 'GO' } },
      actors: {
        work: fromPromise(async () => {
          await new Promise((resolve) => setTimeout(resolve, 5));
          return true;
        }),
      },
    }).createMachine({
      id: 'wait',
      context: {},
      initial: 'running',
      states: {
        running: {
          on: {
            GO: { target: 'finishing' },
          },
        },
        finishing: {
          invoke: {
            src: 'work',
            onDone: { target: 'done' },
            onError: { target: 'failed' },
          },
        },
        done: { type: 'final' },
        failed: { type: 'final' },
      },
    });
    const actor = createActor(machine);
    actor.start();
    actor.send({ type: 'GO' });
    expect(await waitForFinal(actor)).toBe('done');
    actor.stop();
  });
});

describe('transaction driver (C1)', () => {
  function transactionFixture(): {
    root: string;
    context: TransactionContext;
  } {
    const root = tempRepo();
    const io = makeIo(root);
    io.writeText('llmanspec/theorems/guard.yaml', theoremBody('Old'));
    return {
      root,
      context: {
        root,
        directory: join(root, 'llmanspec/theorems'),
        run: healthyRun,
        interactiveRun: healthyRun,
        platform: 'linux',
        io,
        prompt: scriptedPrompt({ confirms: [true] }),
        isTty: () => true,
        out: () => {},
        err: () => {},
      },
    };
  }

  test('a confirmed change writes the file and relocks it', async () => {
    const fixture = transactionFixture();
    try {
      const written = await runWriteTransaction(fixture.context, {
        plan: {
          targetFile: 'llmanspec/theorems/guard.yaml',
          yaml: theoremBody('New'),
          deleteInstead: false,
        },
        summary: 'Write the edited theorem',
        collectDraft: async () => [],
      });
      expect(written).toBe(true);
      expect(fixture.context.io.readText('llmanspec/theorems/guard.yaml')).toContain('title: New');
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
    }
  });

  test('declining the diff leaves the original content in place', async () => {
    const fixture = transactionFixture();
    fixture.context.prompt = scriptedPrompt({ confirms: [false] });
    try {
      const written = await runWriteTransaction(fixture.context, {
        plan: {
          targetFile: 'llmanspec/theorems/guard.yaml',
          yaml: theoremBody('New'),
          deleteInstead: false,
        },
        summary: 'Write the edited theorem',
        collectDraft: async () => [],
      });
      expect(written).toBe(false);
      expect(fixture.context.io.readText('llmanspec/theorems/guard.yaml')).toContain('title: Old');
    } finally {
      rmSync(fixture.root, { recursive: true, force: true });
    }
  });
});

describe('hook snippets (C3)', () => {
  test('a staged theorem change runs the locked check', () => {
    const snippet = preCommitSnippet();
    expect(snippet).toContain('llman-sdd theorem check --strict --require-locked');
    expect(snippet).toContain('--diff-filter=AM');
  });

  test('a staged theorem deletion blocks with a human-review prompt', () => {
    const snippet = preCommitSnippet();
    expect(snippet).toContain('--diff-filter=D');
    expect(snippet).toContain('requires human review');
    expect(snippet).toContain('theorem remove');
  });

  test('the prek fragment always requires a locked theorem', () => {
    const snippet = prekSnippet();
    expect(snippet).toContain('--require-locked');
    expect(snippet).toContain('files: ^llmanspec/theorems/.+\\.ya?ml$');
    expect(snippet).not.toContain('\\\\.ya?ml');
  });
});

describe('write guard surface (C1/W1)', () => {
  test('the non-TTY refusal explains the escalation instead of failing silently', () => {
    const text = nonTtyRefusal('add');
    expect(text).toContain('requires an interactive human TTY');
    expect(text).toContain('Do NOT attempt to bypass this guard');
    expect(text).toContain('theorem edit <id>');
  });

  test('lock targeting matches the exact base name, not a suffix', () => {
    const root = tempRepo();
    try {
      const io = makeIo(root);
      io.writeText('llmanspec/theorems/a.yaml', theoremBody('A'));
      io.writeText('llmanspec/theorems/ba.yaml', 'id: ba\n');
      const context = writeContextOf(root);
      // A suffix match would also hit ba.yaml for id "a".
      expect(pickTheoremFile(context, 'a').map((file) => file.split('/').pop())).toEqual([
        'a.yaml',
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('reference scanning finds mentions under the scanned roots', () => {
    const root = tempRepo();
    try {
      const io = makeIo(root);
      io.writeText('llmanspec/theorems/guard.yaml', theoremBody('Guard'));
      io.writeText('llmanspec/specs/a.feature', 'see guard for details\n');
      io.writeText('tests/unit/a.test.ts', 'nothing here\n');
      const hits = scanTheoremReferences(writeContextOf(root), 'guard');
      expect(hits).toContain('llmanspec/specs/a.feature');
      expect(hits).not.toContain('tests/unit/a.test.ts');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('command runner modes (C2)', () => {
  // Record the options handed to spawn so the two modes are asserted directly,
  // not inferred from output that a real terminal would swallow.
  function recordingSpawn(result: {
    status: number | null;
    stdout?: string | null;
    stderr?: string | null;
  }): {
    spawn: typeof spawnSync;
    calls: Array<{ command: string; args: string[]; options: unknown }>;
  } {
    const calls: Array<{ command: string; args: string[]; options: unknown }> = [];
    const spawn = ((command: string, args: string[], options: unknown) => {
      calls.push({ command, args, options });
      return { ...result, pid: 1, signal: null, output: [] };
    }) as unknown as typeof spawnSync;
    return { spawn, calls };
  }

  test('read-only probes capture output under the short budget', () => {
    const recorder = recordingSpawn({ status: 0, stdout: 'ok', stderr: '' });
    const run = makeCommandRunner({ spawn: recorder.spawn });
    expect(run('lsattr', ['-d', '--', 'dir'])).toEqual({ status: 0, stdout: 'ok', stderr: '' });
    expect(recorder.calls[0]?.options).toMatchObject({
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 30_000,
    });
  });

  test('privilege escalation inherits the terminal and is never cut off at 30s', () => {
    const recorder = recordingSpawn({ status: 0 });
    const run = makeCommandRunner({ spawn: recorder.spawn, interactive: true });
    expect(run('sudo', ['chattr', '+i', '--', 'a.yaml']).status).toBe(0);
    const options = recorder.calls[0]?.options as { stdio: string; timeout: number };
    expect(options.stdio).toBe('inherit');
    expect(options.timeout).toBe(INTERACTIVE_TIMEOUT_MS);
    expect(options.timeout).toBeGreaterThan(30_000);
  });

  test('an explicit interactive budget still wins', () => {
    const recorder = recordingSpawn({ status: 0 });
    const run = makeCommandRunner({ spawn: recorder.spawn, interactive: true, timeoutMs: 120_000 });
    run('sudo', ['chattr', '+i', '--', 'a.yaml']);
    const options = recorder.calls[0]?.options as { timeout: number } | undefined;
    expect(options?.timeout).toBe(120_000);
  });

  test('a killed child reports a non-zero status instead of pretending success', () => {
    const recorder = recordingSpawn({ status: null });
    const run = makeCommandRunner({ spawn: recorder.spawn });
    expect(run('chattr', ['+i', 'a.yaml']).status).toBe(1);
  });
});

describe('change archive theorem gate (W2)', () => {
  test('a non-interactive archive carrying theorem changes is refused', async () => {
    let asked = false;
    const failure = enforceArchiveTheoremGate(['llmanspec/theorems/guard.yaml'], {
      interactive: false,
      warn: () => {},
      confirm: async () => {
        asked = true;
        return true;
      },
    });
    await expect(failure).rejects.toThrow('detected relative to merge-base');
    await expect(failure).rejects.toThrow('guard.yaml');
    // No prompt may be reached without a terminal.
    expect(asked).toBe(false);
  });

  test('an interactive human must confirm the theorem changes explicitly', async () => {
    const asked: string[] = [];
    await enforceArchiveTheoremGate(['llmanspec/theorems/guard.yaml'], {
      interactive: true,
      warn: () => {},
      confirm: async (message) => {
        asked.push(message);
        return true;
      },
    });
    expect(asked).toEqual(['Archive anyway with these theorem changes?']);
  });

  test('declining the confirmation cancels the archive', async () => {
    await expect(
      enforceArchiveTheoremGate(['llmanspec/theorems/guard.yaml'], {
        interactive: true,
        warn: () => {},
        confirm: async () => false,
      }),
    ).rejects.toThrow('archive cancelled');
  });

  test('an archive with no theorem changes never asks', async () => {
    let asked = false;
    await enforceArchiveTheoremGate([], {
      interactive: false,
      warn: () => {},
      confirm: async () => {
        asked = true;
        return true;
      },
    });
    expect(asked).toBe(false);
  });
});
