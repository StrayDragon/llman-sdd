import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  SYNC_BOTH_BLOCKED_REASON,
  SYNC_SNAPSHOT_LABEL,
  applySyncPicks,
  buildSyncItems,
  cloneMachineIR,
  closeAllSyncSnapshots,
  closeSyncSnapshot,
  commentWatchTag,
  computeMachineDiff,
  createMachineDraft,
  createStudioStateDoc,
  hasOpenSyncSnapshot,
  machineDomainEquals,
  machineIrSemanticallyEquivalent,
  snapshotBeforeSync,
  type MachineDraft,
  type SyncItem,
  type SyncPick,
} from '@llman-sdd/core';

function ir(states: string[], transitions: Array<[string, string, string, string?]>) {
  return createMachineDraft({
    capability: 'order',
    reqId: 'r1',
    ruleTitle: '订单流转',
    scenarioName: '主流程',
    states: states.map((name, i) => ({ name, initial: i === 0 })),
    transitions: transitions.map(([from, event, to, condition]) => ({
      from,
      event,
      to,
      ...(condition !== undefined ? { condition } : {}),
    })),
  }).current!;
}

function modifyDraft(
  baseStates: string[],
  baseTrans: Array<[string, string, string, string?]>,
  ours: StudioMut,
  theirs: StudioMut,
): { draft: MachineDraft; theirsIr: ReturnType<typeof ir>; items: SyncItem[] } {
  const baseline = ir(baseStates, baseTrans);
  const oursIr = ours(cloneMachineIR(baseline));
  const theirsIr = theirs(ir(baseStates, baseTrans));
  const draft: MachineDraft = {
    mode: 'modify',
    baseline,
    current: oursIr,
    sourceFile: 'llmanspec/specs/order.feature',
  };
  return { draft, theirsIr, items: buildSyncItems(draft, theirsIr) };
}

type StudioMut = (m: ReturnType<typeof ir>) => ReturnType<typeof ir>;

function addState(name: string): StudioMut {
  return (m) => {
    const next = cloneMachineIR(m);
    next.states = [...next.states, { uid: `s${String(next.states.length + 1)}`, name }];
    return next;
  };
}

function addEdge(from: string, event: string, to: string, condition?: string): StudioMut {
  return (m) => {
    const next = cloneMachineIR(m);
    const fromUid = next.states.find((s) => s.name === from)?.uid;
    let toUid = next.states.find((s) => s.name === to)?.uid;
    if (toUid === undefined) {
      toUid = `s${String(next.states.length + 1)}`;
      next.states = [...next.states, { uid: toUid, name: to }];
    }
    if (fromUid === undefined) throw new Error(`missing from ${from}`);
    next.transitions = [
      ...next.transitions,
      {
        uid: `e${String(next.transitions.length + 1)}`,
        fromUid,
        event,
        toUid,
        ...(condition !== undefined ? { condition } : {}),
      },
    ];
    return next;
  };
}

function changeCondition(from: string, event: string, condition: string): StudioMut {
  return (m) => {
    const next = cloneMachineIR(m);
    const fromUid = next.states.find((s) => s.name === from)?.uid;
    next.transitions = next.transitions.map((t) =>
      t.fromUid === fromUid && t.event === event ? { ...t, condition } : t,
    );
    return next;
  };
}

function dropEdge(from: string, event: string): StudioMut {
  return (m) => {
    const next = cloneMachineIR(m);
    const fromUid = next.states.find((s) => s.name === from)?.uid;
    next.transitions = next.transitions.filter(
      (t) => !(t.fromUid === fromUid && t.event === event),
    );
    return next;
  };
}

function setKind(name: string, nodeKind: string | undefined): StudioMut {
  return (m) => {
    const next = cloneMachineIR(m);
    const state = next.states.find((s) => s.name === name);
    if (!state) throw new Error(`missing ${name}`);
    if (nodeKind) state.nodeKind = nodeKind;
    else delete state.nodeKind;
    return next;
  };
}

function setSummary(name: string, summary: string | undefined): StudioMut {
  return (m) => {
    const next = cloneMachineIR(m);
    const state = next.states.find((s) => s.name === name);
    if (!state) throw new Error(`missing ${name}`);
    if (summary) state.summary = summary;
    else delete state.summary;
    return next;
  };
}

function allTheirs(items: readonly SyncItem[]): Record<string, SyncPick> {
  return Object.fromEntries(items.map((i) => [i.id, 'theirs' as const]));
}

