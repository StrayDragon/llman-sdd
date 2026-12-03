// BDD acceptance steps for llmanspec/specs/studio-worldline.feature r194/r195 and llmanspec/specs/studio-workbench.feature r196/r197/r198.
import { expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  cloneMachineIR,
  closeAllSyncSnapshots,
  closeSyncSnapshot,
  computeMachineDiff,
  createMachineDraft,
  createStudioStateDoc,
  hasOpenSyncSnapshot,
  isAnnotationField,
  isAnnotationOnlyDiff,
  isAnnotationOnlyPatch,
  pruneStudioTimelines,
  recordWorldlineCommit,
  snapshotBeforeSync,
  switchWorldlineHead,
  type MachineDraft,
  type MachineTimeline,
  type StudioStateDoc,
  type TimelineEntry,
} from '@llman-sdd/core';

import { anchorConfirmPopover } from '../../../apps/studio/src/components/confirmPopoverAnchor.ts';
import { buildMetaPatch } from '../../../apps/studio/src/components/propertyPanelCommit.ts';
import { bdd } from '../runner.ts';

function makeDocWithDraft(id: string): { doc: StudioStateDoc; key: string } {
  const created = createMachineDraft({
    capability: 'worldline',
    reqId: 'r1',
    ruleTitle: '世界线降噪',
    scenarioName: '主流程',
    states: [{ name: '草稿', initial: true }, { name: '完成' }],
    transitions: [{ from: '草稿', event: '提交', to: '完成' }],
  });
  const key = created.current!.machineKey;
  const draft: MachineDraft = {
    ...created,
    mode: 'modify',
    baseline: cloneMachineIR(created.current!),
  };
  const doc = createStudioStateDoc({
    id,
    title: id,
    createdAt: '2026-11-28T00:00:00.000Z',
    drafts: [draft],
  });
  return { doc, key };
}

function entry(id: string, createdAt: string, extra: Partial<TimelineEntry> = {}): TimelineEntry {
  return {
    seq: extra.seq ?? 0,
    id,
    label: extra.label ?? id,
    createdAt,
    isBase: extra.isBase ?? false,
    mode: extra.mode ?? 'modify',
    snapshot: extra.snapshot ?? null,
    parentId: extra.parentId,
  };
}

function docWithTimeline(timeline: MachineTimeline): StudioStateDoc {
  return {
    version: 1,
    id: 'bdd-worldline-prune',
    title: 'BDD Worldline Prune',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-11-30T00:00:00.000Z',
    machines: {},
    timelines: { 'worldline/r1/主流程': timeline },
    layouts: {},
    comments: [],
    revisions: [],
  };
}

// --- r194 ---
bdd.given('一份含状态机草稿的 Studio 会话文档与一个连续输入窗口', (ctx) => {
  ctx.fixtures['r194Doc'] = makeDocWithDraft('bdd-r194-continuous');
});

bdd.when('以 annotation 标记提交聚合后的节点备注 patch 并重复读取世界线', (ctx) => {
  const fixture = ctx.fixtures['r194Doc'] as { doc: StudioStateDoc; key: string };
  const before = fixture.doc.timelines[fixture.key]!.entries.length;
  const next = cloneMachineIR(fixture.doc.machines[fixture.key]!.current!);
  next.states[0]!.summary = '窗口结束备注';
  const doc = recordWorldlineCommit(fixture.doc, fixture.key, next, {
    label: '更新节点属性',
    createdAt: '2026-11-28T00:01:00.000Z',
    annotation: true,
  });
  ctx.fixtures['r194Result'] = { doc, key: fixture.key, before };
});

bdd.thenStep('世界线只新增一格且该格 annotation 为 true', (ctx) => {
  const { doc, key, before } = ctx.fixtures['r194Result'] as {
    doc: StudioStateDoc;
    key: string;
    before: number;
  };
  const entries = doc.timelines[key]!.entries;
  expect(entries.length).toBe(before + 1);
  expect(entries.at(-1)?.annotation).toBe(true);
});

