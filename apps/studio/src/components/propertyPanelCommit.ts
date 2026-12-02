/** Pure draft-to-patch helpers for the Studio property panel (studio-web r196). */

export const NODE_TEXT_FIELDS = ['summary', 'bind', 'done'] as const;
export const EDGE_TEXT_FIELDS = ['event', 'condition', 'verify', 'action', 'meta'] as const;

export type NodeTextField = (typeof NODE_TEXT_FIELDS)[number];
export type EdgeTextField = (typeof EDGE_TEXT_FIELDS)[number];

/** Trim a field draft the same way the store writes it back; empty event falls back to 流转. */
export function normalizeMetaDraftValue(field: string, raw: string): string | undefined {
  const trimmed = raw.trim();
  if (field === 'event') return trimmed || '流转';
  return trimmed === '' ? undefined : trimmed;
}

export function buildMetaPatch(
  fields: readonly string[],
  draft: Readonly<Record<string, string>>,
): Record<string, string | undefined> {
  const patch: Record<string, string | undefined> = {};
  for (const field of fields) patch[field] = normalizeMetaDraftValue(field, draft[field] ?? '');
  return patch;
}

/** True when every patch key already equals the live IR value (no worldline commit needed). */
export function isMetaPatchNoop(
  current: Readonly<Record<string, string | undefined>>,
  patch: Readonly<Record<string, string | undefined>>,
): boolean {
  const keys = Object.keys(patch);
  if (keys.length === 0) return true;
  return keys.every((key) => (current[key] ?? '') === (patch[key] ?? ''));
}
