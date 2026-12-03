import { describe, expect, test } from 'bun:test';

import {
  STUDIO_STATES_REL,
  StudioStateError,
  applyAllocatedReqIds,
  buildDemoStudioDrafts,
  createMachineDraft,
  planStudioApply,
  renderUpdatedFeatureSource,
  cloneMachineIR,
  computeMachineDiff,
  createStudioStateDoc,
  deleteStudioState,
  hasBlockingDiagnostics,
  listStudioStates,
  previewTimelineEntry,
  readStudioState,
  recordTimelineCommit,
  recordWorldlineCommit,
  redoTimeline,
  rollbackTimeline,
  undoTimeline,
  validateMachineGraph,
  validateStateId,
  writeStudioState,
  type StudioStateIo,
} from '@llman-sdd/core';

interface MemoryFsTrace {
  io: StudioStateIo;
  files: Map<string, string>;
  dirs: Set<string>;
  renames: Array<{ from: string; to: string }>;
}

function makeMemoryStudioIo(): MemoryFsTrace {
  const files = new Map<string, string>();
  const dirs = new Set<string>();
  const renames: Array<{ from: string; to: string }> = [];

  const io: StudioStateIo = {
    exists: (p) => files.has(p) || dirs.has(p),
    readText: (p) => {
      const content = files.get(p);
      if (content === undefined) throw new Error(`ENOENT: ${p}`);
      return content;
    },
    writeText: (p, content) => {
      files.set(p, content);
    },
    rename: (from, to) => {
      const content = files.get(from);
      if (content === undefined) throw new Error(`ENOENT rename: ${from}`);
      files.delete(from);
      files.set(to, content);
      renames.push({ from, to });
    },
    listDir: (dir) => {
      const prefix = dir.endsWith('/') ? dir : `${dir}/`;
      const names: string[] = [];
      for (const k of files.keys()) {
        if (k.startsWith(prefix)) {
          const rest = k.slice(prefix.length);
          if (!rest.includes('/')) names.push(rest);
        }
      }
      return names;
    },
    mkdirp: (dir) => {
      dirs.add(dir);
    },
    remove: (p) => {
      files.delete(p);
    },
    currentPid: () => 4242,
    now: () => new Date('2026-11-26T12:00:00Z'),
  };

  return { io, files, dirs, renames };
}