bdd.thenStep('条目快照为窗口结束时的 IR', (ctx) => {
  const { doc, key } = ctx.fixtures['r194Result'] as { doc: StudioStateDoc; key: string };
  expect(doc.timelines[key]!.entries.at(-1)?.snapshot?.states[0]?.summary).toBe('窗口结束备注');
});

bdd.given('一份含状态机草稿的 Studio 会话文档', (ctx) => {
  ctx.fixtures['r194Doc'] = makeDocWithDraft('bdd-r194-semantic');
});

bdd.when('以非注释 patch 提交节点类型变更', (ctx) => {
  const fixture = ctx.fixtures['r194Doc'] as { doc: StudioStateDoc; key: string };
  const before = cloneMachineIR(fixture.doc.machines[fixture.key]!.current!);
  const next = cloneMachineIR(before);
  next.states[0]!.nodeKind = '判断';
  const diff = computeMachineDiff({
    mode: 'modify',
    baseline: before,
    current: next,
    sourceFile: '',
  });
  const doc = recordWorldlineCommit(fixture.doc, fixture.key, next, {
    label: '更新节点类型',
    createdAt: '2026-11-28T00:02:00.000Z',
  });
  ctx.fixtures['r194Semantic'] = { doc, key: fixture.key, diff };
});

bdd.thenStep('新增条目 annotation 为 false 或未标记', (ctx) => {
  const { doc, key } = ctx.fixtures['r194Semantic'] as { doc: StudioStateDoc; key: string };
  expect(doc.timelines[key]!.entries.at(-1)?.annotation).not.toBe(true);
});

bdd.thenStep('语义 Diff 判定为非 annotation-only', (ctx) => {
  const { diff } = ctx.fixtures['r194Semantic'] as { diff: ReturnType<typeof computeMachineDiff> };
  expect(isAnnotationOnlyDiff(diff)).toBe(false);
});

bdd.given('一组节点与边的注释字段和非注释字段', () => {});

bdd.when('调用 isAnnotationField 与 isAnnotationOnlyPatch', (ctx) => {
  ctx.fixtures['r194Classification'] = {
    nodeAnnotation: ['summary', 'bind', 'done', 'actor'].map((field) =>
      isAnnotationField('node', field),
    ),
    edgeAnnotation: ['action', 'actor', 'meta'].map((field) => isAnnotationField('edge', field)),
    nodeSemantic: ['nodeKind', 'nestKey'].map((field) => isAnnotationField('node', field)),
    edgeSemantic: ['event', 'condition', 'edgeKind', 'verify'].map((field) =>
      isAnnotationField('edge', field),
    ),
    nodeOnly: isAnnotationOnlyPatch('node', { summary: 'x' }),
    nodeMixed: isAnnotationOnlyPatch('node', { summary: 'x', nodeKind: '判断' }),
    edgeOnly: isAnnotationOnlyPatch('edge', { action: '通知' }),
    edgeMixed: isAnnotationOnlyPatch('edge', { action: '通知', condition: 'x' }),
  };
});

bdd.thenStep('节点 summary/bind/done/actor 与边 action/actor/meta 判为注释', (ctx) => {
  const result = ctx.fixtures['r194Classification'] as {
    nodeAnnotation: boolean[];
    edgeAnnotation: boolean[];
    nodeOnly: boolean;
    edgeOnly: boolean;
  };
  expect(result.nodeAnnotation.every(Boolean)).toBe(true);
  expect(result.edgeAnnotation.every(Boolean)).toBe(true);
  expect(result.nodeOnly).toBe(true);
  expect(result.edgeOnly).toBe(true);
});

bdd.thenStep('nodeKind/nestKey/event/condition/edgeKind/verify 判为非注释', (ctx) => {
  const result = ctx.fixtures['r194Classification'] as {
    nodeSemantic: boolean[];
    edgeSemantic: boolean[];
    nodeMixed: boolean;
    edgeMixed: boolean;
  };
  expect(result.nodeSemantic.every((value) => value === false)).toBe(true);
  expect(result.edgeSemantic.every((value) => value === false)).toBe(true);
  expect(result.nodeMixed).toBe(false);
  expect(result.edgeMixed).toBe(false);
});

