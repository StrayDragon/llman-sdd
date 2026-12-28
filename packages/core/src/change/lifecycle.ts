import { createHash } from 'node:crypto';

import {
  currentBranch,
  defaultBranch,
  dirtyCount,
  isCleanTree,
  localBranchExists,
  mergeBase,
  probeForkSource,
  revParseHead,
  type GitLike,
} from '../git/spawnGit.ts';
import { type FsPort } from '../util/fsPort.ts';
import { readDepsStrict } from './deps.ts';
import {
  extractFrontmatter,
  instanceDirRelOf,
  pruneChangeRef,
  readBinding,
  readFrontmatterTitle,
  readNeedsSpecsChange,
  DEFAULT_SPECS_PREFIX,
  specsLanded,
  writeBinding,
  type ChangeBinding,
} from './frontmatter.ts';
/**
 * Change lifecycle (change-lifecycle capability): new / start / attach /
 * archive with git-native close-out (delete on close-out + downstream prune +
 * structured git trailers + stacked branches & topological restack). All
 * effects flow through injected GitLike and FsIo ports — this module stays pure.
 * FsIo paths are ROOT-RELATIVE (e.g. `llmanspec/changes/<id>/proposal.md`);
 * the git cwd binding lives in GitLike.
 */
import { DRAFT_PROPOSAL_TEMPLATE, deriveChangeId } from './id.ts';
import {
  discoverActiveChangeBranches,
  executeRestackPlan,
  findActiveSiblingSpecTouches,
  gitAt,
  holderOfWorktree,
  ioAt,
  markBranchArchived,
  materializeDirFiles,
  planDownstreamRestack,
  resolveStackPredecessors,
  snapshotDirFiles,
  type ActiveChangeBranch,
  type RestackPlanNode,
  type RestackSummary,
  type SiblingSpecTouch,
} from './stack.ts';
import { CLOSE_OUT_TASK_HINT, closeOutTaskLines, parseTaskCheckboxes } from './tasks.ts';

export type FsIo = Pick<
  FsPort,
  'exists' | 'readText' | 'writeText' | 'rename' | 'listDir' | 'isDirectory' | 'removeDir'
>;

export class LifecycleError extends Error {}

export interface StackDiamondContext {
  readonly id: string;
  readonly boundDeps: readonly ActiveChangeBranch[];
}

export class StackDiamondError extends LifecycleError {
  readonly context: StackDiamondContext;

  constructor(message: string, context: StackDiamondContext) {
    super(message);
    this.name = 'StackDiamondError';
    this.context = context;
  }
}

export interface ArchiveConflictContext {
  readonly id: string;
  readonly featureBranch: string;
  readonly targetBranch: string;
  readonly method: 'squash' | 'ff';
  readonly worktreePath: string;
  readonly conflictFiles: readonly string[];
  readonly touchesSpecs: boolean;
}

export class ArchiveConflictError extends LifecycleError {
  readonly context: ArchiveConflictContext;

  constructor(message: string, context: ArchiveConflictContext) {
    super(message);
    this.name = 'ArchiveConflictError';
    this.context = context;
  }
}

const detachedHead = (cmd: string): string =>
  `\`${cmd}\` refuses a detached HEAD; check out a branch first`;
const notOnBoundBranch = (cmd: string, bound: string, current: string | null): string =>
  `\`${cmd}\` must run on the bound branch \`${bound}\` (current: \`${current ?? 'detached HEAD'}\`)`;
const onDefaultBranch = (cmd: string, def: string): string =>
  `\`${cmd}\` must not run on the default branch \`${def}\``;
const dirtyTree = (cmd: string): string => `\`${cmd}\` requires a clean working tree`;

export const CHANGES_DIR = 'llmanspec/changes';
export const CHANGES_DEFERRED_DIR = 'llmanspec/changes_deferred';
/** Instance-relative live-specs dir (single SSOT with CHANGES_DIR). */
export const SPECS_DIR = 'llmanspec/specs';
const proposalPath = (id: string): string => `${CHANGES_DIR}/${id}/proposal.md`;

/** `change new [id] --from DESC --force`: derive a legal id and write the draft shell. */
export function newChange(
  io: FsIo,
  opts: { id?: string; from?: string; force?: boolean },
): { id: string; path: string } {
  const id = opts.id ?? deriveChangeId(opts.from ?? '');
  const path = proposalPath(id);
  if (io.exists(path) && !opts.force) {
    throw new LifecycleError(
      `change proposal already exists: ./${path} (pass --force to overwrite)`,
    );
  }
  io.writeText(path, `---\ndepends_on: []\ntitle: TODO\n---\n\n${DRAFT_PROPOSAL_TEMPLATE}`);
  return { id, path };
}

export interface StartResult {
  branch: string;
  baseBranch: string;
  /** Where the recorded base_branch came from. */
  baseSource: AttachBaseSource | 'worktree' | 'stack';
  baseSha: string;
  /** Absolute worktree path when started with --worktree; undefined when binding the current branch. */
  worktreePath?: string;
  /** Parent change id when automatically stacked on an active predecessor branch. */
  stackedOnChangeId?: string;
  /** True when the draft directory was carried over from HEAD into a stacked branch. */
  carriedDraft?: boolean;
  /** Active `depends_on` predecessors that are still unbound drafts. */
  unboundPredecessors?: string[];
  /** Active sibling branches (non-ancestors) that already modified specs. */
  siblingSpecTouches?: SiblingSpecTouch[];
}

