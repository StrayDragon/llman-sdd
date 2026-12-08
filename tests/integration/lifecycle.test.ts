import { afterAll, describe, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  ArchiveConflictError,
  LifecycleError,
  RESTACK_COMMIT_PREFIX,
  StackDiamondError,
  archiveChange,
  attachChange,
  defaultBranch,
  detectSiblingSpecOverlaps,
  executeManualRestack,
  isCleanTree,
  localBranchExists,
  makeSpawnGit,
  newChange,
  planManualRestack,
  planStartChange,
  probeForkSource,
  readBinding,
  startChange,
  type FsIo,
} from '@llman-sdd/core';

import { computeWorkspaceChangeScope } from '../../apps/cli/src/studio-server/changeScope.ts';
import { makeNodeIo } from '../helpers/nodeIo.ts';
import { initGitRepo } from '../helpers/spawn.ts';

const TMP_ROOTS: string[] = [];

function mkRepo(): { root: string; git: ReturnType<typeof makeSpawnGit>; io: FsIo } {
  const root = mkdtempSync(join(tmpdir(), 'llman-sdd-life-'));
  TMP_ROOTS.push(root);
  initGitRepo(root);
  const git = makeSpawnGit(root);
  const io: FsIo = makeNodeIo(root);
  io.writeText('llmanspec/config.yaml', 'schema: spec-driven\n');
  git.run(['add', '-A']);
  git.run(['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-m', 'init']);
  return { root, git, io };
}

afterAll(() => {
  for (const root of TMP_ROOTS) rmSync(root, { recursive: true, force: true });
});

const commitFile = (root: string, path: string, content: string, message: string): void => {
  mkdirSync(join(root, path.slice(0, path.lastIndexOf('/'))), { recursive: true });
  writeFileSync(join(root, path), content);
  execFileSync('git', ['add', '-A'], { cwd: root });
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', message], {
    cwd: root,
  });
};

describe('git layer', () => {
  test('defaultBranch resolves local main first', () => {
    const { git } = mkRepo();
    expect(defaultBranch(git)).toBe('main');
  });

  test('defaultBranch: init.defaultBranch preference breaks the main+master tie (r16)', () => {
    const { git } = mkRepo();
    git.run(['branch', 'master']);
    expect(defaultBranch(git)).toBe('main');
    git.run(['config', 'init.defaultBranch', 'master']);
    expect(defaultBranch(git)).toBe('master');
  });

  test('defaultBranch: init.defaultBranch is skipped when not a local branch (r16)', () => {
    const { git } = mkRepo();
    git.run(['config', 'init.defaultBranch', 'trunk']);
    expect(defaultBranch(git)).toBe('main');
  });

  test('defaultBranch: a valid preference outranks an existing local main (r16 order)', () => {
    const { git } = mkRepo();
    git.run(['branch', 'trunk']);
    git.run(['config', 'init.defaultBranch', 'trunk']);
    expect(defaultBranch(git)).toBe('trunk');
  });

  test('probeForkSource: branch.<name>.base wins; invalid value voids the signal (r95)', () => {
    const { git } = mkRepo();
    git.run(['switch', '-qc', 'topic']);
    git.run(['branch', 'feature/src']);
    expect(probeForkSource(git, 'topic')).toBeNull();
    git.run(['config', 'branch.topic.base', 'feature/src']);
    expect(probeForkSource(git, 'topic')).toEqual({ branch: 'feature/src', source: 'config' });
    git.run(['config', 'branch.topic.base', 'ghost']);
    expect(probeForkSource(git, 'topic')).toBeNull();
  });

  test('probeForkSource: local upstream (branch.<name>.remote = ".") resolves (r95)', () => {
    const { git } = mkRepo();
    git.run(['switch', '-qc', 'topic']);
    git.run(['branch', 'feature/src']);
    git.run(['branch', '--set-upstream-to=feature/src', 'topic']);
    expect(probeForkSource(git, 'topic')).toEqual({ branch: 'feature/src', source: 'upstream' });
  });

  test('probeForkSource: remote-tracking upstream is not a fork source (r95)', () => {
    const { git } = mkRepo();
    git.run(['switch', '-qc', 'topic']);
    git.run(['update-ref', 'refs/remotes/origin/topic', 'HEAD']);
    git.run(['config', 'branch.topic.remote', 'origin']);
    git.run(['config', 'branch.topic.merge', 'refs/remotes/origin/topic']);
    expect(probeForkSource(git, 'topic')).toBeNull();
  });

  test('isCleanTree false after uncommitted write', () => {
    const { root, git, io } = mkRepo();
    expect(isCleanTree(git)).toBe(true);
    io.writeText('scratch.txt', 'x');
    expect(isCleanTree(git)).toBe(false);
    void root;
  });
});

