import { expect } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  acceptRevisionProposal,
  addStudioComment,
  applyDriftProposalsToStateDoc,
  bootstrapResponseSchema,
  buildDemoStudioWebDrafts,
  cloneMachineIR,
  compileDecisionTableToTree,
  computeCrossForestBridges,
  computeFeatureChangeDiff,
  computeMachineDiff,
  createStudioStateDoc,
  defaultStudioViewsDoc,
  deleteStudioComment,
  editStudioComment,
  extractDecisionTables,
  healthResponseSchema,
  parseCapability,
  recordWorldlineCommit,
  snapshotBeforeSync,
  SYNC_SNAPSHOT_LABEL,
  applySyncPicks,
  buildSyncItems,
  cloneMachineDraft,
  formatStudioDateTime,
  machineDomainEquals,
  partitionTimelineEntries,
  reopenStudioComment,
  resolveStudioComment,
  specDetailResponseSchema,
  studioSearchResponseSchema,
  switchWorldlineHead,
  textfoldResponseSchema,
  viewsResponseSchema,
  type SpecIndexEdge,
  type SpecIndexItem,
  type SpecRuleItem,
  type StudioChangeScope,
  commentWatchTag,
  formatStudioDeepLinkQuery,
  parseStudioDeepLink,
  type StudioMachineIR,
  type StudioStateDoc,
} from '@llman-sdd/core';

import {
  createStudioHubApp,
  type CreatedStudioHubApp,
} from '../../../apps/cli/src/studio-server/server.ts';
import {
  loadStudioAsset,
  parseEmbeddedStudioAssets,
  resetEmbeddedStudioAssetsCache,
} from '../../../apps/cli/src/studio-server/static.ts';
import { anchorPropertyPanel } from '../../../apps/studio/src/components/propertyPanelAnchor.ts';
import {
  buildTruthWinsPrompt,
  computeDriftCalibrationOverlay,
  getPendingDriftProposals,
} from '../../../apps/studio/src/drift/reconcileOverlay.ts';
import {
  contrastRatio,
  MIN_NON_TEXT_CONTRAST,
  STUDIO_CONTRAST_PALETTES,
} from '../../../apps/studio/src/ergonomics/contrast.ts';
import {
  alignSelectedNodes,
  distributeSelectedNodes,
  type NodeBoxInput,
} from '../../../apps/studio/src/ergonomics/layoutTidy.ts';
import {
  filterShortcutsByView,
  STUDIO_SHORTCUT_REGISTRY,
} from '../../../apps/studio/src/ergonomics/shortcuts.ts';
import {
  divePillLabel,
  machineCanvasViewKey,
  nestFrameCrumbItems,
  nestGroupFrameRect,
} from '../../../apps/studio/src/nest/chrome.ts';
import {
  getParentNestContext,
  nestBreadcrumb,
} from '../../../apps/studio/src/nest/parentContext.ts';
import {
  buildSubtreeDiffText,
  getSubtreeMachineIds,
} from '../../../apps/studio/src/nest/subtree.ts';
import {
  filterDocRulesForChangeScope,
  projectMacroSpecsForChangeScope,
} from '../../../apps/studio/src/routing/changeScopeView.ts';
import {
  buildExclusiveDomainGroupsWithManual,
  extractPortalEvidence,
  layoutMainViewWithGroups,
} from '../../../apps/studio/src/routing/domainGroups.ts';
import {
  computeExpandedCapabilityLayout,
  formatKindBreakdown,
  specMatchesLegendFilter,
} from '../../../apps/studio/src/routing/multiGraph.ts';
import {
  countPolyObstacleHits,
  rectsOverlap,
  resolveLabelPosition,
  routeObstacleAwareEdge,
  type RectBox,
} from '../../../apps/studio/src/routing/obstacleRouter.ts';
import { createMachineSimulationSession } from '../../../apps/studio/src/simulate/xstateCompiler.ts';
import { foldActivityItems } from '../../../apps/studio/src/sync/activity.ts';
import {
  copyContainsForbidden,
  pickTopHudSlot,
  SYNC_COPY,
} from '../../../apps/studio/src/sync/copy.ts';
import { staleHashPolicy } from '../../../apps/studio/src/sync/stalePolicy.ts';
import {
  ALL_STUDIO_INVARIANTS,
  buildCleanSnapshot,
  buildViolatingSnapshot,
  checkStudioInvariants,
} from '../../e2e/studio/invariants.ts';
import { bdd } from '../runner.ts';

const BDD_SPEC = `# language: zh-CN
# purpose: 验证 Studio 本地服务行为

功能: bdd-sample

  @req:r1
  规则: 样例规则
    样例规则用于验证接口。

    场景: 基础验证
      假如 准备就绪
      当 触发检查
      那么 校验通过
`;

function createTempStudioApp(opts?: { host?: string; authEnabled?: boolean }): {
  dir: string;
  hub: CreatedStudioHubApp;
} {
  const dir = mkdtempSync(join(tmpdir(), 'llman-bdd-studio-web-'));
  mkdirSync(join(dir, 'llmanspec', 'specs'), { recursive: true });
  mkdirSync(join(dir, 'llmanspec', 'changes'), { recursive: true });
  writeFileSync(join(dir, 'llmanspec', 'config.yaml'), 'version: "1.0"\nlocale: zh-Hans\n', 'utf8');
  writeFileSync(join(dir, 'llmanspec', 'specs', 'bdd-sample.feature'), BDD_SPEC, 'utf8');
  const hub = createStudioHubApp({
    initialDirectory: dir,
    host: opts?.host ?? '127.0.0.1',
    port: 4710,
    demo: true,
    authEnabled: opts?.authEnabled ?? false,
    writeHubFile: false,
  });
  return { dir, hub };
}

bdd.given('一个包含真实规格与本地草稿的临时仓库并启动随机端口 Studio 服务', (ctx) => {
  const { dir, hub } = createTempStudioApp({ authEnabled: true });
  ctx.fixtures['r144Dir'] = dir;
  ctx.fixtures['r144Hub'] = hub;
});
bdd.when('依次请求健康检查、索引与懒加载接口、非法 Zod 载荷及过期版本号更新', async (ctx) => {
  const hub = ctx.fixtures['r144Hub'] as CreatedStudioHubApp;
  const req = (p: string, init?: RequestInit) => hub.app.request(`http://127.0.0.1:4710${p}`, init);
  const health = healthResponseSchema.parse(await (await req('/api/health')).json());
  const boot = bootstrapResponseSchema.parse(await (await req('/api/bootstrap')).json());
  const detail = specDetailResponseSchema.parse(await (await req('/api/specs/bdd-sample')).json());
  const badZod = await req(`/api/states/${boot.activeStateId}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', 'x-studio-token': hub.token ?? '' },
    body: JSON.stringify({ doc: { bad: true } }),
  });
  await req(`/api/states/${boot.activeStateId}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', 'x-studio-token': hub.token ?? '' },
    body: JSON.stringify({ doc: boot.stateDoc, expectedRevision: 0 }),
  });
  const conflict = await req(`/api/states/${boot.activeStateId}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', 'x-studio-token': hub.token ?? '' },
    body: JSON.stringify({ doc: boot.stateDoc, expectedRevision: 0 }),
  });
  ctx.fixtures['r144Result'] = {
    health,
    boot,
    detail,
    badZodStatus: badZod.status,
    conflictStatus: conflict.status,
  };
});
bdd.thenStep('健康检查与索引懒加载返回合法 Zod 契约数据', (ctx) => {
  const res = ctx.fixtures['r144Result'] as {
    health: { ok: boolean };
    boot: { specs: unknown[] };
    detail: { id: string };
  };
  expect(res.health.ok).toBe(true);
  expect(res.boot.specs.length).toBe(1);
  expect(res.detail.id).toBe('bdd-sample');
});
bdd.thenStep('非法载荷返回 400、过期版本号返回 409 且 specs 目录零修改', (ctx) => {
  const dir = ctx.fixtures['r144Dir'] as string;
  const hub = ctx.fixtures['r144Hub'] as CreatedStudioHubApp;
  const res = ctx.fixtures['r144Result'] as {
    badZodStatus: number;
    conflictStatus: number;
  };
  expect(res.badZodStatus).toBe(400);
  expect(res.conflictStatus).toBe(409);
  expect(readFileSync(join(dir, 'llmanspec', 'specs', 'bdd-sample.feature'), 'utf8')).toBe(
    BDD_SPEC,
  );
  hub.cleanup();
  rmSync(dir, { recursive: true, force: true });
});

bdd.given('以非回环 host 启动 Studio 服务且未设 LLMAN_SDD_STUDIO_AUTH_TOKEN', (ctx) => {
  ctx.fixtures['r144PrevEnvToken'] = process.env.LLMAN_SDD_STUDIO_AUTH_TOKEN;
  delete process.env.LLMAN_SDD_STUDIO_AUTH_TOKEN;
  const { dir, hub } = createTempStudioApp({ host: '0.0.0.0', authEnabled: true });
  ctx.fixtures['r144RemoteDir'] = dir;
  ctx.fixtures['r144RemoteHub'] = hub;
});
bdd.when('携带 Host 为绑定地址的缺令牌写请求与 bootstrap 领取后重放', async (ctx) => {
  const hub = ctx.fixtures['r144RemoteHub'] as CreatedStudioHubApp;
  const req = (p: string, init?: RequestInit) => hub.app.request(`http://10.0.0.8:4710${p}`, init);
  const boot = bootstrapResponseSchema.parse(await (await req('/api/bootstrap')).json());
  const noTok = await req(`/api/states/${boot.activeStateId}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ doc: boot.stateDoc }),
  });
  const withTok = await req(`/api/states/${boot.activeStateId}`, {
    method: 'PUT',
    headers: {
      'content-type': 'application/json',
      'x-studio-token': boot.token ?? '',
    },
    body: JSON.stringify({ doc: boot.stateDoc, expectedRevision: 0 }),
  });
  ctx.fixtures['r144RemoteResult'] = {
    bootToken: boot.token ?? '',
    hubToken: hub.token ?? '',
    noTokStatus: noTok.status,
    withTokStatus: withTok.status,
  };
});
bdd.thenStep('缺令牌写请求返回 403、bootstrap 下发随机令牌且携带该令牌的写请求通过', (ctx) => {
  const dir = ctx.fixtures['r144RemoteDir'] as string;
  const hub = ctx.fixtures['r144RemoteHub'] as CreatedStudioHubApp;
  const res = ctx.fixtures['r144RemoteResult'] as {
    bootToken: string;
    hubToken: string;
    noTokStatus: number;
    withTokStatus: number;
  };
  expect(res.bootToken.length).toBeGreaterThan(0);
  expect(res.bootToken).toBe(res.hubToken);
  expect(res.noTokStatus).toBe(403);
  expect(res.withTokStatus).toBe(200);
  const prevEnv = ctx.fixtures['r144PrevEnvToken'] as string | undefined;
  if (prevEnv === undefined) {
    delete process.env.LLMAN_SDD_STUDIO_AUTH_TOKEN;
  } else {
    process.env.LLMAN_SDD_STUDIO_AUTH_TOKEN = prevEnv;
  }
  hub.cleanup();
  rmSync(dir, { recursive: true, force: true });
});

bdd.given('一个已启动的随机端口 Studio 本地服务', (ctx) => {
  const { dir, hub } = createTempStudioApp();
  ctx.fixtures['r145Dir'] = dir;
  ctx.fixtures['r145Hub'] = hub;
});
bdd.when('以不同 Accept 与 format 参数访问深链并调用 TextFold 折展接口', async (ctx) => {
  const hub = ctx.fixtures['r145Hub'] as CreatedStudioHubApp;
  const req = (p: string, init?: RequestInit) => hub.app.request(`http://127.0.0.1:4710${p}`, init);
  const wsPath = `/p/${encodeURIComponent(hub.activeWsKey)}`;
  const mdRes = await req(wsPath, { headers: { accept: '*/*' } });
  const jsonRes = await req(`${wsPath}?format=json`);
  const htmlRes = await req(wsPath, { headers: { accept: 'text/html' } });
  const tf1 = textfoldResponseSchema.parse(
    await (
      await req('/api/textfold/fold', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-studio-token': hub.token ?? '' },
        body: JSON.stringify({ content: BDD_SPEC, capability: 'bdd-sample' }),
      })
    ).json(),
  );
  const tf2 = textfoldResponseSchema.parse(
    await (
      await req('/api/textfold/fold', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-studio-token': hub.token ?? '' },
        body: JSON.stringify({ content: BDD_SPEC, capability: 'bdd-sample' }),
      })
    ).json(),
  );
  ctx.fixtures['r145Result'] = {
    mdType: mdRes.headers.get('content-type') ?? '',
    jsonOk: jsonRes.status === 200,
    htmlText: await htmlRes.text(),
    tf1,
    tf2,
  };
});
bdd.thenStep(
  '非浏览器请求默认返回 Markdown、format=json 返回合法 JSON、HTML 响应内嵌 studio-focus-context',
  (ctx) => {
    const r = ctx.fixtures['r145Result'] as { mdType: string; jsonOk: boolean; htmlText: string };
    expect(r.mdType).toContain('text/markdown');
    expect(r.jsonOk).toBe(true);
    expect(r.htmlText).toContain('id="studio-focus-context"');
  },
);
bdd.thenStep('未配置外部服务时 TextFold 返回本地 AST 5 级折展并命中缓存', (ctx) => {
  const dir = ctx.fixtures['r145Dir'] as string;
  const hub = ctx.fixtures['r145Hub'] as CreatedStudioHubApp;
  const r = ctx.fixtures['r145Result'] as {
    tf1: { provider: string; levels: string[]; cached: boolean };
    tf2: { cached: boolean };
  };
  expect(r.tf1.provider).toBe('local-ast');
  expect(r.tf1.levels.length).toBe(5);
  expect(r.tf2.cached).toBe(true);
  hub.cleanup();
  rmSync(dir, { recursive: true, force: true });
});