export interface StartDryRunPlan {
  readonly id: string;
  readonly mode: 'attach' | 'create' | 'worktree';
  readonly branch: string;
  readonly baseBranch: string;
  readonly baseSource: StartResult['baseSource'];
  readonly stackedOnChangeId?: string;
  readonly willCarryDraft: boolean;
  readonly worktreePath?: string;
  readonly unboundPredecessors: readonly string[];
  readonly siblingSpecTouches: readonly SiblingSpecTouch[];
}

export interface StartChangeOptions {
  branchPrefix?: string;
  /** r68: explicit fork source; exempts the default-branch gate (clean-tree gate stays). */
  base?: string;
  /** r68: create the branch in a dedicated worktree instead of switching this checkout. */
  worktree?: boolean;
  /** Config sdd.worktree_root (unresolved). */
  worktreeRoot?: string;
  /** Config sdd.worktree_naming. */
  worktreeNaming?: 'id' | 'hash';
  /** r119: instance dir relative to the git toplevel ('' at the repo root). */
  instanceDirRel?: string;
  /** r119: instance-relative specs prefix for sibling spec touch preflight. */
  specsPrefix?: string;
  /** Rebind when the change is already attached to a branch. */
  force?: boolean;
  /** r210: disable automatic stacking on bound active depends_on predecessors. */
  noStack?: boolean;
}

/** r95: where attach's recorded base_branch came from. */
export type AttachBaseSource = 'flag' | 'config' | 'upstream' | 'default';

export interface AttachResult {
  branch: string;
  baseBranch: string;
  baseSource: AttachBaseSource;
  baseSha: string;
}

/** r95: shared --base gate — local branches only (finalize cannot switch to a
 * remote-tracking ref; recording one is an end-to-end dead end). */
function assertLocalBase(
  git: GitLike,
  base: string,
  forbidden: string,
  kind: 'new' | 'bound',
): void {
  if (!localBranchExists(git, base)) {
    throw new LifecycleError(
      `base branch \`${base}\` does not exist as a local branch; --base must name a local branch ` +
        '(remote-tracking refs are rejected — use the local branch name)',
    );
  }
  if (base === forbidden) {
    throw new LifecycleError(`--base must differ from the ${kind} branch \`${forbidden}\``);
  }
}

/**
 * r68 worktree path (design D2): `<root>/<repo-basename>-<name>` where root is
 * `sdd.worktree_root` (absolute, or repo-root-relative; default = the repo
 * root's parent, the wt-style sibling layout) and name is the branch with `/`
 * folded to `-` (naming=id, default) or base32(sha256(change_id))[:8]
 * (naming=hash).
 */
function resolveWorktreePath(
  git: GitLike,
  id: string,
  branch: string,
  worktreeRoot: string | undefined,
  naming: 'id' | 'hash' | undefined,
): string {
  const toplevel = git.run(['rev-parse', '--show-toplevel']);
  // git rev-parse --show-toplevel emits forward-slash paths even on win32 ~keep
  // (git-for-Windows normalizes) — POSIX by contract; keep '/'-splitting.
  const cut = toplevel.lastIndexOf('/');
  const basename = toplevel.slice(cut + 1);
  const name =
    naming === 'hash'
      ? `${basename}-${base32Sha8(id)}`
      : `${basename}-${branch.replaceAll('/', '-')}`;
  let root = cut <= 0 ? '/' : toplevel.slice(0, cut);
  if (worktreeRoot !== undefined && worktreeRoot !== '') {
    const configured = worktreeRoot.replace(/\/+$/u, '');
    root = configured.startsWith('/') ? configured : `${toplevel}/${configured}`;
  }
  return `${root}/${name}`;
}

const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567';

/** First 8 chars of base32(sha256(change_id)), lowercase RFC-4648 alphabet. */
function base32Sha8(input: string): string {
  const bytes = createHash('sha256').update(input, 'utf8').digest();
  let out = '';
  let buffer = 0;
  let bitsLeft = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bitsLeft += 8;
    while (bitsLeft >= 5 && out.length < 8) {
      out += BASE32[(buffer >>> (bitsLeft - 5)) & 31];
      bitsLeft -= 5;
    }
    if (out.length >= 8) break;
  }
  return out;
}

interface ResolvedStartDecision {
  readonly mode: 'attach' | 'create' | 'worktree';
  readonly branch: string;
  readonly baseBranch: string;
  readonly baseSource: StartResult['baseSource'];
  readonly stackedOnChangeId?: string;
  readonly willCarryDraft: boolean;
  readonly worktreePath?: string;
  readonly unboundPredecessors: string[];
  readonly siblingSpecTouches: SiblingSpecTouch[];
}