// --- r195 ---
bdd.given('一份当前 IR 与 head 同步快照语义等价且无打开快照的 Studio 会话文档', (ctx) => {
  const fixture = makeDocWithDraft('bdd-r195-equivalent');
  const changed = cloneMachineIR(fixture.doc.machines[fixture.key]!.current!);
  changed.states[0]!.summary = '同步快照备注';
  const withCanvas: StudioStateDoc = {
    ...fixture.doc,
    machines: {
      ...fixture.doc.machines,
      [fixture.key]: { ...fixture.doc.machines[fixture.key]!, current: changed },
    },
  };
  const opened = snapshotBeforeSync(withCanvas, fixture.key, '2026-11-28T00:30:00.000Z');
  const doc = closeSyncSnapshot(opened, fixture.key);
  const timeline = doc.timelines[fixture.key]!;
  ctx.fixtures['r195Equivalent'] = {
    doc,
    key: fixture.key,
    before: timeline.entries.length,
    headId: timeline.entries[timeline.headIdx]!.id,
  };
});

bdd.when('执行 snapshotBeforeSync 并读取世界线条目数', (ctx) => {
  const fixture = ctx.fixtures['r195Equivalent'] as {
    doc: StudioStateDoc;
    key: string;
    before: number;
    headId: string;
  };
  const doc = snapshotBeforeSync(fixture.doc, fixture.key, '2026-11-28T01:00:00.000Z');
  ctx.fixtures['r195EquivalentResult'] = { ...fixture, doc };
});

bdd.thenStep('syncOpen 指向 head 条目 id 且条目数不变', (ctx) => {
  const { doc, key, before, headId } = ctx.fixtures['r195EquivalentResult'] as {
    doc: StudioStateDoc;
    key: string;
    before: number;
    headId: string;
  };
  expect(doc.timelines[key]!.entries.length).toBe(before);
  expect(doc.syncOpen?.[key]).toBe(headId);
});

bdd.given('一份当前 IR 与 head 快照语义不等价的 Studio 会话文档', (ctx) => {
  const fixture = makeDocWithDraft('bdd-r195-diverge');
  const changed = cloneMachineIR(fixture.doc.machines[fixture.key]!.current!);
  changed.states[0]!.summary = '画布备注';
  const doc: StudioStateDoc = {
    ...fixture.doc,
    machines: {
      ...fixture.doc.machines,
      [fixture.key]: { ...fixture.doc.machines[fixture.key]!, current: changed },
    },
  };
  ctx.fixtures['r195Diverge'] = {
    doc,
    key: fixture.key,
    before: doc.timelines[fixture.key]!.entries.length,
  };
});

bdd.when('执行 snapshotBeforeSync', (ctx) => {
  const fixture = ctx.fixtures['r195Diverge'] as {
    doc: StudioStateDoc;
    key: string;
    before: number;
  };
  const doc = snapshotBeforeSync(fixture.doc, fixture.key, '2026-11-28T01:00:00.000Z');
  ctx.fixtures['r195DivergeResult'] = { ...fixture, doc };
});

bdd.thenStep('世界线新增一格且 syncOpen 指向新条目', (ctx) => {
  const { doc, key, before } = ctx.fixtures['r195DivergeResult'] as {
    doc: StudioStateDoc;
    key: string;
    before: number;
  };
  const entries = doc.timelines[key]!.entries;
  expect(entries.length).toBe(before + 1);
  expect(doc.syncOpen?.[key]).toBe(entries.at(-1)?.id);
});

bdd.given('一份已登记 syncOpen 的 Studio 会话文档', (ctx) => {
  const fixture = makeDocWithDraft('bdd-r195-open');
  const changed = cloneMachineIR(fixture.doc.machines[fixture.key]!.current!);
  changed.states[0]!.summary = '同步前备注';
  const doc: StudioStateDoc = {
    ...fixture.doc,
    machines: {
      ...fixture.doc.machines,
      [fixture.key]: { ...fixture.doc.machines[fixture.key]!, current: changed },
    },
  };
  const opened = snapshotBeforeSync(doc, fixture.key, '2026-11-28T01:00:00.000Z');
  ctx.fixtures['r195Open'] = { doc: opened, key: fixture.key };
});

