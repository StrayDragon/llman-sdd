import { describe, expect, test } from 'bun:test';

import type { StudioProjectSummary, WorkspaceItem } from '@llman-sdd/core/studio';

import {
  filterProjectsByQuery,
  filterTargetsByQuery,
  matchesWorkspaceQuery,
  selectProjectsNeedingTargetLoad,
} from '../../../apps/studio/src/components/workspaceSwitcherModel.ts';

function target(overrides: Partial<WorkspaceItem> = {}): WorkspaceItem {
  return {
    wsKey: 'repo@feature-x@root',
    repo: 'repo',
    branch: 'feature-x',
    worktreePath: '/repos/repo',
    instanceRoot: '/repos/repo',
    instanceRel: '.',
    protected: false,
    specCount: 3,
    ...overrides,
  };
}

function project(overrides: Partial<StudioProjectSummary> = {}): StudioProjectSummary {
  return {
    projectId: 'repo-project',
    name: 'repo',
    repoRoot: '/repos/repo',
    lastOpenedAt: '2026-12-21T00:00:00.000Z',
    missing: false,
    active: false,
    ...overrides,
  };
}

describe('studio workspace switcher model (r226)', () => {
  test('matches targets by branch, worktree path, instance root, instanceRel and wsKey', () => {
    const item = target({
      branch: 'feat/auth',
      worktreePath: '/repos/repo-worktrees/auth',
      instanceRoot: '/repos/repo-worktrees/auth/packages/api',
      instanceRel: 'packages/api',
    });
    expect(matchesWorkspaceQuery(item, 'auth')).toBe(true);
    expect(matchesWorkspaceQuery(item, 'packages/api')).toBe(true);
    expect(matchesWorkspaceQuery(item, 'worktrees')).toBe(true);
    expect(matchesWorkspaceQuery(item, 'repo@feat')).toBe(true);
    expect(matchesWorkspaceQuery(item, 'missing')).toBe(false);
  });

  test('filters projects by unloaded targets supplied through the lazy target map', () => {
    const projects = [project()];
    const loaded: Record<string, WorkspaceItem[]> = {
      'repo-project': [
        target(),
        target({
          wsKey: 'repo@feat-auth@packages/api',
          branch: 'feat/auth',
          worktreePath: '/repos/repo-worktrees/auth',
          instanceRoot: '/repos/repo-worktrees/auth/packages/api',
          instanceRel: 'packages/api',
        }),
      ],
    };
    const filtered = filterProjectsByQuery(
      projects,
      'packages/api',
      (p) => loaded[p.projectId] ?? [],
    );
    expect(filtered.map((p) => p.projectId)).toEqual(['repo-project']);
    expect(
      filterProjectsByQuery(projects, 'feat/auth', (p) => loaded[p.projectId] ?? []),
    ).toHaveLength(1);
    expect(filterProjectsByQuery(projects, 'missing', (p) => loaded[p.projectId] ?? [])).toEqual(
      [],
    );
  });

  test('targets filter matches branch or subdirectory and keeps all targets for project matches', () => {
    const owner = project();
    const targets = [
      target(),
      target({
        wsKey: 'repo@main@sub-llmanspec',
        branch: 'main',
        instanceRoot: '/repos/repo/sub-llmanspec',
        instanceRel: 'sub-llmanspec',
      }),
    ];
    expect(filterTargetsByQuery(owner, targets, 'sub-llmanspec').map((t) => t.wsKey)).toEqual([
      'repo@main@sub-llmanspec',
    ]);
    expect(filterTargetsByQuery(owner, targets, 'repo')).toHaveLength(2);
    expect(filterTargetsByQuery(owner, targets, 'missing')).toEqual([]);
  });

  test('selects only unloaded projects when a search query is present', () => {
    const projects = [
      project(),
      project({ projectId: 'loaded-project', targets: [target()] }),
      project({ projectId: 'missing-project', missing: true }),
    ];
    expect(selectProjectsNeedingTargetLoad(projects, {}, 'auth')).toEqual(['repo-project']);
    expect(
      selectProjectsNeedingTargetLoad(projects, { 'repo-project': [target()] }, 'auth'),
    ).toEqual([]);
    expect(selectProjectsNeedingTargetLoad(projects, {}, '')).toEqual([]);
  });
});