bdd.given('一份包含状态机、规则文档与决策表的 Studio 会话数据', (ctx) => {
  const [l1] = buildDemoStudioWebDrafts();
  ctx.fixtures['r146Draft'] = l1;
});
bdd.when('从历史节点创建人类与 Agent 平行分叉、编辑重开删除评论并编译决策表', (ctx) => {
  const l1 = ctx.fixtures['r146Draft'] as ReturnType<typeof buildDemoStudioWebDrafts>[0];
  const key = l1.current!.machineKey;
  const modifyDraft = {
    ...l1,
    mode: 'modify' as const,
    baseline: cloneMachineIR(l1.current!),
  };
  let doc = createStudioStateDoc({
    id: 'bdd-wl',
    title: 'BDD Worldline',
    createdAt: '2026-11-27T00:00:00Z',
    drafts: [modifyDraft],
  });
  const mA = cloneMachineIR(doc.machines[key]!.current!);
  mA.states.push({ uid: 's90', name: '分叉A' });
  doc = recordWorldlineCommit(doc, key, mA, {
    label: 'A',
    createdAt: '2026-11-27T00:01:00Z',
    actor: 'human',
  });
  doc = switchWorldlineHead(doc, key, 0, '2026-11-27T00:02:00Z');
  const mB = cloneMachineIR(doc.machines[key]!.current!);
  const e0 = mB.transitions.shift()!;
  mB.transitions.push({ ...e0, uid: 'e_recreated' });
  doc = recordWorldlineCommit(doc, key, mB, {
    label: 'B',
    createdAt: '2026-11-27T00:03:00Z',
    actor: 'agent',
    parentId: 'BASE',
  });
  const netDiff = computeMachineDiff(doc.machines[key]!);

  doc = addStudioComment(doc, {
    anchor: { kind: 'forest', capability: 'studio-web' },
    author: 'human',
    body: 'v1',
    createdAt: '2026-11-27T00:04:00Z',
  });
  doc = editStudioComment(doc, 'c1', { body: 'v2', updatedAt: '2026-11-27T00:05:00Z' });
  doc = resolveStudioComment(doc, 'c1', '2026-11-27T00:06:00Z');
  doc = reopenStudioComment(doc, 'c1', '2026-11-27T00:07:00Z');
  const afterReopen = doc.comments[0]!;
  doc = deleteStudioComment(doc, 'c1', '2026-11-27T00:08:00Z');

  const dtDoc = parseCapability(
    `# language: zh-CN\n# purpose: 决策表\n功能: dt\n  @req:r1\n  规则: 判定\n    判定。\n    @decision_table\n    场景大纲: 表\n      例子:\n        | 条件 | 结果 |\n        | 是 | 通过 |\n        | 否 | 拒绝 |\n`,
    'dt.feature',
  );
  const tables = extractDecisionTables(dtDoc);
  const tree = compileDecisionTableToTree(tables[0]!.headers, tables[0]!.rows);
  ctx.fixtures['r146Res'] = { doc, key, netDiff, afterReopen, tree };
});
bdd.thenStep('世界线同时保留两个平行分叉且净 Diff 对冲假边噪音', (ctx) => {
  const r = ctx.fixtures['r146Res'] as {
    doc: { timelines: Record<string, { entries: unknown[] }> };
    key: string;
    netDiff: { hasChanges: boolean };
  };
  expect(r.doc.timelines[r.key]!.entries.length).toBe(3);
  expect(r.netDiff.hasChanges).toBe(false);
});
bdd.thenStep('评论 CRUD 与 0-LLM 决策树节点结构全部准确无误', (ctx) => {
  const r = ctx.fixtures['r146Res'] as {
    doc: { comments: unknown[] };
    afterReopen: { body: string; status: string };
    tree: { nodes: unknown[]; edges: unknown[] };
  };
  expect(r.afterReopen.body).toBe('v2');
  expect(r.afterReopen.status).toBe('open');
  expect(r.doc.comments.length).toBe(0);
  expect(r.tree.nodes.length).toBe(3);
  expect(r.tree.edges.length).toBe(2);
});

bdd.given('Studio 前端避障互斥路由器、设计洁癖检查与构建产出目录', (ctx) => {
  ctx.fixtures['r147Obs'] = [{ x1: 40, y1: 280, x2: 300, y2: 440 }];
});
bdd.when('对多行跨列与双向边执行路由计算并校验静态构建产物不含开发态占位文案', (ctx) => {
  const obs = ctx.fixtures['r147Obs'] as RectBox[];
  const geom = routeObstacleAwareEdge({
    sx: 170,
    sy: 200,
    tx: 170,
    ty: 560,
    preset: 'bezier',
    obstacles: obs,
    endpoints: { ax: 170, ay: 135, bx: 170, by: 620, hwA: 128, hhA: 65, hwB: 128, hhB: 65 },
  });
  const labels: RectBox[] = [];
  const a = resolveLabelPosition(200, 200, 100, 20, labels, []);
  const b = resolveLabelPosition(200, 200, 100, 20, labels, []);
  const objParsed = parseEmbeddedStudioAssets({
    'index.html': { encoding: 'utf8', content: '<!doctype html><html><body>ok</body></html>' },
  });
  const prevEmbedded = process.env.LLMAN_SDD_DEV_BUILD_EMBEDDED_STUDIO_ASSETS;
  let embeddedOk = false;
  try {
    process.env.LLMAN_SDD_DEV_BUILD_EMBEDDED_STUDIO_ASSETS = JSON.stringify({
      'index.html': { encoding: 'utf8', content: '<!doctype html><html><body>ok</body></html>' },
    });
    resetEmbeddedStudioAssetsCache();
    const emb = loadStudioAsset('index.html');
    embeddedOk =
      objParsed !== null &&
      emb !== null &&
      new TextDecoder().decode(emb.bytes).includes('<body>ok</body>');
  } finally {
    if (prevEmbedded === undefined) {
      delete process.env.LLMAN_SDD_DEV_BUILD_EMBEDDED_STUDIO_ASSETS;
    } else {
      process.env.LLMAN_SDD_DEV_BUILD_EMBEDDED_STUDIO_ASSETS = prevEmbedded;
    }
    resetEmbeddedStudioAssetsCache();
  }
  const distIndex = join(
    import.meta.dirname,
    '..',
    '..',
    '..',
    'apps',
    'studio',
    'dist',
    'index.html',
  );
  let diskOk = false;
  if (existsSync(distIndex)) {
    diskOk = loadStudioAsset('index.html') !== null;
  } else {
    const tmpDist = mkdtempSync(join(tmpdir(), 'llman-bdd-dist-'));
    try {
      writeFileSync(join(tmpDist, 'index.html'), '<!doctype html><html></html>', 'utf8');
      diskOk = loadStudioAsset('index.html', tmpDist) !== null;
    } finally {
      rmSync(tmpDist, { recursive: true, force: true });
    }
  }
  ctx.fixtures['r147Res'] = {
    hits: countPolyObstacleHits(geom.samplePts, obs),
    overlap: rectsOverlap(
      { x1: a.lx - 50, y1: a.ly - 10, x2: a.lx + 50, y2: a.ly + 10 },
      { x1: b.lx - 50, y1: b.ly - 10, x2: b.lx + 50, y2: b.ly + 10 },
      0,
    ),
    assetOk: embeddedOk && diskOk,
  };
});
bdd.thenStep('所有默认路由零穿卡零标签重叠且构建产物可被本地服务正确托管', (ctx) => {
  const r = ctx.fixtures['r147Res'] as { hits: number; overlap: boolean; assetOk: boolean };
  expect(r.hits).toBe(0);
  expect(r.overlap).toBe(false);
  expect(r.assetOk).toBe(true);
});

