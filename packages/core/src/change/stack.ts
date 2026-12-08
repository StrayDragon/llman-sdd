/**
 * Stacked change-branch discovery, topological restack (`git rebase --onto`),
 * and sibling concurrent spec-overlap preflight (change-branching r210,
 * change-archive r211, change-validation r212). Pure domain logic over
 * injected GitLike and FsIo ports (zero direct IO).
 */
import {
  currentBranch,
  defaultBranch,
  isCleanTree,
  localBranchExists,
  mergeBase,
  worktreeList,
  type GitLike,
} from '../git/spawnGit.ts';
import { type FsPort } from '../util/fsPort.ts';
import { readDepsLenient } from './deps.ts';
import {
  DEFAULT_SPECS_PREFIX,
  instanceDirRelOf,
  pruneChangeRef,
  readBinding,
  writeBinding,
} from './frontmatter.ts';

export type StackFsIo = Pick<
  FsPort,
  'exists' | 'readText' | 'writeText' | 'rename' | 'listDir' | 'isDirectory' | 'removeDir'
>;

export const RESTACK_COMMIT_PREFIX = 'chore(sdd): restack ';

/** Mark or clear a retained feature branch as archived (local git config). */
export function markBranchArchived(git: GitLike, branch: string, archived: boolean): void {
  if (archived) {
    git.runOpt(['config', `branch.${branch}.llmanSddArchived`, 'true']);
  } else {
    git.runOpt(['config', '--unset', `branch.${branch}.llmanSddArchived`]);
  }
}

function isBranchMarkedArchived(git: GitLike, branch: string): boolean {
  return (
    (git.runOpt(['config', '--get', `branch.${branch}.llmanSddArchived`]) ?? '').trim() === 'true'
  );
}

function wasRemovedOnDefaultBranch(
  git: GitLike,
  defBranch: string | null,
  branch: string,
  repoProposalPath: string,
): boolean {
  if (defBranch === null || branch === defBranch) return false;
  if (git.runOpt(['cat-file', '-e', `${defBranch}:${repoProposalPath}`]) !== null) return false;
  const mb = git.runOpt(['merge-base', defBranch, branch]);
  if (mb === null || mb === '') return false;
  return git.runOpt(['cat-file', '-e', `${mb}:${repoProposalPath}`]) !== null;
}

export interface ActiveChangeBranch {
  readonly id: string;
  readonly branch: string;
  readonly baseBranch: string;
  readonly baseSha: string;
  readonly dependsOn: readonly string[];
  readonly proposalRelPath: string;
  readonly worktreePath: string | null;
}

export interface StackPredecessorResolution {
  readonly boundDeps: readonly ActiveChangeBranch[];
  readonly unboundDeps: readonly string[];
}

export interface SiblingSpecNode {
  readonly id: string;
  readonly branch: string;
  readonly dependsOn: readonly string[];
  readonly touchedSpecs: readonly string[];
}

export interface SiblingSpecOverlap {
  readonly aId: string;
  readonly aBranch: string;
  readonly bId: string;
  readonly bBranch: string;
  readonly overlappingSpecs: readonly string[];
}

export interface SiblingSpecTouch {
  readonly id: string;
  readonly branch: string;
  readonly touchedSpecs: readonly string[];
}

export interface RestackPlanNode {
  readonly id: string;
  readonly branch: string;
  readonly proposalRelPath: string;
  readonly oldBaseBranch: string;
  readonly newBaseBranch: string;
  readonly directChildOfRoot: boolean;
  readonly worktreePath: string | null;
}

export type RestackNodeStatus =
  | 'succeeded'
  | 'up_to_date'
  | 'conflict'
  | 'skipped_dirty'
  | 'skipped_upstream';

export interface RestackNodeOutcome {
  readonly id: string;
  readonly branch: string;
  readonly oldBaseBranch: string;
  readonly newBaseBranch: string;
  readonly status: RestackNodeStatus;
  readonly amendedCommit: boolean;
  readonly committed: boolean;
  readonly conflictFiles: readonly string[];
  readonly worktreePath: string | null;
  readonly reason?: string;
}

export interface RestackSummary {
  readonly outcomes: readonly RestackNodeOutcome[];
  readonly hasConflictOrSkip: boolean;
  readonly hasDirectChildFailure: boolean;
}

/** GitLike view bound to another worktree via `git -C <path>` prefixing. */
export function gitAt(git: GitLike, cwd: string): GitLike {
  return {
    run: (args) => git.run(['-C', cwd, ...args]),
    runOpt: (args) => git.runOpt(['-C', cwd, ...args]),
  };
}

/** FsIo view re-rooted at another worktree (root-relative paths join). */
export function ioAt(io: StackFsIo, root: string): StackFsIo {
  const at = (p: string): string => (p.startsWith('/') ? p : `${root}/${p}`);
  return {
    exists: (p) => io.exists(at(p)),
    readText: (p) => io.readText(at(p)),
    writeText: (p, content) => io.writeText(at(p), content),
    rename: (from, to) => io.rename(at(from), at(to)),
    listDir: (p) => io.listDir(at(p)),
    isDirectory: (p) => io.isDirectory(at(p)),
    removeDir: (p) => io.removeDir(at(p)),
  };
}

