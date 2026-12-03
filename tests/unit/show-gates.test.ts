import { describe, expect, test } from 'bun:test';

import { showChangeJson, type GitLike, type ShowFsIo } from '@llman-sdd/core';

function makeMemIo(files: Record<string, string>): ShowFsIo {
  return {
    exists: (p: string): boolean => p in files,
    readText: (p: string): string => {
      const content = files[p];
      if (content === undefined) throw new Error(`missing: ${p}`);
      return content;
    },
    listDir: (): string[] => [],
    isDirectory: (): boolean => false,
    mtimeMs: (): number => 0,
  };
}

const cleanGit: GitLike = {
  run: (args: readonly string[]): string => {
    if (args[0] === 'status') return '';
    if (args[0] === 'symbolic-ref' || args[0] === 'rev-parse' || args[0] === 'branch') {
      return 'sdd/demo';
    }
    if (args[0] === 'merge-base') return 'abc123';
    if (args[0] === 'diff') return 'llmanspec/specs/cli.feature';
    return '';
  },
  runOpt: (args: readonly string[]): string | null => {
    if (args[0] === 'status') return '';
    if (args[0] === 'symbolic-ref' || args[0] === 'rev-parse' || args[0] === 'branch') {
      return 'sdd/demo';
    }
    if (args[0] === 'merge-base') return 'abc123';
    if (args[0] === 'diff') return 'llmanspec/specs/cli.feature';
    return null;
  },
};

const PROPOSAL = `---
depends_on: []
title: "Demo"
branch: sdd/demo
base_branch: main
base_sha: abc123
---
# Demo
`;

describe('showChangeJson outcome-oriented gates', () => {
  test('design.md and tasks.md absent: stage-complete and tasks-done pass automatically', () => {
    const out = showChangeJson(
      {
        io: makeMemIo({ '/repo/llmanspec/changes/demo/proposal.md': PROPOSAL }),
        git: cleanGit,
        root: '/repo',
        specsDir: '/repo/llmanspec/specs',
      },
      'demo',
    );
    const gates = out['gateChecks'] as { name: string; pass: boolean; hint: string }[];
    const byName = Object.fromEntries(gates.map((g) => [g.name, g]));
    expect(byName['stage-complete']?.pass).toBe(true);
    expect(byName['tasks-done']?.pass).toBe(true);
    expect(byName['tasks-done']?.hint).toBe('');
    expect(out['readyToImplement']).toBe(true);
  });

  test('tasks.md present with unchecked task: tasks-done fails with unchecked count hint', () => {
    const out = showChangeJson(
      {
        io: makeMemIo({
          '/repo/llmanspec/changes/demo/proposal.md': PROPOSAL,
          '/repo/llmanspec/changes/demo/tasks.md': '- [x] T1\n- [ ] T2\n',
        }),
        git: cleanGit,
        root: '/repo',
        specsDir: '/repo/llmanspec/specs',
      },
      'demo',
    );
    const gates = out['gateChecks'] as { name: string; pass: boolean; hint: string }[];
    const byName = Object.fromEntries(gates.map((g) => [g.name, g]));
    expect(byName['stage-complete']?.pass).toBe(true);
    expect(byName['tasks-done']?.pass).toBe(false);
    expect(byName['tasks-done']?.hint).toBe('1 unchecked tasks');
    expect(out['readyToImplement']).toBe(false);
  });

  test('tasks.md present and empty (0 tasks): tasks-done passes', () => {
    const out = showChangeJson(
      {
        io: makeMemIo({
          '/repo/llmanspec/changes/demo/proposal.md': PROPOSAL,
          '/repo/llmanspec/changes/demo/tasks.md': '# Tasks\n',
        }),
        git: cleanGit,
        root: '/repo',
        specsDir: '/repo/llmanspec/specs',
      },
      'demo',
    );
    const gates = out['gateChecks'] as { name: string; pass: boolean; hint: string }[];
    const byName = Object.fromEntries(gates.map((g) => [g.name, g]));
    expect(byName['tasks-done']?.pass).toBe(true);
    expect(out['readyToImplement']).toBe(true);
  });

  test('tasks.md present and all checked: tasks-done passes', () => {
    const out = showChangeJson(
      {
        io: makeMemIo({
          '/repo/llmanspec/changes/demo/proposal.md': PROPOSAL,
          '/repo/llmanspec/changes/demo/tasks.md': '- [x] T1\n- [x] T2\n',
        }),
        git: cleanGit,
        root: '/repo',
        specsDir: '/repo/llmanspec/specs',
      },
      'demo',
    );
    const gates = out['gateChecks'] as { name: string; pass: boolean; hint: string }[];
    const byName = Object.fromEntries(gates.map((g) => [g.name, g]));
    expect(byName['tasks-done']?.pass).toBe(true);
    expect(out['readyToImplement']).toBe(true);
  });
});