describe('lifecycle full loop', () => {
  test('new → start → archive (squash) deletes change dir, prunes downstream, writes trailers, keeps branch by default', () => {
    const { root, git, io } = mkRepo();
    const { id } = newChange(io, { id: 'add-demo-feature' });
    commitFile(
      root,
      `llmanspec/changes/${id}/proposal.md`,
      '---\ndepends_on: []\ntitle: 演示能力落地\n---\n\n## Why\nx\n',
      'docs(sdd): draft',
    );
    commitFile(
      root,
      'llmanspec/changes/follow-up/proposal.md',
      `---\ndepends_on: [${id}]\ntitle: 下游任务\n---\n\n## Why\ny\n`,
      'docs(sdd): downstream draft',
    );
    startChange(git, io, id);

    expect(git.run(['branch', '--show-current'])).toBe('sdd/add-demo-feature');
    const proposal = io.readText(`llmanspec/changes/${id}/proposal.md`);
    expect(proposal).toInclude('branch: sdd/add-demo-feature');
    expect(proposal).toInclude('base_branch: main');

    io.writeText('llmanspec/specs/demo.feature', '# language: zh-CN\n@req:r42\n');
    git.run(['add', '-A']);
    git.run(['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-m', 'feat: hello']);

    const result = archiveChange(git, io, id);
    expect(result.warnings).toHaveLength(0);
    expect(result.removedDir).toBe('llmanspec/changes/add-demo-feature');
    expect(result.unblocked).toEqual(['follow-up']);
    expect(result.branchDeleted).toBe(false);
    expect(localBranchExists(git, 'sdd/add-demo-feature')).toBe(true);
    expect(io.exists(`llmanspec/changes/${id}`)).toBe(false);
    expect(io.exists('llmanspec/changes/archive')).toBe(false);
    expect(io.readText('llmanspec/changes/follow-up/proposal.md')).toContain('depends_on: []');

    const body = git.run(['log', '-1', '--format=%B', 'main']);
    expect(body).toContain('archive(sdd): add-demo-feature — 演示能力落地');
    expect(body).toContain('Change-Id: add-demo-feature');
    expect(body).toContain('Specs: demo');
    expect(body).toContain('Reqs: @req:r42');
    expect(body).toContain('Unblocked: follow-up');
    expect(readFileSync(join(root, 'llmanspec', 'specs', 'demo.feature'), 'utf8')).toContain(
      'zh-CN',
    );
  });

  test('archive squash --delete-branch removes branch; archive ff deletes by default and honors --keep-branch', () => {
    const { root, git, io } = mkRepo();
    newChange(io, { id: 'sq-del' });
    commitFile(
      root,
      'llmanspec/changes/sq-del/proposal.md',
      '---\ndepends_on: []\ntitle: 删除分支\n---\n\n## Why\nx\n',
      'docs: sq-del',
    );
    startChange(git, io, 'sq-del');
    commitFile(root, 'llmanspec/specs/sq.feature', '# language: zh-CN\n', 'feat: sq');
    const r1 = archiveChange(git, io, 'sq-del', { deleteBranch: true });
    expect(r1.branchDeleted).toBe(true);
    expect(localBranchExists(git, 'sdd/sq-del')).toBe(false);

    newChange(io, { id: 'ff-keep' });
    commitFile(
      root,
      'llmanspec/changes/ff-keep/proposal.md',
      '---\ndepends_on: []\ntitle: 保留分支\n---\n\n## Why\ny\n',
      'docs: ff-keep',
    );
    startChange(git, io, 'ff-keep');
    commitFile(root, 'llmanspec/specs/ff.feature', '# language: zh-CN\n', 'feat: ff');
    const r2 = archiveChange(git, io, 'ff-keep', { method: 'ff', keepBranch: true });
    expect(r2.branchDeleted).toBe(false);
    expect(localBranchExists(git, 'sdd/ff-keep')).toBe(true);
  });

  test('archive from a repo subdirectory still captures Reqs trailers via top-of-tree pathspec', () => {
    const { root, git, io } = mkRepo();
    mkdirSync(join(root, 'packages', 'sub'), { recursive: true });
    newChange(io, { id: 'sub-reqs' });
    commitFile(
      root,
      'llmanspec/changes/sub-reqs/proposal.md',
      '---\ndepends_on: []\ntitle: 子目录测试\n---\n\n## Why\nx\n',
      'docs(sdd): draft',
    );
    startChange(git, io, 'sub-reqs');
    commitFile(
      root,
      'llmanspec/specs/subcap.feature',
      '# language: zh-CN\n@req:r77\n',
      'feat: r77',
    );

    const subGit = makeSpawnGit(join(root, 'packages', 'sub'));
    archiveChange(subGit, io, 'sub-reqs');
    const body = git.run(['log', '-1', '--format=%B', 'main']);
    expect(body).toContain('Specs: subcap');
    expect(body).toContain('Reqs: @req:r77');
  });

  test('archive ff keeps feature commits, then deletes change dir in close-out commit', () => {
    const { root, git, io } = mkRepo();
    newChange(io, { id: 'add-ff-demo' });
    commitFile(
      root,
      'llmanspec/changes/add-ff-demo/proposal.md',
      io.readText('llmanspec/changes/add-ff-demo/proposal.md'),
      'docs(sdd): draft',
    );
    startChange(git, io, 'add-ff-demo');
    commitFile(root, 'llmanspec/specs/a.feature', 'a\n', 'feat: a');
    commitFile(root, 'b.txt', 'B\n', 'feat: b');

    archiveChange(git, io, 'add-ff-demo', { method: 'ff' });
    const subjects = git.run(['log', '--format=%s', 'main']).split('\n');
    expect(subjects.slice(0, 3)).toEqual(['archive(sdd): add-ff-demo', 'feat: b', 'feat: a']);
    expect(io.exists('llmanspec/changes/add-ff-demo')).toBe(false);
    expect(localBranchExists(git, 'sdd/add-ff-demo')).toBe(false);
  });

  test('archive with merge conflict aborts cleanly, keeps target clean and change dir intact', () => {
    const { root, git, io } = mkRepo();
    newChange(io, { id: 'add-conflict' });
    commitFile(
      root,
      'llmanspec/changes/add-conflict/proposal.md',
      io.readText('llmanspec/changes/add-conflict/proposal.md'),
      'docs(sdd): draft',
    );
    startChange(git, io, 'add-conflict');
    io.writeText('llmanspec/specs/conflict.feature', 'x\n');
    io.writeText('shared.txt', 'from feature\n');
    git.run(['add', '-A']);
    git.run(['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'feat: feature side']);

    git.run(['switch', 'main']);
    io.writeText('shared.txt', 'from main\n');
    git.run(['add', '-A']);
    git.run(['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'feat: main side']);
    const mainBefore = git.run(['rev-parse', 'main']);

    git.run(['switch', 'sdd/add-conflict']);
    let caught: unknown;
    try {
      archiveChange(git, io, 'add-conflict');
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ArchiveConflictError);
    const conflict = caught as ArchiveConflictError;
    expect(conflict.context.conflictFiles).toContain('shared.txt');
    expect(conflict.context.targetBranch).toBe('main');
    expect(isCleanTree(git)).toBe(true);
    expect(git.run(['branch', '--show-current'])).toBe('sdd/add-conflict');
    expect(git.run(['rev-parse', 'main'])).toBe(mainBefore);
    expect(io.exists('llmanspec/changes/add-conflict/proposal.md')).toBe(true);
  });

  test('start gates: dirty tree rejected, other branch binds the checkout', () => {
    const { git, io } = mkRepo();
    newChange(io, { id: 'add-gated' });
    io.writeText('dirty.txt', 'x');
    expect(() => startChange(git, io, 'add-gated')).toThrow(LifecycleError);
    git.run(['add', '-A']);
    git.run(['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'dirty committed']);

    git.run(['switch', '-c', 'other']);
    const bound = startChange(git, io, 'add-gated');
    expect(bound.branch).toBe('other');
  });

  test('archive in-place (--into the bound branch) skips the merge and deletes change dir on the branch (r96)', () => {
    const { root, git, io } = mkRepo();
    newChange(io, { id: 'add-inplace' });
    commitFile(
      root,
      'llmanspec/changes/add-inplace/proposal.md',
      io.readText('llmanspec/changes/add-inplace/proposal.md'),
      'docs(sdd): draft',
    );
    startChange(git, io, 'add-inplace');
    io.writeText('llmanspec/specs/inplace.feature', 'x\n');
    git.run(['add', '-A']);
    git.run(['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-m', 'feat: hello']);

    const mainHeadBefore = git.run(['rev-parse', 'main']);
    const result = archiveChange(git, io, 'add-inplace', {
      into: 'sdd/add-inplace',
    });
    expect(result.warnings.join('\n')).toContain('in-place close-out');
    expect(result.branchDeleted).toBe(false);
    expect(git.run(['branch', '--show-current'])).toBe('sdd/add-inplace');
    expect(git.run(['log', '--format=%s', '-1', 'sdd/add-inplace'])).toBe(
      'archive(sdd): add-inplace',
    );
    expect(git.run(['rev-parse', 'main'])).toBe(mainHeadBefore);
    expect(io.exists('llmanspec/changes/archive')).toBe(false);
    expect(io.exists('llmanspec/changes/add-inplace')).toBe(false);
  });

  test('archive from a foreign branch writes nothing', () => {
    const { root, git, io } = mkRepo();
    newChange(io, { id: 'force-inplace' });
    commitFile(
      root,
      'llmanspec/changes/force-inplace/proposal.md',
      io.readText('llmanspec/changes/force-inplace/proposal.md'),
      'docs(sdd): draft',
    );
    startChange(git, io, 'force-inplace');
    io.writeText('feature.txt', 'x\n');
    git.run(['add', '-A']);
    git.run(['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'feat: x']);
    git.run(['switch', '-qc', 'unrelated']);
    expect(() =>
      archiveChange(git, io, 'force-inplace', {
        into: 'sdd/force-inplace',
      }),
    ).toThrow(/bound branch/u);
  });
});

describe('attach fork-source derivation (r95)', () => {
  const seedAndSwitch = (
    root: string,
    git: ReturnType<typeof makeSpawnGit>,
    io: FsIo,
    id: string,
  ): void => {
    newChange(io, { id });
    commitFile(
      root,
      `llmanspec/changes/${id}/proposal.md`,
      io.readText(`llmanspec/changes/${id}/proposal.md`),
      'docs(sdd): draft',
    );
    git.run(['switch', '-qc', 'topic']);
  };

  test('no signal falls back to the default branch (status quo)', () => {
    const { root, git, io } = mkRepo();
    seedAndSwitch(root, git, io, 'derive-plain');
    const r = attachChange(git, io, 'derive-plain');
    expect(r).toMatchObject({ baseBranch: 'main', baseSource: 'default' });
  });

  test('local upstream is recorded with its source', () => {
    const { root, git, io } = mkRepo();
    seedAndSwitch(root, git, io, 'derive-up');
    git.run(['branch', 'feature/src']);
    git.run(['branch', '--set-upstream-to=feature/src', 'topic']);
    const r = attachChange(git, io, 'derive-up');
    expect(r).toMatchObject({ baseBranch: 'feature/src', baseSource: 'upstream' });
    const proposal = io.readText('llmanspec/changes/derive-up/proposal.md');
    expect(proposal).toInclude('base_branch: feature/src');
  });

  test('branch.<name>.base outranks the local upstream', () => {
    const { root, git, io } = mkRepo();
    seedAndSwitch(root, git, io, 'derive-cfg');
    git.run(['branch', 'feature/up']);
    git.run(['branch', 'release/x']);
    git.run(['branch', '--set-upstream-to=feature/up', 'topic']);
    git.run(['config', 'branch.topic.base', 'release/x']);
    const r = attachChange(git, io, 'derive-cfg');
    expect(r).toMatchObject({ baseBranch: 'release/x', baseSource: 'config' });
  });

  test('--base flag still outranks every derived signal', () => {
    const { root, git, io } = mkRepo();
    seedAndSwitch(root, git, io, 'derive-flag');
    git.run(['branch', 'release/x']);
    git.run(['config', 'branch.topic.base', 'release/x']);
    const r = attachChange(git, io, 'derive-flag', { base: 'main' });
    expect(r).toMatchObject({ baseBranch: 'main', baseSource: 'flag' });
  });
});

describe('M2 stacked change branches, topological restack, sibling preflight, and Studio scope', () => {
  test('auto-stacks single bound predecessor, carries draft docs, rejects diamond, and honors --no-stack / dry-run', () => {
    const { root, git, io } = mkRepo();
    commitFile(
      root,
      'llmanspec/changes/dep-a/proposal.md',
      '---\ndepends_on: []\ntitle: 前驱A\n---\n\n## Why\na\n',
      'docs: dep-a',
    );
    startChange(git, io, 'dep-a');
    commitFile(
      root,
      'llmanspec/specs/cap-a.feature',
      '# language: zh-CN\n# purpose: A能力\n功能: cap-a\n  @req:r1\n  规则: A\n',
      'feat: spec a',
    );

    git.run(['switch', 'main']);
    commitFile(
      root,
      'llmanspec/changes/dep-b/proposal.md',
      '---\ndepends_on: [dep-a]\ntitle: 后继B\n---\n\n## Why\nb\n',
      'docs: dep-b',
    );

    const preview = planStartChange(git, io, 'dep-b');
    expect(preview.baseSource).toBe('stack');
    expect(preview.baseBranch).toBe('sdd/dep-a');
    expect(preview.stackedOnChangeId).toBe('dep-a');
    expect(preview.willCarryDraft).toBe(true);
    expect(localBranchExists(git, 'sdd/dep-b')).toBe(false);

    const startedB = startChange(git, io, 'dep-b');
    expect(startedB.baseSource).toBe('stack');
    expect(startedB.baseBranch).toBe('sdd/dep-a');
    expect(startedB.stackedOnChangeId).toBe('dep-a');
    expect(startedB.carriedDraft).toBe(true);
    expect(io.exists('llmanspec/specs/cap-a.feature')).toBe(true);
    expect(readBinding(io.readText('llmanspec/changes/dep-b/proposal.md'))?.baseBranch).toBe(
      'sdd/dep-a',
    );
    commitFile(
      root,
      'llmanspec/specs/cap-b.feature',
      '# language: zh-CN\n# purpose: B能力\n功能: cap-b\n  @req:r2\n  规则: B\n',
      'feat: spec b',
    );

    const scope = computeWorkspaceChangeScope(root);
    expect(scope.active).toBe(true);
    expect(scope.branch).toBe('sdd/dep-b');
    expect(scope.baseBranch).toBe('sdd/dep-a');
    expect(scope.stackedOnChangeId).toBe('dep-a');
    expect(scope.touchedSpecs.map((s) => s.capId)).toEqual(['cap-b']);

    git.run(['switch', 'main']);
    commitFile(
      root,
      'llmanspec/changes/dep-c/proposal.md',
      '---\ndepends_on: [dep-a, dep-b]\ntitle: 菱形C\n---\n\n## Why\nc\n',
      'docs: dep-c',
    );
    expect(() => startChange(git, io, 'dep-c')).toThrow(StackDiamondError);
    expect(localBranchExists(git, 'sdd/dep-c')).toBe(false);

    const unstacked = startChange(git, io, 'dep-c', { noStack: true });
    expect(unstacked.baseBranch).toBe('main');
    expect(unstacked.baseSource).toBe('default');
  });

  test('3-level stack A -> B -> C auto-restacks on archive and caps restack metadata commits at <= 1', () => {
    const { root, git, io } = mkRepo();
    commitFile(
      root,
      'llmanspec/changes/stk-a/proposal.md',
      '---\ndepends_on: []\ntitle: 层A\n---\n\n## Why\na\n',
      'docs: stk-a',
    );
    commitFile(
      root,
      'llmanspec/changes/stk-b/proposal.md',
      '---\ndepends_on: [stk-a]\ntitle: 层B\n---\n\n## Why\nb\n',
      'docs: stk-b',
    );
    commitFile(
      root,
      'llmanspec/changes/stk-c/proposal.md',
      '---\ndepends_on: [stk-b]\ntitle: 层C\n---\n\n## Why\nc\n',
      'docs: stk-c',
    );

    startChange(git, io, 'stk-a');
    commitFile(root, 'llmanspec/specs/sa.feature', '# language: zh-CN\n@req:r1\n', 'feat: sa');
    git.run(['switch', 'main']);

    startChange(git, io, 'stk-b');
    commitFile(root, 'llmanspec/specs/sb.feature', '# language: zh-CN\n@req:r2\n', 'feat: sb');
    git.run(['switch', 'main']);

    startChange(git, io, 'stk-c');
    commitFile(root, 'llmanspec/specs/sc.feature', '# language: zh-CN\n@req:r3\n', 'feat: sc');

    git.run(['switch', 'sdd/stk-a']);
    const resA = archiveChange(git, io, 'stk-a');
    expect(resA.branchDeleted).toBe(false);
    expect(localBranchExists(git, 'sdd/stk-a')).toBe(true);
    expect(resA.restack.hasConflictOrSkip).toBe(false);
    expect(resA.restack.outcomes.map((o) => `${o.id}:${o.newBaseBranch}:${o.status}`)).toEqual([
      'stk-b:main:succeeded',
      'stk-c:sdd/stk-b:succeeded',
    ]);

    git.run(['switch', 'sdd/stk-b']);
    expect(readBinding(io.readText('llmanspec/changes/stk-b/proposal.md'))?.baseBranch).toBe(
      'main',
    );
    const resB = archiveChange(git, io, 'stk-b');
    expect(resB.restack.hasConflictOrSkip).toBe(false);
    expect(
      resB.restack.outcomes.map((o) => `${o.id}:${o.newBaseBranch}:${o.amendedCommit}`),
    ).toEqual(['stk-c:main:true']);

    const cSubjects = git.run(['log', '--format=%s', 'main..sdd/stk-c']).split('\n');
    const restackCommits = cSubjects.filter((s) => s.startsWith(RESTACK_COMMIT_PREFIX));
    expect(restackCommits).toHaveLength(1);
    expect(restackCommits[0]).toBe('chore(sdd): restack stk-c onto main');
  });

  test('archive downstream restack conflict aborts cleanly, preserves archived branch, and standalone restack recovers', () => {
    const { root, git, io } = mkRepo();
    commitFile(root, 'shared.txt', 'base\n', 'docs: seed shared');
    commitFile(
      root,
      'llmanspec/changes/up-a/proposal.md',
      '---\ndepends_on: []\ntitle: 上游A\n---\n\n## Why\na\n',
      'docs: up-a',
    );
    commitFile(
      root,
      'llmanspec/changes/dn-b/proposal.md',
      '---\ndepends_on: [up-a]\ntitle: 下游B\n---\n\n## Why\nb\n',
      'docs: dn-b',
    );

    startChange(git, io, 'up-a');
    commitFile(root, 'llmanspec/specs/ua.feature', '# language: zh-CN\n@req:r1\n', 'feat: ua');
    git.run(['switch', 'main']);

    startChange(git, io, 'dn-b');
    commitFile(root, 'shared.txt', 'from-b\n', 'feat: b edits shared');

    git.run(['switch', 'main']);
    commitFile(root, 'shared.txt', 'from-main\n', 'feat: main edits shared');

    git.run(['switch', 'sdd/up-a']);
    const resA = archiveChange(git, io, 'up-a', { deleteBranch: true });
    expect(resA.restack.hasConflictOrSkip).toBe(true);
    expect(resA.restack.outcomes[0]?.status).toBe('conflict');
    expect(resA.restack.outcomes[0]?.conflictFiles).toContain('shared.txt');
    expect(resA.branchDeleted).toBe(false);
    expect(localBranchExists(git, 'sdd/up-a')).toBe(true);
    expect(isCleanTree(git)).toBe(true);

    git.run(['switch', 'sdd/dn-b']);
    io.writeText('shared.txt', 'from-main\n');
    git.run(['add', 'shared.txt']);
    git.run(['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '--amend', '--no-edit']);
    const manualPlan = planManualRestack(git, io, 'dn-b', { onto: 'main' });
    const manualRes = executeManualRestack(git, io, manualPlan);
    expect(manualRes.hasConflictOrSkip).toBe(false);
    expect(readBinding(io.readText('llmanspec/changes/dn-b/proposal.md'))?.baseBranch).toBe('main');
  });

  test('detectSiblingSpecOverlaps catches unrelated concurrent branches touching same feature file', () => {
    const { root, git, io } = mkRepo();
    commitFile(
      root,
      'llmanspec/specs/shared-cap.feature',
      '# language: zh-CN\n# purpose: 共享\n功能: shared-cap\n',
      'docs: base spec',
    );
    commitFile(
      root,
      'llmanspec/changes/sib-1/proposal.md',
      '---\ndepends_on: []\ntitle: 兄弟1\n---\n\n## Why\n1\n',
      'docs: sib-1',
    );
    commitFile(
      root,
      'llmanspec/changes/sib-2/proposal.md',
      '---\ndepends_on: []\ntitle: 兄弟2\n---\n\n## Why\n2\n',
      'docs: sib-2',
    );

    startChange(git, io, 'sib-1');
    commitFile(
      root,
      'llmanspec/specs/shared-cap.feature',
      '# language: zh-CN\n# purpose: 共享1\n功能: shared-cap\n',
      'feat: sib-1 spec',
    );
    git.run(['switch', 'main']);

    startChange(git, io, 'sib-2');
    commitFile(
      root,
      'llmanspec/specs/shared-cap.feature',
      '# language: zh-CN\n# purpose: 共享2\n功能: shared-cap\n',
      'feat: sib-2 spec',
    );

    const overlaps = detectSiblingSpecOverlaps(git, io);
    expect(overlaps).toHaveLength(1);
    expect(overlaps[0]?.overlappingSpecs).toEqual(['llmanspec/specs/shared-cap.feature']);
  });

  test('subroot instance archive auto-restacks downstream without pathspec mismatch (C1 regression)', () => {
    const { root, git } = mkRepo();
    const subRoot = join(root, 'packages', 'sub');
    mkdirSync(join(subRoot, 'llmanspec', 'specs'), { recursive: true });
    const subGit = makeSpawnGit(subRoot);
    const subIo = makeNodeIo(subRoot);
    commitFile(
      root,
      'packages/sub/llmanspec/changes/sub-a/proposal.md',
      '---\ndepends_on: []\ntitle: 子根A\n---\n\n## Why\na\n',
      'docs: sub-a',
    );
    commitFile(
      root,
      'packages/sub/llmanspec/changes/sub-b/proposal.md',
      '---\ndepends_on: [sub-a]\ntitle: 子根B\n---\n\n## Why\nb\n',
      'docs: sub-b',
    );
    startChange(subGit, subIo, 'sub-a', {
      instanceDirRel: 'packages/sub',
      specsPrefix: 'packages/sub/llmanspec/specs/',
    });
    commitFile(
      root,
      'packages/sub/llmanspec/specs/sa.feature',
      '# language: zh-CN\n@req:r1\n',
      'feat: sub-a',
    );
    git.run(['switch', 'main']);

    startChange(subGit, subIo, 'sub-b', {
      instanceDirRel: 'packages/sub',
      specsPrefix: 'packages/sub/llmanspec/specs/',
    });
    commitFile(
      root,
      'packages/sub/llmanspec/specs/sb.feature',
      '# language: zh-CN\n@req:r2\n',
      'feat: sub-b',
    );

    git.run(['switch', 'sdd/sub-a']);
    const archived = archiveChange(subGit, subIo, 'sub-a', {
      specsPrefix: 'packages/sub/llmanspec/specs/',
    });
    expect(archived.restack.hasConflictOrSkip).toBe(false);
    expect(archived.restack.outcomes[0]?.status).toBe('succeeded');
    const bProposal = git.run([
      'show',
      'sdd/sub-b:packages/sub/llmanspec/changes/sub-b/proposal.md',
    ]);
    expect(bProposal).toContain('base_branch: main');
    expect(bProposal).toContain('depends_on: []');
  });

  test('manual restack on detached HEAD restores detached commit and prunes archived deps (W1/W3 regression)', () => {
    const { root, git, io } = mkRepo();
    commitFile(
      root,
      'llmanspec/changes/p1/proposal.md',
      '---\ndepends_on: []\ntitle: 前驱1\n---\n\n## Why\n1\n',
      'docs: p1',
    );
    startChange(git, io, 'p1');
    commitFile(root, 'llmanspec/specs/p1.feature', '# language: zh-CN\n@req:r1\n', 'feat: p1');
    git.run(['switch', 'main']);

    commitFile(
      root,
      'llmanspec/changes/p2/proposal.md',
      '---\ndepends_on: [p1]\ntitle: 后继2\n---\n\n## Why\n2\n',
      'docs: p2',
    );
    startChange(git, io, 'p2');
    commitFile(root, 'llmanspec/specs/p2.feature', '# language: zh-CN\n@req:r2\n', 'feat: p2');

    git.run(['switch', 'sdd/p1']);
    archiveChange(git, io, 'p1', { noRestack: true });

    const detachedTarget = git.run(['rev-parse', 'main']);
    git.run(['switch', '--detach', detachedTarget]);

    const plan = planManualRestack(git, io, 'p2', { onto: 'main' });
    expect(plan.pruneArchivedIds).toContain('p1');
    const summary = executeManualRestack(git, io, plan);
    expect(summary.hasConflictOrSkip).toBe(false);
    expect(git.run(['branch', '--show-current'])).toBe('');
    expect(git.run(['rev-parse', 'HEAD'])).toBe(detachedTarget);
    const p2Proposal = git.run(['show', 'sdd/p2:llmanspec/changes/p2/proposal.md']);
    expect(p2Proposal).toContain('base_branch: main');
    expect(p2Proposal).toContain('depends_on: []');
  });

  test('CLI change restack resolves a change branch absent from main checkout (C2 regression)', () => {
    const { root, git, io } = mkRepo();
    commitFile(
      root,
      'llmanspec/changes/only-a/proposal.md',
      '---\ndepends_on: []\ntitle: 上游A\n---\n\n## Why\na\n',
      'docs: only-a',
    );
    startChange(git, io, 'only-a');
    commitFile(
      root,
      'llmanspec/specs/only-a.feature',
      '# language: zh-CN\n@req:r1\n',
      'feat: only-a',
    );
    const boundSha = git.run(['rev-parse', 'sdd/only-a']);
    git.run(['switch', '-c', 'sdd/branch-only-b']);
    commitFile(
      root,
      'llmanspec/changes/branch-only-b/proposal.md',
      `---\ndepends_on: [only-a]\ntitle: 仅分支B\nbranch: sdd/branch-only-b\nbase_branch: sdd/only-a\nbase_sha: ${boundSha}\n---\n\n## Why\nb\n`,
      'docs: bind branch-only-b',
    );
    commitFile(
      root,
      'llmanspec/specs/only-b.feature',
      '# language: zh-CN\n@req:r2\n',
      'feat: only-b',
    );

    git.run(['switch', 'sdd/only-a']);
    archiveChange(git, io, 'only-a', { noRestack: true });
    expect(io.exists('llmanspec/changes/branch-only-b/proposal.md')).toBe(false);

    const cliPath = join(import.meta.dir, '../../apps/cli/src/main.ts');
    const out = execFileSync(
      'bun',
      [cliPath, 'change', 'restack', 'branch-only-b', '--onto', 'main'],
      { cwd: root, encoding: 'utf8' },
    );
    expect(out).toContain('restacked `branch-only-b`');
    const updated = git.run([
      'show',
      'sdd/branch-only-b:llmanspec/changes/branch-only-b/proposal.md',
    ]);
    expect(updated).toContain('base_branch: main');
    expect(updated).toContain('depends_on: []');
  });

  test('change start on a branch already bound to predecessor auto-stacks a new child branch instead of mis-attaching (r210)', () => {
    const { root, git, io } = mkRepo();
    commitFile(
      root,
      'llmanspec/changes/stack-a/proposal.md',
      '---\ndepends_on: []\ntitle: 底座A\n---\n\n## Why\na\n',
      'docs: stack-a',
    );
    commitFile(
      root,
      'llmanspec/changes/stack-b/proposal.md',
      '---\ndepends_on: [stack-a]\ntitle: 子任务B\n---\n\n## Why\nb\n',
      'docs: stack-b',
    );

    startChange(git, io, 'stack-a');
    commitFile(
      root,
      'llmanspec/specs/stack-a.feature',
      '# language: zh-CN\n# purpose: a\n功能: stack-a\n',
      'specs: stack-a',
    );
    expect(git.run(['branch', '--show-current'])).toBe('sdd/stack-a');

    const resB = startChange(git, io, 'stack-b');
    expect(resB.branch).toBe('sdd/stack-b');
    expect(resB.baseBranch).toBe('sdd/stack-a');
    expect(resB.baseSource).toBe('stack');
    expect(resB.stackedOnChangeId).toBe('stack-a');
    expect(git.run(['branch', '--show-current'])).toBe('sdd/stack-b');
    const aOnBranchA = git.run(['show', 'sdd/stack-a:llmanspec/changes/stack-a/proposal.md']);
    expect(aOnBranchA).toContain('branch: sdd/stack-a');
  });

  test('archive squash of predecessor with post-fork commits restacks child cleanly via merge-base fork boundary (r211)', () => {
    const { root, git, io } = mkRepo();
    commitFile(
      root,
      'llmanspec/changes/base-a/proposal.md',
      '---\ndepends_on: []\ntitle: 底座A\n---\n\n## Why\na\n',
      'docs: base-a',
    );
    commitFile(
      root,
      'llmanspec/changes/child-b/proposal.md',
      '---\ndepends_on: [base-a]\ntitle: 后继B\n---\n\n## Why\nb\n',
      'docs: child-b',
    );

    startChange(git, io, 'base-a');
    commitFile(
      root,
      'llmanspec/specs/base-a.feature',
      '# language: zh-CN\n# purpose: a v1\n功能: base-a\n  @req:r1\n  规则: 初版\n',
      'specs: base-a v1',
    );

    startChange(git, io, 'child-b');
    commitFile(
      root,
      'llmanspec/specs/child-b.feature',
      '# language: zh-CN\n# purpose: b\n功能: child-b\n  @req:r2\n  规则: 子任务\n',
      'specs: child-b',
    );

    git.run(['switch', 'sdd/base-a']);
    commitFile(
      root,
      'llmanspec/specs/base-a.feature',
      '# language: zh-CN\n# purpose: a v2\n功能: base-a\n  @req:r1\n  规则: 修订版\n',
      'feat: update base-a spec & impl',
    );
    commitFile(root, 'src-a.ts', 'export const a = 1;\n', 'feat: impl a');

    const archived = archiveChange(git, io, 'base-a');
    expect(archived.restack?.hasConflictOrSkip).toBe(false);
    expect(archived.restack?.outcomes).toHaveLength(1);
    expect(archived.restack?.outcomes[0]?.status).toBe('succeeded');
    expect(archived.restack?.outcomes[0]?.newBaseBranch).toBe('main');

    const bProposal = git.run(['show', 'sdd/child-b:llmanspec/changes/child-b/proposal.md']);
    expect(bProposal).toContain('base_branch: main');
    expect(bProposal).toContain('depends_on: []');
    expect(git.run(['show', 'sdd/child-b:llmanspec/specs/base-a.feature'])).toContain('修订版');
    expect(git.run(['show', 'sdd/child-b:src-a.ts'])).toContain('export const a = 1;');
    expect(git.run(['show', 'sdd/child-b:llmanspec/specs/child-b.feature'])).toContain('子任务');
  });
});