/** Worktree path currently holding <branch> checked out, or null. */
export function holderOfWorktree(git: GitLike, branch: string): string | null {
  for (const entry of worktreeList(git)) {
    if (entry.branch === branch) return entry.path;
  }
  return null;
}

/** Snapshot all regular text files under a directory relative to that directory. */
export function snapshotDirFiles(io: StackFsIo, dir: string): Map<string, string> {
  const files = new Map<string, string>();
  if (!io.exists(dir) || !io.isDirectory(dir)) return files;
  const walk = (cur: string, relPrefix: string, depth: number): void => {
    if (depth > 8) return;
    for (const name of io.listDir(cur).toSorted()) {
      const child = `${cur}/${name}`;
      const rel = relPrefix === '' ? name : `${relPrefix}/${name}`;
      if (io.isDirectory(child)) walk(child, rel, depth + 1);
      else files.set(rel, io.readText(child));
    }
  };
  walk(dir, '', 1);
  return files;
}

/** Materialize a previously captured file snapshot into `dir`. */
export function materializeDirFiles(
  io: StackFsIo,
  dir: string,
  files: ReadonlyMap<string, string>,
): void {
  for (const [rel, content] of files) {
    io.writeText(`${dir}/${rel}`, content);
  }
}

function normalizePath(p: string): string {
  return p.replace(/\/+$/u, '');
}

function changesRelOf(instanceDirRel: string): string {
  return instanceDirRel === '' ? 'llmanspec/changes' : `${instanceDirRel}/llmanspec/changes`;
}

function walkProposalsUnder(
  io: StackFsIo,
  changesRoot: string,
  visit: (proposalPath: string, id: string) => void,
): void {
  if (!io.exists(changesRoot) || !io.isDirectory(changesRoot)) return;
  const walk = (dir: string, depth: number): void => {
    if (depth > 8) return;
    for (const name of io.listDir(dir).toSorted()) {
      if (name === 'archive' || name.startsWith('.')) continue;
      const child = `${dir}/${name}`;
      if (!io.isDirectory(child)) continue;
      const proposal = `${child}/proposal.md`;
      if (io.exists(proposal)) visit(proposal, name);
      else walk(child, depth + 1);
    }
  };
  walk(changesRoot, 1);
}

/**
 * Discover all active bound change branches across mounted worktrees and local
 * git branches (zero remote access, `--depth=1` safe).
 */
export function discoverActiveChangeBranches(
  git: GitLike,
  io: StackFsIo,
  opts: { instanceDirRel?: string } = {},
): ActiveChangeBranch[] {
  const hereTop = normalizePath(git.runOpt(['rev-parse', '--show-toplevel']) ?? '');
  const topGit = hereTop !== '' ? gitAt(git, hereTop) : git;
  const instanceDirRel = opts.instanceDirRel ?? '';
  const changesRepoRel = changesRelOf(instanceDirRel);
  const worktrees = worktreeList(topGit);
  const branchToWorktree = new Map<string, string>();
  for (const wt of worktrees) {
    if (wt.branch !== null && !wt.prunable) {
      branchToWorktree.set(wt.branch, normalizePath(wt.path));
    }
  }

  let defBranch: string | null = null;
  try {
    defBranch = defaultBranch(topGit);
  } catch {
    defBranch = null;
  }

  const found = new Map<string, ActiveChangeBranch>();

  const registerProposal = (
    id: string,
    proposalRelPath: string,
    raw: string,
    expectedBranch: string | null,
  ): void => {
    const binding = readBinding(raw);
    if (binding === null) return;
    if (expectedBranch !== null && binding.branch !== expectedBranch) return;
    if (defBranch !== null && binding.branch === defBranch) return;
    if (!localBranchExists(topGit, binding.branch)) return;
    found.set(id, {
      id,
      branch: binding.branch,
      baseBranch: binding.baseBranch,
      baseSha: binding.baseSha,
      dependsOn: readDepsLenient(raw),
      proposalRelPath,
      worktreePath: branchToWorktree.get(binding.branch) ?? null,
    });
  };

  for (const wt of worktrees) {
    if (wt.prunable || wt.branch === null) continue;
    if (isBranchMarkedArchived(topGit, wt.branch)) continue;
    const wtRoot = instanceDirRel === '' ? wt.path : `${wt.path}/${instanceDirRel}`;
    const wtIo = ioAt(io, wtRoot);
    walkProposalsUnder(wtIo, 'llmanspec/changes', (relPath, id) => {
      const raw = wtIo.readText(relPath);
      const binding = readBinding(raw);
      if (binding === null || binding.branch !== wt.branch) return;
      const repoPath = instanceDirRel === '' ? relPath : `${instanceDirRel}/${relPath}`;
      if (wasRemovedOnDefaultBranch(topGit, defBranch, binding.branch, repoPath)) return;
      registerProposal(id, relPath, raw, wt.branch);
    });
  }

  const branchesRaw =
    topGit.runOpt(['for-each-ref', '--format=%(refname:short)', 'refs/heads']) ?? '';
  const localBranches = branchesRaw
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && line !== defBranch);

  const changesPrefixSlash = `${changesRepoRel}/`;
  for (const branch of localBranches) {
    if (branchToWorktree.has(branch)) continue;
    if (isBranchMarkedArchived(topGit, branch)) continue;
    const treeOut =
      topGit.runOpt(['ls-tree', '-r', '--name-only', branch, '--', changesRepoRel]) ?? '';
    for (const rawLine of treeOut.split('\n')) {
      const repoPath = rawLine.trim();
      if (!repoPath.startsWith(changesPrefixSlash) || !repoPath.endsWith('/proposal.md')) continue;
      const underChanges = repoPath.slice(changesPrefixSlash.length, -'/proposal.md'.length);
      const segs = underChanges.split('/').filter((s) => s !== '');
      if (segs.length === 0 || segs.some((s) => s === 'archive' || s.startsWith('.'))) continue;
      const id = segs[segs.length - 1] ?? '';
      if (id === '') continue;
      if (wasRemovedOnDefaultBranch(topGit, defBranch, branch, repoPath)) continue;
      const relPath = instanceDirRel === '' ? repoPath : repoPath.slice(instanceDirRel.length + 1);
      const content = topGit.runOpt(['show', `${branch}:${repoPath}`]);
      if (content === null) continue;
      const binding = readBinding(content);
      if (binding !== null && binding.branch === branch) {
        registerProposal(id, relPath, content, branch);
      }
    }
  }

  return [...found.values()].toSorted((a, b) => a.id.localeCompare(b.id));
}