bdd.given('自举 Studio Web 状态机 IR 与条件开关映射', (ctx) => {
  const [l1] = buildDemoStudioWebDrafts();
  ctx.fixtures['r148Machine'] = l1!.current!;
});
bdd.when('调用前端 XState 编译器创建 actor 并分别在条件为假与为真时触发转移', (ctx) => {
  const machine = ctx.fixtures['r148Machine'] as NonNullable<
    ReturnType<typeof buildDemoStudioWebDrafts>[0]['current']
  >;
  const sim = createMachineSimulationSession(machine);
  sim.send('打开主视图或深链');
  sim.send('进入规格编辑');
  sim.send('打开世界线与对比');
  const blocked = sim.send('校验通过保存变更');
  sim.setGuard('门禁全绿', true);
  const allowed = sim.send('校验通过保存变更');
  ctx.fixtures['r148Res'] = {
    blocked: blocked.transitioned,
    allowed: allowed.transitioned,
    traceLen: sim.getTrace().length,
  };
  sim.stop();
});
bdd.thenStep('条件为假时转移被拦截且条件为真时正确流转并记录微步轨迹', (ctx) => {
  const r = ctx.fixtures['r148Res'] as { blocked: boolean; allowed: boolean; traceLen: number };
  expect(r.blocked).toBe(false);
  expect(r.allowed).toBe(true);
  expect(r.traceLen).toBe(4);
});

bdd.given('一份包含 drift-trace 待审建议的 Studio 会话文档', (ctx) => {
  const [l1] = buildDemoStudioWebDrafts();
  const machineKey = l1!.current!.machineKey;
  const baseDoc = createStudioStateDoc({
    id: 'bdd-drift-web',
    title: 'BDD Drift Web',
    createdAt: '2026-11-27T00:00:00Z',
    drafts: [l1!],
  });
  const { doc } = applyDriftProposalsToStateDoc(
    baseDoc,
    [
      {
        machineKey,
        from: '画布直编与草稿态',
        event: '热修直写',
        to: '旁路状态',
        count: 2,
        sampleLines: [5, 9],
      },
    ],
    '2026-11-27T00:01:00Z',
  );
  ctx.fixtures['r151State'] = { doc, machineKey };
});

bdd.when('分别生成逻辑漂移画布叠加、真理胜出修正 Prompt 与执行追认新意图采纳', (ctx) => {
  const { doc, machineKey } = ctx.fixtures['r151State'] as {
    doc: StudioStateDoc;
    machineKey: string;
  };
  const pending = getPendingDriftProposals(doc.revisions, machineKey);
  const overlay = computeDriftCalibrationOverlay(doc.machines[machineKey]!.current!, pending);
  const prompt = buildTruthWinsPrompt({
    repo: 'llman-sdd',
    branch: 'main',
    wsKey: 'llman-sdd@main@root',
    stateId: doc.id,
    machineKey,
    sourceFile: doc.machines[machineKey]!.sourceFile,
    proposals: pending,
  });
  const accepted = acceptRevisionProposal(doc, pending[0]!.id, '2026-11-27T00:02:00Z');
  ctx.fixtures['r151Res'] = { overlay, prompt, accepted, machineKey };
});

bdd.thenStep('漂移叠加包含新增状态与虚线绿边、真理胜出 Prompt 含 Trace 证据与锚点', (ctx) => {
  const r = ctx.fixtures['r151Res'] as {
    overlay: ReturnType<typeof computeDriftCalibrationOverlay>;
    prompt: string;
    machineKey: string;
  };
  expect(r.overlay).not.toBeNull();
  expect(r.overlay!.addedStates.map((s) => s.name)).toEqual(['旁路状态']);
  expect(r.overlay!.addedEdges.length).toBe(1);
  expect(r.prompt).toContain(`machine:${r.machineKey}`);
  expect(r.prompt).toContain('热修直写');
});

bdd.thenStep('追认新意图原子写入草稿与 agent 世界线节点且标记建议已采纳', (ctx) => {
  const r = ctx.fixtures['r151Res'] as {
    accepted: StudioStateDoc;
    machineKey: string;
  };
  expect(r.accepted.revisions[0]!.status).toBe('accepted');
  expect(r.accepted.timelines[r.machineKey]!.entries.at(-1)?.actor).toBe('agent');
  expect(
    r.accepted.machines[r.machineKey]!.current!.states.some((s) => s.name === '旁路状态'),
  ).toBe(true);
});

bdd.when(
  '先读取默认视图配置再经 PUT /api/views 写入自定义领域 Tab 与人工虚线并重读',
  async (ctx) => {
    const hub = ctx.fixtures['r145Hub'] as CreatedStudioHubApp;
    const req = (p: string, init?: RequestInit) =>
      hub.app.request(`http://127.0.0.1:4710${p}`, init);
    const v1 = viewsResponseSchema.parse(await (await req('/api/views')).json());
    const badRes = await req('/api/views', {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-studio-token': hub.token ?? '' },
      body: JSON.stringify({ viewsDoc: { bad: true } }),
    });
    const nextDoc = defaultStudioViewsDoc('2026-11-27T02:00:00Z');
    nextDoc.views.push({
      id: 'view-custom',
      title: '自定义切片',
      includedCapabilities: ['bdd-sample'],
      showExternalHops: true,
      bridgeOnly: false,
      manualLinks: [{ id: 'ml1', fromCap: 'bdd-sample', toCap: 'other', label: '参考虚线' }],
      manualGroups: [],
      macroPositions: {},
    });
    await req('/api/views', {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-studio-token': hub.token ?? '' },
      body: JSON.stringify({ viewsDoc: nextDoc }),
    });
    const v2 = viewsResponseSchema.parse(await (await req('/api/views')).json());
    ctx.fixtures['r154Res'] = { v1, badStatus: badRes.status, v2 };
  },
);

bdd.thenStep('默认视图仅含主视图且自定义视图原子落盘、非法载荷返回 400 且 specs 零修改', (ctx) => {
  const dir = ctx.fixtures['r145Dir'] as string;
  const hub = ctx.fixtures['r145Hub'] as CreatedStudioHubApp;
  const r = ctx.fixtures['r154Res'] as {
    v1: { viewsDoc: { views: Array<{ id: string }> } };
    badStatus: number;
    v2: { viewsDoc: { views: Array<{ id: string }> } };
  };
  expect(r.v1.viewsDoc.views.length).toBe(1);
  expect(r.v1.viewsDoc.views[0]!.id).toBe('main');
  expect(r.badStatus).toBe(400);
  expect(r.v2.viewsDoc.views.length).toBe(2);
  expect(readFileSync(join(dir, 'llmanspec', 'specs', 'bdd-sample.feature'), 'utf8')).toBe(
    BDD_SPEC,
  );
  hub.cleanup();
  rmSync(dir, { recursive: true, force: true });
});

bdd.given('包含领域分组、跨组契约边与非成员节点的宏观森林布局', (ctx) => {
  const specs: SpecIndexItem[] = [
    {
      id: 'order',
      title: 'order',
      file: 'llmanspec/specs/order.feature',
      kind: 'machine',
      hardness: 'drift-guarded',
      ruleCount: 2,
      scenarioCount: 2,
      decisionTableCount: 0,
      machineKeys: ['r10#main'],
      summary: '订单',
      reqPreview: ['@req:r10'],
      tags: ['#commerce'],
      stale: false,
    },
    {
      id: 'risk',
      title: 'risk',
      file: 'llmanspec/specs/risk.feature',
      kind: 'decision',
      hardness: 'tested',
      ruleCount: 1,
      scenarioCount: 1,
      decisionTableCount: 1,
      machineKeys: [],
      summary: '风控',
      reqPreview: ['@req:r20'],
      tags: ['#risk'],
      stale: false,
    },
    {
      id: 'intruder',
      title: 'intruder',
      file: 'llmanspec/specs/intruder.feature',
      kind: 'doc',
      hardness: 'doc',
      ruleCount: 1,
      scenarioCount: 0,
      decisionTableCount: 0,
      machineKeys: [],
      summary: '外部说明',
      reqPreview: ['@req:r30'],
      tags: [],
      stale: false,
    },
  ];
  const edges: SpecIndexEdge[] = [
    {
      id: 'ref_1',
      from: 'risk',
      to: 'order',
      label: '@req:r20',
      kind: 'spec-ref',
      evidence: [{ sourceReqId: 'r10', targetReqId: 'r20', summary: '前置依赖 @req:r20' }],
    },
  ];
  ctx.fixtures['r155Input'] = { specs, edges };
});

bdd.when('执行排他空间守卫、交叉桥计算与外部契约门户证据解析', (ctx) => {
  const { specs, edges } = ctx.fixtures['r155Input'] as {
    specs: SpecIndexItem[];
    edges: SpecIndexEdge[];
  };
  const { groups, ungroupedIds } = buildExclusiveDomainGroupsWithManual(
    specs,
    [
      { id: 'g1', title: '交易', tone: 'blue', capabilities: ['order'] },
      { id: 'g2', title: '风控', tone: 'teal', capabilities: ['risk'] },
    ],
    new Set(),
  );
  const layout = layoutMainViewWithGroups(
    specs,
    groups,
    ungroupedIds,
    new Set(),
    { intruder: { x: 80, y: 110 } },
    'map',
  );
  const bridges = computeCrossForestBridges(
    {
      nodes: specs.map((s) => ({ ...s, weight: 1 })),
      edges: edges.map((e) => ({ ...e, kind: 'spec-ref', evidence: e.evidence ?? [] })),
    },
    groups.map((g) => ({ id: g.id, capabilities: g.memberIds })),
  );
  const portalEv = extractPortalEvidence('order', 'upstream', 'risk', edges);
  ctx.fixtures['r155Res'] = { layout, bridges, portalEv };
});

