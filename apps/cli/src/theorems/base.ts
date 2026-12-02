// Baseline ref resolution for every "what changed in this branch" theorem gate
// (validation r161).
//
// A wrong baseline silently disables the whole gate: with no remote configured
// `origin/HEAD` does not resolve, and a `HEAD~1` fallback then only inspects the
// last commit — an earlier theorem edit in a multi-commit branch would pass. The
// chain below mirrors the project default-branch resolution already used by
// change/validate, and ends at the root commit, which can never miss a change on
// the branch.
import { currentBranch, defaultBranch, readBinding } from '@llman-sdd/core';

import type { CliContext } from '../cli-shared.ts';

// The base_branch/base_sha recorded by the change bound to this branch.
function boundBaseRef(ctx: CliContext, branch: string | null): string | null {
  if (branch === null) return null;
  const changesDir = 'llmanspec/changes';
  if (!ctx.io.exists(changesDir)) return null;
  for (const dir of ctx.io.listDir(changesDir)) {
    const proposal = `${changesDir}/${dir}/proposal.md`;
    if (!ctx.io.exists(proposal)) continue;
    const binding = readBinding(ctx.io.readText(proposal));
    if (binding === null || binding.branch !== branch) continue;
    // base_sha is the exact fork point; base_branch is the readable fallback.
    return binding.baseSha !== '' ? binding.baseSha : binding.baseBranch;
  }
  return null;
}

// The merge base of `ref` and HEAD, or `ref` itself when no shared ancestor is
// reported (already a fork point, unrelated history, or a bare sha).
export function mergeBaseOrSelf(ctx: CliContext, ref: string): string {
  const base = ctx.git.runOpt(['merge-base', ref, 'HEAD']);
  return base !== null && base !== '' ? base : ref;
}

// The repository default branch, or null when nothing resolves.
function defaultBaseRef(ctx: CliContext): string | null {
  try {
    return defaultBranch(ctx.git);
  } catch {
    return null;
  }
}

// The root commit of the current branch: the last-resort baseline that cannot
// silently hide an earlier commit.
function rootCommit(ctx: CliContext): string | null {
  const root = ctx.git.runOpt(['rev-list', '--max-parents=0', 'HEAD']);
  if (root === null || root === '') return null;
  return root.split('\n')[0] ?? null;
}

/**
 * Resolve the baseline to diff HEAD against. Order: explicit --base, the bound
 * change's recorded fork point, the default branch, then the root commit. Only
 * a repository with no commits yields null (the caller then skips the diff).
 */
export function resolveBaseRef(ctx: CliContext, explicit?: string): string | null {
  if (explicit !== undefined && explicit.trim() !== '') {
    return mergeBaseOrSelf(ctx, explicit.trim());
  }
  const branch = currentBranch(ctx.git);
  const bound = boundBaseRef(ctx, branch);
  if (bound !== null) return mergeBaseOrSelf(ctx, bound);
  const def = defaultBaseRef(ctx);
  if (def !== null) return mergeBaseOrSelf(ctx, def);
  return rootCommit(ctx);
}