/** Resolve active bound vs unbound predecessors for `dependsOn`. */
export function resolveStackPredecessors(
  git: GitLike,
  io: StackFsIo,
  dependsOn: readonly string[],
  opts: { instanceDirRel?: string } = {},
): StackPredecessorResolution {
  if (dependsOn.length === 0) return { boundDeps: [], unboundDeps: [] };
  const activeBranches = discoverActiveChangeBranches(git, io, opts);
  const byId = new Map<string, ActiveChangeBranch>(
    activeBranches.map((entry) => [entry.id, entry]),
  );
  const boundDeps: ActiveChangeBranch[] = [];
  const unboundDeps: string[] = [];
  const seen = new Set<string>();
  for (const dep of dependsOn) {
    if (dep === '' || seen.has(dep)) continue;
    seen.add(dep);
    const hit = byId.get(dep);
    if (hit !== undefined) boundDeps.push(hit);
    else unboundDeps.push(dep);
  }
  return { boundDeps, unboundDeps };
}

/**
 * Pure graph calculation: detect pairs of active bound changes that share no
 * direct or transitive `depends_on` relationship yet touch common `.feature`
 * files.
 */
export function computeSiblingSpecOverlaps(
  nodes: readonly SiblingSpecNode[],
): SiblingSpecOverlap[] {
  const byId = new Map<string, SiblingSpecNode>(nodes.map((node) => [node.id, node]));
  const ancestorCache = new Map<string, Set<string>>();

  const ancestorsOf = (id: string): Set<string> => {
    const cached = ancestorCache.get(id);
    if (cached !== undefined) return cached;
    const visited = new Set<string>();
    const queue = [...(byId.get(id)?.dependsOn ?? [])];
    while (queue.length > 0) {
      const cur = queue.shift() as string;
      if (visited.has(cur)) continue;
      visited.add(cur);
      const node = byId.get(cur);
      if (node !== undefined) {
        for (const next of node.dependsOn) {
          if (!visited.has(next)) queue.push(next);
        }
      }
    }
    ancestorCache.set(id, visited);
    return visited;
  };

  const sorted = [...nodes].toSorted((a, b) => a.id.localeCompare(b.id));
  const overlaps: SiblingSpecOverlap[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i] as SiblingSpecNode;
    if (a.touchedSpecs.length === 0) continue;
    const aAncestors = ancestorsOf(a.id);
    const aSet = new Set(a.touchedSpecs);
    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j] as SiblingSpecNode;
      if (b.touchedSpecs.length === 0) continue;
      if (aAncestors.has(b.id) || ancestorsOf(b.id).has(a.id)) continue;
      const shared = b.touchedSpecs.filter((spec) => aSet.has(spec)).toSorted();
      if (shared.length > 0) {
        overlaps.push({
          aId: a.id,
          aBranch: a.branch,
          bId: b.id,
          bBranch: b.branch,
          overlappingSpecs: shared,
        });
      }
    }
  }
  return overlaps;
}

/** Collect `.feature` files modified on a bound branch relative to its `baseBranch`. */
export function collectBranchTouchedSpecs(
  git: GitLike,
  entry: ActiveChangeBranch,
  specsPrefix = DEFAULT_SPECS_PREFIX,
): string[] {
  const pathspec =
    specsPrefix.startsWith('/') || specsPrefix.startsWith(':') ? specsPrefix : `:/${specsPrefix}`;
  const files = new Set<string>();
  const committed =
    git.runOpt(['diff', '--name-only', `${entry.baseBranch}...${entry.branch}`, '--', pathspec]) ??
    '';
  for (const raw of committed.split('\n')) {
    const line = raw.trim();
    if (line.startsWith(specsPrefix) && line.endsWith('.feature')) files.add(line);
  }
  if (entry.worktreePath !== null) {
    const wtGit = gitAt(git, entry.worktreePath);
    const dirty = wtGit.runOpt(['diff', '--name-only', 'HEAD', '--', pathspec]) ?? '';
    for (const raw of dirty.split('\n')) {
      const line = raw.trim();
      if (line.startsWith(specsPrefix) && line.endsWith('.feature')) files.add(line);
    }
    const untracked =
      wtGit.runOpt(['ls-files', '--others', '--exclude-standard', '--', pathspec]) ?? '';
    for (const raw of untracked.split('\n')) {
      const line = raw.trim();
      if (line.startsWith(specsPrefix) && line.endsWith('.feature')) files.add(line);
    }
  }
  return [...files].toSorted();
}