function resolveStartDecision(
  git: GitLike,
  io: FsIo,
  id: string,
  opts: StartChangeOptions,
  enforceCleanTree: boolean,
): ResolvedStartDecision {
  const path = proposalPath(id);
  if (!io.exists(path)) throw new LifecycleError(`proposal not found: ${path}`);
  const proposalRaw = io.readText(path);
  const here = currentBranch(git);
  let defBranch: string | null = null;
  try {
    defBranch = defaultBranch(git);
  } catch {
    defBranch = null;
  }

  const instanceDirRel = opts.instanceDirRel ?? '';
  const specsPrefix =
    opts.specsPrefix ??
    (instanceDirRel === '' ? DEFAULT_SPECS_PREFIX : `${instanceDirRel}/llmanspec/specs/`);

  const onNonDefaultBranch =
    !opts.worktree && here !== null && here !== '' && defBranch !== null && here !== defBranch;
  const boundOtherHere = onNonDefaultBranch
    ? discoverActiveChangeBranches(git, io, { instanceDirRel }).some(
        (entry) => entry.branch === here && entry.id !== id,
      )
    : false;
  const willAttachCurrentBranch = onNonDefaultBranch && !boundOtherHere;

  if (willAttachCurrentBranch && !opts.force) {
    const existing = readBinding(proposalRaw);
    if (existing !== null) {
      throw new LifecycleError(
        `change \`${id}\` already attached to branch \`${existing.branch}\` (base ${existing.baseSha}); pass --force to rebind`,
      );
    }
  }
  if (enforceCleanTree) {
    const dirty = dirtyCount(git);
    if (dirty > 0) throw new LifecycleError(dirtyTree('change start'));
  }
  if (here === null || here === '') throw new LifecycleError(detachedHead('change start'));
  const branchPrefix = opts.branchPrefix ?? 'sdd/';
  const branch = `${branchPrefix}${id}`;

  if (opts.base !== undefined) {
    assertLocalBase(
      git,
      opts.base,
      willAttachCurrentBranch ? here : branch,
      willAttachCurrentBranch ? 'bound' : 'new',
    );
  }

  const depsParsed = readDepsStrict(proposalRaw);
  const dependsOn = depsParsed.kind === 'list' ? depsParsed.items : [];

  if (willAttachCurrentBranch && defBranch !== null) {
    const fork =
      opts.base !== undefined
        ? { branch: opts.base, source: 'flag' as const }
        : (probeForkSource(git, here) ?? {
            branch: defBranch,
            source: 'default' as const,
          });
    return {
      mode: 'attach',
      branch: here,
      baseBranch: fork.branch,
      baseSource: fork.source,
      willCarryDraft: false,
      unboundPredecessors: [],
      siblingSpecTouches: findActiveSiblingSpecTouches(git, io, id, dependsOn, {
        instanceDirRel,
        specsPrefix,
      }),
    };
  }

  let baseBranch: string;
  let baseSource: StartResult['baseSource'];
  let stackedOnChangeId: string | undefined;
  let unboundPredecessors: string[] = [];

  if (opts.base !== undefined) {
    baseBranch = opts.base;
    baseSource = 'flag';
  } else if (opts.noStack !== true && dependsOn.length > 0) {
    const resolved = resolveStackPredecessors(git, io, dependsOn, { instanceDirRel });
    unboundPredecessors = [...resolved.unboundDeps];
    if (resolved.boundDeps.length >= 2) {
      const list = resolved.boundDeps.map((d) => `${d.id} (${d.branch})`).join(', ');
      throw new StackDiamondError(
        `change \`${id}\` has multiple active bound predecessors (${list}); cannot auto-stack a diamond dependency`,
        { id, boundDeps: resolved.boundDeps },
      );
    }
    if (resolved.boundDeps.length === 1) {
      const parent = resolved.boundDeps[0] as ActiveChangeBranch;
      baseBranch = parent.branch;
      baseSource = 'stack';
      stackedOnChangeId = parent.id;
    } else if (opts.worktree) {
      baseBranch = here;
      baseSource = 'worktree';
    } else {
      baseBranch = defaultBranch(git);
      baseSource = 'default';
    }
  } else if (opts.worktree) {
    baseBranch = here;
    baseSource = 'worktree';
  } else {
    baseBranch = defaultBranch(git);
    baseSource = 'default';
  }

  const repoProposalPath = instanceDirRel === '' ? path : `${instanceDirRel}/${path}`;
  const willCarryDraft =
    baseBranch !== here &&
    git.runOpt(['cat-file', '-e', `${baseBranch}:${repoProposalPath}`]) === null;

  const worktreePath = opts.worktree
    ? resolveWorktreePath(git, id, branch, opts.worktreeRoot, opts.worktreeNaming)
    : undefined;

  const siblingSpecTouches = findActiveSiblingSpecTouches(git, io, id, dependsOn, {
    instanceDirRel,
    specsPrefix,
  });

  return {
    mode: opts.worktree ? 'worktree' : 'create',
    branch,
    baseBranch,
    baseSource,
    stackedOnChangeId,
    willCarryDraft,
    worktreePath,
    unboundPredecessors,
    siblingSpecTouches,
  };
}

/** Pure dry-run preview for `change start <id> --dry-run` (zero writes). */
export function planStartChange(
  git: GitLike,
  io: FsIo,
  id: string,
  opts: StartChangeOptions = {},
): StartDryRunPlan {
  const decision = resolveStartDecision(git, io, id, opts, false);
  return {
    id,
    mode: decision.mode,
    branch: decision.branch,
    baseBranch: decision.baseBranch,
    baseSource: decision.baseSource,
    stackedOnChangeId: decision.stackedOnChangeId,
    willCarryDraft: decision.willCarryDraft,
    worktreePath: decision.worktreePath,
    unboundPredecessors: decision.unboundPredecessors,
    siblingSpecTouches: decision.siblingSpecTouches,
  };
}

