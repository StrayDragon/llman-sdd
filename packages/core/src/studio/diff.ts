/**
 * Semantic Diff engine for StudioMachineIR (studio-core r130).
 * Compares baseline vs current strictly by uid — ignores layouts and avoids false edge churn on rename.
 */
import type {
  MachineDraft,
  MachineDraftMode,
  StudioMachineIR,
  StudioStateNode,
  StudioTransitionEdge,
  TimelineEntry,
} from './model.ts';

export interface StateRenameDiff {
  uid: string;
  from: string;
  to: string;
}

export type TransitionChangedField =
  | 'from'
  | 'event'
  | 'condition'
  | 'to'
  | 'action'
  | 'actor'
  | 'edgeKind'
  | 'meta';

export type NodeMetaField = 'summary' | 'actor' | 'bind' | 'done';

export interface TransitionModifiedDiff {
  uid: string;
  before: StudioTransitionEdge;
  after: StudioTransitionEdge;
  changedFields: TransitionChangedField[];
}

export interface NestLinkDiff {
  stateUid: string;
  stateName: string;
  from: string | null;
  to: string | null;
}

export interface NodeKindDiff {
  stateUid: string;
  stateName: string;
  from: string | undefined;
  to: string | undefined;
}

export interface NodeMetaDiff {
  stateUid: string;
  stateName: string;
  field: NodeMetaField;
  from: string | undefined;
  to: string | undefined;
}

export interface MachineSemanticDiff {
  mode: MachineDraftMode;
  hasChanges: boolean;
  statesAdded: StudioStateNode[];
  statesRemoved: StudioStateNode[];
  statesRenamed: StateRenameDiff[];
  transitionsAdded: StudioTransitionEdge[];
  transitionsRemoved: StudioTransitionEdge[];
  transitionsModified: TransitionModifiedDiff[];
  nestLinksChanged: NestLinkDiff[];
  nodeKindsChanged: NodeKindDiff[];
  nodeMetaChanged: NodeMetaDiff[];
  graphKindChanged: boolean;
}

const NODE_META_FIELDS: readonly NodeMetaField[] = ['summary', 'actor', 'bind', 'done'];

export const NODE_ANNOTATION_FIELDS: readonly NodeMetaField[] = [
  'summary',
  'actor',
  'bind',
  'done',
];
export const EDGE_ANNOTATION_FIELDS: readonly TransitionChangedField[] = [
  'action',
  'actor',
  'meta',
];

export type AnnotationEntity = 'node' | 'edge';

export function isAnnotationField(entity: AnnotationEntity, field: string): boolean {
  const fields: readonly string[] =
    entity === 'node' ? NODE_ANNOTATION_FIELDS : EDGE_ANNOTATION_FIELDS;
  return fields.includes(field);
}

export function isAnnotationOnlyPatch(
  entity: AnnotationEntity,
  patch: Readonly<Record<string, unknown>>,
): boolean {
  const keys = Object.keys(patch).filter((key) => patch[key] !== undefined);
  return keys.length > 0 && keys.every((key) => isAnnotationField(entity, key));
}

export function isAnnotationOnlyEntry(entry: TimelineEntry): boolean {
  return entry.annotation === true;
}

export function isAnnotationOnlyDiff(diff: MachineSemanticDiff): boolean {
  if (!diff.hasChanges) return false;
  if (
    diff.statesAdded.length > 0 ||
    diff.statesRemoved.length > 0 ||
    diff.statesRenamed.length > 0 ||
    diff.transitionsAdded.length > 0 ||
    diff.transitionsRemoved.length > 0 ||
    diff.nestLinksChanged.length > 0 ||
    diff.nodeKindsChanged.length > 0 ||
    diff.graphKindChanged
  ) {
    return false;
  }
  if (diff.nodeMetaChanged.some((item) => !isAnnotationField('node', item.field))) return false;
  if (
    diff.transitionsModified.some((item) =>
      item.changedFields.some((field) => !isAnnotationField('edge', field)),
    )
  ) {
    return false;
  }
  return true;
}