/** Detect concurrent sibling spec overlaps across all active bound change branches. */
export function detectSiblingSpecOverlaps(
  git: GitLike,
  io: StackFsIo,
  opts: { instanceDirRel?: string; specsPrefix?: string } = {},
): SiblingSpecOverlap[] {
  const specsPrefix = opts.specsPrefix ?? DEFAULT_SPECS_PREFIX;
  const instanceDirRel = opts.instanceDirRel ?? instanceDirRelOf(specsPrefix);
  const active = discoverActiveChangeBranches(git, io, { instanceDirRel });
  if (active.length < 2) return [];
  const nodes: SiblingSpecNode[] = active.map((entry) => ({
    id: entry.id,
    branch: entry.branch,
    dependsOn: entry.dependsOn,
    touchedSpecs: collectBranchTouchedSpecs(git, entry, specsPrefix),
  }));
  return computeSiblingSpecOverlaps(nodes);
}

/** Find active sibling branches (non-ancestors of `id`) that have already touched specs. */
export function findActiveSiblingSpecTouches(
  git: GitLike,
  io: StackFsIo,
  id: string,
  dependsOn: readonly string[],
  opts: { instanceDirRel?: string; specsPrefix?: string } = {},
): SiblingSpecTouch[] {
  const specsPrefix = opts.specsPrefix ?? DEFAULT_SPECS_PREFIX;
  const instanceDirRel = opts.instanceDirRel ?? instanceDirRelOf(specsPrefix);
  const active = discoverActiveChangeBranches(git, io, { instanceDirRel });
  if (active.length === 0) return [];
  const byId = new Map(active.map((entry) => [entry.id, entry]));
  const ancestors = new Set<string>();
  const queue = [...dependsOn];
  while (queue.length > 0) {
    const cur = queue.shift() as string;
    if (ancestors.has(cur)) continue;
    ancestors.add(cur);
    const node = byId.get(cur);
    if (node !== undefined) {
      for (const next of node.dependsOn) {
        if (!ancestors.has(next)) queue.push(next);
      }
    }
  }
  const touches: SiblingSpecTouch[] = [];
  for (const entry of active) {
    if (entry.id === id || ancestors.has(entry.id)) continue;
    if (entry.dependsOn.includes(id)) continue;
    const touchedSpecs = collectBranchTouchedSpecs(git, entry, specsPrefix);
    if (touchedSpecs.length > 0) {
      touches.push({ id: entry.id, branch: entry.branch, touchedSpecs });
    }
  }
  return touches;
}

/**
 * Plan the topological restack tree rooted at `rootBranch` (excluding
 * `rootBranch` itself). Direct children re-anchor onto `newBaseForDirectChildren`,
 * while deeper descendants stay anchored on their immediate parent branch.
 */
export function planDownstreamRestack(
  git: GitLike,
  io: StackFsIo,
  rootBranch: string,
  newBaseForDirectChildren: string,
  opts: { instanceDirRel?: string; excludeIds?: ReadonlySet<string> } = {},
): RestackPlanNode[] {
  const active = discoverActiveChangeBranches(git, io, { instanceDirRel: opts.instanceDirRel });
  const childrenByBase = new Map<string, ActiveChangeBranch[]>();
  for (const entry of active) {
    if (opts.excludeIds?.has(entry.id)) continue;
    const bucket = childrenByBase.get(entry.baseBranch) ?? [];
    bucket.push(entry);
    childrenByBase.set(entry.baseBranch, bucket);
  }
  for (const list of childrenByBase.values()) {
    list.sort((a, b) => a.id.localeCompare(b.id));
  }

  const plan: RestackPlanNode[] = [];
  const visitedBranches = new Set<string>([rootBranch]);
  const queue: { parentBranch: string; direct: boolean }[] = [
    { parentBranch: rootBranch, direct: true },
  ];

  while (queue.length > 0) {
    const { parentBranch, direct } = queue.shift() as { parentBranch: string; direct: boolean };
    const children = childrenByBase.get(parentBranch) ?? [];
    for (const child of children) {
      if (visitedBranches.has(child.branch)) continue;
      visitedBranches.add(child.branch);
      plan.push({
        id: child.id,
        branch: child.branch,
        proposalRelPath: child.proposalRelPath,
        oldBaseBranch: child.baseBranch,
        newBaseBranch: direct ? newBaseForDirectChildren : child.baseBranch,
        directChildOfRoot: direct,
        worktreePath: child.worktreePath,
      });
      queue.push({ parentBranch: child.branch, direct: false });
    }
  }
  return plan;
}

function revParseBranch(git: GitLike, ref: string): string | null {
  return git.runOpt(['rev-parse', '--verify', `${ref}^{commit}`]);
}

function isAncestor(git: GitLike, ancestorRef: string, descendantRef: string): boolean {
  return git.runOpt(['merge-base', '--is-ancestor', ancestorRef, descendantRef]) !== null;
}

function pruneAllChangeRefs(
  proposal: string,
  ids: readonly string[],
): { content: string; changed: boolean } {
  let content = proposal;
  let changed = false;
  for (const targetId of ids) {
    const res = pruneChangeRef(content, targetId);
    if (res.changed) {
      content = res.content;
      changed = true;
    }
  }
  return { content, changed };
}