/** `change start`: clean-tree + default-branch/stack gates, then branch + binding. */
export function startChange(
  git: GitLike,
  io: FsIo,
  id: string,
  opts: StartChangeOptions = {},
): StartResult {
  const decision = resolveStartDecision(git, io, id, opts, true);
  const path = proposalPath(id);

  if (decision.mode === 'attach') {
    const bound = attachChange(git, io, id, { force: opts.force, base: opts.base });
    markBranchArchived(git, bound.branch, false);
    return {
      branch: bound.branch,
      baseBranch: bound.baseBranch,
      baseSource: bound.baseSource,
      baseSha: bound.baseSha,
      siblingSpecTouches: decision.siblingSpecTouches,
    };
  }

  const { branch, baseBranch, baseSource, stackedOnChangeId, willCarryDraft } = decision;
  const draftSnapshot = willCarryDraft
    ? snapshotDirFiles(io, `${CHANGES_DIR}/${id}`)
    : new Map<string, string>();
  const hereNow = currentBranch(git);
  const startPointArgs = baseBranch !== hereNow ? [baseBranch] : [];

  if (decision.mode === 'worktree') {
    if (git.runOpt(['show-ref', '--verify', '--quiet', `refs/heads/${branch}`]) !== null) {
      throw new LifecycleError(`branch \`${branch}\` already exists; choose another change id`);
    }
    const worktreePath = decision.worktreePath as string;
    if (io.exists(worktreePath)) {
      throw new LifecycleError(`worktree path already exists: ${worktreePath}`);
    }
    git.run(['worktree', 'add', '-b', branch, worktreePath, ...startPointArgs]);
    const instanceDirRel = opts.instanceDirRel ?? '';
    const wtRoot = instanceDirRel === '' ? worktreePath : `${worktreePath}/${instanceDirRel}`;
    const wtIo = ioAt(io, wtRoot);
    let carriedDraft = false;
    if (!wtIo.exists(path)) {
      if (willCarryDraft && draftSnapshot.size > 0) {
        materializeDirFiles(wtIo, `${CHANGES_DIR}/${id}`, draftSnapshot);
        carriedDraft = true;
      } else {
        git.run(['worktree', 'remove', '--force', worktreePath]);
        git.run(['branch', '-D', branch]);
        throw new LifecycleError(
          `proposal not found in the new worktree: ${wtRoot}/${path} — commit the change docs before \`change start --worktree\``,
        );
      }
    }
    const baseSha = mergeBase(gitAt(git, worktreePath), 'HEAD', baseBranch);
    wtIo.writeText(path, writeBinding(wtIo.readText(path), { branch, baseBranch, baseSha }));
    markBranchArchived(git, branch, false);
    return {
      branch,
      baseBranch,
      baseSource,
      baseSha,
      worktreePath,
      stackedOnChangeId,
      carriedDraft,
      unboundPredecessors: decision.unboundPredecessors,
      siblingSpecTouches: decision.siblingSpecTouches,
    };
  }

  if (localBranchExists(git, branch)) {
    throw new LifecycleError(
      `branch \`${branch}\` already exists; delete it (\`git branch -D ${branch}\`) or choose another change id`,
    );
  }
  git.run(['switch', '-c', branch, ...startPointArgs]);
  let carriedDraft = false;
  if (!io.exists(path) && willCarryDraft && draftSnapshot.size > 0) {
    materializeDirFiles(io, `${CHANGES_DIR}/${id}`, draftSnapshot);
    carriedDraft = true;
  }
  const baseSha =
    currentBranch(git) !== null ? mergeBase(git, 'HEAD', baseBranch) : revParseHead(git);
  io.writeText(path, writeBinding(io.readText(path), { branch, baseBranch, baseSha }));
  markBranchArchived(git, branch, false);
  return {
    branch,
    baseBranch,
    baseSource,
    baseSha,
    stackedOnChangeId,
    carriedDraft,
    unboundPredecessors: decision.unboundPredecessors,
    siblingSpecTouches: decision.siblingSpecTouches,
  };
}

/** `change attach`: bind the current branch — same branch gate family as start (r31). */
export function attachChange(
  git: GitLike,
  io: FsIo,
  id: string,
  opts: { force?: boolean; base?: string } = {},
): AttachResult {
  const path = proposalPath(id);
  if (!io.exists(path)) throw new LifecycleError(`proposal not found: ${path}`);
  const existing = readBinding(io.readText(path));
  if (!opts.force && existing !== null) {
    throw new LifecycleError(
      `change \`${id}\` already attached to branch \`${existing.branch}\` (base ${existing.baseSha}); pass --force to rebind`,
    );
  }
  const branch = currentBranch(git);
  if (branch === null || branch === '') {
    throw new LifecycleError(detachedHead('change start'));
  }
  if (opts.base !== undefined) {
    assertLocalBase(git, opts.base, branch, 'bound');
  }
  const fork =
    opts.base !== undefined
      ? { branch: opts.base, source: 'flag' as const }
      : (probeForkSource(git, branch) ?? {
          branch: defaultBranch(git),
          source: 'default' as const,
        });
  if (branch === fork.branch) {
    throw new LifecycleError(
      `${onDefaultBranch('change start', branch)}; create or switch to a feature branch before binding the current checkout`,
    );
  }
  const baseSha = mergeBase(git, branch, fork.branch);
  io.writeText(path, writeBinding(io.readText(path), { branch, baseBranch: fork.branch, baseSha }));
  markBranchArchived(git, branch, false);
  return { branch, baseBranch: fork.branch, baseSource: fork.source, baseSha };
}

