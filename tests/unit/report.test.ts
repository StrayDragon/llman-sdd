import { describe, expect, test } from 'bun:test';

import {
  collectChanges,
  graphData,
  graphMermaid,
  nextNumber,
  nextReqId,
  renderChangesJson,
  renderChangesList,
  stageFor,
  statusFor,
  type ChangeFsIo,
  type GraphFsIo,
  type SpecHelperIo,
} from '@llman-sdd/core';

const NOW = new Date('2026-09-14T12:00:00Z');

function fakeChangeIo(): ChangeFsIo {
  const files = new Map<string, string>([
    [
      './llmanspec/changes/add-alpha/proposal.md',
      '---\nbranch: sdd/add-alpha\nbase_branch: main\nbase_sha: abc123\ndepends_on:\n  - add-beta\n---\n\n# Alpha 标题\n\nbody\n',
    ],
    ['./llmanspec/changes/add-alpha/tasks.md', '# Tasks\n\n- [x] A\n- [ ] B\n'],
    ['./llmanspec/changes/add-alpha/design.md', '# Design\n'],
    ['./llmanspec/changes/add-beta/proposal.md', '---\ndepends_on: []\n---\n\n## Why\n\nx\n'],
    ['./llmanspec/changes/archive/2026-09-01-add-old/proposal.md', '## Why\n\nx\n'],
  ]);
  const mtimes = new Map<string, number>([
    ['./llmanspec/changes/add-alpha/proposal.md', NOW.getTime() - 3_600_000],
    ['./llmanspec/changes/add-alpha/tasks.md', NOW.getTime() - 1_800_000],
    ['./llmanspec/changes/add-alpha/design.md', NOW.getTime() - 7_200_000],
    ['./llmanspec/changes/add-beta/proposal.md', NOW.getTime() - 5 * 86_400_000],
  ]);
  return {
    exists: (p) =>
      files.has(p) ||
      p.endsWith('changes') ||
      p.endsWith('archive') ||
      p.endsWith('add-alpha') ||
      p.endsWith('add-beta') ||
      p.endsWith('add-old'),
    readText: (p) => files.get(p) ?? '',
    listDir: (p) =>
      p.endsWith('changes')
        ? ['add-alpha', 'add-beta', 'archive']
        : p.endsWith('archive')
          ? ['2026-09-01-add-old']
          : [],
    isDirectory: (p) => !p.endsWith('.md'),
    mtimeMs: (p) => mtimes.get(p) ?? 0,
  };
}

describe('collectChanges', () => {
  test('skips archive, derives stage/status/idle', () => {
    const changes = collectChanges(fakeChangeIo(), '.', NOW);
    expect(changes.map((c) => c.name)).toEqual(['add-alpha', 'add-beta']);
    expect(changes[0]?.stage).toBe('full');
    expect(changes[0]?.completedTasks).toBe(1);
    expect(changes[0]?.totalTasks).toBe(2);
    expect(changes[0]?.idleDays).toBe(0);
    expect(changes[1]?.stage).toBe('draft');
    expect(changes[1]?.idleDays).toBe(5);
  });

  test('statusFor task matrix (no-tasks / complete / in-progress)', () => {
    expect(statusFor(0, 0)).toBe('no-tasks');
    expect(statusFor(2, 2)).toBe('complete');
    expect(statusFor(2, 1)).toBe('in-progress');
  });

  test('json rendering carries name/stage/status/task counts', () => {
    const changes = collectChanges(fakeChangeIo(), '.', NOW);
    const json = JSON.parse(renderChangesJson(changes));
    expect(json.changes[0]).toMatchObject({
      name: 'add-alpha',
      stage: 'full',
      status: 'in-progress',
      completedTasks: 1,
      totalTasks: 2,
    });
  });

  test('list rendering annotates idle only for no-tasks rows', () => {
    const changes = collectChanges(fakeChangeIo(), '.', NOW);
    const lines = renderChangesList(changes, NOW);
    expect(lines[0]).toBe('Active changes:');
    expect(lines[1]).not.toContain('(idle');
    expect(lines[2]).toContain('(idle 5d)');
  });
});