/**
 * Execute a single restack node (`git rebase --onto` + metadata refresh with
 * top-of-branch `chore(sdd): restack ` commit reuse to prevent commit bloat).
 */
function executeSingleRestackNode(
  execGit: GitLike,
  execIo: StackFsIo,
  node: RestackPlanNode,
  oldParentSha: string | null,
  opts: { instanceDirRel?: string; pruneArchivedIds?: readonly string[] } = {},
): RestackNodeOutcome {
  const instanceDirRel = opts.instanceDirRel ?? '';
  const pruneIds = opts.pruneArchivedIds ?? [];
  const hereTop = normalizePath(execGit.runOpt(['rev-parse', '--show-toplevel']) ?? '');
  const holder = holderOfWorktree(execGit, node.branch);
  const inOtherWorktree = holder !== null && hereTop !== '' && normalizePath(holder) !== hereTop;

  let nodeGit = hereTop !== '' ? gitAt(execGit, hereTop) : execGit;
  let nodeIo =
    hereTop !== ''
      ? ioAt(execIo, instanceDirRel === '' ? hereTop : `${hereTop}/${instanceDirRel}`)
      : execIo;
  let returnBranch: string | null = null;
  let returnDetachedSha: string | null = null;

  if (inOtherWorktree && holder !== null) {
    const wtGit = gitAt(execGit, holder);
    if (!isCleanTree(wtGit)) {
      return {
        id: node.id,
        branch: node.branch,
        oldBaseBranch: node.oldBaseBranch,
        newBaseBranch: node.newBaseBranch,
        status: 'skipped_dirty',
        amendedCommit: false,
        committed: false,
        conflictFiles: [],
        worktreePath: holder,
        reason: `worktree \`${holder}\` holding \`${node.branch}\` has uncommitted changes`,
      };
    }
    nodeGit = wtGit;
    nodeIo = ioAt(execIo, instanceDirRel === '' ? holder : `${holder}/${instanceDirRel}`);
  } else {
    const cur = currentBranch(nodeGit);
    if (!isCleanTree(nodeGit)) {
      return {
        id: node.id,
        branch: node.branch,
        oldBaseBranch: node.oldBaseBranch,
        newBaseBranch: node.newBaseBranch,
        status: 'skipped_dirty',
        amendedCommit: false,
        committed: false,
        conflictFiles: [],
        worktreePath: hereTop === '' ? null : hereTop,
        reason: `current worktree has uncommitted changes; cannot restack \`${node.branch}\``,
      };
    }
    if (cur === null || cur === '') {
      returnDetachedSha = revParseBranch(nodeGit, 'HEAD');
    } else if (cur !== node.branch) {
      returnBranch = cur;
    }
  }

  try {
    const newBaseShaBefore = revParseBranch(nodeGit, node.newBaseBranch);
    if (newBaseShaBefore === null) {
      return {
        id: node.id,
        branch: node.branch,
        oldBaseBranch: node.oldBaseBranch,
        newBaseBranch: node.newBaseBranch,
        status: 'conflict',
        amendedCommit: false,
        committed: false,
        conflictFiles: [],
        worktreePath: inOtherWorktree ? holder : null,
        reason: `target base branch \`${node.newBaseBranch}\` does not exist`,
      };
    }

    const forkFromOldParent =
      oldParentSha !== null
        ? isAncestor(nodeGit, oldParentSha, node.branch)
          ? oldParentSha
          : nodeGit.runOpt(['merge-base', oldParentSha, node.branch])
        : null;
    const effectiveOldBoundary =
      forkFromOldParent ?? nodeGit.runOpt(['merge-base', node.branch, node.newBaseBranch]);

    const alreadyBasedOnNewTarget =
      effectiveOldBoundary !== null &&
      effectiveOldBoundary === newBaseShaBefore &&
      isAncestor(nodeGit, newBaseShaBefore, node.branch);

    if (!alreadyBasedOnNewTarget) {
      const repoProposalPath =
        instanceDirRel === '' ? node.proposalRelPath : `${instanceDirRel}/${node.proposalRelPath}`;
      const rebaseArgs =
        effectiveOldBoundary !== null
          ? inOtherWorktree
            ? ['rebase', '--onto', node.newBaseBranch, effectiveOldBoundary]
            : ['rebase', '--onto', node.newBaseBranch, effectiveOldBoundary, node.branch]
          : inOtherWorktree
            ? ['rebase', node.newBaseBranch]
            : ['rebase', node.newBaseBranch, node.branch];
      let rebaseOk = nodeGit.runOpt(rebaseArgs) !== null;
      let autoResolveSteps = 0;
      while (!rebaseOk && autoResolveSteps < 16) {
        const conflictOut = nodeGit.runOpt(['diff', '--name-only', '--diff-filter=U']) ?? '';
        const conflictFiles = conflictOut
          .split('\n')
          .map((line) => line.trim())
          .filter((line) => line !== '');
        if (conflictFiles.length === 1 && conflictFiles[0] === repoProposalPath) {
          const checkedOut = nodeGit.runOpt(['checkout', '--theirs', '--', repoProposalPath]);
          if (checkedOut === null) {
            nodeGit.runOpt(['rebase', '--abort']);
            return {
              id: node.id,
              branch: node.branch,
              oldBaseBranch: node.oldBaseBranch,
              newBaseBranch: node.newBaseBranch,
              status: 'conflict',
              amendedCommit: false,
              committed: false,
              conflictFiles,
              worktreePath: inOtherWorktree ? holder : null,
              reason: `rebase --onto \`${node.newBaseBranch}\` could not auto-resolve \`${repoProposalPath}\`; aborted cleanly`,
            };
          }
          if (nodeIo.exists(node.proposalRelPath) && pruneIds.length > 0) {
            const raw = nodeIo.readText(node.proposalRelPath);
            const pruned = pruneAllChangeRefs(raw, pruneIds);
            if (pruned.changed) nodeIo.writeText(node.proposalRelPath, pruned.content);
          }
          const added = nodeGit.runOpt(['add', repoProposalPath]);
          if (added === null) {
            nodeGit.runOpt(['rebase', '--abort']);
            return {
              id: node.id,
              branch: node.branch,
              oldBaseBranch: node.oldBaseBranch,
              newBaseBranch: node.newBaseBranch,
              status: 'conflict',
              amendedCommit: false,
              committed: false,
              conflictFiles,
              worktreePath: inOtherWorktree ? holder : null,
              reason: `rebase --onto \`${node.newBaseBranch}\` could not stage \`${repoProposalPath}\`; aborted cleanly`,
            };
          }
          const hasStaged = nodeGit.runOpt(['diff', '--cached', '--quiet']) === null;
          let cont: string | null;
          if (!hasStaged) {
            cont = nodeGit.runOpt(['rebase', '--skip']);
          } else {
            const committedStep = nodeGit.runOpt(['commit', '--no-edit']);
            cont = committedStep !== null ? nodeGit.runOpt(['rebase', '--continue']) : null;
          }
          autoResolveSteps++;
          if (cont !== null) {
            rebaseOk = true;
            break;
          }
          continue;
        }
        nodeGit.runOpt(['rebase', '--abort']);
        return {
          id: node.id,
          branch: node.branch,
          oldBaseBranch: node.oldBaseBranch,
          newBaseBranch: node.newBaseBranch,
          status: 'conflict',
          amendedCommit: false,
          committed: false,
          conflictFiles,
          worktreePath: inOtherWorktree ? holder : null,
          reason:
            conflictFiles.length > 0
              ? `rebase --onto \`${node.newBaseBranch}\` conflicted in ${conflictFiles.length} file(s); aborted cleanly`
              : `rebase --onto \`${node.newBaseBranch}\` failed; aborted cleanly`,
        };
      }
      if (!rebaseOk) {
        const conflictOut = nodeGit.runOpt(['diff', '--name-only', '--diff-filter=U']) ?? '';
        const conflictFiles = conflictOut
          .split('\n')
          .map((line) => line.trim())
          .filter((line) => line !== '');
        nodeGit.runOpt(['rebase', '--abort']);
        return {
          id: node.id,
          branch: node.branch,
          oldBaseBranch: node.oldBaseBranch,
          newBaseBranch: node.newBaseBranch,
          status: 'conflict',
          amendedCommit: false,
          committed: false,
          conflictFiles,
          worktreePath: inOtherWorktree ? holder : null,
          reason: `rebase --onto \`${node.newBaseBranch}\` exceeded auto-resolve limit; aborted cleanly`,
        };
      }
    } else if (!inOtherWorktree && currentBranch(nodeGit) !== node.branch) {
      nodeGit.run(['switch', node.branch]);
    }

    const newBaseSha = mergeBase(nodeGit, 'HEAD', node.newBaseBranch);
    let committed = false;
    let amendedCommit = false;
    if (nodeIo.exists(node.proposalRelPath)) {
      const before = nodeIo.readText(node.proposalRelPath);
      let updated = writeBinding(before, {
        branch: node.branch,
        baseBranch: node.newBaseBranch,
        baseSha: newBaseSha,
      });
      if (pruneIds.length > 0) {
        updated = pruneAllChangeRefs(updated, pruneIds).content;
      }
      if (updated !== before) {
        nodeIo.writeText(node.proposalRelPath, updated);
        const repoProposalPath =
          instanceDirRel === ''
            ? node.proposalRelPath
            : `${instanceDirRel}/${node.proposalRelPath}`;
        const staged = nodeGit.runOpt(['add', repoProposalPath]);
        const uniqueCount = Number.parseInt(
          nodeGit.runOpt(['rev-list', '--count', `${node.newBaseBranch}..HEAD`]) ?? '0',
          10,
        );
        const headSubject = (nodeGit.runOpt(['log', '-1', '--format=%s']) ?? '').trim();
        const commitMsg = `${RESTACK_COMMIT_PREFIX}${node.id} onto ${node.newBaseBranch}`;
        const canAmend = uniqueCount >= 1 && headSubject.startsWith(RESTACK_COMMIT_PREFIX);
        const commitOk =
          staged !== null &&
          nodeGit.runOpt(
            canAmend ? ['commit', '--amend', '-m', commitMsg] : ['commit', '-m', commitMsg],
          ) !== null;
        if (!commitOk) {
          nodeGit.runOpt(['reset', '--hard', 'HEAD']);
          return {
            id: node.id,
            branch: node.branch,
            oldBaseBranch: node.oldBaseBranch,
            newBaseBranch: node.newBaseBranch,
            status: 'conflict',
            amendedCommit: false,
            committed: false,
            conflictFiles: [repoProposalPath],
            worktreePath: inOtherWorktree ? holder : null,
            reason: `rebased \`${node.branch}\` onto \`${node.newBaseBranch}\` but failed to commit updated binding metadata`,
          };
        }
        amendedCommit = canAmend;
        committed = true;
      }
    }

    const status: RestackNodeStatus =
      alreadyBasedOnNewTarget && !committed ? 'up_to_date' : 'succeeded';
    return {
      id: node.id,
      branch: node.branch,
      oldBaseBranch: node.oldBaseBranch,
      newBaseBranch: node.newBaseBranch,
      status,
      amendedCommit,
      committed,
      conflictFiles: [],
      worktreePath: inOtherWorktree ? holder : null,
    };
  } finally {
    if (returnBranch !== null && currentBranch(nodeGit) !== returnBranch) {
      nodeGit.runOpt(['switch', returnBranch]);
    } else if (returnDetachedSha !== null) {
      nodeGit.runOpt(['switch', '--detach', returnDetachedSha]);
    }
  }
}