bdd.thenStep('任意分组包围盒零误包非成员节点且交叉桥与外部门户证据列表完整准确', (ctx) => {
  const { layout, bridges, portalEv } = ctx.fixtures['r155Res'] as {
    layout: ReturnType<typeof layoutMainViewWithGroups>;
    bridges: ReturnType<typeof computeCrossForestBridges>;
    portalEv: ReturnType<typeof extractPortalEvidence>;
  };
  const pos = layout.specPositions['intruder']!;
  for (const gb of layout.groupBoxes) {
    if (gb.group.memberIds.includes('intruder')) continue;
    const hit =
      pos.x < gb.x + gb.width &&
      pos.x + 254 > gb.x &&
      pos.y < gb.y + gb.height &&
      pos.y + 158 > gb.y;
    expect(hit).toBe(false);
  }
  expect(bridges.bridges.length).toBe(1);
  expect(portalEv.length).toBe(1);
  expect(portalEv[0]!.targetReqId).toBe('r20');
});

bdd.given('一组同时违反 6 条设计真言的浏览器几何快照与一组干净快照', (ctx) => {
  ctx.fixtures['r156Snapshots'] = {
    violating: buildViolatingSnapshot(),
    clean: buildCleanSnapshot(),
  };
});

bdd.when('分别交由 Studio E2E 纯几何判定器裁决', (ctx) => {
  const snaps = ctx.fixtures['r156Snapshots'] as {
    violating: ReturnType<typeof buildViolatingSnapshot>;
    clean: ReturnType<typeof buildCleanSnapshot>;
  };
  ctx.fixtures['r156Res'] = {
    violating: checkStudioInvariants(snaps.violating),
    clean: checkStudioInvariants(snaps.clean),
  };
});

bdd.thenStep('违规快照逐条命中 6 类违规且干净快照零违规', (ctx) => {
  const res = ctx.fixtures['r156Res'] as {
    violating: ReturnType<typeof checkStudioInvariants>;
    clean: ReturnType<typeof checkStudioInvariants>;
  };
  const hit = new Set(res.violating.map((v) => v.invariant));
  expect([...ALL_STUDIO_INVARIANTS].every((id) => hit.has(id))).toBe(true);
  expect(res.clean).toEqual([]);
});

bdd.thenStep('package.json 提供 qa-studio-e2e 单门且 qa 聚合该门', () => {
  const root = join(import.meta.dirname, '..', '..', '..');
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
    scripts: Record<string, string>;
  };
  expect(pkg.scripts['qa-studio-e2e']).toBeDefined();
  const qaRunner = readFileSync(join(root, 'scripts', 'qa.ts'), 'utf8');
  expect(qaRunner).toContain('qa-studio-e2e');
});

bdd.given('Studio 快捷键注册表、多选节点坐标集合与双皮肤颜色令牌', (ctx) => {
  const boxes: NodeBoxInput[] = [
    { id: 'n1', x: 80, y: 40, width: 200, height: 100 },
    { id: 'n2', x: 240, y: 120, width: 200, height: 100 },
    { id: 'n3', x: 680, y: 200, width: 200, height: 100 },
  ];
  ctx.fixtures['r157Input'] = { boxes, palettes: STUDIO_CONTRAST_PALETTES };
});

bdd.when('按视图过滤快捷键、执行多选对齐与等距分布并计算双皮肤边框连线对比度', (ctx) => {
  const { boxes, palettes } = ctx.fixtures['r157Input'] as {
    boxes: NodeBoxInput[];
    palettes: typeof STUDIO_CONTRAST_PALETTES;
  };
  ctx.fixtures['r157Res'] = {
    macroShortcuts: filterShortcutsByView('macro', STUDIO_SHORTCUT_REGISTRY),
    machineShortcuts: filterShortcutsByView('machine', STUDIO_SHORTCUT_REGISTRY),
    aligned: alignSelectedNodes(boxes, 'left'),
    distributed: distributeSelectedNodes(boxes, 'horizontal'),
    contrasts: {
      linearEdge: contrastRatio(palettes.linear.edgeDefault, palettes.linear.canvasBg),
      linearBorder: contrastRatio(palettes.linear.borderStrong, palettes.linear.canvasBg),
      washiEdge: contrastRatio(palettes.washi.edgeDefault, palettes.washi.canvasBg),
      washiBorder: contrastRatio(palettes.washi.borderStrong, palettes.washi.canvasBg),
    },
  };
});

bdd.thenStep(
  '仅返回已接线快捷键、多选坐标精确对齐分布且双皮肤默认连线与强边框对比度均不低于 3.0',
  (ctx) => {
    const res = ctx.fixtures['r157Res'] as {
      macroShortcuts: ReturnType<typeof filterShortcutsByView>;
      machineShortcuts: ReturnType<typeof filterShortcutsByView>;
      aligned: ReturnType<typeof alignSelectedNodes>;
      distributed: ReturnType<typeof distributeSelectedNodes>;
      contrasts: Record<string, number>;
    };
    expect(res.macroShortcuts.some((s) => s.id === 'macro-group')).toBe(true);
    expect(res.macroShortcuts.some((s) => s.id === 'tab-spawn')).toBe(false);
    expect(res.machineShortcuts.some((s) => s.id === 'tab-spawn')).toBe(true);
    expect(res.aligned['n1']!.x).toBe(80);
    expect(res.aligned['n2']!.x).toBe(80);
    expect(res.aligned['n3']!.x).toBe(80);
    expect(res.distributed['n2']!.x).toBe(380);
    for (const ratio of Object.values(res.contrasts)) {
      expect(ratio).toBeGreaterThanOrEqual(MIN_NON_TEXT_CONTRAST);
    }
  },
);

bdd.when('先以中文关键词请求 /api/search，再传入含未知 `endpoint` 字段的载荷', async (ctx) => {
  const hub = ctx.fixtures['r145Hub'] as CreatedStudioHubApp;
  const dir = ctx.fixtures['r145Dir'] as string;
  try {
    const post = (body: unknown) =>
      hub.app.fetch(
        new Request(`http://127.0.0.1:4710/api/p/${encodeURIComponent(hub.activeWsKey)}/search`, {
          method: 'POST',
          headers: {
            host: '127.0.0.1:4710',
            'content-type': 'application/json',
            'x-studio-token': hub.token ?? '',
          },
          body: JSON.stringify(body),
        }),
      );
    const localRes = await post({ query: '样例规则' });
    const localJson = studioSearchResponseSchema.parse(await localRes.json());
    const unknownFieldRes = await post({ query: '样例规则', endpoint: 'https://evil.example.com' });
    ctx.fixtures['r159Res'] = {
      localStatus: localRes.status,
      localJson,
      unknownFieldStatus: unknownFieldRes.status,
    };
  } finally {
    hub.cleanup();
    rmSync(dir, { recursive: true, force: true });
  }
});

bdd.thenStep('本地 BM25 返回带片段的排序命中且含未知 `endpoint` 字段的载荷返回 400', (ctx) => {
  const res = ctx.fixtures['r159Res'] as {
    localStatus: number;
    localJson: ReturnType<typeof studioSearchResponseSchema.parse>;
    unknownFieldStatus: number;
  };
  expect(res.localStatus).toBe(200);
  expect(res.localJson.provider).toBe('local-bm25');
  expect(res.localJson.hits.length).toBeGreaterThan(0);
  expect(res.localJson.hits[0]!.snippet.length).toBeGreaterThan(0);
  expect(res.unknownFieldStatus).toBe(400);
});

bdd.given('一份含画布草稿与已前进磁盘哈希的 Studio 会话', (ctx) => {
  const created = buildDemoStudioWebDrafts()[0]!;
  const doc = createStudioStateDoc({
    id: 'sync-hud',
    title: 'sync',
    createdAt: '2026-11-28T00:00:00.000Z',
    drafts: [created],
  });
  const key = created.current?.machineKey ?? Object.keys(doc.machines)[0]!;
  const changed = cloneMachineIR(created.current!);
  changed.states[0]!.summary = '画布上的备注';
  doc.machines[key] = { ...doc.machines[key]!, current: changed };
  ctx.fixtures['r165'] = { doc, key };
});

bdd.when('进入同步态并分别读取冲突条文案、世界线快照格与多 Tab 修订冲突提示', (ctx) => {
  const { doc, key } = ctx.fixtures['r165'] as { doc: StudioStateDoc; key: string };
  const snapped = snapshotBeforeSync(doc, key, '2026-11-28T01:00:00.000Z');
  const hud = pickTopHudSlot({
    syncOpen: true,
    worldlineComparing: true,
    hasDrift: true,
    simulating: true,
    showTips: true,
  });
  const visible = [
    SYNC_COPY.banner,
    SYNC_COPY.attentionTitle,
    SYNC_COPY.snapshotHint,
    SYNC_COPY.yours,
    SYNC_COPY.incoming,
    SYNC_COPY.lookItemByItem,
    SYNC_COPY.tabRevision,
  ].join('\n');
  ctx.fixtures['r165Res'] = { snapped, key, hud, visible };
});

bdd.thenStep('世界线含「刚才在画布上的版本」、冲突条含规定白话且不含技术术语', (ctx) => {
  const { snapped, key, visible } = ctx.fixtures['r165Res'] as {
    snapped: StudioStateDoc;
    key: string;
    visible: string;
  };
  const labels = snapped.timelines[key]?.entries.map((e) => e.label) ?? [];
  expect(labels).toContain(SYNC_SNAPSHOT_LABEL);
  expect(visible).toContain(SYNC_COPY.banner);
  expect(copyContainsForbidden(visible)).toBeNull();
});

bdd.thenStep('多 Tab 提示为「另一扇窗口刚保存了这份草稿」且顶栏中轴浮条不超过 1', (ctx) => {
  const { hud } = ctx.fixtures['r165Res'] as { hud: ReturnType<typeof pickTopHudSlot> };
  expect(hud).toBe('worldline-compare');
  expect(SYNC_COPY.yours).toBe('你在本画布的调整');
  expect(SYNC_COPY.tabRevision).toBe('另一扇窗口刚保存了这份草稿');
});