describe('graphMermaid', () => {
  test('sanitizes ids, annotates missing deps, keeps active edges', () => {
    const io: GraphFsIo = {
      exists: () => true,
      readText: (p) =>
        p.includes('add-alpha')
          ? '---\ndepends_on:\n  - add-beta\n  - add-missing\n---\n\nx\n'
          : '---\ndepends_on: []\n---\n\nx\n',
      listDir: () => ['add-alpha', 'add-beta'],
      isDirectory: () => true,
    };
    const lines = graphMermaid(io, '.');
    expect(lines[0]).toBe('flowchart TD');
    expect(lines).toContain('    add_alpha["add-alpha"]');
    expect(lines).toContain('    add_missing["add-missing ⚠ missing"]:::missing');
    expect(lines).toContain('    add_alpha -->|depends on| add_beta');
    expect(lines).toContain('    add_alpha -->|depends on| add_missing');
    expect(lines.at(-1)).toContain('classDef missing');
  });

  test('parses flow-style depends_on identically to block style (r30)', () => {
    const mkIo = (depsLine: string): GraphFsIo => ({
      exists: () => true,
      readText: (p) =>
        p.includes('add-alpha')
          ? `---\n${depsLine}\n---\n\nx\n`
          : '---\ndepends_on: []\n---\n\nx\n',
      listDir: () => ['add-alpha', 'add-beta', 'add-gamma'],
      isDirectory: () => true,
    });
    const flow = graphMermaid(mkIo('depends_on: [add-beta, add-gamma]'), '.');
    expect(flow).toContain('    add_gamma["add-gamma"]');
    expect(flow).toContain('    add_alpha -->|depends on| add_beta');
    expect(flow).toContain('    add_alpha -->|depends on| add_gamma');
    const block = graphMermaid(mkIo('depends_on:\n  - add-beta\n  - add-gamma'), '.');
    expect(flow).toEqual(block);
  });

  test('treats empty flow and malformed frontmatter as no deps (r30)', () => {
    const mkIo = (proposal: string): GraphFsIo => ({
      exists: () => true,
      readText: () => proposal,
      listDir: () => ['add-alpha'],
      isDirectory: () => true,
    });
    const emptyFlow = graphMermaid(mkIo('---\ndepends_on: []\n---\n\nx\n'), '.');
    expect(emptyFlow.some((l) => l.includes('-->'))).toBe(false);
    const malformed = graphMermaid(mkIo('---\ndepends_on: [add-\n---\n\nx\n'), '.');
    expect(malformed[0]).toBe('flowchart TD');
    expect(malformed.some((l) => l.includes('-->'))).toBe(false);
  });
});