/**
 * Execute a planned topological restack tree, recording pre-move parent SHAs
 * so multi-level stacks (`A -> B -> C`) propagate without spurious conflicts
 * and skipping subtrees whose parent failed or was skipped.
 */
export function executeRestackPlan(
  execGit: GitLike,
  execIo: StackFsIo,
  plan: readonly RestackPlanNode[],
  rootBranch: string,
  rootOldSha: string | null,
  opts: {
    instanceDirRel?: string;
    pruneArchivedId?: string;
    pruneArchivedIds?: readonly string[];
  } = {},
): RestackSummary {
  const outcomes: RestackNodeOutcome[] = [];
  const failedBranches = new Set<string>();
  const preMoveShaByBranch = new Map<string, string | null>([[rootBranch, rootOldSha]]);
  const pruneArchivedIds = [
    ...(opts.pruneArchivedIds ?? []),
    ...(opts.pruneArchivedId !== undefined ? [opts.pruneArchivedId] : []),
  ];

  for (const node of plan) {
    preMoveShaByBranch.set(node.branch, revParseBranch(execGit, node.branch));
  }

  for (const node of plan) {
    if (failedBranches.has(node.oldBaseBranch)) {
      failedBranches.add(node.branch);
      outcomes.push({
        id: node.id,
        branch: node.branch,
        oldBaseBranch: node.oldBaseBranch,
        newBaseBranch: node.newBaseBranch,
        status: 'skipped_upstream',
        amendedCommit: false,
        committed: false,
        conflictFiles: [],
        worktreePath: node.worktreePath,
        reason: `skipped because upstream \`${node.oldBaseBranch}\` did not restack cleanly`,
      });
      continue;
    }

    const parentOldSha = preMoveShaByBranch.get(node.oldBaseBranch) ?? null;
    let outcome: RestackNodeOutcome;
    try {
      outcome = executeSingleRestackNode(execGit, execIo, node, parentOldSha, {
        instanceDirRel: opts.instanceDirRel,
        pruneArchivedIds,
      });
    } catch (error) {
      outcome = {
        id: node.id,
        branch: node.branch,
        oldBaseBranch: node.oldBaseBranch,
        newBaseBranch: node.newBaseBranch,
        status: 'conflict',
        amendedCommit: false,
        committed: false,
        conflictFiles: [],
        worktreePath: node.worktreePath,
        reason: `unexpected error restacking \`${node.branch}\`: ${(error as Error).message}`,
      };
    }
    outcomes.push(outcome);
    if (outcome.status === 'conflict' || outcome.status === 'skipped_dirty') {
      failedBranches.add(node.branch);
    }
  }

  const hasConflictOrSkip = outcomes.some(
    (o) =>
      o.status === 'conflict' || o.status === 'skipped_dirty' || o.status === 'skipped_upstream',
  );
  const directBranches = new Set(plan.filter((n) => n.directChildOfRoot).map((n) => n.branch));
  const hasDirectChildFailure = outcomes.some(
    (o) =>
      directBranches.has(o.branch) && (o.status === 'conflict' || o.status === 'skipped_dirty'),
  );

  return { outcomes, hasConflictOrSkip, hasDirectChildFailure };
}

