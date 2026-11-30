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