export interface ArchiveCommitMeta {
  readonly id: string;
  readonly title: string;
  readonly branch: string;
  readonly base: string;
  readonly specs: readonly string[];
  readonly reqs: readonly string[];
  readonly dependsOn: readonly string[];
  readonly unblocked: readonly string[];
}

export interface ArchiveDryRunPlan {
  readonly id: string;
  readonly branch: string;
  readonly target: string;
  readonly method: 'squash' | 'ff';
  readonly removeDir: string;
  readonly unblocked: readonly string[];
  readonly willDeleteBranch: boolean;
  readonly restackPlan: readonly RestackPlanNode[];
  readonly commitSubject: string;
  readonly commitMessage: string;
}

export interface FinalizeResult {
  target: string;
  removedDir: string;
  unblocked: string[];
  branchDeleted: boolean;
  warnings: string[];
  commitSubject: string;
  commitMessage: string;
  /** r69: absolute worktree path the close-out executed in; null on the classic path. */
  executedIn: string | null;
  /** r211: downstream stacked-branch restack summary (empty when none or --no-restack). */
  restack: RestackSummary;
}

/** Format the fixed structured close-out commit message with standard git trailers. */
export function buildArchiveCommitMessage(meta: ArchiveCommitMeta): {
  subject: string;
  message: string;
} {
  const cleanTitle = meta.title.trim();
  const useTitle = cleanTitle !== '' && cleanTitle !== 'TODO' && cleanTitle !== meta.id;
  const subject = useTitle
    ? `archive(sdd): ${meta.id} — ${cleanTitle}`
    : `archive(sdd): ${meta.id}`;
  const listOrNone = (items: readonly string[]): string =>
    items.length > 0 ? items.join(', ') : 'none';
  const trailers = [
    `Change-Id: ${meta.id}`,
    `Title: ${useTitle ? cleanTitle : meta.id}`,
    `Branch: ${meta.branch}`,
    `Base: ${meta.base}`,
    `Specs: ${listOrNone(meta.specs)}`,
    `Reqs: ${listOrNone(meta.reqs)}`,
    `Depends-On: ${listOrNone(meta.dependsOn)}`,
    `Unblocked: ${listOrNone(meta.unblocked)}`,
  ];
  return { subject, message: `${subject}\n\n${trailers.join('\n')}` };
}

export interface ArchiveTaskGate {
  blocked: boolean;
  /** Trimmed unchecked-task lines (empty when not blocked). */
  pendingLines: string[];
}

/**
 * r40 task gate (single implementation): unchecked tasks block
 * unconditionally — a completion ratio below 1 implies unchecked tasks, so a
 * separate ratio threshold is unreachable and stays out of the contract. The
 * CLI renders the list; core never formats output.
 */
export function archiveTaskGate(tasksMd: string | null): ArchiveTaskGate {
  if (tasksMd === null) return { blocked: false, pendingLines: [] };
  const { completed, total, pendingLines } = parseTaskCheckboxes(tasksMd);
  if (total > 0 && completed < total) return { blocked: true, pendingLines };
  return { blocked: false, pendingLines: [] };
}

/**
 * T34 close-out gate (decision D): seal-off requires the specs-landed verdict
 * (`specsLanded || !needsSpecsChange`) plus every checked task when tasks.md
 * exists. `reason === null` means pass; otherwise it is the human message.
 * Zero-write: callers run this before any merge/rename/commit.
 */
export function closeOutGate(change: {
  git: GitLike;
  io: FsIo;
  id: string;
  binding: ChangeBinding | null;
  /** r119: instance-relative specs prefix of the change's own root. */
  specsPrefix?: string;
  /** Config-modules: false exempts the specs-landed close-out requirement. */
  specsEnabled?: boolean;
}): { ok: boolean; reason: string | null } {
  const { git, io, id, binding } = change;
  const specsPrefix = change.specsPrefix ?? DEFAULT_SPECS_PREFIX;
  const tasksPath = `${CHANGES_DIR}/${id}/tasks.md`;
  const gate = archiveTaskGate(io.exists(tasksPath) ? io.readText(tasksPath) : null);
  if (gate.blocked) {
    const closeOutLines = closeOutTaskLines(gate.pendingLines);
    return {
      ok: false,
      reason: [
        `close-out blocked by unchecked tasks (${gate.pendingLines.length} pending)`,
        ...gate.pendingLines,
        ...(closeOutLines.length > 0
          ? [
              `task "${closeOutLines[0]?.replace(/^-\s+\[ \]\s*/u, '').trim() ?? ''}" looks like a close-out step; ${CLOSE_OUT_TASK_HINT}`,
            ]
          : []),
      ].join('\n'),
    };
  }
  const proposal = io.readText(`${CHANGES_DIR}/${id}/proposal.md`);
  const needsSpecsChange = readNeedsSpecsChange(extractFrontmatter(proposal));
  if (binding !== null) {
    const landed = specsLanded(git, binding, specsPrefix);
    if (!landed && needsSpecsChange && change.specsEnabled !== false) {
      return {
        ok: false,
        reason: `close-out blocked: no changes under ${specsPrefix} on the bound branch (or set needs_specs_change to false)`,
      };
    }
  }
  return { ok: true, reason: null };
}