export interface ManualRestackPlan {
  readonly root: RestackPlanNode;
  readonly downstream: readonly RestackPlanNode[];
  readonly oldParentBoundary: string | null;
  readonly pruneArchivedIds: readonly string[];
}

/** Build a plan for standalone `change restack [id] [--onto <branch>]`. */
export function planManualRestack(
  git: GitLike,
  io: StackFsIo,
  idOrNull: string | null,
  opts: { onto?: string; instanceDirRel?: string } = {},
): ManualRestackPlan {
  const instanceDirRel = opts.instanceDirRel ?? '';
  const active = discoverActiveChangeBranches(git, io, { instanceDirRel });
  const cur = currentBranch(git);

  let targetEntry: ActiveChangeBranch | undefined;
  if (idOrNull !== null) {
    targetEntry = active.find((entry) => entry.id === idOrNull);
    if (targetEntry === undefined) {
      throw new Error(
        `change \`${idOrNull}\` has no active bound branch — run \`change start ${idOrNull}\` first`,
      );
    }
  } else {
    if (cur === null || cur === '') {
      throw new Error(
        '`change restack` refuses a detached HEAD; pass a change id or check out a bound branch',
      );
    }
    targetEntry = active.find((entry) => entry.branch === cur);
    if (targetEntry === undefined) {
      throw new Error(
        `current branch \`${cur}\` is not bound to an active change; pass a change id explicitly`,
      );
    }
  }

  const newBaseBranch = opts.onto ?? targetEntry.baseBranch;
  if (!localBranchExists(git, newBaseBranch)) {
    throw new Error(`restack target branch \`${newBaseBranch}\` does not exist as a local branch`);
  }
  if (newBaseBranch === targetEntry.branch) {
    throw new Error(`--onto must differ from the bound branch \`${targetEntry.branch}\``);
  }

  let oldParentBoundary: string | null = null;
  if (opts.onto !== undefined && opts.onto !== targetEntry.baseBranch) {
    const oldBaseHead = localBranchExists(git, targetEntry.baseBranch)
      ? revParseBranch(git, targetEntry.baseBranch)
      : null;
    const forkFromOldBase =
      oldBaseHead !== null
        ? isAncestor(git, oldBaseHead, targetEntry.branch)
          ? oldBaseHead
          : git.runOpt(['merge-base', oldBaseHead, targetEntry.branch])
        : null;
    if (forkFromOldBase !== null) {
      oldParentBoundary = forkFromOldBase;
    } else if (
      targetEntry.baseSha !== '' &&
      isAncestor(git, targetEntry.baseSha, targetEntry.branch)
    ) {
      oldParentBoundary = targetEntry.baseSha;
    } else {
      oldParentBoundary = git.runOpt(['merge-base', targetEntry.branch, newBaseBranch]);
    }
  } else if (
    targetEntry.baseSha !== '' &&
    isAncestor(git, targetEntry.baseSha, targetEntry.branch)
  ) {
    oldParentBoundary = targetEntry.baseSha;
  } else {
    oldParentBoundary = git.runOpt(['merge-base', targetEntry.branch, newBaseBranch]);
  }

  const activeIds = new Set(active.map((entry) => entry.id));
  const changesRepoRel = changesRelOf(instanceDirRel);
  const pruneArchivedIds: string[] = [];
  if (newBaseBranch !== targetEntry.baseBranch) {
    for (const dep of targetEntry.dependsOn) {
      if (activeIds.has(dep)) continue;
      if (
        git.runOpt(['cat-file', '-e', `${newBaseBranch}:${changesRepoRel}/${dep}/proposal.md`]) !==
        null
      ) {
        continue;
      }
      pruneArchivedIds.push(dep);
    }
  }

  const root: RestackPlanNode = {
    id: targetEntry.id,
    branch: targetEntry.branch,
    proposalRelPath: targetEntry.proposalRelPath,
    oldBaseBranch: targetEntry.baseBranch,
    newBaseBranch,
    directChildOfRoot: true,
    worktreePath: targetEntry.worktreePath,
  };
  const downstream = planDownstreamRestack(git, io, targetEntry.branch, targetEntry.branch, {
    instanceDirRel,
    excludeIds: new Set([targetEntry.id]),
  });
  return { root, downstream, oldParentBoundary, pruneArchivedIds };
}