function emptyAttr(): Pick<
  MachineSemanticDiff,
  'nestLinksChanged' | 'nodeKindsChanged' | 'nodeMetaChanged' | 'graphKindChanged'
> {
  return {
    nestLinksChanged: [],
    nodeKindsChanged: [],
    nodeMetaChanged: [],
    graphKindChanged: false,
  };
}

function nodeMetaDiffs(cur: StudioStateNode, base: StudioStateNode | undefined): NodeMetaDiff[] {
  const out: NodeMetaDiff[] = [];
  for (const field of NODE_META_FIELDS) {
    const from = base?.[field];
    const to = cur[field];
    if ((from ?? '') === (to ?? '')) continue;
    if (base === undefined && (to === undefined || to === '')) continue;
    out.push({ stateUid: cur.uid, stateName: cur.name, field, from, to });
  }
  return out;
}

export function computeMachineDiff(draft: MachineDraft): MachineSemanticDiff {
  if (draft.mode === 'remove') {
    const base = draft.baseline;
    const statesRemoved = base ? [...base.states] : [];
    const transitionsRemoved = base ? [...base.transitions] : [];
    return {
      mode: 'remove',
      hasChanges: statesRemoved.length > 0 || transitionsRemoved.length > 0 || base !== null,
      statesAdded: [],
      statesRemoved,
      statesRenamed: [],
      transitionsAdded: [],
      transitionsRemoved,
      transitionsModified: [],
      ...emptyAttr(),
    };
  }

  if (draft.mode === 'create' || draft.baseline === null) {
    const cur = draft.current;
    const statesAdded = cur ? [...cur.states] : [];
    const transitionsAdded = cur ? [...cur.transitions] : [];
    const nestLinksChanged: NestLinkDiff[] = (cur?.states ?? [])
      .filter((s) => s.nestKey)
      .map((s) => ({
        stateUid: s.uid,
        stateName: s.name,
        from: null,
        to: s.nestKey ?? null,
      }));
    const nodeKindsChanged: NodeKindDiff[] = (cur?.states ?? [])
      .filter((s) => s.nodeKind !== undefined && s.nodeKind !== '')
      .map((s) => ({
        stateUid: s.uid,
        stateName: s.name,
        from: undefined,
        to: s.nodeKind,
      }));
    const nodeMetaChanged: NodeMetaDiff[] = (cur?.states ?? []).flatMap((s) =>
      nodeMetaDiffs(s, undefined),
    );
    return {
      mode: draft.mode,
      hasChanges:
        statesAdded.length > 0 ||
        transitionsAdded.length > 0 ||
        nestLinksChanged.length > 0 ||
        nodeKindsChanged.length > 0 ||
        nodeMetaChanged.length > 0 ||
        cur?.graphKind === 'flow',
      statesAdded,
      statesRemoved: [],
      statesRenamed: [],
      transitionsAdded,
      transitionsRemoved: [],
      transitionsModified: [],
      nestLinksChanged,
      nodeKindsChanged,
      nodeMetaChanged,
      graphKindChanged: cur?.graphKind === 'flow',
    };
  }

  const base = draft.baseline;
  const cur = draft.current;
  if (cur === null) {
    return {
      mode: draft.mode,
      hasChanges: true,
      statesAdded: [],
      statesRemoved: [...base.states],
      statesRenamed: [],
      transitionsAdded: [],
      transitionsRemoved: [...base.transitions],
      transitionsModified: [],
      ...emptyAttr(),
    };
  }

  const baseStates = new Map(base.states.map((s) => [s.uid, s]));
  const curStates = new Map(cur.states.map((s) => [s.uid, s]));
  const baseEdges = new Map(base.transitions.map((t) => [t.uid, t]));
  const curEdges = new Map(cur.transitions.map((t) => [t.uid, t]));

  const statesAdded: StudioStateNode[] = [];
  const statesRemoved: StudioStateNode[] = [];
  const statesRenamed: StateRenameDiff[] = [];
  const transitionsAdded: StudioTransitionEdge[] = [];
  const transitionsRemoved: StudioTransitionEdge[] = [];
  const transitionsModified: TransitionModifiedDiff[] = [];

  for (const s of cur.states) {
    const b = baseStates.get(s.uid);
    if (!b) statesAdded.push(s);
    else if (b.name !== s.name) statesRenamed.push({ uid: s.uid, from: b.name, to: s.name });
  }
  for (const s of base.states) {
    if (!curStates.has(s.uid)) statesRemoved.push(s);
  }

  for (const e of cur.transitions) {
    const b = baseEdges.get(e.uid);
    if (!b) {
      transitionsAdded.push(e);
      continue;
    }
    const changedFields: TransitionChangedField[] = [];
    if (b.fromUid !== e.fromUid) changedFields.push('from');
    if (b.event !== e.event) changedFields.push('event');
    if ((b.condition ?? '') !== (e.condition ?? '')) changedFields.push('condition');
    if (b.toUid !== e.toUid) changedFields.push('to');
    if ((b.action ?? '') !== (e.action ?? '')) changedFields.push('action');
    if ((b.actor ?? '') !== (e.actor ?? '')) changedFields.push('actor');
    if ((b.edgeKind ?? '') !== (e.edgeKind ?? '')) changedFields.push('edgeKind');
    if ((b.meta ?? '') !== (e.meta ?? '')) changedFields.push('meta');
    if (changedFields.length > 0) {
      transitionsModified.push({ uid: e.uid, before: b, after: e, changedFields });
    }
  }
  for (const e of base.transitions) {
    if (!curEdges.has(e.uid)) transitionsRemoved.push(e);
  }

  // Semantic edge signature cancellation (studio-web r146):
  // If an edge was deleted and recreated with the exact same (fromUid, event, condition, toUid),
  // cancel the pair to eliminate false -1 / +1 uid churn.
  const edgeSig = (e: StudioTransitionEdge): string =>
    `${e.fromUid}\0${e.event.trim()}\0${(e.condition ?? '').trim()}\0${e.toUid}`;
  const removedBySig = new Map<string, number[]>();
  transitionsRemoved.forEach((e, idx) => {
    const sig = edgeSig(e);
    const list = removedBySig.get(sig) ?? [];
    list.push(idx);
    removedBySig.set(sig, list);
  });
  const cancelledAdded = new Set<number>();
  const cancelledRemoved = new Set<number>();
  transitionsAdded.forEach((e, idx) => {
    const list = removedBySig.get(edgeSig(e));
    if (list && list.length > 0) {
      const remIdx = list.shift();
      if (remIdx !== undefined) {
        cancelledAdded.add(idx);
        cancelledRemoved.add(remIdx);
      }
    }
  });
  const netTransitionsAdded = transitionsAdded.filter((_, idx) => !cancelledAdded.has(idx));
  const netTransitionsRemoved = transitionsRemoved.filter((_, idx) => !cancelledRemoved.has(idx));

  const nestLinksChanged: NestLinkDiff[] = [];
  const nodeKindsChanged: NodeKindDiff[] = [];
  const nodeMetaChanged: NodeMetaDiff[] = [];
  for (const s of cur.states) {
    const b = baseStates.get(s.uid);
    if (!b) continue;
    const fromNest = b.nestKey ?? null;
    const toNest = s.nestKey ?? null;
    if (fromNest !== toNest) {
      nestLinksChanged.push({ stateUid: s.uid, stateName: s.name, from: fromNest, to: toNest });
    }
    const fromKind = b.nodeKind;
    const toKind = s.nodeKind;
    if ((fromKind ?? '') !== (toKind ?? '')) {
      nodeKindsChanged.push({
        stateUid: s.uid,
        stateName: s.name,
        from: fromKind,
        to: toKind,
      });
    }
    nodeMetaChanged.push(...nodeMetaDiffs(s, b));
  }
  const graphKindChanged = (base.graphKind ?? 'machine') !== (cur.graphKind ?? 'machine');

  const hasChanges =
    statesAdded.length +
      statesRemoved.length +
      statesRenamed.length +
      netTransitionsAdded.length +
      netTransitionsRemoved.length +
      transitionsModified.length +
      nestLinksChanged.length +
      nodeKindsChanged.length +
      nodeMetaChanged.length >
      0 || graphKindChanged;

  return {
    mode: draft.mode,
    hasChanges,
    statesAdded,
    statesRemoved,
    statesRenamed,
    transitionsAdded: netTransitionsAdded,
    transitionsRemoved: netTransitionsRemoved,
    transitionsModified,
    nestLinksChanged,
    nodeKindsChanged,
    nodeMetaChanged,
    graphKindChanged,
  };
}