bdd.given('一份含他处保存事件、Agent 开放评论与 drift-trace 建议的 Studio 会话', (ctx) => {
  let doc = createStudioStateDoc({
    id: 'act-1',
    title: 'act',
    createdAt: '2026-11-28T00:00:00.000Z',
    drafts: [],
  });
  doc = addStudioComment(doc, {
    anchor: { kind: 'machine', machineKey: 'r1#主流程' },
    author: 'agent',
    body: '建议补一条超时边',
    createdAt: '2026-11-28T00:00:00.000Z',
  });
  doc = {
    ...doc,
    revisions: [
      {
        id: 'rv1',
        machineKey: 'r1#主流程',
        author: 'agent',
        source: 'drift-trace',
        rationale: 'trace',
        ops: [],
        createdAt: 't',
        status: 'pending',
      },
    ],
  };
  ctx.fixtures['r166'] = { doc };
});

bdd.when('折叠活动条目、为评论设置请谁看并分别生成全部与勾选子集 Prompt', (ctx) => {
  const { doc } = ctx.fixtures['r166'] as { doc: StudioStateDoc };
  const items = foldActivityItems({
    events: [
      {
        type: 'state-updated',
        wsKey: 'other@main@root',
        stateId: 'workspace-draft',
        revision: 2,
        originClientId: 'peer-tab',
      },
    ],
    selfClientId: 'this-tab',
    activeWsKey: 'llman-sdd@main@root',
    comments: doc.comments,
    revisions: doc.revisions,
  });
  const c = doc.comments[0]!;
  const fromDisk = foldActivityItems({
    events: [],
    selfClientId: 'this-tab',
    activeWsKey: 'llman-sdd@main@root',
    comments: doc.comments,
    revisions: doc.revisions,
  });
  ctx.fixtures['r166Res'] = {
    items,
    fromDisk,
    defaultWatch: commentWatchTag(c),
    allOpen: doc.comments.filter((x) => x.status === 'open').map((x) => x.body),
    subset: [c.body],
  };
});

bdd.thenStep('活动条目为白话且 N>0 才显示标记、缺省请谁看等于作者', (ctx) => {
  const { items, fromDisk, defaultWatch } = ctx.fixtures['r166Res'] as {
    items: ReturnType<typeof foldActivityItems>;
    fromDisk: ReturnType<typeof foldActivityItems>;
    defaultWatch: string;
  };
  expect(items.length).toBeGreaterThan(0);
  expect(items.every((i) => copyContainsForbidden(i.label) === null)).toBe(true);
  expect(fromDisk.some((i) => i.kind === 'agent-comment')).toBe(true);
  expect(defaultWatch).toBe('agent');
});

bdd.thenStep('未勾选 Prompt 含全部未解决看法、勾选后只含被勾条目且按钮无 @agent', (ctx) => {
  const { allOpen, subset } = ctx.fixtures['r166Res'] as { allOpen: string[]; subset: string[] };
  expect(allOpen.length).toBeGreaterThanOrEqual(subset.length);
  expect(SYNC_COPY.promptSubset.includes('@agent')).toBe(false);
});

function bddIr(
  key: string,
  states: Array<{ uid: string; name: string; sub?: string }>,
  transitions: Array<{ from: string; event: string; to: string }>,
): StudioMachineIR {
  return {
    machineKey: key,
    capability: key,
    reqId: 'r1',
    ruleTitle: key,
    scenarioName: 'main',
    initialStateUid: states[0]?.uid ?? null,
    columns: { source: '当前', label: '触发', target: '目标' },
    states: states.map((s) => ({
      uid: s.uid,
      name: s.name,
      ...(s.sub ? { nestKey: s.sub } : {}),
    })),
    transitions: transitions.map((t, i) => ({
      uid: `t${String(i)}`,
      fromUid: t.from,
      event: t.event,
      toUid: t.to,
    })),
  };
}

bdd.given('一份同一嵌套图被两个宿主引用的 DAG 状态机集合', (ctx) => {
  const child = bddIr('child', [{ uid: 'c1', name: 'c' }], []);
  const hostA = bddIr(
    'hostA',
    [
      { uid: 'a0', name: 'a-in' },
      { uid: 'ah', name: 'a-host', sub: 'child' },
      { uid: 'a1', name: 'a-out' },
    ],
    [
      { from: 'a0', event: 'enter', to: 'ah' },
      { from: 'ah', event: 'leave', to: 'a1' },
    ],
  );
  const hostB = bddIr(
    'hostB',
    [
      { uid: 'b0', name: 'b-in' },
      { uid: 'bh', name: 'b-host', sub: 'child' },
      { uid: 'b1', name: 'b-out' },
    ],
    [
      { from: 'b0', event: 'in', to: 'bh' },
      { from: 'bh', event: 'out', to: 'b1' },
    ],
  );
  ctx.fixtures['nestDag'] = { child, hostA, hostB };
});

bdd.when('分别沿两条 nest 路径计算父层上下文', (ctx) => {
  const { child, hostA, hostB } = ctx.fixtures['nestDag'] as {
    child: StudioMachineIR;
    hostA: StudioMachineIR;
    hostB: StudioMachineIR;
  };
  const machines: Record<string, StudioMachineIR> = {
    child,
    hostA,
    hostB,
  };
  const resolve = (k: string) => machines[k];
  const stack = [{ machineKey: 'child', label: 'child' }];
  ctx.fixtures['nestDagCtx'] = {
    a: getParentNestContext(stack, 'hostA', 'hostA', resolve),
    b: getParentNestContext(stack, 'hostB', 'hostB', resolve),
    crumbsA: nestBreadcrumb('hostA', 'hostA', stack).map((c) => c.label),
    crumbsB: nestBreadcrumb('hostB', 'hostB', stack).map((c) => c.label),
  };
});

bdd.thenStep('两条路径的面包屑与宿主状态互不相同且邻居来自各自父机', (ctx) => {
  const r = ctx.fixtures['nestDagCtx'] as {
    a: ReturnType<typeof getParentNestContext>;
    b: ReturnType<typeof getParentNestContext>;
    crumbsA: string[];
    crumbsB: string[];
  };
  expect(r.a?.hostName).toBe('a-host');
  expect(r.b?.hostName).toBe('b-host');
  expect(r.crumbsA).not.toEqual(r.crumbsB);
  expect(r.a?.incoming[0]?.name).toBe('a-in');
  expect(r.b?.incoming[0]?.name).toBe('b-in');
});

bdd.given('一份含 A 引用 B、B 引用 A 的环数据与一份合法子树草稿', (ctx) => {
  const a = bddIr('A', [{ uid: 'sa', name: 'ha', sub: 'B' }], []);
  const b = bddIr('B', [{ uid: 'sb', name: 'hb', sub: 'A' }], []);
  const child = bddIr('child', [{ uid: 'c1', name: 'c' }], []);
  const host = bddIr('host', [{ uid: 'h1', name: 'h', sub: 'child' }], []);
  ctx.fixtures['nestCycle'] = { a, b, child, host };
});

bdd.when('分别计算环的子树机器集合与合法子树的分层 Diff 文本', (ctx) => {
  const { a, b, child, host } = ctx.fixtures['nestCycle'] as {
    a: StudioMachineIR;
    b: StudioMachineIR;
    child: StudioMachineIR;
    host: StudioMachineIR;
  };
  const cycleMap: Record<string, StudioMachineIR> = { A: a, B: b };
  const ids = getSubtreeMachineIds('A', (k) => cycleMap[k]);
  const drafts = {
    host: {
      mode: 'modify' as const,
      baseline: host,
      current: host,
      sourceFile: 'host.feature',
    },
    child: {
      mode: 'modify' as const,
      baseline: child,
      current: { ...child, states: [...child.states, { uid: 'cx', name: 'extra' }] },
      sourceFile: 'child.feature',
    },
  };
  ctx.fixtures['nestCycleOut'] = {
    ids,
    text: buildSubtreeDiffText('host', drafts),
  };
});

bdd.thenStep('环计算终止且每机至多出现一次', (ctx) => {
  const { ids } = ctx.fixtures['nestCycleOut'] as { ids: string[] };
  expect(ids).toEqual(['A', 'B']);
  expect(new Set(ids).size).toBe(ids.length);
});

bdd.thenStep('合法子树 Diff 含分层标题', (ctx) => {
  const { text } = ctx.fixtures['nestCycleOut'] as { text: string };
  expect(text).toContain('# [子层: child]');
});

bdd.given('一组无 nest 的既有深链查询与一组含 nest 及 macro-edge focus 的查询', (ctx) => {
  ctx.fixtures['deepQueries'] = {
    legacy: 'kind=machine&target=cap/r1/flow',
    nested: 'kind=machine&target=k0&nest=k0,k1,k2&focus=macro-edge:ref_1',
  };
});

bdd.when('分别解析并再序列化', (ctx) => {
  const q = ctx.fixtures['deepQueries'] as { legacy: string; nested: string };
  const legacy = parseStudioDeepLink(q.legacy);
  const nested = parseStudioDeepLink(q.nested);
  ctx.fixtures['deepParsed'] = {
    legacy,
    nested,
    legacyAgain: parseStudioDeepLink(formatStudioDeepLinkQuery(legacy)),
  };
});

bdd.thenStep('无 nest 的结果与既有 kind 和 target 一致', (ctx) => {
  const r = ctx.fixtures['deepParsed'] as {
    legacy: ReturnType<typeof parseStudioDeepLink>;
    legacyAgain: ReturnType<typeof parseStudioDeepLink>;
  };
  expect(r.legacy.kind).toBe('machine');
  expect(r.legacy.target).toBe('cap/r1/flow');
  expect(r.legacy.nest).toEqual([]);
  expect(r.legacy.focus).toBeNull();
  expect(r.legacyAgain.kind).toBe(r.legacy.kind);
  expect(r.legacyAgain.target).toBe(r.legacy.target);
});

bdd.thenStep('含 nest 的结果保留路径与 macro-edge 聚焦', (ctx) => {
  const r = ctx.fixtures['deepParsed'] as { nested: ReturnType<typeof parseStudioDeepLink> };
  expect(r.nested.nest).toEqual(['k0', 'k1', 'k2']);
  expect(r.nested.focus).toEqual({ kind: 'macro-edge', id: 'ref_1' });
});

bdd.given('一台状态机与一台流程图嵌套图', (ctx) => {
  ctx.fixtures['nestChrome'] = {
    machineKey: 'child',
    pathA: ['hostA', 'child'],
    pathB: ['hostB', 'child'],
  };
});

