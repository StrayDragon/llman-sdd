/**
 * Studio Web HTTP & SSE client strictly validated by shared Zod v4 contracts from @llman-sdd/core
 * (studio-web r144, r145). Carries X-Studio-Token, X-Studio-Client-Id (self-echo suppression),
 * and If-Match optimistic revision lock.
 */
import {
  bootstrapResponseSchema,
  exportProposalResponseSchema,
  previewDiffResponseSchema,
  projectTargetsResponseSchema,
  putStateResponseSchema,
  registerWorkspaceResponseSchema,
  syncApplyResponseSchema,
  syncPreviewResponseSchema,
  specDetailResponseSchema,
  studioSearchResponseSchema,
  studioSseEventSchema,
  viewsResponseSchema,
  workspacesResponseSchema,
  type BootstrapResponse,
  type EdgeBendOffset,
  type ExportProposalRequest,
  type ExportProposalResponse,
  type NodePosition,
  type PreviewDiffResponse,
  type ProjectTargetsResponse,
  type PutStateResponse,
  type RegisterWorkspaceResponse,
  type SyncApplyRequest,
  type SyncApplyResponse,
  type SyncPreviewResponse,
  type SpecDetailResponse,
  type StudioSearchResponse,
  type StudioSseEvent,
  type StudioStateDoc,
  type StudioViewsDoc,
  type ViewsResponse,
  type WorkspacesResponse,
} from '@llman-sdd/core/studio';

export class StudioConflictError extends Error {
  readonly currentRevision: number;
  readonly latestDoc: StudioStateDoc;

  constructor(message: string, currentRevision: number, latestDoc: StudioStateDoc) {
    super(message);
    this.name = 'StudioConflictError';
    this.currentRevision = currentRevision;
    this.latestDoc = latestDoc;
  }
}

export const STUDIO_CLIENT_ID = `studio-tab-${Math.random().toString(36).slice(2, 10)}`;

const STUDIO_TOKEN_STORAGE_KEY = 'llman-sdd-studio-token';