/** Execute standalone `change restack [id] [--onto <branch>]`. */
export function executeManualRestack(
  git: GitLike,
  io: StackFsIo,
  plan: ManualRestackPlan,
  opts: { instanceDirRel?: string } = {},
): RestackSummary {
  const rootOldShaBefore = revParseBranch(git, plan.root.branch);
  const rootOutcome = executeSingleRestackNode(git, io, plan.root, plan.oldParentBoundary, {
    instanceDirRel: opts.instanceDirRel,
    pruneArchivedIds: plan.pruneArchivedIds,
  });
  if (rootOutcome.status === 'conflict' || rootOutcome.status === 'skipped_dirty') {
    const skippedDownstream: RestackNodeOutcome[] = plan.downstream.map((node) => ({
      id: node.id,
      branch: node.branch,
      oldBaseBranch: node.oldBaseBranch,
      newBaseBranch: node.newBaseBranch,
      status: 'skipped_upstream',
      amendedCommit: false,
      committed: false,
      conflictFiles: [],
      worktreePath: node.worktreePath,
      reason: `skipped because \`${plan.root.branch}\` did not restack cleanly`,
    }));
    return {
      outcomes: [rootOutcome, ...skippedDownstream],
      hasConflictOrSkip: true,
      hasDirectChildFailure: true,
    };
  }
  if (plan.downstream.length === 0) {
    return {
      outcomes: [rootOutcome],
      hasConflictOrSkip: false,
      hasDirectChildFailure: false,
    };
  }
  const downstreamSummary = executeRestackPlan(
    git,
    io,
    plan.downstream,
    plan.root.branch,
    rootOldShaBefore,
    { instanceDirRel: opts.instanceDirRel, pruneArchivedIds: plan.pruneArchivedIds },
  );
  return {
    outcomes: [rootOutcome, ...downstreamSummary.outcomes],
    hasConflictOrSkip: downstreamSummary.hasConflictOrSkip,
    hasDirectChildFailure: downstreamSummary.hasDirectChildFailure,
  };
}
