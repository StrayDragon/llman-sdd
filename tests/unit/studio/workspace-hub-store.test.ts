import { afterEach, describe, expect, test } from 'bun:test';

import {
  createStudioStateDoc,
  defaultStudioViewsDoc,
  type StudioProjectSummary,
  type WorkspaceItem,
} from '@llman-sdd/core';

import { useStudioStore } from '../../../apps/studio/src/store/studioStore.ts';

const initialState = useStudioStore.getState();

function workspace(wsKey: string, overrides: Partial<WorkspaceItem> = {}): WorkspaceItem {
  return {
    wsKey,
    repo: 'repo',
    branch: 'main',
    worktreePath: '/repos/repo',
    instanceRoot: '/repos/repo',
    instanceRel: '.',
    protected: true,
    specCount: 2,
    ...overrides,
  };
}

function project(overrides: Partial<StudioProjectSummary> = {}): StudioProjectSummary {
  return {
    projectId: 'project-a',
    name: 'repo',
    repoRoot: '/repos/repo',
    lastOpenedAt: '2026-12-21T00:00:00.000Z',
    missing: false,
    active: true,
    ...overrides,
  };
}

function stateDoc() {
  return createStudioStateDoc({
    id: 'ws-test',
    title: 'Test',
    drafts: [],
    createdAt: '2026-12-21T00:00:00.000Z',
  });
}

function bootstrapFixture(ws: WorkspaceItem) {
  const doc = stateDoc();
  return {
    workspace: ws,
    demoMode: false,
    activeStateId: doc.id,
    stateDoc: doc,
    specs: [],
    edges: [],
    staleFiles: [],
    peerWorktrees: [],
    graphMermaid: 'flowchart TD\n',
    theorems: [],
    theoremProtectionSummary: {
      stateCode: 'S0_ABSENT',
      total: 0,
      strongLocked: 0,
      weakLocked: 0,
      unlocked: 0,
    },
    changeScope: {
      active: false,
      branch: null,
      baseBranch: null,
      mergeBaseSha: null,
      boundChangeId: null,
      boundChangeTitle: null,
      touchedSpecs: [],
    },
  };
}

function installFetchMock(
  handler: (url: string, init?: RequestInit) => Response | Promise<Response>,
): { calls: Array<{ url: string; method: string }>; restore: () => void } {
  const original = globalThis.fetch;
  const calls: Array<{ url: string; method: string }> = [];
  const mock = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, method: init?.method ?? 'GET' });
    return handler(url, init);
  };
  Object.defineProperty(globalThis, 'fetch', {
    value: mock,
    configurable: true,
    writable: true,
  });
  return {
    calls,
    restore: () => {
      Object.defineProperty(globalThis, 'fetch', {
        value: original,
        configurable: true,
        writable: true,
      });
    },
  };
}

function installWindowMock(initialPath: string): {
  location: { pathname: string; search: string; hash: string; href: string };
  replaced: Array<string>;
  pushed: Array<string>;
  restore: () => void;
} {
  const replaced: Array<string> = [];
  const pushed: Array<string> = [];
  const initial = new URL(initialPath, 'http://127.0.0.1:4710');
  const location = {
    pathname: initial.pathname,
    search: initial.search,
    hash: initial.hash,
    href: initial.href,
  };
  const applyUrl = (url: string): void => {
    const next = new URL(url, 'http://127.0.0.1:4710');
    location.pathname = next.pathname;
    location.search = next.search;
    location.hash = next.hash;
    location.href = next.href;
  };
  const fakeWindow = {
    location,
    history: {
      replaceState: (_state: unknown, _title: string, url: string) => {
        replaced.push(url);
        applyUrl(url);
      },
      pushState: (_state: unknown, _title: string, url: string) => {
        pushed.push(url);
        applyUrl(url);
      },
    },
  };
  Object.defineProperty(globalThis, 'window', {
    value: fakeWindow,
    configurable: true,
    writable: true,
  });
  return {
    location,
    replaced,
    pushed,
    restore: () => {
      Object.defineProperty(globalThis, 'window', {
        value: undefined,
        configurable: true,
        writable: true,
      });
    },
  };
}