function readStoredStudioToken(): string {
  try {
    return globalThis.sessionStorage?.getItem(STUDIO_TOKEN_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

function storeStudioToken(token: string): void {
  try {
    globalThis.sessionStorage?.setItem(STUDIO_TOKEN_STORAGE_KEY, token);
  } catch {}
}

function consumeStudioTokenFromUrl(): string {
  try {
    const url = new URL(globalThis.location.href);
    const token = url.searchParams.get('auth');
    if (token === null || token === '') return '';
    url.searchParams.delete('auth');
    globalThis.history?.replaceState({}, '', url.toString());
    return token;
  } catch {
    return '';
  }
}

const urlStudioToken = consumeStudioTokenFromUrl();

export class StudioApiClient {
  private token = urlStudioToken !== '' ? urlStudioToken : readStoredStudioToken();

  setToken(token: string): void {
    this.token = token;
    storeStudioToken(token);
  }

  getToken(): string {
    return this.token;
  }

  private writeHeaders(): Record<string, string> {
    return {
      'content-type': 'application/json',
      'x-studio-token': this.token,
      'x-studio-client-id': STUDIO_CLIENT_ID,
    };
  }

  async fetchWorkspaces(): Promise<WorkspacesResponse> {
    const res = await fetch('/api/workspaces');
    if (!res.ok) throw new Error(`获取工作区列表失败（HTTP ${String(res.status)}）`);
    return workspacesResponseSchema.parse(await res.json());
  }

  async fetchProjectTargets(projectId: string): Promise<ProjectTargetsResponse> {
    const url = `/api/projects/${encodeURIComponent(projectId)}/targets`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`获取项目目标列表失败（HTTP ${String(res.status)}）`);
    return projectTargetsResponseSchema.parse(await res.json());
  }

  async registerWorkspace(directory: string): Promise<RegisterWorkspaceResponse> {
    const res = await fetch('/api/workspaces', {
      method: 'POST',
      headers: this.writeHeaders(),
      body: JSON.stringify({ directory }),
    });
    const json = (await res.json().catch(() => null)) as unknown;
    if (!res.ok) {
      const msg =
        json && typeof json === 'object' && 'error' in json && typeof json.error === 'string'
          ? json.error
          : `注册工作区失败（HTTP ${String(res.status)}）`;
      throw new Error(msg);
    }
    return registerWorkspaceResponseSchema.parse(json);
  }

  async removeProject(projectId: string): Promise<void> {
    const url = `/api/projects/${encodeURIComponent(projectId)}`;
    const res = await fetch(url, {
      method: 'DELETE',
      headers: this.writeHeaders(),
    });
    if (!res.ok) throw new Error(`移除项目失败（HTTP ${String(res.status)}）`);
  }

  async fetchBootstrap(wsKey?: string): Promise<BootstrapResponse> {
    const url = wsKey ? `/api/p/${encodeURIComponent(wsKey)}/bootstrap` : '/api/bootstrap';
    const res = await fetch(url);
    if (!res.ok) throw new Error(`获取工作区数据失败（HTTP ${String(res.status)}）`);
    const parsed = bootstrapResponseSchema.parse(await res.json());
    if (parsed.token !== undefined && this.token === '') {
      this.setToken(parsed.token);
    }
    return parsed;
  }

  async fetchSpecDetail(capId: string, wsKey?: string): Promise<SpecDetailResponse> {
    const url = wsKey
      ? `/api/p/${encodeURIComponent(wsKey)}/specs/${encodeURIComponent(capId)}`
      : `/api/specs/${encodeURIComponent(capId)}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`获取规格详情失败（HTTP ${String(res.status)}）`);
    return specDetailResponseSchema.parse(await res.json());
  }

  async putState(
    doc: StudioStateDoc,
    expectedRevision: number | undefined,
    wsKey?: string,
    opts?: { keepalive?: boolean },
  ): Promise<PutStateResponse> {
    const url = wsKey
      ? `/api/p/${encodeURIComponent(wsKey)}/states/${encodeURIComponent(doc.id)}`
      : `/api/states/${encodeURIComponent(doc.id)}`;
    const headers: Record<string, string> = this.writeHeaders();
    if (expectedRevision !== undefined) {
      headers['if-match'] = String(expectedRevision);
    }
    const res = await fetch(url, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ doc, expectedRevision }),
      keepalive: opts?.keepalive === true,
    });
    if (res.status === 409) {
      const body = (await res.json()) as {
        error?: string;
        userMessage?: string;
        currentRevision: number;
        latestDoc: StudioStateDoc;
      };
      throw new StudioConflictError(
        body.userMessage ?? '另一扇窗口刚保存了这份草稿',
        body.currentRevision,
        body.latestDoc,
      );
    }
    if (!res.ok) throw new Error(`保存画布状态失败（HTTP ${String(res.status)}）`);
    return putStateResponseSchema.parse(await res.json());
  }

  async putLayout(
    machineKey: string,
    positions: Record<string, NodePosition>,
    edgeBends?: Record<string, EdgeBendOffset>,
    wsKey?: string,
    opts?: { keepalive?: boolean },
  ): Promise<void> {
    const qs = wsKey ? `?wsKey=${encodeURIComponent(wsKey)}` : '';
    const res = await fetch(`/api/layouts/${encodeURIComponent(machineKey)}${qs}`, {
      method: 'PUT',
      headers: this.writeHeaders(),
      body: JSON.stringify({ positions, ...(edgeBends ? { edgeBends } : {}) }),
      keepalive: opts?.keepalive === true,
    });
    if (!res.ok) throw new Error(`保存画布布局失败（HTTP ${String(res.status)}）`);
  }

  async decideRevision(
    stateId: string,
    revId: string,
    action: 'accept' | 'reject',
    wsKey?: string,
  ): Promise<StudioStateDoc> {
    const qs = wsKey ? `?wsKey=${encodeURIComponent(wsKey)}` : '';
    const res = await fetch(
      `/api/states/${encodeURIComponent(stateId)}/revisions/${encodeURIComponent(revId)}/${action}${qs}`,
      { method: 'POST', headers: this.writeHeaders() },
    );
    if (!res.ok) throw new Error(`处理修订操作失败（HTTP ${String(res.status)}）`);
    const body = (await res.json()) as { doc: StudioStateDoc };
    return body.doc;
  }

  async syncPreview(stateId: string, wsKey?: string): Promise<SyncPreviewResponse> {
    const qs = wsKey ? `?wsKey=${encodeURIComponent(wsKey)}` : '';
    const res = await fetch(`/api/states/${encodeURIComponent(stateId)}/sync-preview${qs}`, {
      method: 'POST',
      headers: this.writeHeaders(),
    });
    if (!res.ok) throw new Error(`获取同步预览失败（HTTP ${String(res.status)}）`);
    return syncPreviewResponseSchema.parse(await res.json());
  }

  async syncApply(
    stateId: string,
    picks: SyncApplyRequest['picks'],
    wsKey?: string,
  ): Promise<SyncApplyResponse> {
    const qs = wsKey ? `?wsKey=${encodeURIComponent(wsKey)}` : '';
    const res = await fetch(`/api/states/${encodeURIComponent(stateId)}/sync-apply${qs}`, {
      method: 'POST',
      headers: this.writeHeaders(),
      body: JSON.stringify({ picks }),
    });
    if (!res.ok) throw new Error(`应用同步结果失败（HTTP ${String(res.status)}）`);
    return syncApplyResponseSchema.parse(await res.json());
  }

  async previewDiff(stateId: string, wsKey?: string): Promise<PreviewDiffResponse> {
    const qs = wsKey ? `?wsKey=${encodeURIComponent(wsKey)}` : '';
    const res = await fetch(`/api/states/${encodeURIComponent(stateId)}/preview-diff${qs}`, {
      method: 'POST',
      headers: this.writeHeaders(),
    });
    if (!res.ok) throw new Error(`预览差异失败（HTTP ${String(res.status)}）`);
    return previewDiffResponseSchema.parse(await res.json());
  }

  async exportProposal(
    stateId: string,
    input: ExportProposalRequest,
    wsKey?: string,
  ): Promise<ExportProposalResponse> {
    const qs = wsKey ? `?wsKey=${encodeURIComponent(wsKey)}` : '';
    const res = await fetch(`/api/states/${encodeURIComponent(stateId)}/export-proposal${qs}`, {
      method: 'POST',
      headers: this.writeHeaders(),
      body: JSON.stringify(input),
    });
    if (!res.ok) throw new Error(`导出提案失败（HTTP ${String(res.status)}）`);
    return exportProposalResponseSchema.parse(await res.json());
  }

  async fetchViews(wsKey?: string): Promise<ViewsResponse> {
    const url = wsKey ? `/api/p/${encodeURIComponent(wsKey)}/views` : '/api/views';
    const res = await fetch(url);
    if (!res.ok) throw new Error(`获取视图配置失败（HTTP ${String(res.status)}）`);
    return viewsResponseSchema.parse(await res.json());
  }

  async putViews(
    viewsDoc: StudioViewsDoc,
    wsKey?: string,
    opts?: { keepalive?: boolean },
  ): Promise<ViewsResponse> {
    const url = wsKey ? `/api/p/${encodeURIComponent(wsKey)}/views` : '/api/views';
    const res = await fetch(url, {
      method: 'PUT',
      headers: this.writeHeaders(),
      body: JSON.stringify({ viewsDoc }),
      keepalive: opts?.keepalive === true,
    });
    if (!res.ok) throw new Error(`保存视图配置失败（HTTP ${String(res.status)}）`);
    return viewsResponseSchema.parse(await res.json());
  }

  async searchWorkspace(
    query: string,
    opts?: { wsKey?: string; topK?: number },
  ): Promise<StudioSearchResponse> {
    const url = opts?.wsKey ? `/api/p/${encodeURIComponent(opts.wsKey)}/search` : '/api/search';
    const res = await fetch(url, {
      method: 'POST',
      headers: this.writeHeaders(),
      body: JSON.stringify({
        query,
        ...(opts?.topK ? { topK: opts.topK } : {}),
      }),
    });
    if (!res.ok) throw new Error(`搜索工作区失败（HTTP ${String(res.status)}）`);
    return studioSearchResponseSchema.parse(await res.json());
  }

  subscribeEvents(onEvent: (event: StudioSseEvent) => void): () => void {
    const es = new EventSource('/api/events');
    const handle = (ev: MessageEvent<string>): void => {
      try {
        const parsed = studioSseEventSchema.safeParse(JSON.parse(ev.data));
        if (!parsed.success) return;
        if (
          (parsed.data.type === 'state-updated' || parsed.data.type === 'views-updated') &&
          parsed.data.originClientId === STUDIO_CLIENT_ID
        ) {
          return;
        }
        onEvent(parsed.data);
      } catch {}
    };
    es.addEventListener('state-updated', handle as EventListener);
    es.addEventListener('views-updated', handle as EventListener);
    es.addEventListener('specs-changed', handle as EventListener);
    es.addEventListener('git-head-changed', handle as EventListener);
    es.addEventListener('workspaces-updated', handle as EventListener);
    return () => es.close();
  }
}

export const studioApi = new StudioApiClient();
