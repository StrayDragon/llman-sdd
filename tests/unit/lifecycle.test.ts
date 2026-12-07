import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  archiveChange,
  archiveTaskGate,
  attachChange,
  buildArchiveCommitMessage,
  changeDiffInfo,
  pruneChangeRef,
  startChange,
  deriveChangeId,
  extractUniqueNumber,
  harvestAcrossWorktrees,
  harvestUniqueNumbers,
  makeSpawnGit,
  readBinding,
  writeBinding,
} from '@llman-sdd/core';

import { makeNodeIo } from '../helpers/nodeIo.ts';

/**
 * 临时 git 仓库工厂:在 main 分支上提交一个含 proposal.md(可选 tasks.md)的
 * change 目录,返回 root 与带仓库内身份(-c user.email/name)的 git 驱动,
 * 供各生命周期用例复用,避免每套用例手写一遍 init/commit 样板。
 */
const makeGitRepo = (
  changeId: string,
  opts: { tasks?: string; prefix?: string } = {},
): { root: string; run: (args: string[]) => ReturnType<typeof spawnSync> } => {
  const root = mkdtempSync(join(tmpdir(), opts.prefix ?? 'llman-lifecycle-'));
  const run = (args: string[]): ReturnType<typeof spawnSync> =>
    spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], {
      cwd: root,
      encoding: 'utf8',
    });
  run(['init', '-q', '-b', 'main']);
  const dir = join(root, 'llmanspec', 'changes', changeId);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'proposal.md'), '---\ndepends_on: []\n---\n\n## Why\nx\n');
  if (opts.tasks !== undefined) writeFileSync(join(dir, 'tasks.md'), opts.tasks);
  run(['add', '-A']);
  run(['commit', '-qm', 'init']);
  return { root, run };
};

describe('frontmatter binding', () => {
  const WITH_COMMENTS = `---
# 生命周期由 llman 管理
depends_on: [] # 保持注释
---

## Why

body here
`;

  test('upsert preserves comments and other keys', () => {
    const out = writeBinding(WITH_COMMENTS, {
      branch: 'sdd/x',
      baseBranch: 'main',
      baseSha: 'abc123',
    });
    expect(out).toInclude('# 生命周期由 llman 管理');
    expect(out).toInclude('depends_on: [] # 保持注释');
    expect(out).toInclude('branch: sdd/x');
    expect(out).toInclude('base_branch: main');
    expect(out).toInclude('base_sha: abc123');
    expect(out.endsWith('body here\n')).toBe(true);
  });

  test('readBinding roundtrips', () => {
    const out = writeBinding(WITH_COMMENTS, {
      branch: 'sdd/y',
      baseBranch: 'main',
      baseSha: 'def456',
    });
    expect(readBinding(out)).toEqual({ branch: 'sdd/y', baseBranch: 'main', baseSha: 'def456' });
  });

  test('no frontmatter → binding block prepended', () => {
    const out = writeBinding('plain body\n', { branch: 'b', baseBranch: 'main', baseSha: 's' });
    expect(out.startsWith('---\n')).toBe(true);
    expect(readBinding(out)).toEqual({ branch: 'b', baseBranch: 'main', baseSha: 's' });
    expect(out.endsWith('plain body\n')).toBe(true);
  });

  test('readBinding returns null without binding keys', () => {
    expect(readBinding('---\ndepends_on: []\n---\nbody\n')).toBeNull();
  });
});

describe('deriveChangeId', () => {
  test('keeps existing verb prefix', () => {
    expect(deriveChangeId('port config and parsing')).toBe('port-config-and-parsing');
  });
  test('does not force a verb prefix (predecessor pure slug)', () => {
    expect(deriveChangeId('demo feature')).toBe('demo-feature');
  });
  test('ascii-sanitizes and caps length', () => {
    const id = deriveChangeId('a very long ascii description '.repeat(6) + 'x');
    expect(id.length).toBeLessThanOrEqual(60);
    expect(/^[a-z0-9-]+$/u.test(id)).toBe(true);
  });
  test('pure non-ascii yields an error (predecessor)', () => {
    expect(() => deriveChangeId('中文描述')).toThrow('empty id after sanitizing');
  });
});