/** Walk active change dirs recursively (depth <= 8) under `changesRoot`. */
function walkActiveProposals(
  io: FsIo,
  changesRoot: string,
  visit: (dir: string, id: string) => void,
): void {
  if (!io.exists(changesRoot) || !io.isDirectory(changesRoot)) return;
  const walk = (dir: string, depth: number): void => {
    if (depth > 8) return;
    for (const name of io.listDir(dir).toSorted()) {
      if (name === 'archive' || name.startsWith('.')) continue;
      const child = `${dir}/${name}`;
      if (!io.isDirectory(child)) continue;
      if (io.exists(`${child}/proposal.md`)) visit(child, name);
      else walk(child, depth + 1);
    }
  };
  walk(changesRoot, 1);
}

/** Collect touched spec capabilities and added/changed @req:rN handles vs target. */
function collectSpecSummary(
  git: GitLike,
  target: string,
  featureBranch: string,
  specsPrefix: string,
): { specs: string[]; reqs: string[] } {
  if (target === featureBranch) return { specs: [], reqs: [] };
  const touched = git.runOpt(['diff', '--name-only', `${target}...${featureBranch}`]) ?? '';
  const specsSet = new Set<string>();
  for (const raw of touched.split('\n')) {
    const line = raw.trim();
    if (!line.startsWith(specsPrefix) || !line.endsWith('.feature')) continue;
    const cap = line.slice(specsPrefix.length, -'.feature'.length);
    if (cap !== '') specsSet.add(cap);
  }
  const specs = [...specsSet].toSorted();
  if (specs.length === 0) return { specs, reqs: [] };

  const pathspec =
    specsPrefix.startsWith('/') || specsPrefix.startsWith(':') ? specsPrefix : `:/${specsPrefix}`;
  const diff = git.runOpt(['diff', '-U0', `${target}...${featureBranch}`, '--', pathspec]) ?? '';
  const reqSet = new Set<string>();
  for (const line of diff.split('\n')) {
    if (!line.startsWith('+') || line.startsWith('+++')) continue;
    for (const match of line.matchAll(/@req:(r\d+)\b/gu)) {
      if (match[1] !== undefined) reqSet.add(`@req:${match[1]}`);
    }
  }
  const reqs = [...reqSet].toSorted((a, b) => {
    const na = Number.parseInt(a.slice('@req:r'.length), 10);
    const nb = Number.parseInt(b.slice('@req:r'.length), 10);
    return na - nb;
  });
  return { specs, reqs };
}

/** Prune `archivedId` from active downstream proposals' depends_on / blocks. */
function pruneDownstreamDeps(io: FsIo, archivedId: string, apply: boolean): string[] {
  const unblocked: string[] = [];
  walkActiveProposals(io, CHANGES_DIR, (dir, otherId) => {
    if (otherId === archivedId) return;
    const pPath = `${dir}/proposal.md`;
    const raw = io.readText(pPath);
    const pruned = pruneChangeRef(raw, archivedId);
    if (!pruned.changed) return;
    if (apply) io.writeText(pPath, pruned.content);
    unblocked.push(otherId);
  });
  return unblocked.toSorted();
}

/** Read metadata from a change proposal for commit template / dry-run preview. */
function readProposalCloseOutMeta(io: FsIo, id: string): { title: string; dependsOn: string[] } {
  const pPath = proposalPath(id);
  const raw = io.exists(pPath) ? io.readText(pPath) : '';
  const fm = extractFrontmatter(raw);
  const title = readFrontmatterTitle(fm);
  const deps = readDepsStrict(raw);
  return { title, dependsOn: deps.kind === 'list' ? deps.items : [] };
}

const EMPTY_RESTACK_SUMMARY: RestackSummary = {
  outcomes: [],
  hasConflictOrSkip: false,
  hasDirectChildFailure: false,
};

/** Pure dry-run preview for `change archive --dry-run`. */
export function planArchiveCloseOut(
  git: GitLike,
  io: FsIo,
  id: string,
  opts: {
    into?: string;
    method?: 'squash' | 'ff';
    specsPrefix?: string;
    noCommit?: boolean;
    keepBranch?: boolean;
    deleteBranch?: boolean;
    noRestack?: boolean;
  } = {},
): ArchiveDryRunPlan {
  if (opts.deleteBranch === true && opts.keepBranch === true) {
    throw new LifecycleError('--delete-branch and --keep-branch cannot be used together');
  }
  const pPath = proposalPath(id);
  const proposalRaw = io.exists(pPath) ? io.readText(pPath) : '';
  const binding = readBinding(proposalRaw);
  const branch = binding?.branch ?? currentBranch(git) ?? '(unbound)';
  const target = opts.into ?? binding?.baseBranch ?? defaultBranch(git);
  const method = opts.method ?? 'squash';
  const specsPrefix = opts.specsPrefix ?? DEFAULT_SPECS_PREFIX;
  const instanceDirRel = instanceDirRelOf(specsPrefix);
  const meta = readProposalCloseOutMeta(io, id);
  const { specs, reqs } =
    binding !== null
      ? collectSpecSummary(git, target, binding.branch, specsPrefix)
      : { specs: [], reqs: [] };
  const unblocked = pruneDownstreamDeps(io, id, false);
  const restackPlan =
    opts.noCommit === true ||
    opts.noRestack === true ||
    binding === null ||
    target === binding.branch
      ? []
      : planDownstreamRestack(git, io, binding.branch, target, {
          instanceDirRel,
          excludeIds: new Set([id]),
        });
  const here = git.runOpt(['rev-parse', '--show-toplevel'])?.replace(/\/+$/u, '') ?? null;
  const targetHolder = holderOfWorktree(git, target)?.replace(/\/+$/u, '') ?? null;
  const executesInOtherWorktree = here !== null && targetHolder !== null && targetHolder !== here;
  const willDeleteBranch =
    opts.noCommit !== true &&
    target !== branch &&
    !executesInOtherWorktree &&
    (opts.deleteBranch === true ? true : opts.keepBranch === true ? false : method === 'ff');
  const { subject, message } = buildArchiveCommitMessage({
    id,
    title: meta.title,
    branch,
    base: target,
    specs,
    reqs,
    dependsOn: meta.dependsOn,
    unblocked,
  });
  return {
    id,
    branch,
    target,
    method,
    removeDir: `${CHANGES_DIR}/${id}`,
    unblocked,
    willDeleteBranch,
    restackPlan,
    commitSubject: subject,
    commitMessage: message,
  };
}