describe('studio/sync (r164)', () => {
  const BASE_STATES = ['草稿', '待审', '完成'];
  const BASE_TRANS: Array<[string, string, string, string?]> = [
    ['草稿', '提交', '待审'],
    ['待审', '通过', '完成'],
  ];

  test('ours-only / theirs-only get defaults; identical both-side adds stay off the pick list', () => {
    const { items: oursOnly } = modifyDraft(BASE_STATES, BASE_TRANS, addState('已取消'), (m) => m);
    expect(oursOnly.some((i) => i.kind === 'state' && i.oursStateName === '已取消')).toBe(true);
    expect(oursOnly.find((i) => i.oursStateName === '已取消')?.defaultPick).toBe('ours');

    const { items: theirsOnly } = modifyDraft(
      BASE_STATES,
      BASE_TRANS,
      (m) => m,
      addState('已归档'),
    );
    expect(theirsOnly.find((i) => i.theirsStateName === '已归档')?.defaultPick).toBe('theirs');

    const { items: aligned } = modifyDraft(
      BASE_STATES,
      BASE_TRANS,
      addEdge('待审', '驳回', '草稿'),
      addEdge('待审', '驳回', '草稿'),
    );
    expect(
      aligned.filter((i) => i.labelOurs?.includes('驳回') || i.labelTheirs?.includes('驳回')),
    ).toEqual([]);
  });

  test('applySyncPicks ours keeps canvas; theirs merges disk; legal both keeps two edges', () => {
    const { draft, items, theirsIr } = modifyDraft(
      BASE_STATES,
      BASE_TRANS,
      addEdge('待审', '驳回', '草稿'),
      addEdge('待审', '加急', '完成'),
    );
    void theirsIr;
    const oursItem = items.find((i) => i.oursTransition?.event === '驳回')!;
    const theirsItem = items.find((i) => i.theirsTransition?.event === '加急')!;

    const keepOurs = applySyncPicks(
      draft,
      items,
      { [oursItem.id]: 'ours', [theirsItem.id]: 'ours' },
      '2026-11-28T00:00:00.000Z',
    );
    expect(keepOurs.blocked).toEqual([]);
    expect(keepOurs.draft.current?.transitions.some((t) => t.event === '驳回')).toBe(true);
    expect(keepOurs.draft.current?.transitions.some((t) => t.event === '加急')).toBe(false);

    const takeTheirs = applySyncPicks(
      draft,
      items,
      { [oursItem.id]: 'theirs', [theirsItem.id]: 'theirs' },
      '2026-11-28T00:00:00.000Z',
    );
    expect(takeTheirs.draft.current?.transitions.some((t) => t.event === '驳回')).toBe(false);
    expect(takeTheirs.draft.current?.transitions.some((t) => t.event === '加急')).toBe(true);

    const both = applySyncPicks(
      draft,
      items,
      { [oursItem.id]: 'ours', [theirsItem.id]: 'theirs' },
      '2026-11-28T00:00:00.000Z',
    );
    expect(both.draft.current?.transitions.some((t) => t.event === '驳回')).toBe(true);
    expect(both.draft.current?.transitions.some((t) => t.event === '加急')).toBe(true);

    const bothPick = applySyncPicks(
      draft,
      items,
      { [oursItem.id]: 'both', [theirsItem.id]: 'both' },
      '2026-11-28T00:00:00.000Z',
    );
    expect(bothPick.blocked).toEqual([]);
    expect(bothPick.draft.current?.transitions.some((t) => t.event === '驳回')).toBe(true);
    expect(bothPick.draft.current?.transitions.some((t) => t.event === '加急')).toBe(true);
  });

  test('same (from,event) clash forbids both and leaves a blocked reason', () => {
    const { draft, items } = modifyDraft(
      BASE_STATES,
      BASE_TRANS,
      changeCondition('待审', '通过', '金额<=1000'),
      changeCondition('待审', '通过', '金额<=9000'),
    );
    const clash = items.find((i) => i.kind === 'condition' || (i.oursPresent && i.theirsPresent));
    expect(clash).toBeDefined();
    expect(clash!.defaultPick).toBeNull();
    const picks: Record<string, SyncPick> = { [clash!.id]: 'both' };
    const result = applySyncPicks(draft, items, picks, '2026-11-28T00:00:00.000Z');
    expect(result.blocked).toEqual([{ itemId: clash!.id, reason: SYNC_BOTH_BLOCKED_REASON }]);
  });

  test('snapshotBeforeSync injects clock and is idempotent until closed', () => {
    const created = createMachineDraft({
      capability: 'order',
      reqId: 'r1',
      ruleTitle: '订单流转',
      scenarioName: '主流程',
      states: [{ name: '草稿', initial: true }, { name: '待审' }],
      transitions: [{ from: '草稿', event: '提交', to: '待审' }],
    });
    const key = created.current!.machineKey;
    const draft: MachineDraft = {
      ...created,
      mode: 'modify',
      baseline: cloneMachineIR(created.current!),
    };
    let doc = createStudioStateDoc({
      id: 'sync-demo',
      title: 'sync',
      createdAt: '2026-11-28T00:00:00.000Z',
      drafts: [draft],
    });
    const canvasEdit = cloneMachineIR(doc.machines[key]!.current!);
    canvasEdit.states[0]!.summary = '画布上的备注';
    doc = {
      ...doc,
      machines: { ...doc.machines, [key]: { ...doc.machines[key]!, current: canvasEdit } },
    };
    doc = snapshotBeforeSync(doc, key, '2026-11-28T01:00:00.000Z');
    expect(hasOpenSyncSnapshot(doc, key)).toBe(true);
    const firstCount = doc.timelines[key]!.entries.length;
    const label = doc.timelines[key]!.entries.at(-1)?.label;
    expect(label).toBe(SYNC_SNAPSHOT_LABEL);
    expect(doc.timelines[key]!.entries.at(-1)?.createdAt).toBe('2026-11-28T01:00:00.000Z');
    doc = snapshotBeforeSync(doc, key, '2026-11-28T02:00:00.000Z');
    expect(doc.timelines[key]!.entries.length).toBe(firstCount);
  });

  test('snapshotBeforeSync reuses an equivalent head after release', () => {
    const created = createMachineDraft({
      capability: 'order',
      reqId: 'r2',
      ruleTitle: '订单同步',
      scenarioName: '主流程',
      states: [{ name: '草稿', initial: true }, { name: '待审' }],
      transitions: [{ from: '草稿', event: '提交', to: '待审' }],
    });
    const key = created.current!.machineKey;
    const draft: MachineDraft = {
      ...created,
      mode: 'modify',
      baseline: cloneMachineIR(created.current!),
    };
    let doc = createStudioStateDoc({
      id: 'sync-dedupe',
      title: 'sync dedupe',
      createdAt: '2026-11-28T00:00:00.000Z',
      drafts: [draft],
    });
    doc = snapshotBeforeSync(doc, key, '2026-11-28T01:00:00.000Z');
    const firstCount = doc.timelines[key]!.entries.length;
    const headId = doc.timelines[key]!.entries.at(-1)!.id;
    doc = closeSyncSnapshot(doc, key);
    doc = snapshotBeforeSync(doc, key, '2026-11-28T02:00:00.000Z');
    expect(doc.timelines[key]!.entries.length).toBe(firstCount);
    expect(doc.syncOpen?.[key]).toBe(headId);
  });

  test('snapshotBeforeSync appends when current diverges from head and releases all snapshots', () => {
    const created = createMachineDraft({
      capability: 'order',
      reqId: 'r3',
      ruleTitle: '订单分歧',
      scenarioName: '主流程',
      states: [{ name: '草稿', initial: true }, { name: '待审' }],
      transitions: [{ from: '草稿', event: '提交', to: '待审' }],
    });
    const key = created.current!.machineKey;
    const draft: MachineDraft = {
      ...created,
      mode: 'modify',
      baseline: cloneMachineIR(created.current!),
    };
    let doc = createStudioStateDoc({
      id: 'sync-diverge',
      title: 'sync diverge',
      createdAt: '2026-11-28T00:00:00.000Z',
      drafts: [draft],
    });
    doc = snapshotBeforeSync(doc, key, '2026-11-28T01:00:00.000Z');
    const firstCount = doc.timelines[key]!.entries.length;
    const changed = cloneMachineIR(doc.machines[key]!.current!);
    changed.states[0]!.summary = '改了备注';
    doc = {
      ...doc,
      machines: { ...doc.machines, [key]: { ...doc.machines[key]!, current: changed } },
    };
    expect(
      machineIrSemanticallyEquivalent(doc.timelines[key]!.entries.at(-1)!.snapshot, changed),
    ).toBe(false);
    doc = closeSyncSnapshot(doc, key);
    doc = snapshotBeforeSync(doc, key, '2026-11-28T02:00:00.000Z');
    expect(doc.timelines[key]!.entries.length).toBe(firstCount + 1);
    doc = closeAllSyncSnapshots(doc);
    expect(doc.syncOpen).toBeUndefined();
  });

  test('commentWatchTag defaults to author', () => {
    expect(
      commentWatchTag({
        id: 'c1',
        anchor: { kind: 'machine', machineKey: 'k' },
        author: 'human',
        body: 'x',
        createdAt: 't',
        status: 'open',
      }),
    ).toBe('human');
    expect(
      commentWatchTag({
        id: 'c1',
        anchor: { kind: 'machine', machineKey: 'k' },
        author: 'human',
        body: 'x',
        createdAt: 't',
        status: 'open',
        watchTag: 'agent',
      }),
    ).toBe('agent');
  });

  test('merged result matches picks against computeMachineDiff and source has zero node:/Date.now', () => {
    const { draft, items } = modifyDraft(
      BASE_STATES,
      BASE_TRANS,
      addState('已取消'),
      addState('已归档'),
    );
    const oursItem = items.find((i) => i.oursStateName === '已取消')!;
    const theirsItem = items.find((i) => i.theirsStateName === '已归档')!;
    const merged = applySyncPicks(
      draft,
      items,
      { [oursItem.id]: 'ours', [theirsItem.id]: 'theirs' },
      '2026-11-28T00:00:00.000Z',
    );
    const names = new Set(merged.draft.current!.states.map((s) => s.name));
    expect(names.has('已取消')).toBe(true);
    expect(names.has('已归档')).toBe(true);
    expect(computeMachineDiff(merged.draft).hasChanges).toBe(true);

    const src = readFileSync(
      join(import.meta.dir, '../../../packages/core/src/studio/sync.ts'),
      'utf8',
    );
    expect(src.includes("from 'node:")).toBe(false);
    expect(src.includes('from "node:')).toBe(false);
    expect(src.includes('Date.now(')).toBe(false);
  });

  test('changing only the guard then taking file restores the disk edge and drops canvas-only type/summary', () => {
    const { draft, items, theirsIr } = modifyDraft(
      BASE_STATES,
      [
        ['草稿', '提交', '待审'],
        ['待审', '通过', '完成', '金额<=1000'],
      ],
      (m) =>
        setSummary(
          '待审',
          '验收条件-门禁',
        )(setKind('待审', '判断')(changeCondition('待审', '通过', '金额<=9000')(m))),
      (m) => m,
    );
    const condition = items.find((i) => i.kind === 'condition');
    expect(condition).toBeDefined();
    expect(condition?.oursPresent).toBe(true);
    expect(condition?.theirsPresent).toBe(true);
    expect(condition?.labelTheirs).toContain('金额<=1000');
    expect(condition?.labelTheirs).not.toBe('');
    const result = applySyncPicks(draft, items, allTheirs(items), '2026-11-28T00:00:00.000Z');
    expect(machineDomainEquals(result.draft.current, theirsIr)).toBe(true);
    const pass = result.draft.current?.transitions.find((t) => t.event === '通过');
    expect(pass?.condition).toBe('金额<=1000');
    expect(result.draft.current?.states.find((s) => s.name === '待审')?.nodeKind).toBeUndefined();
    expect(result.draft.current?.states.find((s) => s.name === '待审')?.summary).toBeUndefined();
  });

  test('canvas-deleted edge that the file still has is labelled on the file side and take-file restores it', () => {
    const { draft, items, theirsIr } = modifyDraft(
      BASE_STATES,
      BASE_TRANS,
      dropEdge('待审', '通过'),
      (m) => m,
    );
    const dropped = items.find(
      (i) => i.labelOurs?.includes('去掉') && (i.labelTheirs?.includes('通过') ?? false),
    );
    expect(dropped).toBeDefined();
    expect(dropped?.theirsPresent).toBe(true);
    expect(dropped?.labelTheirs).toContain('通过');
    const result = applySyncPicks(
      draft,
      items,
      { [dropped!.id]: 'theirs' },
      '2026-11-28T00:00:00.000Z',
    );
    expect(result.draft.current?.transitions.some((t) => t.event === '通过')).toBe(true);
    expect(machineDomainEquals(result.draft.current, theirsIr)).toBe(true);
  });

  test('identical current and disk yield no pick items', () => {
    const { items } = modifyDraft(
      BASE_STATES,
      BASE_TRANS,
      (m) => m,
      (m) => m,
    );
    expect(items).toEqual([]);
  });

  test('nodeKind pick writes the full type string and does not wipe 并行', () => {
    const { draft, items } = modifyDraft(
      BASE_STATES,
      BASE_TRANS,
      setKind('待审', '并行'),
      setKind('待审', '判断'),
    );
    const kindItem = items.find((i) => i.kind === 'kind' && i.oursStateName === '待审');
    expect(kindItem).toBeDefined();
    expect(kindItem?.oursNodeKind).toBe('并行');
    expect(kindItem?.theirsNodeKind).toBe('判断');
    const keepOurs = applySyncPicks(
      draft,
      items,
      { [kindItem!.id]: 'ours' },
      '2026-11-28T00:00:00.000Z',
    );
    expect(keepOurs.draft.current?.states.find((s) => s.name === '待审')?.nodeKind).toBe('并行');
    const takeTheirs = applySyncPicks(
      draft,
      items,
      { [kindItem!.id]: 'theirs' },
      '2026-11-28T00:00:00.000Z',
    );
    expect(takeTheirs.draft.current?.states.find((s) => s.name === '待审')?.nodeKind).toBe('判断');
  });
});
