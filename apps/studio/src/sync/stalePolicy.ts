/**
 * Single-user stale-hash policy (studio-web r185).
 * pageCanvasEdited is this page load only; never persisted.
 */
export type StaleHashPolicy = 'silent-hash' | 'take-file' | 'conflict-dock';

export function staleHashPolicy(
  pageCanvasEdited: boolean,
  hasSemanticDiff: boolean,
): StaleHashPolicy {
  if (!hasSemanticDiff) return 'silent-hash';
  return pageCanvasEdited ? 'conflict-dock' : 'take-file';
}

/** Same source files still stale after an auto apply — do not take-file again. */
export function staleGenerationKey(files: readonly string[]): string {
  return [...files].sort().join('\n');
}

export function alreadyResolvedStaleGeneration(
  resolvedKey: string | null,
  files: readonly string[],
): boolean {
  return resolvedKey !== null && resolvedKey === staleGenerationKey(files);
}

/** Conflict dock is the r165 cell only. leftover staleFiles must not flash the banner. */
export function conflictDockOpen(syncItemCount: number): boolean {
  return syncItemCount > 0;
}
