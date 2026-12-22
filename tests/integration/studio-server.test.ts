import { afterEach, describe, expect, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  bootstrapResponseSchema,
  healthResponseSchema,
  projectTargetsResponseSchema,
  putStateResponseSchema,
  recentWorkspacesFileSchema,
  specDetailResponseSchema,
  workspacesResponseSchema,
  type StudioStateDoc,
} from '@llman-sdd/core';

import {
  registerWorkspaceOnLiveHub,
  resolveLiveHub,
  writeHubInfoFile,
} from '../../apps/cli/src/studio-server/hub.ts';
import { createStudioHubApp, startStudioHub } from '../../apps/cli/src/studio-server/server.ts';
import {
  loadStudioAsset,
  parseEmbeddedStudioAssets,
  renderSpaHtmlWithFocus,
  resetEmbeddedStudioAssetsCache,
} from '../../apps/cli/src/studio-server/static.ts';

const SAMPLE_SPEC = `# language: zh-CN
# purpose: 验证订单状态流转与决策规则

功能: order-flow

  @req:r1
  规则: 订单状态机
    订单 MUST 按合法状态流转。

    @state
    场景大纲: 订单主流程
      例子:
        | 当前 | 触发 | 目标 |
        | 草稿 | 提交 | 待审 |
        | 待审 | 通过 | 完成 |

  @req:r2
  规则: 审批等级真值表
    金额决定审批人。

    @decision_table
    场景大纲: 审批判定
      例子:
        | amount | approver |
        | <=5000 | 组长     |
        | >5000  | 总监     |
`;