describe('studio/store & demos (r132)', () => {
  test('built-in demo state machines pass validateMachineGraph with zero blocking errors', () => {
    const demos = buildDemoStudioDrafts();
    expect(demos).toHaveLength(2);
    for (const demo of demos) {
      expect(demo.current).not.toBeNull();
      const diags = validateMachineGraph(demo.current!);
      expect(hasBlockingDiagnostics(diags)).toBe(false);
    }
  });

  test('rejects path-traversal or malformed state ids', () => {
    expect(() => validateStateId('../evil')).toThrow(StudioStateError);
    expect(() => validateStateId('nested/id')).toThrow(StudioStateError);
    expect(() => validateStateId('UPPER')).toThrow(StudioStateError);
    expect(validateStateId('reimbursement-flow-1')).toBe('reimbursement-flow-1');
  });

  test('atomically writes via tmp+rename, reads, lists, and deletes without touching real disk', () => {
    const mem = makeMemoryStudioIo();
    expect(listStudioStates(mem.io)).toEqual([]);
    expect(mem.dirs.has(STUDIO_STATES_REL)).toBe(false);

    const demos = buildDemoStudioDrafts();
    const doc = createStudioStateDoc({
      id: 'reimbursement-draft',
      title: '报销审批草稿',
      createdAt: '2026-11-26T12:00:00Z',
      drafts: demos,
    });

    const relPath = writeStudioState(mem.io, doc);
    expect(relPath).toBe(`${STUDIO_STATES_REL}/reimbursement-draft.json`);
    expect(mem.dirs.has(STUDIO_STATES_REL)).toBe(true);
    expect(mem.renames).toHaveLength(1);
    expect(mem.renames[0]?.from).toContain('.reimbursement-draft.tmp.4242.');
    expect(mem.renames[0]?.to).toBe(relPath);

    const loaded = readStudioState(mem.io, 'reimbursement-draft');
    expect(loaded).toEqual(doc);

    const summaries = listStudioStates(mem.io);
    expect(summaries).toEqual([
      {
        id: 'reimbursement-draft',
        title: '报销审批草稿',
        machineCount: 2,
        updatedAt: '2026-11-26T12:00:00Z',
      },
    ]);

    expect(deleteStudioState(mem.io, 'reimbursement-draft')).toBe(true);
    expect(deleteStudioState(mem.io, 'reimbursement-draft')).toBe(false);
    expect(listStudioStates(mem.io)).toEqual([]);
  });

  test('worldline commit marks annotation-only entries and stays append-only', () => {
    const baseDemo = buildDemoStudioDrafts()[0]!;
    const modifyDraft = {
      ...baseDemo,
      mode: 'modify' as const,
      baseline: cloneMachineIR(baseDemo.current!),
    };
    const key = modifyDraft.current!.machineKey;
    let doc = createStudioStateDoc({
      id: 'worldline-annotation',
      title: 'Worldline Annotation',
      createdAt: '2026-11-26T12:00:00Z',
      drafts: [modifyDraft],
    });

    const note = cloneMachineIR(doc.machines[key]!.current!);
    note.states[0]!.summary = '这是人类备注';
    doc = recordWorldlineCommit(doc, key, note, {
      label: '更新节点属性',
      createdAt: '2026-11-26T12:01:00Z',
      annotation: true,
    });
    expect(doc.timelines[key]!.entries.at(-1)?.annotation).toBe(true);
    const annotationCount = doc.timelines[key]!.entries.length;

    const semantic = cloneMachineIR(doc.machines[key]!.current!);
    semantic.states[0]!.nodeKind = '判断';
    doc = recordWorldlineCommit(doc, key, semantic, {
      label: '更新节点类型',
      createdAt: '2026-11-26T12:02:00Z',
    });
    expect(doc.timelines[key]!.entries.at(-1)?.annotation).toBeUndefined();
    expect(doc.timelines[key]!.entries.length).toBe(annotationCount + 1);
  });

  test('supports Git-like linear timeline commit, read-only preview, undo, redo, and rollback to BASE', () => {
    const baseDemo = buildDemoStudioDrafts()[0]!;
    const modifyDraft = {
      ...baseDemo,
      mode: 'modify' as const,
      baseline: cloneMachineIR(baseDemo.current!),
    };
    const key = modifyDraft.current!.machineKey;

    let doc = createStudioStateDoc({
      id: 'timeline-test',
      title: 'Timeline Test',
      createdAt: '2026-11-26T12:00:00Z',
      drafts: [modifyDraft],
    });

    // Commit #1: rename state s1
    const step1 = cloneMachineIR(doc.machines[key]!.current!);
    step1.states[0]!.name = '填写中';
    doc = recordTimelineCommit(doc, key, step1, {
      label: '重命名 草稿 -> 填写中',
      createdAt: '2026-11-26T12:01:00Z',
    });

    // Commit #2: rename state s2
    const step2 = cloneMachineIR(doc.machines[key]!.current!);
    step2.states[1]!.name = '主管审批';
    doc = recordTimelineCommit(doc, key, step2, {
      label: '重命名 待审批 -> 主管审批',
      createdAt: '2026-11-26T12:02:00Z',
    });

    expect(doc.timelines[key]?.entries).toHaveLength(3);
    expect(doc.timelines[key]?.headIdx).toBe(2);

    // Read-only preview at #1 does not move headIdx
    const preview1 = previewTimelineEntry(doc, key, 1);
    expect(preview1.current?.states[0]?.name).toBe('填写中');
    expect(preview1.current?.states[1]?.name).toBe('待审批');
    expect(doc.timelines[key]?.headIdx).toBe(2);

    // Undo -> #1, then Redo -> #2
    doc = undoTimeline(doc, key, '2026-11-26T12:03:00Z');
    expect(doc.timelines[key]?.headIdx).toBe(1);
    expect(doc.machines[key]?.current?.states[1]?.name).toBe('待审批');

    doc = redoTimeline(doc, key, '2026-11-26T12:04:00Z');
    expect(doc.timelines[key]?.headIdx).toBe(2);
    expect(doc.machines[key]?.current?.states[1]?.name).toBe('主管审批');

    // Rollback to checkpoint #1 appends an auditable rollback commit
    const rolled1 = rollbackTimeline(doc, key, 1, '2026-11-26T12:05:00Z');
    expect(rolled1.timelines[key]?.entries).toHaveLength(4);
    expect(rolled1.machines[key]?.current?.states[1]?.name).toBe('待审批');

    // Rollback to BASE (index 0) restores exact baseline with zero net diff
    const rolledBase = rollbackTimeline(rolled1, key, 0, '2026-11-26T12:06:00Z');
    expect(rolledBase.timelines[key]?.headIdx).toBe(0);
    expect(computeMachineDiff(rolledBase.machines[key]!).hasChanges).toBe(false);
  });

  test('applyAllocatedReqIds fails loudly instead of overwriting a colliding machine', () => {
    const pending = createMachineDraft({
      capability: 'todo-app',
      ruleTitle: '新建',
      scenarioName: '流程',
      states: [{ name: 'a', initial: true }, { name: 'b' }],
      transitions: [{ from: 'a', event: 'go', to: 'b' }],
    });
    const occupying = createMachineDraft({
      capability: 'todo-app',
      reqId: 'r6',
      ruleTitle: '占用',
      scenarioName: '流程',
      states: [{ name: 'a', initial: true }, { name: 'b' }],
      transitions: [{ from: 'a', event: 'go', to: 'b' }],
    });
    const doc = createStudioStateDoc({
      id: 'collide',
      title: 'Collide',
      createdAt: '2026-12-03T00:00:00Z',
      drafts: [pending, occupying],
    });
    expect(doc.machines['r6#流程']).toBeDefined();
    expect(() =>
      applyAllocatedReqIds(doc, [{ machineKey: pending.current!.machineKey, reqId: 'r6' }]),
    ).toThrow(/collides with an existing machine/u);
  });

  test('applyAllocatedReqIds remaps nestKey of untouched machines and worldline snapshots', () => {
    const parent = createMachineDraft({
      capability: 'todo-app',
      reqId: 'r20',
      ruleTitle: '审批',
      scenarioName: '审批流',
      states: [{ name: '入口', initial: true }, { name: '结束' }],
      transitions: [{ from: '入口', event: 'go', to: '结束' }],
    });
    const child = createMachineDraft({
      capability: 'todo-app',
      ruleTitle: '子',
      scenarioName: '子流程',
      states: [{ name: '开始', initial: true }, { name: '完成' }],
      transitions: [{ from: '开始', event: 'go', to: '完成' }],
    });
    const childKey = child.current!.machineKey;
    parent.current!.states[0]!.nestKey = childKey;

    let doc = createStudioStateDoc({
      id: 'nest-remap',
      title: 'Nest',
      createdAt: '2026-12-03T00:00:00Z',
      drafts: [parent, child],
    });
    expect(doc.machines['r20#审批流']!.current!.states[0]!.nestKey).toBe(childKey);

    // A second worldline entry captures the draft identity in its snapshot.
    const timeline = doc.timelines[childKey]!;
    timeline.entries.push({
      seq: 2,
      id: 'e2',
      label: 'snap',
      createdAt: '2026-12-03T00:01:00Z',
      isBase: false,
      mode: 'create',
      snapshot: cloneMachineIR(child.current!),
    });
    timeline.headIdx = 1;

    doc = applyAllocatedReqIds(doc, [{ machineKey: childKey, reqId: 'r21' }]);

    const parentAfter = doc.machines['r20#审批流']!;
    expect(parentAfter.current!.machineKey).toBe('r20#审批流');
    expect(parentAfter.current!.reqId).toBe('r20');
    expect(parentAfter.current!.states[0]!.nestKey).toBe('r21#子流程');

    const childTimeline = doc.timelines['r21#子流程']!;
    for (const entry of childTimeline.entries) {
      expect(entry.snapshot?.machineKey).toBe('r21#子流程');
      expect(entry.snapshot?.reqId).toBe('r21');
    }

    const undone = undoTimeline(doc, 'r21#子流程', '2026-12-03T00:02:00Z');
    expect(undone.machines['r21#子流程']!.current!.machineKey).toBe('r21#子流程');
    expect(undone.machines['r21#子流程']!.current!.reqId).toBe('r21');
  });

  test('planStudioApply pre-allocates sibling create drafts and remaps cross-draft nestKey', () => {
    const parent = createMachineDraft({
      capability: 'todo-app',
      ruleTitle: '订单',
      scenarioName: '订单主流程',
      states: [{ name: '下单', initial: true }, { name: '完成' }],
      transitions: [{ from: '下单', event: 'go', to: '完成' }],
    });
    const child = createMachineDraft({
      capability: 'refund',
      ruleTitle: '退款',
      scenarioName: '退款子流程',
      states: [{ name: '申请', initial: true }, { name: '退款' }],
      transitions: [{ from: '申请', event: 'go', to: '退款' }],
    });
    parent.current!.states[0]!.nestKey = child.current!.machineKey;
    const doc = createStudioStateDoc({
      id: 'plan',
      title: 'Plan',
      createdAt: '2026-12-03T00:00:00Z',
      drafts: [parent, child],
    });

    const plan = planStudioApply(doc, ['r1', 'r5']);
    expect(plan.allocations.map((a) => a.reqId)).toEqual(['r6', 'r7']);
    expect(plan.usedReqIds).toEqual(['r1', 'r5', 'r6', 'r7']);
    expect(plan.doc.machines['r6#订单主流程']!.current!.states[0]!.nestKey).toBe('r7#退款子流程');

    // Rendering the parent no longer throws on the sibling's draft key.
    const rendered = renderUpdatedFeatureSource(null, plan.doc.machines['r6#订单主流程']!, {
      existingReqIds: plan.usedReqIds,
    });
    expect(rendered).toContain('@req:r6');
    expect(rendered).toContain('@req:r7#退款子流程');
  });

  test('planStudioApply honours same-batch explicit reqIds and never collides', () => {
    const explicit = createMachineDraft({
      capability: 'a',
      reqId: 'r3',
      ruleTitle: 'A',
      scenarioName: 'A流',
      states: [{ name: 'a', initial: true }, { name: 'b' }],
      transitions: [{ from: 'a', event: 'go', to: 'b' }],
    });
    const implicit = createMachineDraft({
      capability: 'b',
      ruleTitle: 'B',
      scenarioName: 'B流',
      states: [{ name: 'a', initial: true }, { name: 'b' }],
      transitions: [{ from: 'a', event: 'go', to: 'b' }],
    });
    const doc = createStudioStateDoc({
      id: 'explicit',
      title: 'Explicit',
      createdAt: '2026-12-03T00:00:00Z',
      drafts: [explicit, implicit],
    });

    const plan = planStudioApply(doc, ['r1', 'r2']);
    expect(plan.allocations).toEqual([{ machineKey: 'draft:b#B流', reqId: 'r4' }]);
    expect(plan.doc.machines['r3#A流']).toBeDefined();
    expect(plan.doc.machines['r4#B流']).toBeDefined();
  });
});