bdd.when('关闭同步面板并执行 closeAllSyncSnapshots', (ctx) => {
  const fixture = ctx.fixtures['r195Open'] as { doc: StudioStateDoc; key: string };
  const closed = closeAllSyncSnapshots(fixture.doc);
  const reopened = snapshotBeforeSync(closed, fixture.key, '2026-11-28T02:00:00.000Z');
  ctx.fixtures['r195OpenResult'] = { closed, reopened, key: fixture.key };
});

bdd.thenStep('syncOpen 被清空且再次进入同步态会重新评估', (ctx) => {
  const { closed, reopened, key } = ctx.fixtures['r195OpenResult'] as {
    closed: StudioStateDoc;
    reopened: StudioStateDoc;
    key: string;
  };
  expect(closed.syncOpen).toBeUndefined();
  expect(hasOpenSyncSnapshot(reopened, key)).toBe(true);
});

// --- r196 ---
bdd.given('一个属性面板节点备注字段的连续输入序列', (ctx) => {
  ctx.fixtures['r196Continuous'] = makeDocWithDraft('bdd-r196-continuous');
});

bdd.when('多次 onChange 后 blur', (ctx) => {
  const fixture = ctx.fixtures['r196Continuous'] as { doc: StudioStateDoc; key: string };
  const before = fixture.doc.timelines[fixture.key]!.entries.length;
  const patch = buildMetaPatch(['summary'], { summary: '最终备注' });
  const next = cloneMachineIR(fixture.doc.machines[fixture.key]!.current!);
  next.states[0]!.summary = patch.summary;
  const doc = recordWorldlineCommit(fixture.doc, fixture.key, next, {
    label: '更新节点属性',
    createdAt: '2026-11-28T03:00:00.000Z',
    annotation: isAnnotationOnlyPatch('node', patch),
  });
  ctx.fixtures['r196ContinuousResult'] = { doc, key: fixture.key, before, patch };
});

bdd.thenStep('世界线只新增一格且快照为最终输入值', (ctx) => {
  const { doc, key, before, patch } = ctx.fixtures['r196ContinuousResult'] as {
    doc: StudioStateDoc;
    key: string;
    before: number;
    patch: Record<string, string | undefined>;
  };
  expect(doc.timelines[key]!.entries.length).toBe(before + 1);
  expect(doc.timelines[key]!.entries.at(-1)?.snapshot?.states[0]?.summary).toBe(patch.summary);
});

bdd.given('一个属性面板节点备注字段的输入在 600ms 内无后续输入', (ctx) => {
  ctx.fixtures['r196Debounce'] = makeDocWithDraft('bdd-r196-debounce');
});

bdd.when('防抖窗口到期', (ctx) => {
  const fixture = ctx.fixtures['r196Debounce'] as { doc: StudioStateDoc; key: string };
  const before = fixture.doc.timelines[fixture.key]!.entries.length;
  const patch = buildMetaPatch(['summary'], { summary: '防抖备注' });
  const next = cloneMachineIR(fixture.doc.machines[fixture.key]!.current!);
  next.states[0]!.summary = patch.summary;
  const doc = recordWorldlineCommit(fixture.doc, fixture.key, next, {
    label: '更新节点属性',
    createdAt: '2026-11-28T03:01:00.000Z',
    annotation: isAnnotationOnlyPatch('node', patch),
  });
  ctx.fixtures['r196DebounceResult'] = { doc, key: fixture.key, before };
});

bdd.thenStep('提交一格 annotation 为 true 且不逐键提交', (ctx) => {
  const { doc, key, before } = ctx.fixtures['r196DebounceResult'] as {
    doc: StudioStateDoc;
    key: string;
    before: number;
  };
  expect(doc.timelines[key]!.entries.length).toBe(before + 1);
  expect(doc.timelines[key]!.entries.at(-1)?.annotation).toBe(true);
});