/** Close-out: merge (abort cleanly on conflict) → delete change dir → prune downstream deps → commit → restack downstream → branch cleanup. */
function mergeCloseOutCommit(
  git: GitLike,
  io: FsIo,
  id: string,
  featureBranch: string,
  target: string,
  method: 'squash' | 'ff',
  specsPrefix: string,
  opts: {
    noCommit?: boolean;
    keepBranch?: boolean;
    deleteBranch?: boolean;
    noRestack?: boolean;
  } = {},
): FinalizeResult {
  const warnings: string[] = [];
  const instanceDirRel = instanceDirRelOf(specsPrefix);
  const here = git.runOpt(['rev-parse', '--show-toplevel']);
  const holder = holderOfWorktree(git, target);
  let execGit = git;
  let execIo = io;
  let executedIn: string | null = null;
  if (
    here !== null &&
    holder !== null &&
    holder.replace(/\/+$/u, '') !== here.replace(/\/+$/u, '')
  ) {
    if (!isCleanTree(gitAt(git, holder))) {
      throw new LifecycleError(
        `target branch \`${target}\` is held by a dirty worktree at \`${holder}\` — nothing written; ` +
          `either clean that worktree (commit/stash, or \`git worktree remove ${holder}\`) ` +
          `or merge manually: git -C ${holder} merge ${method === 'ff' ? '--ff-only' : '--squash'} ${featureBranch}`,
      );
    }
    execGit = gitAt(git, holder);
    execIo = ioAt(io, instanceDirRel === '' ? holder : `${holder}/${instanceDirRel}`);
    executedIn = holder;
  }

  const oldFeatureSha = execGit.runOpt(['rev-parse', '--verify', `${featureBranch}^{commit}`]);
  const proposalMeta = readProposalCloseOutMeta(io, id);
  const { specs, reqs } = collectSpecSummary(git, target, featureBranch, specsPrefix);

  execGit.run(['switch', target]);
  if (target === featureBranch) {
    warnings.push('in-place close-out: merge target is the bound branch itself; merge skipped');
  } else {
    const mergeArgs =
      method === 'ff'
        ? ['merge', '--ff-only', featureBranch]
        : ['merge', '--squash', featureBranch];
    if (execGit.runOpt(mergeArgs) === null) {
      const conflictOut = execGit.runOpt(['diff', '--name-only', '--diff-filter=U']) ?? '';
      const conflictFiles = conflictOut
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== '');
      execGit.runOpt(['reset', '--merge']);
      if (executedIn === null) {
        execGit.runOpt(['switch', featureBranch]);
      }
      const touchesSpecs = conflictFiles.some((file) => file.startsWith(specsPrefix));
      const worktreePath = executedIn ?? here ?? '.';
      const detail =
        conflictFiles.length > 0
          ? `merge ${method} into \`${target}\` conflicted in ${conflictFiles.length} file(s); rolled back cleanly`
          : `merge ${method} into \`${target}\` failed (branch diverged); rolled back cleanly`;
      throw new ArchiveConflictError(detail, {
        id,
        featureBranch,
        targetBranch: target,
        method,
        worktreePath,
        conflictFiles,
        touchesSpecs,
      });
    }
  }

  const removedDir = `${CHANGES_DIR}/${id}`;
  if (execIo.exists(removedDir)) {
    execIo.removeDir(removedDir);
  }
  const unblocked = pruneDownstreamDeps(execIo, id, true);
  const { subject: commitSubject, message: commitMessage } = buildArchiveCommitMessage({
    id,
    title: proposalMeta.title,
    branch: featureBranch,
    base: target,
    specs,
    reqs,
    dependsOn: proposalMeta.dependsOn,
    unblocked,
  });

  if (opts.noCommit) {
    return {
      target,
      removedDir,
      unblocked,
      branchDeleted: false,
      warnings,
      commitSubject,
      commitMessage,
      executedIn,
      restack: EMPTY_RESTACK_SUMMARY,
    };
  }
  execGit.run(['add', '-A']);
  execGit.run(['commit', '-m', commitMessage]);

  let restack: RestackSummary = EMPTY_RESTACK_SUMMARY;
  if (opts.noRestack !== true && target !== featureBranch) {
    const restackPlan = planDownstreamRestack(execGit, execIo, featureBranch, target, {
      instanceDirRel,
      excludeIds: new Set([id]),
    });
    if (restackPlan.length > 0) {
      restack = executeRestackPlan(execGit, execIo, restackPlan, featureBranch, oldFeatureSha, {
        instanceDirRel,
        pruneArchivedId: id,
      });
    }
  }

  const wantDeleteBranch =
    opts.deleteBranch === true ? true : opts.keepBranch === true ? false : method === 'ff';
  let branchDeleted = false;
  if (target !== featureBranch) {
    if (restack.hasDirectChildFailure) {
      warnings.push(
        `kept branch \`${featureBranch}\` to preserve the rebase boundary for downstream restack recovery`,
      );
      markBranchArchived(execGit, featureBranch, true);
    } else if (wantDeleteBranch && holderOfWorktree(execGit, featureBranch) === null) {
      branchDeleted = execGit.runOpt(['branch', '-D', featureBranch]) !== null;
      if (!branchDeleted) markBranchArchived(execGit, featureBranch, true);
    } else {
      markBranchArchived(execGit, featureBranch, true);
    }
  }
  if (executedIn !== null) {
    warnings.push(
      `this worktree still holds \`${featureBranch}\` (expected) — clean up with \`git worktree remove\` / \`wt remove\` when done`,
    );
  }
  return {
    target,
    removedDir,
    unblocked,
    branchDeleted,
    warnings,
    commitSubject,
    commitMessage,
    executedIn,
    restack,
  };
}