describe('nextReqId', () => {
  const ioWithRules = (files: Record<string, string>): SpecHelperIo => {
    const names = Object.keys(files);
    return {
      exists: () => true,
      readText: (path: string) => files[path] ?? '',
      writeText: () => {},
      mkdirp: () => {},
      isDirectory: (p: string) => p === 'llmanspec/specs',
      listDir: (p: string) =>
        p === 'llmanspec/specs' ? names.map((x) => x.replace(/^llmanspec\/specs\//u, '')) : [],
    };
  };
  const featureWithRule = (capability: string, reqId: string) =>
    `# language: zh-CN\n# capability: ${capability}\n# purpose: p\n# scope: x/\n\n功能: ${capability}\n\n  @req:${reqId}\n  规则: ok\n    系统 MUST x\n\n    场景: acc\n      假如 前置\n`;

  test('reads @req handles on rule headers only — @req in step text must not count', () => {
    const io = ioWithRules({
      'llmanspec/specs/t.feature':
        '# language: zh-CN\n# capability: t\n# purpose: p\n# scope: x/\n\n功能: t\n\n  @req:r5\n  规则: ok\n    系统 MUST x\n\n    场景: acc\n      假如 一个 spec 文件都含 @req:r99 标签\n',
    });
    expect(nextReqId(io, 'llmanspec/specs')).toBe('r6');
  });

  test('empty registry starts at r1', () => {
    const io = ioWithRules({});
    expect(nextReqId(io, 'llmanspec/specs')).toBe('r1');
  });

  test('gap regression lock: freed ranges are never reused (issue #5) — r1+r5 -> r6', () => {
    const io = ioWithRules({
      'llmanspec/specs/a.feature': featureWithRule('a', 'r1'),
      'llmanspec/specs/b.feature': featureWithRule('b', 'r5'),
    });
    expect(nextReqId(io, 'llmanspec/specs')).toBe('r6');
  });

  test('shares the nextNumber allocator source — zero output drift (r113)', () => {
    const io = ioWithRules({
      'llmanspec/specs/a.feature': featureWithRule('a', 'r1'),
      'llmanspec/specs/b.feature': featureWithRule('b', 'r7'),
    });
    expect(nextReqId(io, 'llmanspec/specs')).toBe(`r${nextNumber([1, 7])}`);
    expect(nextReqId(ioWithRules({}), 'llmanspec/specs')).toBe(`r${nextNumber([])}`);
  });
});

describe('stageFor monotonic rule (r34)', () => {
  test('planned requires design AND tasks; tasks-only stays draft', () => {
    expect(stageFor(false, false, false)).toBe('draft');
    expect(stageFor(true, false, false)).toBe('designed');
    expect(stageFor(true, true, false)).toBe('planned');
    expect(stageFor(true, true, true)).toBe('full');
    expect(stageFor(false, true, false)).toBe('draft');
    expect(stageFor(false, true, true)).toBe('draft');
    expect(stageFor(true, false, true)).toBe('designed');
  });
});

describe('collectChanges ordering (r51 recent base)', () => {
  test('orders newest-first (mtime desc), independent of name alphabet', () => {
    const mkIo = (mtimes: Record<string, number>): ChangeFsIo => ({
      exists: (p) => p.endsWith('changes') || p.endsWith('proposal.md'),
      readText: (p) =>
        p.includes('a-change')
          ? '---\ndepends_on: []\n---\n\n# A\n'
          : p.includes('b-change')
            ? '---\ndepends_on: []\n---\n\n# B\n'
            : '---\ndepends_on: []\n---\n\n# C\n',
      listDir: (p) => (p.endsWith('changes') ? ['a-change', 'b-change', 'c-change'] : []),
      isDirectory: (p) => !p.endsWith('.md'),
      mtimeMs: (p) => mtimes[p] ?? 0,
    });
    const mtimes = {
      './llmanspec/changes/a-change/proposal.md': 1_000,
      './llmanspec/changes/b-change/proposal.md': 3_000,
      './llmanspec/changes/c-change/proposal.md': 2_000,
    };
    const names = collectChanges(mkIo(mtimes), '.', NOW).map((c) => c.name);
    expect(names).toEqual(['b-change', 'c-change', 'a-change']);
  });
});

describe('graph scope/depth/seed (r54)', () => {
  const mkIo = (): GraphFsIo => ({
    exists: () => true,
    readText: (p) => {
      if (p.includes('seeded')) return '---\ndepends_on: [mid]\n---\n\nx\n';
      if (p.includes('mid')) return '---\ndepends_on:\n  - leaf-a\n  - leaf-b\n---\n\nx\n';
      return '---\ndepends_on: []\n---\n\nx\n';
    },
    listDir: (dir) => {
      if (dir.endsWith('changes')) return ['seeded', 'mid', 'leaf-a', 'leaf-b'];
      return [];
    },
    isDirectory: () => true,
  });

  test('unknown scope rejects archived/all cleanly', () => {
    expect(() => graphMermaid(mkIo(), '.', { scope: 'archived' })).toThrow(/Unknown scope/u);
    expect(() => graphMermaid(mkIo(), '.', { scope: 'all' })).toThrow(/Unknown scope/u);
  });

  test('seed with depth 1 keeps seed and direct deps only', () => {
    const lines = graphMermaid(mkIo(), '.', { seed: 'seeded', depth: 1 });
    expect(lines.some((l) => l.includes('seeded'))).toBe(true);
    expect(lines.some((l) => l.includes('mid'))).toBe(true);
    expect(lines.some((l) => l.includes('leaf_a'))).toBe(false);
    const deep = graphMermaid(mkIo(), '.', { seed: 'seeded', depth: 2 });
    expect(deep.some((l) => l.includes('leaf_a'))).toBe(true);
  });

  const mkChainIo = (): GraphFsIo => ({
    exists: () => true,
    readText: (p) => {
      if (p.includes('a-front')) return '---\ndepends_on: [b-mid]\n---\n\nx\n';
      if (p.includes('b-mid')) return '---\ndepends_on: [c-tail]\n---\n\nx\n';
      return '---\ndepends_on: []\n---\n\nx\n';
    },
    listDir: (dir) => {
      if (dir.endsWith('changes')) return ['a-front', 'b-mid', 'c-tail'];
      return [];
    },
    isDirectory: () => true,
  });

  test('seed depth 0/1/2 expands progressively along depends_on (r54)', () => {
    const d0 = graphData(mkChainIo(), '.', { seed: 'a-front', depth: 0 });
    expect(d0.nodes.map((n) => n.id)).toEqual(['a-front']);
    const d1 = graphData(mkChainIo(), '.', { seed: 'a-front', depth: 1 });
    expect(d1.nodes.map((n) => n.id).toSorted()).toEqual(['a-front', 'b-mid']);
    const d2 = graphData(mkChainIo(), '.', { seed: 'a-front', depth: 2 });
    expect(d2.nodes.map((n) => n.id).toSorted()).toEqual(['a-front', 'b-mid', 'c-tail']);
  });

  test('full-graph depth 0 keeps active scope nodes only without pulling missing deps (r54)', () => {
    const missingIo: GraphFsIo = {
      exists: () => true,
      readText: () => '---\ndepends_on: [missing-dep]\n---\n\nx\n',
      listDir: (dir) => (dir.endsWith('changes') ? ['a-front'] : []),
      isDirectory: () => true,
    };
    const d0 = graphMermaid(missingIo, '.', { depth: 0 });
    expect(d0.some((l) => l.includes('a_front'))).toBe(true);
    expect(d0.some((l) => l.includes('missing_dep'))).toBe(false);
    const d1 = graphMermaid(missingIo, '.', { depth: 1 });
    expect(d1.some((l) => l.includes('missing_dep'))).toBe(true);
  });
});

describe('collectChanges maxScanDepth (r58)', () => {
  const PROPOSALS = new Set([
    './llmanspec/changes/top-change/proposal.md',
    './llmanspec/changes/nested/deep/proposal.md',
  ]);
  const tree = {
    exists: (p: string) => p === './llmanspec/changes' || PROPOSALS.has(p),
    listDir: (p: string) => {
      if (p === './llmanspec/changes') return ['top-change', 'nested'];
      if (p === './llmanspec/changes/nested') return ['deep'];
      return ['proposal.md'];
    },
    isDirectory: (p: string) => !p.endsWith('proposal.md'),
    readText: () => '---\ndepends_on: []\n---\n\n## Why\nx\n',
    mtimeMs: () => 0,
  } as never;

  test('depth 1 misses nested, depth 2 finds it', () => {
    const now = new Date();
    const shallow = collectChanges(tree, '.', now, { maxScanDepth: 1 }).map((c) => c.name);
    expect(shallow).toEqual(['top-change']);
    const deep = collectChanges(tree, '.', now, { maxScanDepth: 2 }).map((c) => c.name);
    expect(deep.toSorted()).toEqual(['deep', 'top-change']);
  });
});