describe('attachChange default-branch gate (r31)', () => {
  test('refuses to attach on the default branch and writes no binding', () => {
    const { root } = makeGitRepo('demo-a', { prefix: 'llman-attach-' });
    const git = makeSpawnGit(root);
    const io = makeNodeIo(root);
    expect(() => attachChange(git, io, 'demo-a')).toThrow(/default branch/u);
    const proposal = readFileSync(
      join(root, 'llmanspec', 'changes', 'demo-a', 'proposal.md'),
      'utf8',
    );
    expect(proposal).not.toContain('branch:');
  });

  test('attaches on a feature branch', () => {
    const { root, run } = makeGitRepo('demo-a', { prefix: 'llman-attach-' });
    const git = makeSpawnGit(root);
    const io = makeNodeIo(root);
    run(['switch', '-qc', 'feat/x']);
    const result = attachChange(git, io, 'demo-a');
    expect(result.branch).toBe('feat/x');
    const proposal = readFileSync(
      join(root, 'llmanspec', 'changes', 'demo-a', 'proposal.md'),
      'utf8',
    );
    expect(proposal).toContain('branch: feat/x');
    expect(proposal).toContain('base_branch: main');
  });

  test('still refuses detached HEAD', () => {
    const { root, run } = makeGitRepo('demo-a', { prefix: 'llman-attach-' });
    const git = makeSpawnGit(root);
    const io = makeNodeIo(root);
    run(['switch', '-q', '--detach']);
    expect(() => attachChange(git, io, 'demo-a')).toThrow(/detached/u);
  });
});

describe('harvestUniqueNumbers (r35, predecessor c-token parity)', () => {
  const io = (
    dirs: string[],
  ): { listDir: (p: string) => string[]; isDirectory: (p: string) => boolean } => ({
    listDir: (p) => (p === '.' ? dirs : []),
    isDirectory: () => true,
  });

  test('extracts c-tokens at boundaries, ignores leading digits', () => {
    expect(extractUniqueNumber('c10-active')).toBe(10);
    expect(extractUniqueNumber('2026-01-01-c20-slug')).toBe(20);
    expect(extractUniqueNumber('C30-UPPER')).toBe(30);
    expect(extractUniqueNumber('cab12')).toBeNull();
    expect(extractUniqueNumber('3-third')).toBeNull();
    expect(extractUniqueNumber('no-number')).toBeNull();
  });

  test('harvests whole tree at any depth, max+1, empty → null/1', () => {
    const tree = {
      listDir: (p: string): string[] => {
        if (p === '.') return ['changes'];
        if (p === './changes') return ['c10-active', 'archive', 'no-number'];
        if (p === './changes/archive') return ['2026-01-01-c20-slug'];
        return [];
      },
      isDirectory: () => true,
    };
    expect(harvestUniqueNumbers(tree, '.')).toEqual({
      maxNumber: 20,
      nextNumber: 21,
      warnings: [],
    });
    expect(harvestUniqueNumbers(io(['plain-only']), '.')).toEqual({
      maxNumber: null,
      nextNumber: 1,
      warnings: [],
    });
  });

  test('symlinked and dot directories are not counted (r35 no-follow)', () => {
    const io = (
      isDir: (name: string) => boolean,
    ): { listDir: (p: string) => string[]; isDirectory: (p: string) => boolean } => ({
      listDir: (p) => {
        if (p === '.') return ['.hidden', 'c10-active', 'link-to-dir'];
        if (p === './c10-active') return ['nested'];
        return [];
      },
      isDirectory: (p) => isDir(p),
    });
    const skipLinks = io((p) => p === '.' || p === './c10-active' || p === './c10-active/nested');
    expect(harvestUniqueNumbers(skipLinks, '.')).toEqual({
      maxNumber: 10,
      nextNumber: 11,
      warnings: [],
    });
  });
});