/** `change archive`: task gates, clean tree, merge, delete change dir, prune downstream deps, commit, restack downstream. */
export function archiveChange(
  git: GitLike,
  io: FsIo,
  id: string,
  opts: {
    into?: string;
    method?: 'squash' | 'ff';
    /** CLI already enforced a clean tree before the acceptance command ran. */
    skipCleanTree?: boolean;
    noCommit?: boolean;
    keepBranch?: boolean;
    deleteBranch?: boolean;
    noRestack?: boolean;
    /** r119: instance-relative specs prefix of the change's own root. */
    specsPrefix?: string;
    /** Config-modules: false exempts the specs-landed close-out requirement. */
    specsEnabled?: boolean;
  } = {},
): FinalizeResult {
  if (opts.deleteBranch === true && opts.keepBranch === true) {
    throw new LifecycleError('--delete-branch and --keep-branch cannot be used together');
  }
  const path = proposalPath(id);
  const binding = readBinding(io.readText(path));
  if (binding === null) {
    throw new LifecycleError(`change \`${id}\` has no branch binding — run \`change start\` first`);
  }
  const closeOut = closeOutGate({
    git,
    io,
    id,
    binding,
    specsPrefix: opts.specsPrefix,
    specsEnabled: opts.specsEnabled,
  });
  if (!closeOut.ok) throw new LifecycleError(closeOut.reason as string);
  const current = currentBranch(git);
  if (current === null || current === '') throw new LifecycleError(detachedHead('change archive'));
  if (current !== binding.branch) {
    throw new LifecycleError(notOnBoundBranch('change archive', binding.branch, current));
  }
  if (current === defaultBranch(git)) {
    throw new LifecycleError(onDefaultBranch('change archive', current));
  }
  if (!opts.skipCleanTree && !isCleanTree(git))
    throw new LifecycleError(dirtyTree('change archive'));
  const method = opts.method ?? 'squash';
  const target = opts.into ?? binding.baseBranch ?? defaultBranch(git);
  return mergeCloseOutCommit(
    git,
    io,
    id,
    binding.branch,
    target,
    method,
    opts.specsPrefix ?? DEFAULT_SPECS_PREFIX,
    {
      noCommit: opts.noCommit,
      keepBranch: opts.keepBranch,
      deleteBranch: opts.deleteBranch,
      noRestack: opts.noRestack,
    },
  );
}

/** `change diff <id>`: full diff of the bound branch vs base. */
export function changeDiff(git: GitLike, io: FsIo, id: string): string {
  const binding = readBinding(io.readText(proposalPath(id)));
  if (binding === null) throw new LifecycleError(`change \`${id}\` has no branch binding`);
  const base = binding.baseBranch ?? defaultBranch(git);
  return git.run(['diff', `${base}...${binding.branch}`]);
}

export interface ChangeDiffInfo {
  change: string;
  branch: string;
  base: string;
  commitCount: number;
}

/**
 * `change diff --json` (r46): structured bound-branch summary. commitCount =
 * `merge-base(base_branch, branch)..branch` commit count — the stored
 * `base_sha` is audit-only and never participates in the range; the `base`
 * field echoes it for the predecessor JSON shape.
 */
export function changeDiffInfo(git: GitLike, io: FsIo, id: string): ChangeDiffInfo {
  const binding = readBinding(io.readText(proposalPath(id)));
  if (binding === null) throw new LifecycleError(`change \`${id}\` has no branch binding`);
  const baseBranch = binding.baseBranch ?? defaultBranch(git);
  const mb = mergeBase(git, binding.branch, baseBranch);
  const count = git.runOpt(['rev-list', '--count', `${mb}..${binding.branch}`]) ?? '0';
  return { change: id, branch: binding.branch, base: binding.baseSha, commitCount: Number(count) };
}
