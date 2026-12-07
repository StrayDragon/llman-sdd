/**
 * Git subprocess adapter (change-lifecycle capability). Domain logic depends
 * on the GitLike port; this module is the concrete spawn-based implementation
 * (node:child_process — dual-runtime compliant per AGENTS.md).
 */
import { spawnSync } from 'node:child_process';

export class GitError extends Error {
  readonly args: string[];
  readonly stderr: string;

  constructor(args: string[], stderr: string) {
    super(`git ${args.join(' ')} failed: ${stderr.trim()}`);
    this.name = 'GitError';
    this.args = args;
    this.stderr = stderr;
  }
}

export interface GitLike {
  /** Run git, return stdout; throw GitError on non-zero exit. */
  run(args: string[]): string;
  /** Run git, return stdout or null on non-zero exit (probes). */
  runOpt(args: string[]): string | null;
}

export function makeSpawnGit(cwd: string): GitLike {
  const spawn = (args: string[]): { code: number; stdout: string; stderr: string } => {
    const proc = spawnSync('git', args, { cwd, encoding: 'utf8' });
    return {
      code: proc.status ?? 1,
      stdout: proc.stdout ?? '',
      stderr: proc.stderr ?? '',
    };
  };
  return {
    run(args: string[]): string {
      const r = spawn(args);
      if (r.code !== 0) throw new GitError(args, r.stderr);
      return r.stdout.trim();
    },
    runOpt(args: string[]): string | null {
      const r = spawn(args);
      return r.code === 0 ? r.stdout.trim() : null;
    },
  };
}

export function currentBranch(git: GitLike): string | null {
  return git.runOpt(['branch', '--show-current']);
}

export function isCleanTree(git: GitLike): boolean {
  return git.run(['status', '--porcelain']) === '';
}

/** True when the named LOCAL branch (refs/heads/<name>) exists. */
export function localBranchExists(git: GitLike, name: string): boolean {
  return git.runOpt(['show-ref', '--verify', '--quiet', `refs/heads/${name}`]) !== null;
}

/**
 * Local-first default branch resolution: init.defaultBranch (only when it
 * names an existing local branch) → main → master → origin/HEAD → origin/*.
 * A valid preference wins outright — including over an existing local main
 * (r16 resolution order, not a tie-breaker) — because the user explicitly
 * configured it; anything else falls through to the chain untouched.
 */
export function defaultBranch(git: GitLike): string {
  const preferred = git.runOpt(['config', '--get', 'init.defaultBranch']);
  if (preferred !== null && preferred !== '' && localBranchExists(git, preferred)) {
    return preferred;
  }
  for (const candidate of ['main', 'master']) {
    if (localBranchExists(git, candidate)) {
      return candidate;
    }
  }
  const originHead = git.runOpt(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']);
  if (originHead !== null) {
    const branch = originHead.replace(/^origin\//u, '');
    if (branch !== originHead && branch !== '') return branch;
  }
  for (const ref of git.runOpt(['branch', '--remote', '--format=%(refname:short)'])?.split('\n') ??
    []) {
    if (ref.startsWith('origin/')) return ref.slice('origin/'.length);
  }
  throw new GitError(
    ['default-branch-resolution'],
    'no local main/master or origin/* branch found',
  );
}

export interface ForkSource {
  branch: string;
  source: 'config' | 'upstream';
}

/**
 * r95: read-only fork-source probes for attach — explicit signals only, local
 * branches only. Order: `branch.<name>.base` (stacked-PR tool convention, the
 * value must name an existing local branch) > local upstream
 * (branch.<name>.remote = "." → @{upstream} resolves to refs/heads/*). A
 * remote-tracking upstream is the branch's own push destination, not a fork
 * source. null means "not derivable" — the caller falls back to defaultBranch.
 */
export function probeForkSource(git: GitLike, branch: string): ForkSource | null {
  const configured = git.runOpt(['config', '--get', `branch.${branch}.base`]);
  if (configured !== null && configured !== branch && localBranchExists(git, configured)) {
    return { branch: configured, source: 'config' };
  }
  const upstream = git.runOpt(['rev-parse', '--symbolic-full-name', `${branch}@{upstream}`]);
  if (upstream !== null && upstream.startsWith('refs/heads/')) {
    const name = upstream.slice('refs/heads/'.length);
    if (name !== branch) return { branch: name, source: 'upstream' };
  }
  return null;
}

export function revParseHead(git: GitLike): string {
  return git.run(['rev-parse', 'HEAD']);
}

/** Count uncommitted files (predecessor "dirty tree: N uncommitted files"). */
export function dirtyCount(git: GitLike): number {
  const s = git.run(['status', '--porcelain']);
  if (s === '') return 0;
  return s.split('\n').filter((l) => l.trim() !== '').length;
}

/** Fork-point sha of `current` relative to `other` (predecessor merge-base semantics). */
export function mergeBase(git: GitLike, current: string, other: string): string {
  return git.runOpt(['merge-base', current, other]) ?? git.run(['rev-parse', current]);
}

export interface WorktreeEntry {
  /** Absolute worktree path as reported by `git worktree list --porcelain`. */
  path: string;
  head: string | null;
  /** Checked-out local branch (`refs/heads/` stripped); null when detached/bare. */
  branch: string | null;
  /** `prunable` porcelain attribute: the worktree directory is missing or broken. */
  prunable: boolean;
}

/** Parse `git worktree list --porcelain` into entries (r69 held-target detection). */
export function worktreeList(git: GitLike): WorktreeEntry[] {
  const out = git.run(['worktree', 'list', '--porcelain']);
  const entries: WorktreeEntry[] = [];
  let current: WorktreeEntry | null = null;
  for (const line of out.split('\n')) {
    if (line.startsWith('worktree ')) {
      if (current !== null) entries.push(current);
      current = { path: line.slice('worktree '.length), head: null, branch: null, prunable: false };
    } else if (current === null) {
      continue;
    } else if (line.startsWith('HEAD ')) {
      current.head = line.slice('HEAD '.length);
    } else if (line.startsWith('branch ')) {
      current.branch = line.slice('branch '.length).replace(/^refs\/heads\//u, '');
    } else if (line.startsWith('prunable')) {
      current.prunable = true;
    }
  }
  if (current !== null) entries.push(current);
  return entries;
}