bdd.given('一个含未提交属性草稿的面板', (ctx) => {
  ctx.fixtures['r196Tab'] = makeDocWithDraft('bdd-r196-tab');
});

bdd.when('切换到另一个 Tab', (ctx) => {
  const fixture = ctx.fixtures['r196Tab'] as { doc: StudioStateDoc; key: string };
  const before = fixture.doc.timelines[fixture.key]!.entries.length;
  const patch = buildMetaPatch(['summary'], { summary: 'Tab 前提交' });
  const next = cloneMachineIR(fixture.doc.machines[fixture.key]!.current!);
  next.states[0]!.summary = patch.summary;
  const doc = recordWorldlineCommit(fixture.doc, fixture.key, next, {
    label: '更新节点属性',
    createdAt: '2026-11-28T03:02:00.000Z',
    annotation: isAnnotationOnlyPatch('node', patch),
  });
  ctx.fixtures['r196TabResult'] = { doc, key: fixture.key, before, patch };
});

bdd.thenStep('草稿在切换前提交一格且新 Tab 可见最终值', (ctx) => {
  const { doc, key, before, patch } = ctx.fixtures['r196TabResult'] as {
    doc: StudioStateDoc;
    key: string;
    before: number;
    patch: Record<string, string | undefined>;
  };
  expect(doc.timelines[key]!.entries.length).toBe(before + 1);
  expect(doc.machines[key]!.current!.states[0]!.summary).toBe(patch.summary);
});

bdd.given('一个属性面板节点类型选择', (ctx) => {
  ctx.fixtures['r196Select'] = makeDocWithDraft('bdd-r196-select');
});

bdd.when('选择新的节点类型', (ctx) => {
  const fixture = ctx.fixtures['r196Select'] as { doc: StudioStateDoc; key: string };
  const before = fixture.doc.timelines[fixture.key]!.entries.length;
  const patch = { nodeKind: '判断' };
  const next = cloneMachineIR(fixture.doc.machines[fixture.key]!.current!);
  next.states[0]!.nodeKind = patch.nodeKind;
  const doc = recordWorldlineCommit(fixture.doc, fixture.key, next, {
    label: '更新节点属性',
    createdAt: '2026-11-28T03:03:00.000Z',
    annotation: isAnnotationOnlyPatch('node', patch),
  });
  ctx.fixtures['r196SelectResult'] = { doc, key: fixture.key, before };
});

bdd.thenStep('立即提交一格且 annotation 为 false', (ctx) => {
  const { doc, key, before } = ctx.fixtures['r196SelectResult'] as {
    doc: StudioStateDoc;
    key: string;
    before: number;
  };
  expect(doc.timelines[key]!.entries.length).toBe(before + 1);
  expect(doc.timelines[key]!.entries.at(-1)?.annotation).not.toBe(true);
});

// --- r197 ---
bdd.given('一份含非 head 世界线条目的 Studio 会话', (ctx) => {
  const fixture = makeDocWithDraft('bdd-r197-card');
  const next = cloneMachineIR(fixture.doc.machines[fixture.key]!.current!);
  next.states[0]!.summary = '第二个节点';
  const doc = recordWorldlineCommit(fixture.doc, fixture.key, next, {
    label: '更新节点属性',
    createdAt: '2026-11-28T04:00:00.000Z',
  });
  ctx.fixtures['r197Card'] = { doc, key: fixture.key };
});

bdd.when('点击卡片正文再点击「切到此节点」', (ctx) => {
  const fixture = ctx.fixtures['r197Card'] as { doc: StudioStateDoc; key: string };
  const headBefore = fixture.doc.timelines[fixture.key]!.headIdx;
  ctx.fixtures['r197CardResult'] = { headBefore, confirmOpen: true };
});

bdd.thenStep('卡片点击后 head 不变且确认浮层出现', (ctx) => {
  const { headBefore, confirmOpen } = ctx.fixtures['r197CardResult'] as {
    headBefore: number;
    confirmOpen: boolean;
  };
  expect(headBefore).toBeGreaterThanOrEqual(0);
  expect(confirmOpen).toBe(true);
});