describe('archiveChange gates (r39/r40)', () => {
  test('archiveTaskGate: pending blocks with the item list (ratio gate removed, D8b)', () => {
    const gate = archiveTaskGate('# Tasks\n- [ ] a\n- [x] b\n');
    expect(gate.blocked).toBe(true);
    expect(gate.pendingLines).toEqual(['- [ ] a']);
    expect(archiveTaskGate('# Tasks\n- [x] a\n').blocked).toBe(false);
    expect(archiveTaskGate(null).blocked).toBe(false);
  });
});

describe('r44/r45/r46 — change family flags', () => {
  test('attach refuses rebind without --force and allows with it; --base must exist', () => {
    const { root, run } = makeGitRepo('fam', { prefix: 'llman-family-' });
    const git = makeSpawnGit(root);
    const io = makeNodeIo(root);
    run(['switch', '-qc', 'feat/a']);
    attachChange(git, io, 'fam');
    expect(() => attachChange(git, io, 'fam')).toThrow(/already attached/u);
    attachChange(git, io, 'fam', { force: true });
    expect(() => attachChange(git, io, 'fam', { force: true, base: 'nope' })).toThrow(
      /does not exist/u,
    );
    attachChange(git, io, 'fam', { force: true, base: 'main' });
    const proposal = readFileSync(join(root, 'llmanspec', 'changes', 'fam', 'proposal.md'), 'utf8');
    expect(proposal).toContain('base_branch: main');
  });

  test('--base rejects remote-tracking refs: local branches only (r95)', () => {
    const { root, run } = makeGitRepo('fam2', { prefix: 'llman-family-' });
    const git = makeSpawnGit(root);
    const io = makeNodeIo(root);
    run(['switch', '-qc', 'feat/b']);
    run(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
    expect(() => attachChange(git, io, 'fam2', { base: 'origin/main' })).toThrow(
      /must name a local branch/u,
    );
    expect(() => startChange(git, io, 'fam2', { base: 'origin/main' })).toThrow(
      /must name a local branch/u,
    );
    const proposal = readFileSync(
      join(root, 'llmanspec', 'changes', 'fam2', 'proposal.md'),
      'utf8',
    );
    expect(proposal).not.toContain('base_branch:');
  });

  test('pruneChangeRef removes target id from depends_on and blocks while preserving comments', () => {
    const src = [
      '---',
      '# keep comment',
      'title: Demo',
      'depends_on: [done-a, keep-b]',
      'blocks:',
      '  - done-a',
      '---',
      '',
      'body',
      '',
    ].join('\n');
    const pruned = pruneChangeRef(src, 'done-a');
    expect(pruned.changed).toBe(true);
    expect(pruned.content).toContain('# keep comment');
    expect(pruned.content).toContain('keep-b');
    expect(pruned.content).not.toContain('done-a');
    expect(pruned.content).toContain('blocks: []');
    expect(pruneChangeRef(pruned.content, 'done-a').changed).toBe(false);
  });

  test('buildArchiveCommitMessage renders structured git trailers', () => {
    const out = buildArchiveCommitMessage({
      id: 'add-demo',
      title: '新增演示能力',
      branch: 'sdd/add-demo',
      base: 'main',
      specs: ['cli-surface'],
      reqs: ['@req:r203'],
      dependsOn: [],
      unblocked: ['follow-up'],
    });
    expect(out.subject).toBe('archive(sdd): add-demo — 新增演示能力');
    expect(out.message).toContain('Change-Id: add-demo');
    expect(out.message).toContain('Specs: cli-surface');
    expect(out.message).toContain('Reqs: @req:r203');
    expect(out.message).toContain('Depends-On: none');
    expect(out.message).toContain('Unblocked: follow-up');
  });

  test('archive noCommit removes change dir without close-out commit', () => {
    const { root, run } = makeGitRepo('fam', { prefix: 'llman-family-' });
    const git = makeSpawnGit(root);
    const io = makeNodeIo(root);
    startChange(git, io, 'fam');
    mkdirSync(join(root, 'llmanspec', 'specs'), { recursive: true });
    writeFileSync(join(root, 'llmanspec', 'specs', 'fam.feature'), 'x\n');
    run(['add', '-A']);
    run(['commit', '-qm', 'work']);
    const result = archiveChange(git, io, 'fam', { noCommit: true });
    expect(result.commitSubject).toBe('archive(sdd): fam');
    expect(result.branchDeleted).toBe(false);
    const status = run(['status', '--porcelain']);
    expect(status.stdout).not.toBe('');
    expect(existsSync(join(root, 'llmanspec', 'changes', 'fam'))).toBe(false);
    expect(existsSync(join(root, 'llmanspec', 'changes', 'archive'))).toBe(false);
  });

  test('changeDiffInfo reports commitCount', () => {
    const { root, run } = makeGitRepo('fam', { prefix: 'llman-family-' });
    const git = makeSpawnGit(root);
    const io = makeNodeIo(root);
    startChange(git, io, 'fam');
    writeFileSync(join(root, 'feat.txt'), 'x\n');
    run(['add', '-A']);
    run(['commit', '-qm', 'work']);
    const info = changeDiffInfo(git, io, 'fam');
    expect(info).toMatchObject({ change: 'fam', branch: 'sdd/fam', commitCount: 1 });
    expect(info.base).toMatch(/^[0-9a-f]{40}$/u);
  });
});

describe('archive branch gate (r15 / predecessor r94)', () => {
  test('archive from a foreign branch fails before any write', () => {
    const { root, run } = makeGitRepo('fam', { prefix: 'llman-finalize-gate-' });
    const git = makeSpawnGit(root);
    const io = makeNodeIo(root);
    startChange(git, io, 'fam');
    run(['switch', 'main']);
    const before = run(['rev-parse', 'HEAD']).stdout;
    expect(() => archiveChange(git, io, 'fam')).toThrow(/bound branch/u);
    const after = run(['rev-parse', 'HEAD']).stdout;
    expect(after).toBe(before);
    expect(existsSync(join(root, 'llmanspec', 'changes', 'fam'))).toBe(true);
  });
});

describe('harvestAcrossWorktrees skips absent worktrees silently (r35, issue #8)', () => {
  const porcelain = [
    'worktree /repo',
    'HEAD 1111111111111111111111111111111111111111',
    'branch refs/heads/main',
    '',
    'worktree /repo-wt-prunable',
    'HEAD 1111111111111111111111111111111111111111',
    'prunable',
    '',
    'worktree /repo-wt-nospec',
    'HEAD 1111111111111111111111111111111111111111',
    'branch refs/heads/feature/side',
    '',
  ].join('\n');
  const git = {
    run: (args: string[]): string => (args[0] === 'worktree' ? porcelain : ''),
    runOpt: (): string | null => null,
  };
  /** llmanspec trees that exist: only the main checkout's. */
  const existingTrees = new Set(['/repo/llmanspec']);
  const io = {
    listDir: (p: string): string[] => {
      if (p === '/repo/llmanspec/changes' || p === '/repo/llmanspec/c10-active') return [];
      if (!existingTrees.has(p))
        throw new Error(`ENOENT: no such file or directory, scandir '${p}'`);
      return p.endsWith('/changes') ? [] : ['changes', 'c10-active'];
    },
    isDirectory: (p: string): boolean =>
      existingTrees.has(p) || p === '/repo/llmanspec/changes' || p === '/repo/llmanspec/c10-active',
  };

  test('prunable entry and absent llmanspec tree are skipped without warnings', () => {
    const harvest = harvestAcrossWorktrees(git, io, 'llmanspec');
    expect(harvest.warnings).toEqual([]);
    expect(harvest.maxNumber).toBe(10);
    expect(harvest.nextNumber).toBe(11);
  });

  test('real read errors inside an existing tree still warn', () => {
    const flakyIo = {
      ...io,
      listDir: (p: string): string[] => {
        if (p === '/repo/llmanspec/changes') throw new Error('EACCES: permission denied');
        return io.listDir(p);
      },
    };
    const harvest = harvestAcrossWorktrees(git, flakyIo, 'llmanspec');
    expect(harvest.warnings.some((w) => w.includes('cannot list /repo/llmanspec/changes'))).toBe(
      true,
    );
    expect(harvest.maxNumber).toBe(10);
  });
});
