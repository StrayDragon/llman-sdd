import { describe, expect, test } from 'bun:test';

import {
  computeProjectId,
  emptyRecentWorkspacesFile,
  extractProjectName,
  normalizeRecentWorkspacePath,
  recentWorkspacesFileSchema,
  removeRecentWorkspace,
  upsertRecentWorkspace,
} from '@llman-sdd/core';

describe('studio recent workspaces pure registry (r226)', () => {
  test('normalizes trailing slashes and extracts deterministic project name and id', () => {
    expect(normalizeRecentWorkspacePath('/tmp/repos/demo///')).toBe('/tmp/repos/demo');
    expect(normalizeRecentWorkspacePath('/')).toBe('/');
    expect(extractProjectName('/tmp/repos/demo/')).toBe('demo');
    expect(computeProjectId('/tmp/repos/demo')).toBe(computeProjectId('/tmp/repos/demo/'));
    expect(computeProjectId('/tmp/a/demo')).not.toBe(computeProjectId('/tmp/b/demo'));
  });

  test('upserts idempotently, sorts by most recent timestamp, and enforces cap', () => {
    const empty = emptyRecentWorkspacesFile();
    expect(recentWorkspacesFileSchema.parse(empty).recent).toEqual([]);

    let list = upsertRecentWorkspace([], '/repos/alpha/', '2026-12-21T01:00:00.000Z', 3);
    list = upsertRecentWorkspace(list, '/repos/beta', '2026-12-21T02:00:00.000Z', 3);
    list = upsertRecentWorkspace(list, '/repos/gamma', '2026-12-21T03:00:00.000Z', 3);
    list = upsertRecentWorkspace(list, '/repos/alpha', '2026-12-21T04:00:00.000Z', 3);

    expect(list.map((e) => e.path)).toEqual(['/repos/alpha', '/repos/gamma', '/repos/beta']);

    list = upsertRecentWorkspace(list, '/repos/delta', '2026-12-21T05:00:00.000Z', 3);
    expect(list.map((e) => e.path)).toEqual(['/repos/delta', '/repos/alpha', '/repos/gamma']);
  });

  test('removes by normalized path or computed projectId', () => {
    const entries = [
      { path: '/repos/alpha', lastOpenedAt: '2026-12-21T02:00:00.000Z' },
      { path: '/repos/beta', lastOpenedAt: '2026-12-21T01:00:00.000Z' },
    ];
    expect(removeRecentWorkspace(entries, '/repos/alpha/').map((e) => e.path)).toEqual([
      '/repos/beta',
    ]);
    const betaId = computeProjectId('/repos/beta');
    expect(removeRecentWorkspace(entries, betaId).map((e) => e.path)).toEqual(['/repos/alpha']);
  });
});
