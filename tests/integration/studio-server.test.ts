import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  bootstrapResponseSchema,
  healthResponseSchema,
  putStateResponseSchema,
  specDetailResponseSchema,
  textfoldResponseSchema,
  type StudioStateDoc,
} from '@llman-sdd/core';

import { resolveLiveHub, writeHubInfoFile } from '../../apps/cli/src/studio-server/hub.ts';
import { createStudioHubApp } from '../../apps/cli/src/studio-server/server.ts';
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

  test('health, Zod bootstrap/lazy-spec, loopback security, 409 lock, content negotiation, textfold & export', async () => {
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
    expect(detail.foldLevels.length).toBe(5);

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
    const ssrfRes = await req('/api/textfold/fold', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-studio-token': hub.token ?? '' },
      body: JSON.stringify({
        content: 'fresh content for ssrf test',
        endpoint: 'https://evil.example.com/fold',
      }),
    });
    expect(ssrfRes.status).toBe(400);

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

    const tf1 = await req('/api/textfold/fold', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-studio-token': hub.token ?? '' },
      body: JSON.stringify({ content: SAMPLE_SPEC, capability: 'order-flow' }),
    });
    expect(tf1.status).toBe(200);
    const tf1Data = textfoldResponseSchema.parse(await tf1.json());
    expect(tf1Data.provider).toBe('local-ast');
    expect(tf1Data.cached).toBe(false);

    const tf2 = await req('/api/textfold/fold', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-studio-token': hub.token ?? '' },
      body: JSON.stringify({ content: SAMPLE_SPEC, capability: 'order-flow' }),
    });
    const tf2Data = textfoldResponseSchema.parse(await tf2.json());
    expect(tf2Data.cached).toBe(true);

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
});