export interface WorldlineOverlayDiff {
  addedStateUids: string[];
  changedStateUids: string[];
  removedStates: StudioStateNode[];
  addedEdgeUids: string[];
  removedEdges: StudioTransitionEdge[];
}

/** Pure 1:1 live canvas overlay diff between two Worldline snapshots (A baseline vs B head). */
export function computeWorldlineOverlayDiff(
  snapshotA: StudioMachineIR | null,
  snapshotB: StudioMachineIR | null,
): WorldlineOverlayDiff {
  const statesA = snapshotA?.states ?? [];
  const statesB = snapshotB?.states ?? [];
  const edgesA = snapshotA?.transitions ?? [];
  const edgesB = snapshotB?.transitions ?? [];

  const aStateMap = new Map(statesA.map((s) => [s.uid, s]));
  const bStateMap = new Map(statesB.map((s) => [s.uid, s]));
  const addedStateUids: string[] = [];
  const changedStateUids: string[] = [];
  const removedStates: StudioStateNode[] = [];

  for (const s of statesB) {
    const prev = aStateMap.get(s.uid);
    if (!prev) addedStateUids.push(s.uid);
    else if (
      prev.name !== s.name ||
      (prev.nodeKind ?? '') !== (s.nodeKind ?? '') ||
      (prev.summary ?? '') !== (s.summary ?? '') ||
      (prev.actor ?? '') !== (s.actor ?? '') ||
      (prev.bind ?? '') !== (s.bind ?? '') ||
      (prev.done ?? '') !== (s.done ?? '')
    ) {
      changedStateUids.push(s.uid);
    }
  }
  for (const s of statesA) {
    if (!bStateMap.has(s.uid)) removedStates.push(s);
  }

  const edgeKey = (e: StudioTransitionEdge): string =>
    `${e.fromUid}\0${e.event.trim()}\0${(e.condition ?? '').trim()}\0${e.toUid}`;
  const aEdgeKeys = new Set(edgesA.map(edgeKey));
  const bEdgeKeys = new Set(edgesB.map(edgeKey));
  const addedEdgeUids = edgesB.filter((e) => !aEdgeKeys.has(edgeKey(e))).map((e) => e.uid);
  const removedEdges = edgesA.filter((e) => !bEdgeKeys.has(edgeKey(e)));

  return { addedStateUids, changedStateUids, removedStates, addedEdgeUids, removedEdges };
}