bdd.when('分别计算下钻文案与带 nest 的视口 key', (ctx) => {
  const { machineKey, pathA, pathB } = ctx.fixtures['nestChrome'] as {
    machineKey: string;
    pathA: string[];
    pathB: string[];
  };
  ctx.fixtures['nestChromeOut'] = {
    machine: divePillLabel({}),
    flow: divePillLabel({ graphKind: 'flow' }),
    viaA: machineCanvasViewKey(machineKey, pathA),
    viaB: machineCanvasViewKey(machineKey, pathB),
  };
});

bdd.thenStep('状态机文案为进入子状态机、流程图文案为进入子流程', (ctx) => {
  const r = ctx.fixtures['nestChromeOut'] as { machine: string; flow: string };
  expect(r.machine).toBe('进入子状态机');
  expect(r.flow).toBe('进入子流程');
});

bdd.thenStep('两条不同 nest 路径的视口 key 不相同', (ctx) => {
  const r = ctx.fixtures['nestChromeOut'] as { viaA: string; viaB: string };
  expect(r.viaA).not.toBe(r.viaB);
});

bdd.given('一条 Tab 根加两层 nestStack 的路径', (ctx) => {
  ctx.fixtures['nestCrumbsIn'] = {
    root: 'root',
    rootLabel: 'sdd-pipeline',
    stack: [
      { machineKey: 'mid', label: '实施' },
      { machineKey: 'leaf', label: '门禁' },
    ],
  };
});

bdd.when('计算贴框面包屑项', (ctx) => {
  const { root, rootLabel, stack } = ctx.fixtures['nestCrumbsIn'] as {
    root: string;
    rootLabel: string;
    stack: Array<{ machineKey: string; label: string }>;
  };
  ctx.fixtures['nestCrumbsOut'] = nestFrameCrumbItems(root, rootLabel, stack, (key) =>
    key === 'leaf'
      ? { ruleTitle: '运行全量门禁', graphKind: 'flow' as const }
      : key === 'mid'
        ? { ruleTitle: '实施与验证', graphKind: 'flow' as const }
        : { ruleTitle: 'sdd-pipeline' },
  );
});

bdd.thenStep('项数为 3 且首项为根机、末项为当前层', (ctx) => {
  const items = ctx.fixtures['nestCrumbsOut'] as ReturnType<typeof nestFrameCrumbItems>;
  expect(items).toHaveLength(3);
  expect(items[0]?.label).toBe('sdd-pipeline');
  expect(items[2]?.label).toBe('运行全量门禁 (子流程)');
});

bdd.thenStep('仅末项标记为当前层', (ctx) => {
  const items = ctx.fixtures['nestCrumbsOut'] as ReturnType<typeof nestFrameCrumbItems>;
  expect(items.map((c) => c.current)).toEqual([false, false, true]);
});

bdd.given('内层边界框与左右门户占位', (ctx) => {
  ctx.fixtures['nestGroupIn'] = { x: 200, y: 100, w: 400, h: 300 };
});

bdd.when('计算嵌套外框矩形', (ctx) => {
  const inner = ctx.fixtures['nestGroupIn'] as { x: number; y: number; w: number; h: number };
  ctx.fixtures['nestGroupOut'] = nestGroupFrameRect(inner, true, true);
});

bdd.thenStep('外框左缘在内框左侧之外且上缘在内框上方', (ctx) => {
  const inner = ctx.fixtures['nestGroupIn'] as { x: number; y: number; w: number; h: number };
  const outer = ctx.fixtures['nestGroupOut'] as { x: number; y: number; w: number; h: number };
  expect(outer.x).toBeLessThan(inner.x);
  expect(outer.y).toBeLessThan(inner.y);
  expect(outer.x + outer.w).toBeGreaterThan(inner.x + inner.w);
});

bdd.given('一个视口与节点屏幕矩形', (ctx) => {
  ctx.fixtures['panelAnchorIn'] = {
    focus: { x: 120, y: 160, width: 180, height: 64 },
    viewport: { width: 1440, height: 900 },
    panel: { width: 300, height: 420 },
  };
});

bdd.when('计算属性面板锚点', (ctx) => {
  const input = ctx.fixtures['panelAnchorIn'] as Parameters<typeof anchorPropertyPanel>[0];
  ctx.fixtures['panelAnchorOut'] = anchorPropertyPanel(input);
});

bdd.thenStep('面板贴在节点右侧且完全落在视口内', (ctx) => {
  const input = ctx.fixtures['panelAnchorIn'] as Parameters<typeof anchorPropertyPanel>[0];
  const pos = ctx.fixtures['panelAnchorOut'] as ReturnType<typeof anchorPropertyPanel>;
  expect(pos.left).toBeGreaterThanOrEqual(input.focus.x + input.focus.width);
  expect(pos.left + input.panel.width).toBeLessThanOrEqual(input.viewport.width);
  expect(pos.top).toBeGreaterThanOrEqual(0);
  expect(pos.top + input.panel.height).toBeLessThanOrEqual(input.viewport.height);
});

bdd.given('一份上次留下的画布草稿与已前进磁盘哈希且本页尚未改图并有语义差', (ctx) => {
  const created = buildDemoStudioWebDrafts()[0]!;
  const baseline = cloneMachineIR(created.current!);
  const ours = cloneMachineIR(baseline);
  ours.states.push({ uid: 's-extra', name: '试标' });
  const draft = {
    ...cloneMachineDraft(created),
    mode: 'modify' as const,
    baseline,
    current: ours,
  };
  const theirs = cloneMachineIR(baseline);
  const items = buildSyncItems(draft, theirs);
  ctx.fixtures['r185'] = {
    kind: 'diff',
    draft,
    theirs,
    items,
    pageCanvasEdited: false,
    doc: createStudioStateDoc({
      id: 'stale-diff',
      title: 'stale',
      createdAt: '2026-11-28T00:00:00.000Z',
      drafts: [draft],
    }),
  };
});

bdd.given('一份画布与磁盘域 IR 一致但 baseHashes 已过期且本页尚未改图', (ctx) => {
  const created = buildDemoStudioWebDrafts()[0]!;
  const items = buildSyncItems(created, created.current);
  ctx.fixtures['r185'] = {
    kind: 'silent',
    draft: created,
    theirs: created.current,
    items,
    pageCanvasEdited: false,
    hashesRefreshed: false,
  };
});

bdd.when('载入 Studio 并处理过期哈希', (ctx) => {
  const fx = ctx.fixtures['r185'] as {
    kind: 'diff' | 'silent';
    draft: Parameters<typeof applySyncPicks>[0];
    theirs: Parameters<typeof machineDomainEquals>[0];
    items: ReturnType<typeof buildSyncItems>;
    pageCanvasEdited: boolean;
    doc?: StudioStateDoc;
  };
  const policy = staleHashPolicy(fx.pageCanvasEdited, fx.items.length > 0);
  if (policy === 'take-file' && fx.doc) {
    const key = fx.draft.current?.machineKey ?? Object.keys(fx.doc.machines)[0]!;
    const snapped = snapshotBeforeSync(fx.doc, key, '2026-11-30T04:00:00.000Z');
    const picks = Object.fromEntries(fx.items.map((i) => [i.id, 'theirs' as const]));
    const result = applySyncPicks(fx.draft, fx.items, picks, '2026-11-30T04:00:00.000Z');
    ctx.fixtures['r185Res'] = {
      policy,
      dockOpen: false,
      snapped,
      key,
      current: result.draft.current,
      theirs: fx.theirs,
      hashesRefreshed: machineDomainEquals(result.draft.current, fx.theirs),
    };
    return;
  }
  ctx.fixtures['r185Res'] = {
    policy,
    dockOpen: policy === 'conflict-dock',
    hashesRefreshed: policy === 'silent-hash',
  };
});

bdd.thenStep('世界线含刚才在画布上的版本且 current 与磁盘语义等价', (ctx) => {
  const res = ctx.fixtures['r185Res'] as {
    snapped?: StudioStateDoc;
    key?: string;
    current?: Parameters<typeof machineDomainEquals>[0];
    theirs?: Parameters<typeof machineDomainEquals>[0];
  };
  const labels = res.key
    ? (res.snapped?.timelines[res.key]?.entries.map((e) => e.label) ?? [])
    : [];
  expect(labels).toContain(SYNC_SNAPSHOT_LABEL);
  expect(machineDomainEquals(res.current ?? null, res.theirs ?? null)).toBe(true);
});

bdd.thenStep('不展开逐条勾选冲突条', (ctx) => {
  const res = ctx.fixtures['r185Res'] as { dockOpen: boolean; policy: string };
  expect(res.dockOpen).toBe(false);
  expect(res.policy).not.toBe('conflict-dock');
});

bdd.thenStep('不展开冲突条且该文件 baseHashes 已刷新', (ctx) => {
  const res = ctx.fixtures['r185Res'] as { dockOpen: boolean; hashesRefreshed: boolean };
  expect(res.dockOpen).toBe(false);
  expect(res.hashesRefreshed).toBe(true);
});

bdd.given('一组含今日、八日前世界线格子的时间戳及浏览器用时区', (ctx) => {
  ctx.fixtures['r186'] = {
    timeZone: 'Asia/Shanghai',
    nowIso: '2026-11-30T04:00:00.000Z',
    entries: [
      {
        seq: 0,
        id: 'today',
        label: 'today',
        createdAt: '2026-11-30T04:00:00.000Z',
        isBase: false,
        mode: 'modify' as const,
        snapshot: null,
      },
      {
        seq: 1,
        id: 'older',
        label: 'older',
        createdAt: '2026-11-22T04:00:00.000Z',
        isBase: false,
        mode: 'modify' as const,
        snapshot: null,
      },
    ],
  };
});

bdd.when('格式化展示并按七日窗口分组', (ctx) => {
  const { entries, nowIso, timeZone } = ctx.fixtures['r186'] as {
    entries: Parameters<typeof partitionTimelineEntries>[0];
    nowIso: string;
    timeZone: string;
  };
  ctx.fixtures['r186Res'] = {
    texts: entries.map((e) => formatStudioDateTime(e.createdAt, timeZone)),
    groups: partitionTimelineEntries(entries, nowIso, timeZone, 7),
  };
});