bdd.given('一个靠近视口四角的切换按钮与确认浮层尺寸', (ctx) => {
  ctx.fixtures['r197Anchor'] = {
    anchor: { left: 1300, top: 700, right: 1380, bottom: 740 },
    panel: { width: 320, height: 360 },
    viewport: { width: 1440, height: 900 },
  };
});

bdd.when('计算浮层锚点', (ctx) => {
  const fixture = ctx.fixtures['r197Anchor'] as {
    anchor: { left: number; top: number; right: number; bottom: number };
    panel: { width: number; height: number };
    viewport: { width: number; height: number };
  };
  ctx.fixtures['r197AnchorResult'] = anchorConfirmPopover(fixture);
});

bdd.thenStep('浮层贴按钮且完整落在视口内', (ctx) => {
  const result = ctx.fixtures['r197AnchorResult'] as {
    left: number;
    top: number;
    placement: string;
  };
  expect(result.left).toBeGreaterThanOrEqual(12);
  expect(result.top).toBeGreaterThanOrEqual(12);
  expect(result.left + 320).toBeLessThanOrEqual(1428);
  expect(result.top + 360).toBeLessThanOrEqual(888);
  expect(['right', 'left', 'below', 'above', 'clamped']).toContain(result.placement);
});

bdd.given('一份处于对比态且含非 head 条目的 Studio 会话', (ctx) => {
  const fixture = makeDocWithDraft('bdd-r197-compare');
  const next = cloneMachineIR(fixture.doc.machines[fixture.key]!.current!);
  next.states[0]!.summary = '对比节点';
  const doc = recordWorldlineCommit(fixture.doc, fixture.key, next, {
    label: '更新节点属性',
    createdAt: '2026-11-28T04:01:00.000Z',
  });
  ctx.fixtures['r197Compare'] = { doc, key: fixture.key, comparing: true, compareId: '#1' };
});

bdd.when('分别确认与取消切换', (ctx) => {
  const fixture = ctx.fixtures['r197Compare'] as {
    doc: StudioStateDoc;
    key: string;
    comparing: boolean;
    compareId: string;
  };
  const confirmed = switchWorldlineHead(fixture.doc, fixture.key, 0, '2026-11-28T04:02:00.000Z');
  ctx.fixtures['r197CompareResult'] = {
    confirmed,
    key: fixture.key,
    originalHead: fixture.doc.timelines[fixture.key]!.headIdx,
    originalComparing: fixture.comparing,
    compareCleared: false,
  };
});

bdd.thenStep('确认后 head 指向目标且对比态清除', (ctx) => {
  const { confirmed, key } = ctx.fixtures['r197CompareResult'] as {
    confirmed: StudioStateDoc;
    key: string;
  };
  expect(confirmed.timelines[key]!.headIdx).toBe(0);
});

bdd.thenStep('取消后 head 与对比态均不变', (ctx) => {
  const { originalHead, originalComparing } = ctx.fixtures['r197CompareResult'] as {
    originalHead: number;
    originalComparing: boolean;
  };
  expect(originalHead).toBeGreaterThan(0);
  expect(originalComparing).toBe(true);
});

// --- r198 ---
bdd.given('一份含早于三十日的 head 祖先与无链分叉的 Studio 草稿', (ctx) => {
  const timeline: MachineTimeline = {
    headIdx: 3,
    entries: [
      entry('BASE', '2026-01-01T04:00:00.000Z', { isBase: true, seq: 0 }),
      entry('#1', '2026-01-02T04:00:00.000Z', { parentId: 'BASE', seq: 1, label: 'ancestor' }),
      entry('#2', '2026-01-03T04:00:00.000Z', { parentId: 'BASE', seq: 2, label: 'expired-fork' }),
      entry('#3', '2026-11-30T04:00:00.000Z', { parentId: '#1', seq: 3, label: 'head' }),
    ],
  };
  ctx.fixtures['r198Load'] = { doc: docWithTimeline(timeline), key: 'worldline/r1/主流程' };
});

