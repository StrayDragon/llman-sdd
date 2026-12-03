import { currentBranch, defaultBranch, readBinding } from '@llman-sdd/core';

import type { CliContext } from '../cli-shared.ts';

function boundBaseRef(ctx: CliContext, branch: string | null): string | null {
  if (branch === null) return null;
  const changesDir = 'llmanspec/changes';
  if (!ctx.io.exists(changesDir)) return null;
  for (const dir of ctx.io.listDir(changesDir)) {
    const proposal = `${changesDir}/${dir}/proposal.md`;
    if (!ctx.io.exists(proposal)) continue;
    const binding = readBinding(ctx.io.readText(proposal));
    if (binding === null || binding.branch !== branch) continue;
    return binding.baseSha !== '' ? binding.baseSha : binding.baseBranch;
  }
  return null;
}

export function mergeBaseOrSelf(ctx: CliContext, ref: string): string {
  const base = ctx.git.runOpt(['merge-base', ref, 'HEAD']);
  return base !== null && base !== '' ? base : ref;
}

function defaultBaseRef(ctx: CliContext): string | null {
  try {
    return defaultBranch(ctx.git);
  } catch {
    return null;
  }
}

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
