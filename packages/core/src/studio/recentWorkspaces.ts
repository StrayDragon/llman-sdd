/**
 * Pure domain helpers for Studio recent workspaces registry (~/.llman-sdd/studio-workspaces.json, r226).
 * Strictly zero I/O, zero node:* imports, and zero wall-clock calls so both CLI Hub and Studio Web
 * can share deterministic path normalization, project IDs, and LRU upsert/remove logic.
 */
import type { RecentWorkspaceEntry, RecentWorkspacesFile } from './contracts.ts';

export const DEFAULT_MAX_RECENT_WORKSPACES = 30;

export function normalizeRecentWorkspacePath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (trimmed === '' || trimmed === '/' || trimmed === '\\') return trimmed;
  if (/^[A-Za-z]:[\\/]+$/u.test(trimmed)) {
    return trimmed.slice(0, 3);
  }
  return trimmed.replace(/[\\/]+$/u, '');
}

export function extractProjectName(normalizedPath: string): string {
  const clean = normalizeRecentWorkspacePath(normalizedPath);
  const segments = clean.split(/[\\/]+/u).filter((s) => s.length > 0);
  return segments.at(-1) ?? (clean || 'workspace');
}

function fnv1a32(text: string, seed: number): string {
  let hash = seed >>> 0;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/**
 * Deterministic, URL-safe project identifier derived from a normalized repository/instance root path.
 */
export function computeProjectId(rawPath: string): string {
  const normalized = normalizeRecentWorkspacePath(rawPath);
  const name = extractProjectName(normalized);
  const slug =
    name
      .toLowerCase()
      .replaceAll(/[^a-z0-9_-]+/gu, '-')
      .replace(/^-+|-+$/gu, '')
      .slice(0, 24) || 'project';
  const hash = fnv1a32(normalized, 0x811c9dc5);
  return `${slug}-${hash}`;
}

export function sortRecentWorkspaces(
  entries: readonly RecentWorkspaceEntry[],
): RecentWorkspaceEntry[] {
  return [...entries].sort((a, b) => {
    const cmp = b.lastOpenedAt.localeCompare(a.lastOpenedAt);
    if (cmp !== 0) return cmp;
    return a.path.localeCompare(b.path);
  });
}

export function upsertRecentWorkspace(
  entries: readonly RecentWorkspaceEntry[],
  rawPath: string,
  nowIso: string,
  maxEntries = DEFAULT_MAX_RECENT_WORKSPACES,
): RecentWorkspaceEntry[] {
  const normalized = normalizeRecentWorkspacePath(rawPath);
  if (normalized === '') return sortRecentWorkspaces(entries);
  const deduped = new Map<string, RecentWorkspaceEntry>();
  for (const entry of entries) {
    const key = normalizeRecentWorkspacePath(entry.path);
    if (key === '' || key === normalized) continue;
    const prev = deduped.get(key);
    if (!prev || entry.lastOpenedAt > prev.lastOpenedAt) {
      deduped.set(key, { path: key, lastOpenedAt: entry.lastOpenedAt });
    }
  }
  deduped.set(normalized, { path: normalized, lastOpenedAt: nowIso });
  const limit = Math.max(1, maxEntries);
  return sortRecentWorkspaces([...deduped.values()]).slice(0, limit);
}

export function removeRecentWorkspace(
  entries: readonly RecentWorkspaceEntry[],
  pathOrProjectId: string,
): RecentWorkspaceEntry[] {
  const target = pathOrProjectId.trim();
  const normalizedTarget = normalizeRecentWorkspacePath(target);
  return sortRecentWorkspaces(
    entries.filter((entry) => {
      const normalized = normalizeRecentWorkspacePath(entry.path);
      return normalized !== normalizedTarget && computeProjectId(normalized) !== target;
    }),
  );
}

export function emptyRecentWorkspacesFile(): RecentWorkspacesFile {
  return { recent: [] };
}