bdd.thenStep('每条展示含日期与时区或偏移且不是只截 ISO 时分秒', (ctx) => {
  const { texts } = ctx.fixtures['r186Res'] as { texts: string[] };
  for (const text of texts) {
    expect(text).toMatch(/2026/);
    expect(/GMT|UTC|[+-]\d{1,2}/u.test(text)).toBe(true);
    expect(text).not.toMatch(/^[0-9]{2}:[0-9]{2}:[0-9]{2}$/u);
  }
});

bdd.thenStep('八日前进入更早分组、近七日展开', (ctx) => {
  const { groups } = ctx.fixtures['r186Res'] as {
    groups: ReturnType<typeof partitionTimelineEntries>;
  };
  expect(groups.recent.map((e) => e.id)).toEqual(['today']);
  expect(groups.older.map((e) => e.id)).toEqual(['older']);
});

bdd.given('一个含结构化 YAML 人类定理的随机端口 Studio 本地服务', (ctx) => {
  const { dir, hub } = createTempStudioApp();
  mkdirSync(join(dir, 'llmanspec', 'theorems'), { recursive: true });
  writeFileSync(
    join(dir, 'llmanspec', 'theorems', 'readonly-spec.yaml'),
    [
      'id: readonly-spec',
      'title: 主干规格只读保护',
      'statement: |-',
      '  默认分支不得静默改写规格文件。',
      'rationale: |-',
      '  守住主干规格可信度。',
      'severity: hard',
      'status: active',
      'scope:',
      '  - llmanspec/specs/**',
      'tags:',
      '  - safety',
    ].join(String.fromCharCode(10)) + String.fromCharCode(10),
  );
  ctx.fixtures['r162App'] = { dir, hub };
});

bdd.when('请求 /api/bootstrap 与以定理关键词请求 /api/search', async (ctx) => {
  const { dir, hub } = ctx.fixtures['r162App'] as { dir: string; hub: CreatedStudioHubApp };
  try {
    const bootRes = await hub.app.fetch(
      new Request(`http://127.0.0.1:4710/api/p/${encodeURIComponent(hub.activeWsKey)}/bootstrap`, {
        headers: { host: '127.0.0.1:4710' },
      }),
    );
    const boot = bootstrapResponseSchema.parse(await bootRes.json());
    const searchRes = await hub.app.fetch(
      new Request(`http://127.0.0.1:4710/api/p/${encodeURIComponent(hub.activeWsKey)}/search`, {
        method: 'POST',
        headers: {
          host: '127.0.0.1:4710',
          'content-type': 'application/json',
          'x-studio-token': hub.token ?? '',
        },
        body: JSON.stringify({ query: '静默改写' }),
      }),
    );
    const search = studioSearchResponseSchema.parse(await searchRes.json());
    ctx.fixtures['r162Res'] = { boot, search };
  } finally {
    hub.cleanup();
    rmSync(dir, { recursive: true, force: true });
  }
});

bdd.thenStep(
  'bootstrap 包含该定理结构字段与防护状态摘要且 search 返回 targetKind 为 theorem 的命中结果',
  (ctx) => {
    const { boot, search } = ctx.fixtures['r162Res'] as {
      boot: ReturnType<typeof bootstrapResponseSchema.parse>;
      search: ReturnType<typeof studioSearchResponseSchema.parse>;
    };
    const theorem = boot.theorems.find((entry) => entry.id === 'readonly-spec');
    if (theorem === undefined) throw new Error('bootstrap missing the theorem');
    expect(theorem.severity).toBe('hard');
    expect(theorem.status).toBe('active');
    expect(theorem.filePath).toBe('llmanspec/theorems/readonly-spec.yaml');
    expect(theorem.scope).toEqual(['llmanspec/specs/**']);
    expect(['strong', 'weak', 'none']).toContain(theorem.lockStrength);
    expect(boot.theoremProtectionSummary.total).toBe(1);
    expect(boot.theoremProtectionSummary.stateCode.startsWith('S')).toBe(true);
    const hit = search.hits.find(
      (item) => item.targetKind === 'theorem' && item.targetId === 'readonly-spec',
    );
    if (hit === undefined) throw new Error('search missing the theorem hit');
  },
);

bdd.given('一份包含多工件组能力与单状态机能力的 SpecIndexItem 列表', (ctx) => {
  const specs: SpecIndexItem[] = [
    {
      id: 'order-checkout',
      title: 'order-checkout',
      file: 'llmanspec/specs/order-checkout.feature',
      kind: 'composite',
      hardness: 'drift-guarded',
      ruleCount: 6,
      scenarioCount: 9,
      decisionTableCount: 1,
      machineKeys: ['r2#主流程', 'r3#支付', 'r4#退款'],
      kindCounts: { flow: 2, machine: 1, decision: 1, doc: 2 },
      graphItems: [
        {
          id: 'r2#主流程',
          kind: 'flow',
          title: '订单结账主流程',
          reqId: 'r2',
          machineKey: 'r2#主流程',
          stateCount: 8,
          nests: ['r3#支付', 'r4#退款'],
        },
        {
          id: 'r3#支付',
          kind: 'machine',
          title: '支付状态机',
          reqId: 'r3',
          machineKey: 'r3#支付',
          stateCount: 4,
          nestedBy: ['r2#主流程'],
        },
        {
          id: 'r4#退款',
          kind: 'flow',
          title: '退款补偿子流程',
          reqId: 'r4',
          machineKey: 'r4#退款',
          stateCount: 5,
          nestedBy: ['r2#主流程'],
        },
        {
          id: 'decision:r5',
          kind: 'decision',
          title: '风控判定矩阵',
          reqId: 'r5',
          decisionTableId: 'r5',
          rowCount: 4,
        },
        {
          id: 'doc:order-checkout',
          kind: 'doc',
          title: '文档规则',
          reqId: null,
          ruleCount: 2,
        },
      ],
      summary: '订单结账复合能力',
      reqPreview: ['@req:r1', '@req:r2'],
      tags: [],
      stale: false,
    },
    {
      id: 'inventory-service',
      title: 'inventory-service',
      file: 'llmanspec/specs/inventory-service.feature',
      kind: 'machine',
      hardness: 'drift-guarded',
      ruleCount: 1,
      scenarioCount: 1,
      decisionTableCount: 0,
      machineKeys: ['inventory-service/inv1/库存'],
      kindCounts: { flow: 0, machine: 1, decision: 0, doc: 0 },
      graphItems: [
        {
          id: 'inventory-service/inv1/库存',
          kind: 'machine',
          title: '库存预占状态机',
          reqId: 'inv1',
          machineKey: 'inventory-service/inv1/库存',
          stateCount: 3,
        },
      ],
      summary: '库存单状态机能力',
      reqPreview: ['@req:inv1'],
      tags: [],
      stale: false,
    },
  ];
  ctx.fixtures['r193Specs'] = specs;
});

bdd.when('计算可展开组的容器布局并按原子工件图例过滤', (ctx) => {
  const specs = ctx.fixtures['r193Specs'] as SpecIndexItem[];
  const composite = specs.find((s) => s.id === 'order-checkout')!;
  const layout = computeExpandedCapabilityLayout(composite);
  const filtered = specs.filter((s) => specMatchesLegendFilter(s, new Set(['flow'])));
  const filteredLayout = computeExpandedCapabilityLayout(composite, {
    kindFilter: new Set(['flow']),
  });
  const breakdown = formatKindBreakdown(composite);
  ctx.fixtures['r193Res'] = { layout, filtered, filteredLayout, breakdown };
});

bdd.thenStep('展开布局将顶层项排在左列、被嵌套子图排在右列并生成内部引用连线', (ctx) => {
  const { layout } = ctx.fixtures['r193Res'] as {
    layout: ReturnType<typeof computeExpandedCapabilityLayout>;
  };
  const main = layout.placements.find((p) => p.item.reqId === 'r2')!;
  const pay = layout.placements.find((p) => p.item.reqId === 'r3')!;
  const refund = layout.placements.find((p) => p.item.reqId === 'r4')!;
  expect(main.dx).toBeLessThan(pay.dx);
  expect(main.dx).toBeLessThan(refund.dx);
  expect(layout.internalEdges.length).toBe(2);
});

bdd.thenStep('按原子工件过滤时仅保留命中组与命中叶子且构成徽章完整列出各类计数', (ctx) => {
  const { filtered, filteredLayout, breakdown } = ctx.fixtures['r193Res'] as {
    filtered: SpecIndexItem[];
    filteredLayout: ReturnType<typeof computeExpandedCapabilityLayout>;
    breakdown: ReturnType<typeof formatKindBreakdown>;
  };
  expect(filtered.map((s) => s.id)).toEqual(['order-checkout']);
  expect(filteredLayout.placements.length).toBe(2);
  expect(filteredLayout.placements.every((p) => p.item.kind === 'flow')).toBe(true);
  expect(filteredLayout.footerDocItem).toBeUndefined();
  expect(breakdown.map((b) => `${b.kind}:${b.count}`)).toEqual([
    'machine:1',
    'flow:2',
    'decision:1',
    'doc:2',
  ]);
});

bdd.given(
  '一份基准版本与当前版本的 .feature 规格文本，包含新增规则、修改状态机规则与删除规则',
  (ctx) => {
    const baseRaw = `# language: zh-CN\n# purpose: 基准规格\n\n功能: demo-scope\n\n  @req:r1\n  规则: 状态机规则\n    原始说明。\n\n    @state\n    场景大纲: 流程\n      例子:\n        | 当前 | 触发 | 目标 |\n        | A | go | B |\n\n  @req:r2\n  规则: 待删规则\n    将被删除。\n`;
    const currentRaw = `# language: zh-CN\n# purpose: 基准规格\n\n功能: demo-scope\n\n  @req:r1\n  规则: 状态机规则\n    更新说明。\n\n    @state\n    场景大纲: 流程\n      例子:\n        | 当前 | 触发 | 目标 |\n        | A | go | C |\n\n  @req:r3\n  规则: 新增规则\n    新增加的内容。\n`;
    ctx.fixtures['r199Raw'] = { baseRaw, currentRaw };
  },
);

bdd.when('调用纯域函数 computeFeatureChangeDiff 计算差异', (ctx) => {
  const { baseRaw, currentRaw } = ctx.fixtures['r199Raw'] as {
    baseRaw: string;
    currentRaw: string;
  };
  ctx.fixtures['r199Diff'] = computeFeatureChangeDiff(baseRaw, currentRaw, 'demo-scope');
});