describe('studio local Hono Hub integration (r144, r145, r147)', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) fn();
    }
  });

  function makeTempRepo(): string {
    const dir = mkdtempSync(join(tmpdir(), 'llman-studio-hub-'));
    mkdirSync(join(dir, 'llmanspec', 'specs'), { recursive: true });
    mkdirSync(join(dir, 'llmanspec', 'changes'), { recursive: true });
    writeFileSync(
      join(dir, 'llmanspec', 'config.yaml'),
      'version: "1.0"\nlocale: zh-Hans\n',
      'utf8',
    );
    writeFileSync(join(dir, 'llmanspec', 'specs', 'order-flow.feature'), SAMPLE_SPEC, 'utf8');
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    return dir;
  }

  test('health, Zod bootstrap/lazy-spec, loopback security, 409 lock, content negotiation & export', async () => {
    const repoDir = makeTempRepo();
    const hubFile = join(repoDir, '.tmp-hub.json');

    writeHubInfoFile(hubFile, {
      pid: 999999,
      port: 65431,
      host: '127.0.0.1',
      token: 'stale-token',
      version: '0.11.0',
      startedAt: '2026-11-27T00:00:00Z',
    });
    expect(await resolveLiveHub(hubFile)).toBeNull();
    expect(existsSync(hubFile)).toBe(false);

    const hub = createStudioHubApp({
      initialDirectory: repoDir,
      host: '127.0.0.1',
      port: 4710,
      demo: true,
      authEnabled: true,
      writeHubFile: false,
    });
    cleanups.push(() => hub.cleanup());

    const req = (path: string, init?: RequestInit) =>
      hub.app.request(`http://127.0.0.1:4710${path}`, init);

    const healthRes = await req('/api/health');
    expect(healthRes.status).toBe(200);
    const health = healthResponseSchema.parse(await healthRes.json());
    expect(health.ok).toBe(true);

    const bootRes = await req('/api/bootstrap');
    expect(bootRes.status).toBe(200);
    const boot = bootstrapResponseSchema.parse(await bootRes.json());
    expect(boot.specs.length).toBe(1);
    expect(boot.specs[0]?.id).toBe('order-flow');

    const detailRes = await req('/api/specs/order-flow');
    expect(detailRes.status).toBe(200);
    const detail = specDetailResponseSchema.parse(await detailRes.json());
    expect(detail.rules.length).toBe(2);
    expect(detail.decisionTables.length).toBe(1);

    // ~keep 3) 启用检查时：缺令牌与非回环 Origin 均 403
    const noTokRes = await req(`/api/states/${boot.activeStateId}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ doc: boot.stateDoc }),
    });
    expect(noTokRes.status).toBe(403);

    const badOriginRes = await req(`/api/states/${boot.activeStateId}`, {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        origin: 'https://evil.example.com',
        'x-studio-token': hub.token ?? '',
      },
      body: JSON.stringify({ doc: boot.stateDoc }),
    });
    expect(badOriginRes.status).toBe(403);

    const badZodRes = await req(`/api/states/${boot.activeStateId}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-studio-token': hub.token ?? '' },
      body: JSON.stringify({ doc: { version: 999 } }),
    });
    expect(badZodRes.status).toBe(400);

    const put1 = await req(`/api/states/${boot.activeStateId}`, {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        'x-studio-token': hub.token ?? '',
        'x-studio-client-id': 'tab-a',
      },
      body: JSON.stringify({ doc: boot.stateDoc, expectedRevision: 0 }),
    });
    expect(put1.status).toBe(200);
    const put1Data = putStateResponseSchema.parse(await put1.json());
    expect(put1Data.revision).toBe(1);

    const putStale = await req(`/api/states/${boot.activeStateId}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-studio-token': hub.token ?? '' },
      body: JSON.stringify({ doc: boot.stateDoc, expectedRevision: 0 }),
    });
    expect(putStale.status).toBe(409);

    const layRes = await req(`/api/layouts/${encodeURIComponent('r1#订单主流程')}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-studio-token': hub.token ?? '' },
      body: JSON.stringify({
        positions: { s1: { x: 100, y: 200 } },
        edgeBends: { e1: { dx: 12, dy: -16 } },
      }),
    });
    expect(layRes.status).toBe(200);
    const getLayRes = await req(`/api/layouts/${encodeURIComponent('r1#订单主流程')}`);
    expect(getLayRes.status).toBe(200);
    const getLayJson = (await getLayRes.json()) as {
      positions: Record<string, { x: number; y: number }>;
      edgeBends: Record<string, { dx: number; dy: number }>;
    };
    expect(getLayJson.positions.s1).toEqual({ x: 100, y: 200 });
    expect(getLayJson.edgeBends.e1).toEqual({ dx: 12, dy: -16 });

    const bootAfterLayout = bootstrapResponseSchema.parse(
      await (await req('/api/bootstrap')).json(),
    );
    expect(bootAfterLayout.stateDoc.layouts['r1#订单主流程']?.s1).toEqual({
      x: 100,
      y: 200,
    });
    expect(bootAfterLayout.stateDoc.edgeBends?.['r1#订单主流程']?.e1).toEqual({
      dx: 12,
      dy: -16,
    });

    expect(boot.workspace.wsKey.endsWith('.')).toBe(false);
    const badIfMatch = await req(`/api/states/${boot.activeStateId}`, {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        'x-studio-token': hub.token ?? '',
        'if-match': 'not-a-number',
      },
      body: JSON.stringify({ doc: boot.stateDoc }),
    });
    expect(badIfMatch.status).toBe(400);

    // ~keep 非回环绑定放行：未设环境变量时随机令牌 + 启用检查（三态决策第三态）
    const prevEnvToken = process.env.LLMAN_SDD_STUDIO_AUTH_TOKEN;
    delete process.env.LLMAN_SDD_STUDIO_AUTH_TOKEN;
    const remoteHub = createStudioHubApp({
      initialDirectory: repoDir,
      host: '0.0.0.0',
      authEnabled: true,
      writeHubFile: false,
    });
    cleanups.push(() => remoteHub.cleanup());
    expect(remoteHub.token).not.toBeNull();
    const remoteBoot = bootstrapResponseSchema.parse(
      await (await remoteHub.app.request('http://10.0.0.8:4710/api/bootstrap')).json(),
    );
    expect(remoteBoot.token).toBe(remoteHub.token ?? '');
    const remoteNoTok = await remoteHub.app.request('http://10.0.0.8:4710/api/health', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
    });
    expect(remoteNoTok.status).toBe(403);
    // ~keep 固定令牌态：环境变量非空时无条件启用检查且使用该固定值
    process.env.LLMAN_SDD_STUDIO_AUTH_TOKEN = 'fixed-token-for-test';
    const fixedHub = createStudioHubApp({
      initialDirectory: repoDir,
      host: '127.0.0.1',
      authEnabled: true,
      authToken: process.env.LLMAN_SDD_STUDIO_AUTH_TOKEN,
      writeHubFile: false,
    });
    cleanups.push(() => fixedHub.cleanup());
    expect(fixedHub.token).toBe('fixed-token-for-test');
    const fixedBoot = bootstrapResponseSchema.parse(
      await (await fixedHub.app.request('http://127.0.0.1:4710/api/bootstrap')).json(),
    );
    const fixedPut = await fixedHub.app.request(
      `http://127.0.0.1:4710/api/states/${fixedBoot.activeStateId}`,
      {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'x-studio-token': 'fixed-token-for-test' },
        body: JSON.stringify({
          doc: fixedBoot.stateDoc,
          expectedRevision: fixedBoot.stateDoc.revision ?? 0,
        }),
      },
    );
    expect(fixedPut.status).toBe(200);
    const fixedNoTok = await fixedHub.app.request(
      `http://127.0.0.1:4710/api/states/${fixedBoot.activeStateId}`,
      { method: 'PUT', headers: { 'content-type': 'application/json' }, body: '{}' },
    );
    expect(fixedNoTok.status).toBe(403);
    if (prevEnvToken === undefined) {
      delete process.env.LLMAN_SDD_STUDIO_AUTH_TOKEN;
    } else {
      process.env.LLMAN_SDD_STUDIO_AUTH_TOKEN = prevEnvToken;
    }
    // ~keep 回环缺省态：未设环境变量时关闭检查，写请求免令牌
    const openHub = createStudioHubApp({
      initialDirectory: repoDir,
      host: '127.0.0.1',
      writeHubFile: false,
    });
    cleanups.push(() => openHub.cleanup());
    expect(openHub.token).toBeNull();
    const openBoot = bootstrapResponseSchema.parse(
      await (await openHub.app.request('http://127.0.0.1:4710/api/bootstrap')).json(),
    );
    expect(openBoot.token).toBeUndefined();
    const openPut = await openHub.app.request(
      `http://127.0.0.1:4710/api/states/${openBoot.activeStateId}`,
      {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          doc: openBoot.stateDoc,
          expectedRevision: openBoot.stateDoc.revision ?? 0,
        }),
      },
    );
    expect(openPut.status).toBe(200);
    expect(
      parseEmbeddedStudioAssets({
        'index.html': { encoding: 'utf8', content: '<html>obj-ok</html>' },
      })?.['index.html']?.content,
    ).toBe('<html>obj-ok</html>');
    const prevEmb = process.env.LLMAN_SDD_DEV_BUILD_EMBEDDED_STUDIO_ASSETS;
    try {
      process.env.LLMAN_SDD_DEV_BUILD_EMBEDDED_STUDIO_ASSETS = JSON.stringify({
        'index.html': { encoding: 'utf8', content: '<html>embedded-ok</html>' },
      });
      resetEmbeddedStudioAssetsCache();
      const loaded = loadStudioAsset('index.html');
      expect(loaded).not.toBeNull();
      expect(new TextDecoder().decode(loaded!.bytes)).toBe('<html>embedded-ok</html>');
    } finally {
      if (prevEmb === undefined) {
        delete process.env.LLMAN_SDD_DEV_BUILD_EMBEDDED_STUDIO_ASSETS;
      } else {
        process.env.LLMAN_SDD_DEV_BUILD_EMBEDDED_STUDIO_ASSETS = prevEmb;
      }
      resetEmbeddedStudioAssetsCache();
    }

    const wsPath = `/p/${encodeURIComponent(boot.workspace.wsKey)}`;
    const mdRes = await req(wsPath, { headers: { accept: '*/*' } });
    expect(mdRes.status).toBe(200);
    expect(mdRes.headers.get('content-type')).toContain('text/markdown');
    const mdText = await mdRes.text();
    expect(mdText).toContain('order-flow');
    expect(mdText).toContain('?format=json');

    const jsonRes = await req(`${wsPath}?format=json`);
    expect(jsonRes.status).toBe(200);
    const jsonPayload = (await jsonRes.json()) as { focus: { wsKey: string } };
    expect(jsonPayload.focus.wsKey).toBe(boot.workspace.wsKey);

    const htmlRes = await req(wsPath, { headers: { accept: 'text/html' } });
    expect(htmlRes.status).toBe(200);
    const htmlText = await htmlRes.text();
    expect(htmlText).toContain('id="studio-focus-context"');

    const expRes = await req(`/api/states/${boot.activeStateId}/export-proposal`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-studio-token': hub.token ?? '' },
      body: JSON.stringify({
        changeId: 'refine-order-flow',
        title: '优化订单状态流转',
        why: '测试从 Studio 导出提案且零直写 specs',
      }),
    });
    expect(expRes.status).toBe(201);
    expect(
      existsSync(join(repoDir, 'llmanspec', 'changes', 'refine-order-flow', 'proposal.md')),
    ).toBe(true);
    expect(readFileSync(join(repoDir, 'llmanspec', 'specs', 'order-flow.feature'), 'utf8')).toBe(
      SAMPLE_SPEC,
    );
  });

  test('server write prunes expired worldline forks before persisting', async () => {
    const repoDir = makeTempRepo();
    const hub = createStudioHubApp({
      initialDirectory: repoDir,
      host: '127.0.0.1',
      port: 4711,
      demo: false,
      writeHubFile: false,
    });
    cleanups.push(() => hub.cleanup());

    const req = (path: string, init?: RequestInit) =>
      hub.app.request(`http://127.0.0.1:4711${path}`, init);
    const bootRes = await req('/api/bootstrap');
    const boot = bootstrapResponseSchema.parse(await bootRes.json());
    const doc = structuredClone(boot.stateDoc) as StudioStateDoc;
    const machineKey = Object.keys(doc.timelines)[0];
    expect(machineKey).toBeDefined();
    const timeline = doc.timelines[machineKey!]!;
    timeline.entries.push({
      seq: 999,
      id: '#999',
      label: 'expired-fork',
      createdAt: '2020-01-01T00:00:00.000Z',
      isBase: false,
      mode: 'modify',
      snapshot: null,
      parentId: 'BASE',
    });

    const put = await req(`/api/states/${boot.activeStateId}`, {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        'x-studio-token': hub.token ?? '',
      },
      body: JSON.stringify({ doc, expectedRevision: doc.revision ?? 0 }),
    });
    expect(put.status).toBe(200);

    const get = await req(`/api/states/${boot.activeStateId}`);
    const saved = (await get.json()) as StudioStateDoc;
    expect(saved.timelines[machineKey!]!.entries.some((entry) => entry.id === '#999')).toBe(false);
    expect(readFileSync(join(repoDir, 'llmanspec', 'specs', 'order-flow.feature'), 'utf8')).toBe(
      SAMPLE_SPEC,
    );
  });

  test('renderSpaHtmlWithFocus emits actionable diagnostic fallback when static assets are missing', () => {
    const emptyDist = mkdtempSync(join(tmpdir(), 'llman-sdd-empty-dist-'));
    try {
      const prevEmb = process.env.LLMAN_SDD_DEV_BUILD_EMBEDDED_STUDIO_ASSETS;
      delete process.env.LLMAN_SDD_DEV_BUILD_EMBEDDED_STUDIO_ASSETS;
      resetEmbeddedStudioAssetsCache();
      try {
        const html = renderSpaHtmlWithFocus(
          {
            wsKey: 'demo',
            repo: 'demo',
            branch: 'main',
            targetKind: 'macro',
            targetId: 'default',
            canonicalUrl: 'http://127.0.0.1:4710/',
            summary: 'demo',
          },
          emptyDist,
        );
        expect(html).toContain('data-studio-fallback="missing-assets"');
        expect(html).toContain('id="studio-focus-context"');
        expect(html).toContain('@llman-sdd/studio');
      } finally {
        if (prevEmb === undefined) delete process.env.LLMAN_SDD_DEV_BUILD_EMBEDDED_STUDIO_ASSETS;
        else process.env.LLMAN_SDD_DEV_BUILD_EMBEDDED_STUDIO_ASSETS = prevEmb;
        resetEmbeddedStudioAssetsCache();
      }
    } finally {
      rmSync(emptyDist, { recursive: true, force: true });
    }
  });

  test('global non-workspace mode, recent registry persistence, project targets, delete & cold-link self-heal (r226)', async () => {
    const nonWsDir = mkdtempSync(join(tmpdir(), 'llman-studio-nonws-'));
    cleanups.push(() => rmSync(nonWsDir, { recursive: true, force: true }));
    const repoA = makeTempRepo();
    const repoB = makeTempRepo();
    const recentFile = join(nonWsDir, 'studio-workspaces.json');

    const globalHub = createStudioHubApp({
      initialDirectory: nonWsDir,
      host: '127.0.0.1',
      port: 4710,
      writeHubFile: false,
      recentWorkspacesFilePath: recentFile,
      persistRecentWorkspaces: true,
    });
    cleanups.push(() => globalHub.cleanup());

    expect(globalHub.activeWsKey).toBeNull();
    const req = (path: string, init?: RequestInit) =>
      globalHub.app.request(`http://127.0.0.1:4710${path}`, init);

    const homeHtml = await (await req('/')).text();
    expect(homeHtml).toContain('"targetKind":"home"');

    const emptyWs = workspacesResponseSchema.parse(await (await req('/api/workspaces')).json());
    expect(emptyWs.activeWsKey).toBeNull();
    expect(emptyWs.workspaces).toEqual([]);
    expect(emptyWs.projects).toEqual([]);

    const badReg = await req('/api/workspaces', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ directory: nonWsDir }),
    });
    expect(badReg.status).toBe(400);
    expect(((await badReg.json()) as { error?: string }).error).toContain(
      '目录不是有效的 llman-sdd 工作区',
    );
    const missingReg = await req('/api/workspaces', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ directory: join(nonWsDir, 'missing-dir') }),
    });
    expect(missingReg.status).toBe(400);
    expect(((await missingReg.json()) as { error?: string }).error).toContain('目录不存在');
    const missingProject = await req('/api/projects/no-such-project/targets');
    expect(missingProject.status).toBe(404);
    expect(((await missingProject.json()) as { error?: string }).error).toContain('未找到项目');

    const regA = await req('/api/workspaces', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ directory: repoA }),
    });
    expect(regA.status).toBe(201);
    const regAData = (await regA.json()) as { workspace: { wsKey: string } };
    const regB = await req('/api/workspaces', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ directory: repoB }),
    });
    expect(regB.status).toBe(201);
    const regBData = (await regB.json()) as { workspace: { wsKey: string } };

    const persisted = recentWorkspacesFileSchema.parse(
      JSON.parse(readFileSync(recentFile, 'utf8')) as unknown,
    );
    expect(persisted.recent.length).toBe(2);

    const listed = workspacesResponseSchema.parse(await (await req('/api/workspaces')).json());
    expect(listed.projects.length).toBe(2);
    const projA = listed.projects.find((p) => p.repoRoot.endsWith(repoA.split('/').at(-1)!));
    expect(projA).toBeDefined();

    const targetsRes = await req(`/api/projects/${encodeURIComponent(projA!.projectId)}/targets`);
    expect(targetsRes.status).toBe(200);
    const targetsData = projectTargetsResponseSchema.parse(await targetsRes.json());
    expect(targetsData.missing).toBe(false);
    expect(targetsData.targets.length).toBeGreaterThanOrEqual(1);

    const restartedHub = createStudioHubApp({
      initialDirectory: nonWsDir,
      host: '127.0.0.1',
      port: 4710,
      writeHubFile: false,
      recentWorkspacesFilePath: recentFile,
      persistRecentWorkspaces: true,
    });
    cleanups.push(() => restartedHub.cleanup());
    expect(restartedHub.activeWsKey).toBeNull();
    const coldBootRes = await restartedHub.app.request(
      `http://127.0.0.1:4710/api/p/${encodeURIComponent(regBData.workspace.wsKey)}/bootstrap`,
    );
    expect(coldBootRes.status).toBe(200);
    const coldBoot = bootstrapResponseSchema.parse(await coldBootRes.json());
    expect(coldBoot.workspace.wsKey).toBe(regBData.workspace.wsKey);
    const coldWorkspaces = workspacesResponseSchema.parse(
      await (await restartedHub.app.request('http://127.0.0.1:4710/api/workspaces')).json(),
    );
    expect(coldWorkspaces.activeWsKey).toBe(regBData.workspace.wsKey);
    expect(
      coldWorkspaces.projects.find((p) => p.repoRoot.endsWith(repoB.split('/').at(-1)!))?.active,
    ).toBe(true);

    const delRes = await req(`/api/projects/${encodeURIComponent(projA!.projectId)}`, {
      method: 'DELETE',
    });
    expect(delRes.status).toBe(200);
    expect(existsSync(repoA)).toBe(true);
    const afterDel = recentWorkspacesFileSchema.parse(
      JSON.parse(readFileSync(recentFile, 'utf8')) as unknown,
    );
    expect(afterDel.recent.length).toBe(1);
    const afterDelList = workspacesResponseSchema.parse(
      await (await req('/api/workspaces')).json(),
    );
    expect(afterDelList.projects.some((p) => p.projectId === projA!.projectId)).toBe(false);
    expect(afterDelList.activeWsKey).toBe(regBData.workspace.wsKey);
    expect(afterDelList.workspaces.some((w) => w.wsKey === regAData.workspace.wsKey)).toBe(true);
    const bootA = bootstrapResponseSchema.parse(
      await (await req(`/api/p/${encodeURIComponent(regAData.workspace.wsKey)}/bootstrap`)).json(),
    );
    const saveA = await req(
      `/api/p/${encodeURIComponent(regAData.workspace.wsKey)}/states/${bootA.activeStateId}`,
      {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          doc: bootA.stateDoc,
          expectedRevision: bootA.stateDoc.revision ?? 0,
        }),
      },
    );
    expect(saveA.status).toBe(200);

    const reactivateB = await req(
      `/api/p/${encodeURIComponent(regBData.workspace.wsKey)}/bootstrap`,
    );
    expect(reactivateB.status).toBe(200);
    const projB = afterDelList.projects[0]!;
    const delActive = await req(`/api/projects/${encodeURIComponent(projB.projectId)}`, {
      method: 'DELETE',
    });
    expect(delActive.status).toBe(200);
    const afterDelActive = workspacesResponseSchema.parse(
      await (await req('/api/workspaces')).json(),
    );
    expect(afterDelActive.activeWsKey).toBeNull();
    expect(afterDelActive.projects).toEqual([]);
    expect(afterDelActive.workspaces.some((w) => w.wsKey === regBData.workspace.wsKey)).toBe(true);
    const bootB = bootstrapResponseSchema.parse(
      await (await req(`/api/p/${encodeURIComponent(regBData.workspace.wsKey)}/bootstrap`)).json(),
    );
    const saveB = await req(
      `/api/p/${encodeURIComponent(regBData.workspace.wsKey)}/states/${bootB.activeStateId}`,
      {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          doc: bootB.stateDoc,
          expectedRevision: bootB.stateDoc.revision ?? 0,
        }),
      },
    );
    expect(saveB.status).toBe(200);
  });

  test('live Hub registration errors use Chinese messages', async () => {
    let status = 200;
    let responseBody: unknown = {};
    const server = createServer((_request, response) => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(responseBody));
    });
    await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
    const address = server.address() as AddressInfo;
    cleanups.push(() => {
      server.close();
    });
    const result = await registerWorkspaceOnLiveHub(
      {
        pid: process.pid,
        port: address.port,
        host: '127.0.0.1',
        version: 'test',
        startedAt: new Date().toISOString(),
      },
      '/tmp/not-a-workspace',
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain('无法向运行中的 Studio Hub 注册工作区：返回了无效的工作区响应');

    status = 403;
    responseBody = { error: 'forbidden: missing or invalid X-Studio-Token' };
    const forbidden = await registerWorkspaceOnLiveHub(
      {
        pid: process.pid,
        port: address.port,
        host: '127.0.0.1',
        version: 'test',
        startedAt: new Date().toISOString(),
      },
      '/tmp/not-a-workspace',
    );
    expect(forbidden.ok).toBe(false);
    if (forbidden.ok) return;
    expect(forbidden.error).not.toContain('forbidden');
    expect(forbidden.error).toContain('身份校验或请求来源校验未通过');

    status = 400;
    responseBody = { error: 'invalid directory: /home/用户/demo' };
    const invalidDirectory = await registerWorkspaceOnLiveHub(
      {
        pid: process.pid,
        port: address.port,
        host: '127.0.0.1',
        version: 'test',
        startedAt: new Date().toISOString(),
      },
      '/tmp/not-a-workspace',
    );
    expect(invalidDirectory.ok).toBe(false);
    if (invalidDirectory.ok) return;
    expect(invalidDirectory.error).not.toContain('invalid directory');
    expect(invalidDirectory.error).toContain('目录参数无效或不是有效的 llman-sdd 工作区');
  });

  test('wildcard Hub bind host maps to loopback entry URL and browser routes', async () => {
    const repoDir = makeTempRepo();
    const hub = await startStudioHub({
      initialDirectory: repoDir,
      host: '0.0.0.0',
      port: 0,
      authEnabled: false,
      writeHubFile: false,
    });
    cleanups.push(() => {
      void hub.close();
    });
    expect(hub.url.startsWith('http://127.0.0.1:')).toBe(true);
    const homeHtml = await (await fetch(`${hub.url}/`)).text();
    expect(homeHtml).toContain('"canonicalUrl":"http://127.0.0.1:');
  });

  test('live Hub security failures return Chinese messages', async () => {
    const repoDir = makeTempRepo();
    const hub = await startStudioHub({
      initialDirectory: repoDir,
      host: '127.0.0.1',
      port: 0,
      authEnabled: true,
      authToken: 'test-token',
      writeHubFile: false,
    });
    cleanups.push(() => {
      void hub.close();
    });
    const res = await fetch(`${hub.url}/api/workspaces`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ directory: repoDir }),
    });
    expect(res.status).toBe(403);
    const body = (await res.json()) as { error?: string };
    expect(body.error).toContain('X-Studio-Token');
    expect(body.error).not.toContain('forbidden');
  });

  test('same-named repositories keep distinct workspace keys across projects and cold links', async () => {
    const parentA = mkdtempSync(join(tmpdir(), 'llman-same-name-a-'));
    const parentB = mkdtempSync(join(tmpdir(), 'llman-same-name-b-'));
    cleanups.push(() => rmSync(parentA, { recursive: true, force: true }));
    cleanups.push(() => rmSync(parentB, { recursive: true, force: true }));
    const makeNamedRepo = (parent: string): string => {
      const dir = join(parent, 'demo');
      mkdirSync(join(dir, 'llmanspec', 'specs'), { recursive: true });
      writeFileSync(
        join(dir, 'llmanspec', 'config.yaml'),
        'version: "1.0"\nlocale: zh-Hans\n',
        'utf8',
      );
      writeFileSync(join(dir, 'llmanspec', 'specs', 'order-flow.feature'), SAMPLE_SPEC, 'utf8');
      return dir;
    };
    const repoA = makeNamedRepo(parentA);
    const repoB = makeNamedRepo(parentB);
    const nonWsDir = mkdtempSync(join(tmpdir(), 'llman-same-name-nonws-'));
    cleanups.push(() => rmSync(nonWsDir, { recursive: true, force: true }));
    const recentFile = join(nonWsDir, 'studio-workspaces.json');
    const hub = createStudioHubApp({
      initialDirectory: nonWsDir,
      host: '127.0.0.1',
      port: 4710,
      writeHubFile: false,
      recentWorkspacesFilePath: recentFile,
      persistRecentWorkspaces: true,
    });
    cleanups.push(() => hub.cleanup());
    const req = (path: string, init?: RequestInit) =>
      hub.app.request(`http://127.0.0.1:4710${path}`, init);
    const regA = await req('/api/workspaces', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ directory: repoA }),
    });
    const regB = await req('/api/workspaces', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ directory: repoB }),
    });
    const wsA = (await regA.json()) as { workspace: { wsKey: string } };
    const wsB = (await regB.json()) as { workspace: { wsKey: string } };
    expect(wsA.workspace.wsKey).not.toBe(wsB.workspace.wsKey);
    expect(wsA.workspace.wsKey).toContain('@demo-');
    expect(wsB.workspace.wsKey).toContain('@demo-');

    const listed = workspacesResponseSchema.parse(await (await req('/api/workspaces')).json());
    expect(listed.projects).toHaveLength(2);
    const projA = listed.projects.find((p) => p.repoRoot === realpathSync(repoA));
    const projB = listed.projects.find((p) => p.repoRoot === realpathSync(repoB));
    expect(projA).toBeDefined();
    expect(projB).toBeDefined();
    expect(projA!.projectId).not.toBe(projB!.projectId);
    const targetsA = projectTargetsResponseSchema.parse(
      await (await req(`/api/projects/${encodeURIComponent(projA!.projectId)}/targets`)).json(),
    );
    const targetsB = projectTargetsResponseSchema.parse(
      await (await req(`/api/projects/${encodeURIComponent(projB!.projectId)}/targets`)).json(),
    );
    expect(targetsA.targets.map((t) => t.wsKey)).toEqual([wsA.workspace.wsKey]);
    expect(targetsB.targets.map((t) => t.wsKey)).toEqual([wsB.workspace.wsKey]);

    const bootA = bootstrapResponseSchema.parse(
      await (await req(`/api/p/${encodeURIComponent(wsA.workspace.wsKey)}/bootstrap`)).json(),
    );
    expect(bootA.workspace.instanceRoot).toBe(realpathSync(repoA));
    const restarted = createStudioHubApp({
      initialDirectory: nonWsDir,
      host: '127.0.0.1',
      port: 4710,
      writeHubFile: false,
      recentWorkspacesFilePath: recentFile,
      persistRecentWorkspaces: true,
    });
    cleanups.push(() => restarted.cleanup());
    const coldA = bootstrapResponseSchema.parse(
      await (
        await restarted.app.request(
          `http://127.0.0.1:4710/api/p/${encodeURIComponent(wsA.workspace.wsKey)}/bootstrap`,
        )
      ).json(),
    );
    expect(coldA.workspace.instanceRoot).toBe(realpathSync(repoA));
    const coldListed = workspacesResponseSchema.parse(
      await (await restarted.app.request('http://127.0.0.1:4710/api/workspaces')).json(),
    );
    expect(coldListed.activeWsKey).toBe(wsA.workspace.wsKey);
    expect(coldListed.projects.find((p) => p.projectId === projA!.projectId)?.active).toBe(true);
    expect(coldListed.projects.find((p) => p.projectId === projB!.projectId)?.active).toBe(false);
  });

  test('switching to a mounted workspace updates activeWsKey and project active flags', async () => {
    const nonWsDir = mkdtempSync(join(tmpdir(), 'llman-studio-switch-nonws-'));
    cleanups.push(() => rmSync(nonWsDir, { recursive: true, force: true }));
    const repoA = makeTempRepo();
    const repoB = makeTempRepo();
    const hub = createStudioHubApp({
      initialDirectory: nonWsDir,
      host: '127.0.0.1',
      port: 4710,
      writeHubFile: false,
    });
    cleanups.push(() => hub.cleanup());
    const req = (path: string, init?: RequestInit) =>
      hub.app.request(`http://127.0.0.1:4710${path}`, init);
    const post = async (directory: string) => {
      const res = await req('/api/workspaces', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ directory }),
      });
      return (await res.json()) as { workspace: { wsKey: string } };
    };
    const wsA = await post(repoA);
    const wsB = await post(repoB);
    const bootA = await req(`/api/p/${encodeURIComponent(wsA.workspace.wsKey)}/bootstrap`);
    expect(bootA.status).toBe(200);
    const listed = workspacesResponseSchema.parse(await (await req('/api/workspaces')).json());
    expect(listed.activeWsKey).toBe(wsA.workspace.wsKey);
    expect(listed.projects.find((p) => p.repoRoot === realpathSync(repoA))?.active).toBe(true);
    expect(listed.projects.find((p) => p.repoRoot === realpathSync(repoB))?.active).toBe(false);
    expect(wsB.workspace.wsKey).not.toBe(wsA.workspace.wsKey);
  });
});