function resolveStateLabel(
  uid: string,
  primary: StudioMachineIR | null,
  fallback: StudioMachineIR | null,
): string {
  return (
    primary?.states.find((s) => s.uid === uid)?.name ??
    fallback?.states.find((s) => s.uid === uid)?.name ??
    uid
  );
}

/** Render concise `+ / - / ~` semantic diff summary for proposals and prompts. */
export function formatSemanticDiff(diff: MachineSemanticDiff, draft: MachineDraft): string {
  if (!diff.hasChanges) return '# no semantic changes';

  const cur = draft.current;
  const base = draft.baseline;
  const key = cur?.machineKey ?? base?.machineKey ?? draft.sourceFile;

  if (diff.mode === 'remove') {
    return `- [remove machine] ${key}`;
  }

  const lines: string[] = [];
  for (const r of diff.statesRenamed) {
    lines.push(`~ rename state: ${r.from} -> ${r.to}`);
  }
  for (const s of diff.statesAdded) {
    lines.push(`+ add state: ${s.name}`);
  }
  for (const s of diff.statesRemoved) {
    lines.push(`- remove state: ${s.name}`);
  }
  for (const m of diff.transitionsModified) {
    const fromName = resolveStateLabel(m.after.fromUid, cur, base);
    const toName = resolveStateLabel(m.after.toUid, cur, base);
    const details = m.changedFields
      .map((field) => {
        if (field === 'condition')
          return `condition: "${m.before.condition ?? ''}" -> "${m.after.condition ?? ''}"`;
        if (field === 'event') return `event: "${m.before.event}" -> "${m.after.event}"`;
        if (field === 'from') {
          return `from: "${resolveStateLabel(m.before.fromUid, base, cur)}" -> "${fromName}"`;
        }
        if (field === 'to') {
          return `to: "${resolveStateLabel(m.before.toUid, base, cur)}" -> "${toName}"`;
        }
        if (field === 'action')
          return `action: "${m.before.action ?? ''}" -> "${m.after.action ?? ''}"`;
        if (field === 'actor')
          return `actor: "${m.before.actor ?? ''}" -> "${m.after.actor ?? ''}"`;
        if (field === 'edgeKind')
          return `edgeKind: "${m.before.edgeKind ?? ''}" -> "${m.after.edgeKind ?? ''}"`;
        return `meta: "${m.before.meta ?? ''}" -> "${m.after.meta ?? ''}"`;
      })
      .join(', ');
    lines.push(`~ ${fromName} --[${m.after.event}]--> ${toName} (${details})`);
  }
  for (const e of diff.transitionsAdded) {
    const fromName = resolveStateLabel(e.fromUid, cur, base);
    const toName = resolveStateLabel(e.toUid, cur, base);
    const conditionPart = e.condition ? ` [${e.condition}]` : '';
    lines.push(`+ ${fromName} --[${e.event}${conditionPart}]--> ${toName}`);
  }
  for (const e of diff.transitionsRemoved) {
    const fromName = resolveStateLabel(e.fromUid, base, cur);
    const toName = resolveStateLabel(e.toUid, base, cur);
    const conditionPart = e.condition ? ` [${e.condition}]` : '';
    lines.push(`- ${fromName} --[${e.event}${conditionPart}]--> ${toName}`);
  }
  for (const n of diff.nestLinksChanged) {
    if (n.from === null && n.to !== null) lines.push(`+ nest: ${n.stateName} -> ${n.to}`);
    else if (n.from !== null && n.to === null) lines.push(`- nest: ${n.stateName}`);
    else lines.push(`~ nest: ${n.stateName}: ${n.from ?? ''} -> ${n.to ?? ''}`);
  }
  for (const g of diff.nodeKindsChanged) {
    lines.push(`~ 类型: ${g.stateName}: ${g.from ?? '（未指定）'} -> ${g.to ?? '（未指定）'}`);
  }
  const metaLabel: Record<NodeMetaField, string> = {
    summary: '人类说明',
    actor: '执行方',
    bind: '落地锚点',
    done: '完成标准',
  };
  for (const m of diff.nodeMetaChanged) {
    lines.push(`~ ${metaLabel[m.field]}: ${m.stateName}: "${m.from ?? ''}" -> "${m.to ?? ''}"`);
  }

  return lines.join('\n');
}