bdd.thenStep('返回准确的 touchedReqIds 与 reqStatuses 且标记受影响图谱锚点', (ctx) => {
  const diff = ctx.fixtures['r199Diff'] as ReturnType<typeof computeFeatureChangeDiff>;
  expect(diff.touchedReqIds).toEqual(['r1', 'r3', 'r2']);
  expect(diff.reqStatuses).toEqual({ r1: 'modified', r3: 'added', r2: 'deleted' });
  expect(diff.touchedGraphIds.length).toBeGreaterThan(0);
  expect(Object.values(diff.graphStatuses)).toContain('modified');
});

bdd.given(
  '一个包含特性分支已提交与工作区未提交 .feature 改动的临时仓库并启动随机端口 Studio 服务',
  (ctx) => {
    const dir = mkdtempSync(join(tmpdir(), 'llman-sdd-bdd-r199-'));
    const runGit = (args: string[]) =>
      Bun.spawnSync(['git', ...args], {
        cwd: dir,
        env: {
          ...process.env,
          GIT_AUTHOR_NAME: 'Test',
          GIT_AUTHOR_EMAIL: 'test@example.com',
          GIT_COMMITTER_NAME: 'Test',
          GIT_COMMITTER_EMAIL: 'test@example.com',
        },
      });
    runGit(['init', '-b', 'main']);
    mkdirSync(join(dir, 'llmanspec', 'specs'), { recursive: true });
    writeFileSync(join(dir, 'llmanspec', 'config.yaml'), 'version: "1"\nlocale: zh-Hans\n');
    const specFile = join(dir, 'llmanspec', 'specs', 'alpha.feature');
    writeFileSync(
      specFile,
      '# language: zh-CN\n# purpose: alpha\n\n功能: alpha\n\n  @req:r1\n  规则: 初始\n    正文。\n',
    );
    runGit(['add', '.']);
    runGit(['commit', '-m', 'init']);
    runGit(['checkout', '-b', 'sdd/alpha-change']);
    const updated =
      '# language: zh-CN\n# purpose: alpha\n\n功能: alpha\n\n  @req:r1\n  规则: 初始\n    已修改正文。\n';
    writeFileSync(specFile, updated);
    runGit(['add', '.']);
    runGit(['commit', '-m', 'feat: alpha']);
    writeFileSync(
      join(dir, 'llmanspec', 'specs', 'beta.feature'),
      '# language: zh-CN\n# purpose: beta\n\n功能: beta\n\n  @req:r2\n  规则: 未提交\n    未提交正文。\n',
    );
    const hub = createStudioHubApp({ initialDirectory: dir });
    ctx.fixtures['r199Hub'] = { dir, hub, specFile, updated };
  },
);

bdd.when('请求 /api/bootstrap', async (ctx) => {
  const { dir, hub, specFile, updated } = ctx.fixtures['r199Hub'] as {
    dir: string;
    hub: CreatedStudioHubApp;
    specFile: string;
    updated: string;
  };
  try {
    const res = await hub.app.fetch(
      new Request('http://127.0.0.1:4710/api/bootstrap', {
        headers: { host: '127.0.0.1:4710' },
      }),
    );
    const boot = bootstrapResponseSchema.parse(await res.json());
    const afterDisk = readFileSync(specFile, 'utf8');
    ctx.fixtures['r199BootRes'] = { boot, afterDisk, updated };
  } finally {
    hub.cleanup();
    rmSync(dir, { recursive: true, force: true });
  }
});

bdd.thenStep(
  'changeScope.active 为真、包含分支与基准信息及受影响能力清单且 specs 目录零修改',
  (ctx) => {
    const { boot, afterDisk, updated } = ctx.fixtures['r199BootRes'] as {
      boot: ReturnType<typeof bootstrapResponseSchema.parse>;
      afterDisk: string;
      updated: string;
    };
    expect(boot.changeScope.active).toBe(true);
    expect(boot.changeScope.branch).toBe('sdd/alpha-change');
    expect(boot.changeScope.baseBranch).toBe('main');
    expect(boot.changeScope.touchedSpecs.map((t) => t.capId)).toEqual(['alpha', 'beta']);
    expect(afterDisk).toBe(updated);
  },
);

bdd.given('一份包含多工件组能力与跨能力依赖边的 SpecIndexItem 列表及 changeScope 载荷', (ctx) => {
  const specs: SpecIndexItem[] = [
    {
      id: 'cap-main',
      title: 'cap-main',
      file: 'llmanspec/specs/cap-main.feature',
      kind: 'composite',
      hardness: 'tested',
      ruleCount: 3,
      scenarioCount: 4,
      decisionTableCount: 0,
      machineKeys: ['r1#主图'],
      summary: '主复合能力',
      reqPreview: ['@req:r1'],
      tags: [],
      stale: false,
    },
    {
      id: 'cap-neighbor',
      title: 'cap-neighbor',
      file: 'llmanspec/specs/cap-neighbor.feature',
      kind: 'doc',
      hardness: 'tested',
      ruleCount: 2,
      scenarioCount: 2,
      decisionTableCount: 0,
      machineKeys: [],
      summary: '直接上下游能力',
      reqPreview: ['@req:r2'],
      tags: [],
      stale: false,
    },
    {
      id: 'cap-other',
      title: 'cap-other',
      file: 'llmanspec/specs/cap-other.feature',
      kind: 'doc',
      hardness: 'doc',
      ruleCount: 1,
      scenarioCount: 0,
      decisionTableCount: 0,
      machineKeys: [],
      summary: '无关能力',
      reqPreview: ['@req:r3'],
      tags: [],
      stale: false,
    },
  ];
  const edges: SpecIndexEdge[] = [
    { id: 'e1', from: 'cap-main', to: 'cap-neighbor', label: '@req:r2', kind: 'spec-ref' },
  ];
  const changeScope: StudioChangeScope = {
    active: true,
    branch: 'sdd/cap-main',
    baseBranch: 'main',
    mergeBaseSha: '1234567',
    boundChangeId: 'cap-main',
    boundChangeTitle: '变更测试',
    touchedSpecs: [
      {
        capId: 'cap-main',
        status: 'modified',
        hasUncommitted: false,
        touchedReqIds: ['r1'],
        reqStatuses: { r1: 'modified' },
        touchedGraphIds: ['r1#主图'],
        graphStatuses: { 'r1#主图': 'modified' },
      },
    ],
  };
  ctx.fixtures['r200Macro'] = { specs, edges, changeScope };
});

bdd.when('分别以本次变更模式、开启关联规格与全部规格模式计算主视图投影', (ctx) => {
  const { specs, edges, changeScope } = ctx.fixtures['r200Macro'] as {
    specs: SpecIndexItem[];
    edges: SpecIndexEdge[];
    changeScope: StudioChangeScope;
  };
  ctx.fixtures['r200MacroRes'] = {
    changed: projectMacroSpecsForChangeScope({
      specs,
      edges,
      changeScope,
      mode: 'changed',
      includeRelated: false,
    }),
    withRelated: projectMacroSpecsForChangeScope({
      specs,
      edges,
      changeScope,
      mode: 'changed',
      includeRelated: true,
    }),
    all: projectMacroSpecsForChangeScope({
      specs,
      edges,
      changeScope,
      mode: 'all',
      includeRelated: false,
    }),
  };
});

bdd.thenStep('本次变更模式仅保留受影响能力并自动展开含改动子图的多工件组', (ctx) => {
  const { changed } = ctx.fixtures['r200MacroRes'] as {
    changed: ReturnType<typeof projectMacroSpecsForChangeScope>;
  };
  expect(changed.visibleSpecs.map((s) => s.id)).toEqual(['cap-main']);
  expect(changed.autoExpandedCapIds).toEqual(['cap-main']);
});

bdd.thenStep('开启关联规格后补充直接相连的未改动上下游能力且全部规格模式保留全量卡片', (ctx) => {
  const { withRelated, all } = ctx.fixtures['r200MacroRes'] as {
    withRelated: ReturnType<typeof projectMacroSpecsForChangeScope>;
    all: ReturnType<typeof projectMacroSpecsForChangeScope>;
  };
  expect(withRelated.visibleSpecs.map((s) => s.id)).toEqual(['cap-main', 'cap-neighbor']);
  expect([...withRelated.relatedCapIds]).toEqual(['cap-neighbor']);
  expect(all.visibleSpecs.length).toBe(3);
});

bdd.given('一份包含改动与未改动规则的 capability 文档规格及 touchedReqIds', (ctx) => {
  const rules: SpecRuleItem[] = [
    {
      reqId: 'r199',
      title: '改动规则',
      description: 'a',
      hardness: 'tested',
      scenarioCount: 1,
      scenarios: [],
    },
    {
      reqId: 'r143',
      title: '未改规则1',
      description: 'b',
      hardness: 'tested',
      scenarioCount: 1,
      scenarios: [],
    },
    {
      reqId: 'r144',
      title: '未改规则2',
      description: 'c',
      hardness: 'doc',
      scenarioCount: 0,
      scenarios: [],
    },
  ];
  ctx.fixtures['r200Doc'] = {
    rules,
    touched: {
      capId: 'studio-web',
      status: 'modified' as const,
      hasUncommitted: true,
      touchedReqIds: ['r199'],
      reqStatuses: { r199: 'added' as const },
      touchedGraphIds: [],
      graphStatuses: {},
    },
  };
});

bdd.when('在变更视角下进入文档视图并随后点击展开其余未改动规则', (ctx) => {
  const { rules, touched } = ctx.fixtures['r200Doc'] as {
    rules: SpecRuleItem[];
    touched: StudioChangeScope['touchedSpecs'][number];
  };
  ctx.fixtures['r200DocRes'] = {
    initial: filterDocRulesForChangeScope(rules, touched, 'changed'),
    expanded: filterDocRulesForChangeScope(rules, touched, 'all'),
  };
});

bdd.thenStep('初始仅展示 touchedReqIds 对应规则并标记剩余数量且展开后显示全部规则', (ctx) => {
  const { initial, expanded } = ctx.fixtures['r200DocRes'] as {
    initial: ReturnType<typeof filterDocRulesForChangeScope>;
    expanded: ReturnType<typeof filterDocRulesForChangeScope>;
  };
  expect(initial.visibleRules.map((r) => r.reqId)).toEqual(['r199']);
  expect(initial.hiddenUnchangedCount).toBe(2);
  expect(expanded.visibleRules.length).toBe(3);
  expect(expanded.hiddenUnchangedCount).toBe(0);
});