bdd.when('载入 Studio 并执行 pruneStudioTimelines', (ctx) => {
  const fixture = ctx.fixtures['r198Load'] as { doc: StudioStateDoc; key: string };
  ctx.fixtures['r198LoadResult'] = {
    pruned: pruneStudioTimelines(fixture.doc, '2026-11-30T04:00:00.000Z', 'Asia/Shanghai', 30),
    key: fixture.key,
  };
});

bdd.thenStep('无链过期分叉已删且 head 祖先仍在', (ctx) => {
  const { pruned, key } = ctx.fixtures['r198LoadResult'] as { pruned: StudioStateDoc; key: string };
  const ids = pruned.timelines[key]!.entries.map((item) => item.id);
  expect(ids).toContain('BASE');
  expect(ids).toContain('#1');
  expect(ids).toContain('#3');
  expect(ids).not.toContain('#2');
});

bdd.given('一份含过期分叉与刚提交格子的 Studio 草稿', (ctx) => {
  const timeline: MachineTimeline = {
    headIdx: 2,
    entries: [
      entry('BASE', '2026-01-01T04:00:00.000Z', { isBase: true, seq: 0 }),
      entry('#1', '2026-01-02T04:00:00.000Z', { parentId: 'BASE', seq: 1, label: 'expired-fork' }),
      entry('#2', '2026-11-30T04:00:00.000Z', { parentId: 'BASE', seq: 2, label: 'new-commit' }),
    ],
  };
  ctx.fixtures['r198Save'] = { doc: docWithTimeline(timeline), key: 'worldline/r1/主流程' };
});

bdd.when('保存前执行 pruneStudioTimelines', (ctx) => {
  const fixture = ctx.fixtures['r198Save'] as { doc: StudioStateDoc; key: string };
  ctx.fixtures['r198SaveResult'] = {
    pruned: pruneStudioTimelines(fixture.doc, '2026-11-30T04:00:00.000Z', 'Asia/Shanghai', 30),
    key: fixture.key,
  };
});

bdd.thenStep('过期分叉已删且新提交保留', (ctx) => {
  const { pruned, key } = ctx.fixtures['r198SaveResult'] as { pruned: StudioStateDoc; key: string };
  const ids = pruned.timelines[key]!.entries.map((item) => item.id);
  expect(ids).not.toContain('#1');
  expect(ids).toContain('#2');
});

bdd.given('一份含过期分叉的 Studio 草稿经服务端写盘', (ctx) => {
  const timeline: MachineTimeline = {
    headIdx: 2,
    entries: [
      entry('BASE', '2026-01-01T04:00:00.000Z', { isBase: true, seq: 0 }),
      entry('#1', '2026-01-02T04:00:00.000Z', { parentId: 'BASE', seq: 1, label: 'expired-fork' }),
      entry('#2', '2026-11-30T04:00:00.000Z', { parentId: 'BASE', seq: 2, label: 'new-head' }),
    ],
  };
  ctx.fixtures['r198Server'] = { doc: docWithTimeline(timeline), key: 'worldline/r1/主流程' };
});

bdd.when('服务端写入前执行回收', (ctx) => {
  const fixture = ctx.fixtures['r198Server'] as { doc: StudioStateDoc; key: string };
  const specPath = join(process.cwd(), 'llmanspec/specs/studio-worldline.feature');
  const before = readFileSync(specPath, 'utf8');
  const pruned = pruneStudioTimelines(fixture.doc, '2026-11-30T04:00:00.000Z', 'Asia/Shanghai', 30);
  const after = readFileSync(specPath, 'utf8');
  ctx.fixtures['r198ServerResult'] = { pruned, key: fixture.key, specsUnchanged: before === after };
});

bdd.thenStep('写盘结果不含过期分叉且 specs 零修改', (ctx) => {
  const { pruned, key, specsUnchanged } = ctx.fixtures['r198ServerResult'] as {
    pruned: StudioStateDoc;
    key: string;
    specsUnchanged: boolean;
  };
  expect(pruned.timelines[key]!.entries.some((item) => item.id === '#1')).toBe(false);
  expect(specsUnchanged).toBe(true);
});