describe('studio global workspace store routing and lifecycle (r226)', () => {
  afterEach(() => {
    useStudioStore.setState(initialState, true);
  });

  test('popstate flushes pending state first and restores URL when the save fails', async () => {
    const fakeWindow = installWindowMock('/p/ws-b');
    const fetchMock = installFetchMock(() => new Response('save failed', { status: 500 }));
    try {
      const wsA = workspace('ws-a');
      const doc = stateDoc();
      useStudioStore.setState({
        homeMode: false,
        loading: false,
        error: null,
        toastMsg: null,
        activeWorkspace: wsA,
        stateDoc: doc,
        syncedRevision: 0,
        stateEditSeq: 1,
        dirtyState: true,
        dirtyLayoutKeys: new Set(),
        dirtyViews: false,
        viewsDoc: defaultStudioViewsDoc(),
        saveStatus: 'saving',
        simSession: null,
        worldlineOpen: false,
      });
      await useStudioStore.getState().applyBrowserLocation('ws-b');
      expect(fetchMock.calls).toEqual([{ url: '/api/p/ws-a/states/ws-test', method: 'PUT' }]);
      expect(useStudioStore.getState().activeWorkspace?.wsKey).toBe('ws-a');
      expect(useStudioStore.getState().homeMode).toBe(false);
      expect(useStudioStore.getState().toastMsg).toContain('未保存改动');
      expect(fakeWindow.replaced).toEqual(['/p/ws-a']);
    } finally {
      fetchMock.restore();
      fakeWindow.restore();
    }
  });

  test('popstate failure restores the original URL including query and hash', async () => {
    const originalUrl = '/p/ws-a?kind=machine&target=t1#focus=machine%3At1%3As1';
    const fakeWindow = installWindowMock(originalUrl);
    const wsA = workspace('ws-a');
    const fetchMock = installFetchMock((url, init) => {
      if (url === '/api/p/ws-a/bootstrap') {
        return new Response(JSON.stringify(bootstrapFixture(wsA)), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url === '/api/workspaces') {
        return new Response(
          JSON.stringify({
            activeWsKey: 'ws-a',
            workspaces: [wsA],
            projects: [project({ active: true, targets: [wsA] })],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url === '/api/p/ws-a/views') {
        return new Response('not found', { status: 404 });
      }
      if (init?.method === 'PUT' && url === '/api/p/ws-a/states/ws-test') {
        return new Response('save failed', { status: 500 });
      }
      throw new Error(`unexpected fetch: ${init?.method ?? 'GET'} ${url}`);
    });
    try {
      await useStudioStore.getState().init('ws-a');
      useStudioStore.setState({
        dirtyState: true,
        stateEditSeq: 1,
        syncedRevision: 0,
        dirtyLayoutKeys: new Set(),
        dirtyViews: false,
        saveStatus: 'saving',
      });
      fakeWindow.location.pathname = '/p/ws-b';
      fakeWindow.location.search = '';
      fakeWindow.location.hash = '';
      const ok = await useStudioStore.getState().applyBrowserLocation('ws-b');
      expect(ok).toBe(false);
      expect(fakeWindow.replaced).toEqual([originalUrl]);
      expect(fakeWindow.location.pathname).toBe('/p/ws-a');
      expect(fakeWindow.location.search).toBe('?kind=machine&target=t1');
      expect(fakeWindow.location.hash).toBe('#focus=machine%3At1%3As1');
    } finally {
      fetchMock.restore();
      fakeWindow.restore();
    }
  });

  test('removing an active recent project flushes before DELETE and then enters global home', async () => {
    const fakeWindow = installWindowMock('/p/ws-a');
    const wsA = workspace('ws-a');
    const fetchMock = installFetchMock((url, init) => {
      if (init?.method === 'PUT' && url === '/api/p/ws-a/states/ws-test') {
        return new Response(
          JSON.stringify({
            ok: true,
            revision: 2,
            updatedAt: '2026-12-21T00:01:00.000Z',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (init?.method === 'DELETE' && url === '/api/projects/project-a') {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (url === '/api/workspaces') {
        return new Response(JSON.stringify({ activeWsKey: null, workspaces: [], projects: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      throw new Error(`unexpected fetch: ${init?.method ?? 'GET'} ${url}`);
    });
    try {
      useStudioStore.setState({
        homeMode: false,
        loading: false,
        error: null,
        toastMsg: null,
        activeWorkspace: wsA,
        workspaces: [wsA],
        projects: [project({ targets: [wsA] })],
        projectTargetsById: { 'project-a': [wsA] },
        stateDoc: stateDoc(),
        syncedRevision: 0,
        stateEditSeq: 1,
        dirtyState: true,
        dirtyLayoutKeys: new Set(),
        dirtyViews: false,
        viewsDoc: defaultStudioViewsDoc(),
        saveStatus: 'saving',
        simSession: null,
        worldlineOpen: false,
      });
      await useStudioStore.getState().removeRecentProject('project-a');
      const putIndex = fetchMock.calls.findIndex((c) => c.method === 'PUT');
      const deleteIndex = fetchMock.calls.findIndex((c) => c.method === 'DELETE');
      expect(putIndex).toBeGreaterThanOrEqual(0);
      expect(deleteIndex).toBeGreaterThan(putIndex);
      expect(fetchMock.calls.filter((c) => c.url === '/api/workspaces').length).toBeGreaterThan(0);
      expect(useStudioStore.getState().homeMode).toBe(true);
      expect(useStudioStore.getState().activeWorkspace).toBeNull();
      expect(useStudioStore.getState().projects).toEqual([]);
      expect(fakeWindow.pushed).toEqual(['/']);
    } finally {
      fetchMock.restore();
      fakeWindow.restore();
    }
  });

  test('removing an active project aborts without DELETE when the save barrier fails', async () => {
    const fakeWindow = installWindowMock('/p/ws-a');
    const wsA = workspace('ws-a');
    const fetchMock = installFetchMock(() => new Response('save failed', { status: 500 }));
    try {
      useStudioStore.setState({
        homeMode: false,
        loading: false,
        error: null,
        toastMsg: null,
        activeWorkspace: wsA,
        workspaces: [wsA],
        projects: [project({ targets: [wsA] })],
        projectTargetsById: { 'project-a': [wsA] },
        stateDoc: stateDoc(),
        syncedRevision: 0,
        stateEditSeq: 1,
        dirtyState: true,
        dirtyLayoutKeys: new Set(),
        dirtyViews: false,
        viewsDoc: defaultStudioViewsDoc(),
        saveStatus: 'saving',
        simSession: null,
        worldlineOpen: false,
      });
      await useStudioStore.getState().removeRecentProject('project-a');
      expect(fetchMock.calls.some((c) => c.method === 'DELETE')).toBe(false);
      expect(useStudioStore.getState().projects.map((p) => p.projectId)).toEqual(['project-a']);
      expect(useStudioStore.getState().activeWorkspace?.wsKey).toBe('ws-a');
      expect(useStudioStore.getState().toastMsg).toContain('再移除');
      expect(fakeWindow.pushed).toEqual([]);
    } finally {
      fetchMock.restore();
      fakeWindow.restore();
    }
  });

  test('refreshWorkspacesOnly updates project summaries without touching the active canvas', async () => {
    const wsA = workspace('ws-a');
    const fetchMock = installFetchMock((url) => {
      if (url !== '/api/workspaces') throw new Error(`unexpected fetch: ${url}`);
      return new Response(
        JSON.stringify({
          activeWsKey: 'ws-a',
          workspaces: [wsA],
          projects: [project({ targets: [wsA] })],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    try {
      const doc = stateDoc();
      useStudioStore.setState({
        homeMode: false,
        activeWorkspace: wsA,
        stateDoc: doc,
        projects: [],
        projectTargetsById: {},
      });
      await useStudioStore.getState().refreshWorkspacesOnly();
      expect(useStudioStore.getState().projects).toHaveLength(1);
      expect(useStudioStore.getState().projectTargetsById['project-a']).toHaveLength(1);
      expect(useStudioStore.getState().activeWorkspace?.wsKey).toBe('ws-a');
      expect(useStudioStore.getState().stateDoc).toEqual(doc);
    } finally {
      fetchMock.restore();
    }
  });

  test('loadProjectTargets stores lazy targets and updates the project summary', async () => {
    const target = workspace('repo@feat@sub-llmanspec', {
      branch: 'feat',
      instanceRel: 'sub-llmanspec',
      instanceRoot: '/repos/repo/sub-llmanspec',
    });
    const fetchMock = installFetchMock((url) => {
      if (url !== '/api/projects/project-a/targets') throw new Error(`unexpected fetch: ${url}`);
      return new Response(
        JSON.stringify({
          projectId: 'project-a',
          name: 'repo',
          repoRoot: '/repos/repo',
          missing: false,
          targets: [target],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    try {
      useStudioStore.setState({
        projects: [project({ targets: undefined })],
        projectTargetsById: {},
        projectTargetsLoadingId: null,
      });
      const targets = await useStudioStore.getState().loadProjectTargets('project-a');
      expect(targets).toEqual([target]);
      expect(useStudioStore.getState().projectTargetsById['project-a']).toEqual([target]);
      expect(useStudioStore.getState().projects[0]?.targets).toEqual([target]);
      expect(useStudioStore.getState().projectTargetsLoadingId).toBeNull();
    } finally {
      fetchMock.restore();
    }
  });

  test('registerAndSwitchWorkspace flushes before POST and aborts when save fails', async () => {
    const fakeWindow = installWindowMock('/p/ws-a');
    const wsA = workspace('ws-a');
    const fetchMock = installFetchMock(() => new Response('save failed', { status: 500 }));
    try {
      useStudioStore.setState({
        homeMode: false,
        loading: false,
        error: null,
        toastMsg: null,
        activeWorkspace: wsA,
        stateDoc: stateDoc(),
        syncedRevision: 0,
        stateEditSeq: 1,
        dirtyState: true,
        dirtyLayoutKeys: new Set(),
        dirtyViews: false,
        viewsDoc: defaultStudioViewsDoc(),
        saveStatus: 'saving',
        simSession: null,
        worldlineOpen: false,
      });
      const result = await useStudioStore
        .getState()
        .registerAndSwitchWorkspace('/repos/new-workspace');
      expect(result.ok).toBe(false);
      expect(result.error).toContain('未保存改动');
      expect(fetchMock.calls.some((c) => c.method === 'POST')).toBe(false);
      expect(useStudioStore.getState().activeWorkspace?.wsKey).toBe('ws-a');
      expect(fakeWindow.pushed).toEqual([]);
    } finally {
      fetchMock.restore();
      fakeWindow.restore();
    }
  });

  test('registerAndSwitchWorkspace orders save, register, then route load and reports success', async () => {
    const fakeWindow = installWindowMock('/p/ws-a');
    const wsA = workspace('ws-a');
    const wsB = workspace('ws-b');
    const fetchMock = installFetchMock((url, init) => {
      if (init?.method === 'PUT' && url === '/api/p/ws-a/states/ws-test') {
        return new Response(
          JSON.stringify({
            ok: true,
            revision: 2,
            updatedAt: '2026-12-21T00:01:00.000Z',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (init?.method === 'POST' && url === '/api/workspaces') {
        return new Response(JSON.stringify({ activeWsKey: 'ws-b', workspace: wsB }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url === '/api/p/ws-b/bootstrap') {
        return new Response(JSON.stringify(bootstrapFixture(wsB)), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url === '/api/workspaces') {
        return new Response(
          JSON.stringify({
            activeWsKey: 'ws-b',
            workspaces: [wsA, wsB],
            projects: [project({ projectId: 'project-b', active: true, targets: [wsB] })],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url === '/api/p/ws-b/views') {
        return new Response('not found', { status: 404 });
      }
      throw new Error(`unexpected fetch: ${init?.method ?? 'GET'} ${url}`);
    });
    try {
      useStudioStore.setState({
        homeMode: false,
        loading: false,
        error: null,
        toastMsg: null,
        activeWorkspace: wsA,
        workspaces: [wsA],
        projects: [],
        projectTargetsById: {},
        stateDoc: stateDoc(),
        syncedRevision: 0,
        stateEditSeq: 1,
        dirtyState: true,
        dirtyLayoutKeys: new Set(),
        dirtyViews: false,
        viewsDoc: defaultStudioViewsDoc(),
        saveStatus: 'saving',
        simSession: null,
        worldlineOpen: false,
      });
      const result = await useStudioStore
        .getState()
        .registerAndSwitchWorkspace('/repos/new-workspace');
      expect(result.ok).toBe(true);
      const putIndex = fetchMock.calls.findIndex((c) => c.method === 'PUT');
      const postIndex = fetchMock.calls.findIndex((c) => c.method === 'POST');
      expect(putIndex).toBeGreaterThanOrEqual(0);
      expect(postIndex).toBeGreaterThan(putIndex);
      expect(useStudioStore.getState().activeWorkspace?.wsKey).toBe('ws-b');
      expect(fakeWindow.pushed).toEqual(['/p/ws-b']);
    } finally {
      fetchMock.restore();
      fakeWindow.restore();
    }
  });

  test('registerAndSwitchWorkspace reports failure when the new workspace route cannot load', async () => {
    const fakeWindow = installWindowMock('/p/ws-a');
    const wsA = workspace('ws-a');
    const wsB = workspace('ws-b');
    const fetchMock = installFetchMock((url, init) => {
      if (init?.method === 'POST' && url === '/api/workspaces') {
        return new Response(JSON.stringify({ activeWsKey: 'ws-b', workspace: wsB }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url === '/api/p/ws-b/bootstrap') {
        return new Response('load failed', { status: 500 });
      }
      throw new Error(`unexpected fetch: ${init?.method ?? 'GET'} ${url}`);
    });
    try {
      useStudioStore.setState({
        homeMode: false,
        loading: false,
        error: null,
        toastMsg: null,
        activeWorkspace: wsA,
        stateDoc: stateDoc(),
        dirtyState: false,
        dirtyLayoutKeys: new Set(),
        dirtyViews: false,
        viewsDoc: defaultStudioViewsDoc(),
        simSession: null,
        worldlineOpen: false,
      });
      const result = await useStudioStore
        .getState()
        .registerAndSwitchWorkspace('/repos/new-workspace');
      expect(result.ok).toBe(false);
      expect(result.error).toBeTruthy();
      expect(useStudioStore.getState().activeWorkspace?.wsKey).toBe('ws-a');
      expect(useStudioStore.getState().error).toBeTruthy();
    } finally {
      fetchMock.restore();
      fakeWindow.restore();
    }
  });
});
