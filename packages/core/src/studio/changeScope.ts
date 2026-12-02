/**
 * Browser-safe pure helpers for Studio change-scoped spec view (studio-web r199, r200).
 * Strictly zero I/O and zero wall-clock calls.
 */
import type { StudioChangeScope } from './contracts.ts';

export type StudioScopeViewMode = 'changed' | 'all';

export interface ChangeScopeActivationInput {
  isDefaultBranch: boolean;
  hasCommittedSpecDiff: boolean;
  hasUncommittedSpecDiff: boolean;
}

export interface ChangeScopeActivationDecision {
  active: boolean;
  defaultViewMode: StudioScopeViewMode;
}

export const EMPTY_CHANGE_SCOPE: StudioChangeScope = {
  active: false,
  branch: null,
  baseBranch: null,
  mergeBaseSha: null,
  boundChangeId: null,
  boundChangeTitle: null,
  touchedSpecs: [],
};

/**
 * Pure decision table for `studio-web` r199 ("变更视图激活判定"):
 * - Default branch + no uncommitted diff -> inactive, all specs
 * - Default branch + uncommitted diff -> active, changed view
 * - Feature branch + no diffs -> active, all specs (with gentle empty-diff notice)
 * - Feature branch + any committed/uncommitted diff -> active, changed view
 */
export function resolveChangeScopeActivation(
  input: ChangeScopeActivationInput,
): ChangeScopeActivationDecision {
  const hasAnyDiff = input.hasCommittedSpecDiff || input.hasUncommittedSpecDiff;
  if (input.isDefaultBranch) {
    return input.hasUncommittedSpecDiff
      ? { active: true, defaultViewMode: 'changed' }
      : { active: false, defaultViewMode: 'all' };
  }
  return {
    active: true,
    defaultViewMode: hasAnyDiff ? 'changed' : 'all',
  };
}
