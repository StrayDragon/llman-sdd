/**
 * Three-way semantic sync items and pick-merge for Studio drafts (studio-core r164).
 * Aligns by state name and transition signature — never line-merges .feature text.
 * Pure: zero I/O, zero wall clock; worldline timestamps come from `nowIso`.
 */
import { computeMachineDiff, type NodeMetaField } from './diff.ts';
import {
  cloneMachineDraft,
  cloneMachineIR,
  nextPrefixedUid,
  type MachineDraft,
  type StudioDocDraft,
  type StudioMachineIR,
  type StudioStateDoc,
  type StudioStateNode,
  type StudioTransitionEdge,
} from './model.ts';
import { recordWorldlineCommit } from './store.ts';

export const SYNC_SNAPSHOT_BRANCH_REF = 'snapshot-before-sync';
export const SYNC_SNAPSHOT_LABEL = '刚才在画布上的版本';
export const SYNC_BOTH_BLOCKED_REASON = 'signature-clash';

export type SyncItemKind =
  | 'state'
  | 'transition'
  | 'condition'
  | 'doc-rule'
  | 'nest'
  | 'kind'
  | 'node-meta';
export type SyncPick = 'ours' | 'theirs' | 'both';

export interface SyncTransitionPayload {
  from: string;
  event: string;
  condition?: string;
  to: string;
}

export interface SyncItem {
  id: string;
  kind: SyncItemKind;
  machineKey?: string;
  sourceFile: string;
  oursPresent: boolean;
  theirsPresent: boolean;
  labelOurs: string | null;
  labelTheirs: string | null;
  defaultPick: SyncPick | null;
  oursStateName?: string;
  theirsStateName?: string;
  oursTransition?: SyncTransitionPayload;
  theirsTransition?: SyncTransitionPayload;
  oursNest?: string | null;
  theirsNest?: string | null;
  oursNodeKind?: string | null;
  theirsNodeKind?: string | null;
  metaField?: NodeMetaField;
  oursNodeMeta?: string | null;
  theirsNodeMeta?: string | null;
  oursText?: string;
  theirsText?: string;
}

export interface ApplySyncPicksResult {
  draft: MachineDraft;
  applied: string[];
  blocked: Array<{ itemId: string; reason: string }>;
}

export interface ApplyDocSyncPicksResult {
  docDraft: StudioDocDraft;
  applied: string[];
  blocked: Array<{ itemId: string; reason: string }>;
}

function stateNameOf(ir: StudioMachineIR, uid: string): string {
  return ir.states.find((s) => s.uid === uid)?.name ?? uid;
}

function transitionPayload(ir: StudioMachineIR, edge: StudioTransitionEdge): SyncTransitionPayload {
  const payload: SyncTransitionPayload = {
    from: stateNameOf(ir, edge.fromUid),
    event: edge.event.trim(),
    to: stateNameOf(ir, edge.toUid),
  };
  const condition = (edge.condition ?? '').trim();
  if (condition !== '') payload.condition = condition;
  return payload;
}

function transitionSig(p: SyncTransitionPayload): string {
  return `${p.from}\0${p.event}\0${p.condition ?? ''}\0${p.to}`;
}

function pairKey(p: SyncTransitionPayload): string {
  return `${p.from}\0${p.event}\0${p.to}`;
}

function payloadsByPair(
  map: Map<string, SyncTransitionPayload>,
): Map<string, SyncTransitionPayload[]> {
  const out = new Map<string, SyncTransitionPayload[]>();
  for (const payload of map.values()) {
    const key = pairKey(payload);
    const arr = out.get(key);
    if (arr) arr.push(payload);
    else out.set(key, [payload]);
  }
  return out;
}

function formatTransition(p: SyncTransitionPayload): string {
  const conditionPart = p.condition ? ` [${p.condition}]` : '';
  return `${p.from} --[${p.event}${conditionPart}]--> ${p.to}`;
}

function stateSet(ir: StudioMachineIR | null): Set<string> {
  return new Set((ir?.states ?? []).map((s) => s.name));
}

function transitionMap(ir: StudioMachineIR | null): Map<string, SyncTransitionPayload> {
  const map = new Map<string, SyncTransitionPayload>();
  if (!ir) return map;
  for (const edge of ir.transitions) {
    const payload = transitionPayload(ir, edge);
    map.set(transitionSig(payload), payload);
  }
  return map;
}

function itemId(machineKey: string, kind: SyncItemKind, key: string): string {
  return `${machineKey}/${kind}/${key}`;
}

/**
 * Build pick-list items from BASE (session baseline), OURS (canvas current), THEIRS (reparsed disk).
 * Same-signature adds/removes on both sides are treated as already aligned and omitted.
 */
export function buildSyncItems(draft: MachineDraft, theirs: StudioMachineIR | null): SyncItem[] {
  const base = draft.baseline;
  const ours = draft.current;
  const machineKey = ours?.machineKey ?? base?.machineKey ?? theirs?.machineKey ?? draft.sourceFile;
  const sourceFile = draft.sourceFile;
  const items: SyncItem[] = [];

  const baseStates = stateSet(base);
  const oursStates = stateSet(ours);
  const theirsStates = stateSet(theirs);
  const allStates = new Set([...baseStates, ...oursStates, ...theirsStates]);

  for (const name of allStates) {
    const inBase = baseStates.has(name);
    const inOurs = oursStates.has(name);
    const inTheirs = theirsStates.has(name);
    if (inOurs === inTheirs && inOurs === inBase) continue;
    if (inOurs === inTheirs && inOurs !== inBase) continue;

    const oursPresent = inOurs !== inBase ? inOurs : inOurs && !inTheirs;
    const theirsPresent = inTheirs !== inBase ? inTheirs : inTheirs && !inOurs;
    if (!oursPresent && !theirsPresent) continue;
    if (oursPresent && theirsPresent && inOurs === inTheirs) continue;

    let defaultPick: SyncPick | null = null;
    if (oursPresent && !theirsPresent) defaultPick = 'ours';
    else if (!oursPresent && theirsPresent) defaultPick = 'theirs';

    const labelOurs = oursPresent ? (inOurs ? `状态「${name}」` : `去掉状态「${name}」`) : null;
    const labelTheirs = theirsPresent
      ? inTheirs
        ? `状态「${name}」`
        : `去掉状态「${name}」`
      : null;

    items.push({
      id: itemId(machineKey, 'state', name),
      kind: 'state',
      machineKey,
      sourceFile,
      oursPresent,
      theirsPresent,
      labelOurs,
      labelTheirs,
      defaultPick,
      ...(inOurs ? { oursStateName: name } : {}),
      ...(inTheirs ? { theirsStateName: name } : {}),
    });
  }

  const nestOf = (ir: StudioMachineIR | null, name: string): string | null =>
    ir?.states.find((s) => s.name === name)?.nestKey ?? null;
  const kindOf = (ir: StudioMachineIR | null, name: string): string | null =>
    ir?.states.find((s) => s.name === name)?.nodeKind ?? null;
  const metaOf = (ir: StudioMachineIR | null, name: string, field: NodeMetaField): string | null =>
    ir?.states.find((s) => s.name === name)?.[field] ?? null;
  const NODE_META_FIELDS: readonly NodeMetaField[] = ['summary', 'actor', 'bind', 'done'];

  for (const name of allStates) {
    const inOurs = oursStates.has(name);
    const inTheirs = theirsStates.has(name);
    const inBase = baseStates.has(name);
    if (!inOurs && !inTheirs && !inBase) continue;

    const oursNest = nestOf(ours, name);
    const theirsNest = nestOf(theirs, name);
    const baseNest = nestOf(base, name);
    if (oursNest !== theirsNest && (oursNest !== baseNest || theirsNest !== baseNest)) {
      const oursPresent = oursNest !== baseNest;
      const theirsPresent = theirsNest !== baseNest;
      if (oursPresent || theirsPresent) {
        let defaultPick: SyncPick | null = null;
        if (oursPresent && !theirsPresent) defaultPick = 'ours';
        else if (!oursPresent && theirsPresent) defaultPick = 'theirs';
        items.push({
          id: itemId(machineKey, 'nest', name),
          kind: 'nest',
          machineKey,
          sourceFile,
          oursPresent,
          theirsPresent,
          labelOurs: oursPresent ? `nest ${name} -> ${oursNest ?? '∅'}` : null,
          labelTheirs: theirsPresent ? `nest ${name} -> ${theirsNest ?? '∅'}` : null,
          defaultPick,
          oursStateName: name,
          theirsStateName: name,
          oursNest,
          theirsNest,
        });
      }
    }

    const oursKind = kindOf(ours, name);
    const theirsKind = kindOf(theirs, name);
    const baseKind = kindOf(base, name);
    if (oursKind !== theirsKind && (oursKind !== baseKind || theirsKind !== baseKind)) {
      const oursPresent = oursKind !== baseKind;
      const theirsPresent = theirsKind !== baseKind;
      if (oursPresent || theirsPresent) {
        let defaultPick: SyncPick | null = null;
        if (oursPresent && !theirsPresent) defaultPick = 'ours';
        else if (!oursPresent && theirsPresent) defaultPick = 'theirs';
        items.push({
          id: itemId(machineKey, 'kind', name),
          kind: 'kind',
          machineKey,
          sourceFile,
          oursPresent,
          theirsPresent,
          labelOurs: oursPresent ? `类型 ${name}=${oursKind ?? '（未指定）'}` : null,
          labelTheirs: theirsPresent ? `类型 ${name}=${theirsKind ?? '（未指定）'}` : null,
          defaultPick,
          oursStateName: name,
          theirsStateName: name,
          oursNodeKind: oursKind,
          theirsNodeKind: theirsKind,
        });
      }
    }

    for (const field of NODE_META_FIELDS) {
      const oursMeta = metaOf(ours, name, field);
      const theirsMeta = metaOf(theirs, name, field);
      const baseMeta = metaOf(base, name, field);
      if (oursMeta === theirsMeta) continue;
      if (oursMeta === baseMeta && theirsMeta === baseMeta) continue;
      const oursPresent = oursMeta !== baseMeta;
      const theirsPresent = theirsMeta !== baseMeta;
      if (!oursPresent && !theirsPresent) continue;
      let defaultPick: SyncPick | null = null;
      if (oursPresent && !theirsPresent) defaultPick = 'ours';
      else if (!oursPresent && theirsPresent) defaultPick = 'theirs';
      items.push({
        id: itemId(machineKey, 'node-meta', `${name}/${field}`),
        kind: 'node-meta',
        machineKey,
        sourceFile,
        oursPresent,
        theirsPresent,
        labelOurs: oursPresent ? `${field} ${name}=${oursMeta ?? '∅'}` : null,
        labelTheirs: theirsPresent ? `${field} ${name}=${theirsMeta ?? '∅'}` : null,
        defaultPick,
        oursStateName: name,
        theirsStateName: name,
        metaField: field,
        oursNodeMeta: oursMeta,
        theirsNodeMeta: theirsMeta,
      });
    }
  }

  const baseTrans = transitionMap(base);
  const oursTrans = transitionMap(ours);
  const theirsTrans = transitionMap(theirs);
  const oursByPair = payloadsByPair(oursTrans);
  const theirsByPair = payloadsByPair(theirsTrans);
  const allPairs = new Set([...oursByPair.keys(), ...theirsByPair.keys()]);

  for (const pair of allPairs) {
    const oursP = oursByPair.get(pair) ?? [];
    const theirsP = theirsByPair.get(pair) ?? [];
    const oursSigs = new Set(oursP.map((p) => transitionSig(p)));
    const theirsSigs = new Set(theirsP.map((p) => transitionSig(p)));
    const aligned =
      oursSigs.size === theirsSigs.size && [...oursSigs].every((s) => theirsSigs.has(s));
    if (aligned) continue;

    if (oursP.length === 1 && theirsP.length === 1) {
      const payload = oursP[0]!;
      const tpayload = theirsP[0]!;
      const onlyCondition =
        payload.from === tpayload.from &&
        payload.event === tpayload.event &&
        payload.to === tpayload.to &&
        (payload.condition ?? '') !== (tpayload.condition ?? '');
      items.push({
        id: itemId(machineKey, onlyCondition ? 'condition' : 'transition', pair),
        kind: onlyCondition ? 'condition' : 'transition',
        machineKey,
        sourceFile,
        oursPresent: true,
        theirsPresent: true,
        labelOurs: formatTransition(payload),
        labelTheirs: formatTransition(tpayload),
        defaultPick: null,
        oursTransition: payload,
        theirsTransition: tpayload,
      });
      continue;
    }

    for (const payload of oursP) {
      if (theirsSigs.has(transitionSig(payload))) continue;
      items.push({
        id: itemId(machineKey, 'transition', `ours+${transitionSig(payload)}`),
        kind: 'transition',
        machineKey,
        sourceFile,
        oursPresent: true,
        theirsPresent: false,
        labelOurs: formatTransition(payload),
        labelTheirs: null,
        defaultPick: 'ours',
        oursTransition: payload,
      });
    }

    for (const payload of theirsP) {
      if (oursSigs.has(transitionSig(payload))) continue;
      const canvasDroppedPair = oursP.length === 0 && baseTrans.has(transitionSig(payload));
      if (canvasDroppedPair) {
        items.push({
          id: itemId(machineKey, 'transition', `drop+${transitionSig(payload)}`),
          kind: 'transition',
          machineKey,
          sourceFile,
          oursPresent: true,
          theirsPresent: true,
          labelOurs: `去掉 ${formatTransition(payload)}`,
          labelTheirs: formatTransition(payload),
          defaultPick: 'ours',
          oursTransition: payload,
          theirsTransition: payload,
        });
        continue;
      }
      items.push({
        id: itemId(machineKey, 'transition', `theirs+${transitionSig(payload)}`),
        kind: 'transition',
        machineKey,
        sourceFile,
        oursPresent: false,
        theirsPresent: true,
        labelOurs: null,
        labelTheirs: formatTransition(payload),
        defaultPick: 'theirs',
        theirsTransition: payload,
      });
    }
  }

  return items;
}

export function buildDocSyncItems(
  sourceFile: string,
  oursText: string,
  theirsText: string,
): SyncItem[] {
  if (oursText === theirsText) return [];
  return [
    {
      id: `doc/${sourceFile}`,
      kind: 'doc-rule',
      sourceFile,
      oursPresent: true,
      theirsPresent: true,
      labelOurs: '你在本画布改的正文',
      labelTheirs: '文件里新来的正文',
      defaultPick: null,
      oursText,
      theirsText,
    },
  ];
}

function ensureState(machine: StudioMachineIR, name: string): string {
  const existing = machine.states.find((s) => s.name === name);
  if (existing) return existing.uid;
  const uid = nextPrefixedUid(
    's',
    machine.states.map((s) => s.uid),
  );
  const created: StudioStateNode = { uid, name };
  machine.states = [...machine.states, created];
  if (machine.initialStateUid === null) machine.initialStateUid = uid;
  return uid;
}

function addTransition(machine: StudioMachineIR, payload: SyncTransitionPayload): void {
  const fromUid = ensureState(machine, payload.from);
  const toUid = ensureState(machine, payload.to);
  const already = machine.transitions.some((e) => {
    const cur = transitionPayload(machine, e);
    return transitionSig(cur) === transitionSig(payload);
  });
  if (already) return;
  const uid = nextPrefixedUid(
    'e',
    machine.transitions.map((t) => t.uid),
  );
  const edge: StudioTransitionEdge = {
    uid,
    fromUid,
    event: payload.event,
    toUid,
    ...(payload.condition !== undefined && payload.condition !== ''
      ? { condition: payload.condition }
      : {}),
  };
  machine.transitions = [...machine.transitions, edge];
}

function replacePair(machine: StudioMachineIR, payload: SyncTransitionPayload): void {
  machine.transitions = machine.transitions.filter(
    (e) => pairKey(transitionPayload(machine, e)) !== pairKey(payload),
  );
  addTransition(machine, payload);
}

const NODE_ATTR_FIELDS = ['summary', 'actor', 'bind', 'done'] as const;

function copyUncontestedAttrs(
  target: StudioStateNode,
  from: StudioStateNode,
  contested: { nest: boolean; kind: boolean; meta: ReadonlySet<string> },
): void {
  if (!contested.kind) {
    if (from.nodeKind) target.nodeKind = from.nodeKind;
    else delete target.nodeKind;
  }
  if (!contested.nest) {
    if (from.nestKey) target.nestKey = from.nestKey;
    else delete target.nestKey;
  }
  for (const field of NODE_ATTR_FIELDS) {
    if (contested.meta.has(field)) continue;
    if (from[field]) target[field] = from[field];
    else delete target[field];
  }
}

/** Domain IR equality: states (name, type, summary, nest) and transition signatures. Layout ignored. */
export function machineDomainEquals(a: StudioMachineIR | null, b: StudioMachineIR | null): boolean {
  if (a === null && b === null) return true;
  if (a === null || b === null) return false;
  if (a.states.length !== b.states.length) return false;
  const bByName = new Map(b.states.map((s) => [s.name, s]));
  for (const sa of a.states) {
    const sb = bByName.get(sa.name);
    if (!sb) return false;
    if ((sa.nodeKind ?? '') !== (sb.nodeKind ?? '')) return false;
    if ((sa.summary ?? '') !== (sb.summary ?? '')) return false;
    if ((sa.nestKey ?? '') !== (sb.nestKey ?? '')) return false;
    if ((sa.actor ?? '') !== (sb.actor ?? '')) return false;
    if ((sa.bind ?? '') !== (sb.bind ?? '')) return false;
    if ((sa.done ?? '') !== (sb.done ?? '')) return false;
  }
  const sigs = (ir: StudioMachineIR): Set<string> => {
    const set = new Set<string>();
    for (const edge of ir.transitions) set.add(transitionSig(transitionPayload(ir, edge)));
    return set;
  };
  const aSigs = sigs(a);
  const bSigs = sigs(b);
  if (aSigs.size !== bSigs.size) return false;
  for (const s of aSigs) {
    if (!bSigs.has(s)) return false;
  }
  return true;
}

function overlayAlignedFromOurs(
  machine: StudioMachineIR,
  ours: StudioMachineIR,
  items: readonly SyncItem[],
): void {
  const contestedStates = new Set<string>();
  const contestedNest = new Set<string>();
  const contestedKind = new Set<string>();
  const contestedMeta = new Map<string, Set<string>>();
  const contestedPairs = new Set<string>();
  const contestedSigs = new Set<string>();
  for (const item of items) {
    if (item.kind === 'state') {
      const name = item.oursStateName ?? item.theirsStateName;
      if (name) contestedStates.add(name);
    }
    const attrName = item.oursStateName ?? item.theirsStateName;
    if (item.kind === 'nest' && attrName) contestedNest.add(attrName);
    if (item.kind === 'kind' && attrName) contestedKind.add(attrName);
    if (item.kind === 'node-meta' && attrName && item.metaField) {
      const fields = contestedMeta.get(attrName) ?? new Set<string>();
      fields.add(item.metaField);
      contestedMeta.set(attrName, fields);
    }
    const payloads = [item.oursTransition, item.theirsTransition].filter(
      (p): p is SyncTransitionPayload => p !== undefined,
    );
    for (const p of payloads) {
      contestedPairs.add(pairKey(p));
      contestedSigs.add(transitionSig(p));
    }
  }

  const oursNames = new Set(ours.states.map((s) => s.name));
  const machineNames = new Set(machine.states.map((s) => s.name));
  for (const name of new Set([...oursNames, ...machineNames])) {
    if (contestedStates.has(name)) continue;
    const inOurs = oursNames.has(name);
    const inMachine = machineNames.has(name);
    if (inOurs && !inMachine) ensureState(machine, name);
    if (!inOurs && inMachine) removeStateByName(machine, name);
  }
  for (const oursState of ours.states) {
    if (contestedStates.has(oursState.name)) continue;
    const target = machine.states.find((s) => s.name === oursState.name);
    if (!target) continue;
    copyUncontestedAttrs(target, oursState, {
      nest: contestedNest.has(oursState.name),
      kind: contestedKind.has(oursState.name),
      meta: contestedMeta.get(oursState.name) ?? new Set(),
    });
  }

  const oursMap = transitionMap(ours);
  const machineMap = transitionMap(machine);
  for (const [sig, payload] of oursMap) {
    if (contestedSigs.has(sig) || contestedPairs.has(pairKey(payload))) continue;
    if (!machineMap.has(sig)) addTransition(machine, payload);
  }
  for (const [sig, payload] of machineMap) {
    if (contestedSigs.has(sig) || contestedPairs.has(pairKey(payload))) continue;
    if (!oursMap.has(sig)) removeTransition(machine, payload);
  }
}

function removeStateByName(machine: StudioMachineIR, name: string): void {
  const target = machine.states.find((s) => s.name === name);
  if (!target) return;
  machine.states = machine.states.filter((s) => s.uid !== target.uid);
  machine.transitions = machine.transitions.filter(
    (t) => t.fromUid !== target.uid && t.toUid !== target.uid,
  );
  if (machine.initialStateUid === target.uid) {
    machine.initialStateUid = machine.states[0]?.uid ?? null;
  }
}

function removeTransition(machine: StudioMachineIR, payload: SyncTransitionPayload): void {
  machine.transitions = machine.transitions.filter((e) => {
    return transitionSig(transitionPayload(machine, e)) !== transitionSig(payload);
  });
}

function isRemovalLabel(label: string | null): boolean {
  return label !== null && label.startsWith('去掉');
}

function clashBoth(item: SyncItem): boolean {
  if (item.kind === 'nest' || item.kind === 'kind' || item.kind === 'node-meta') {
    return item.oursPresent && item.theirsPresent;
  }
  return (
    item.oursPresent &&
    item.theirsPresent &&
    item.kind !== 'doc-rule' &&
    item.oursTransition !== undefined &&
    item.theirsTransition !== undefined &&
    pairKey(item.oursTransition) === pairKey(item.theirsTransition)
  );
}

function writePickedStateAttr(
  machine: StudioMachineIR,
  name: string,
  pick: SyncPick,
  oursValue: string | null | undefined,
  theirsValue: string | null | undefined,
  write: (state: StudioStateNode, next: string | null | undefined) => void,
): boolean {
  const state = machine.states.find((s) => s.name === name);
  if (!state) return false;
  if (pick === 'theirs') write(state, theirsValue);
  else if (pick === 'ours') write(state, oursValue);
  return true;
}

export function applySyncPicks(
  draft: MachineDraft,
  items: readonly SyncItem[],
  picks: Readonly<Record<string, SyncPick>>,
  _nowIso: string,
): ApplySyncPicksResult {
  const next = cloneMachineDraft(draft);
  const seed = next.baseline ?? next.current;
  if (seed === null) {
    return { draft: next, applied: [], blocked: [] };
  }
  const machine = cloneMachineIR(seed);
  if (next.current) overlayAlignedFromOurs(machine, next.current, items);
  const applied: string[] = [];
  const blocked: Array<{ itemId: string; reason: string }> = [];

  for (const item of items) {
    const pick = picks[item.id];
    if (pick === undefined) continue;
    if (pick === 'both' && clashBoth(item)) {
      blocked.push({ itemId: item.id, reason: SYNC_BOTH_BLOCKED_REASON });
      continue;
    }

    if (item.kind === 'nest') {
      const name = item.oursStateName ?? item.theirsStateName;
      if (name === undefined) continue;
      writePickedStateAttr(machine, name, pick, item.oursNest, item.theirsNest, (state, value) => {
        if (value) state.nestKey = value;
        else delete state.nestKey;
      });
      applied.push(item.id);
      continue;
    }

    if (item.kind === 'kind') {
      const name = item.oursStateName ?? item.theirsStateName;
      if (name === undefined) continue;
      writePickedStateAttr(
        machine,
        name,
        pick,
        item.oursNodeKind,
        item.theirsNodeKind,
        (state, value) => {
          if (value) state.nodeKind = value;
          else delete state.nodeKind;
        },
      );
      applied.push(item.id);
      continue;
    }

    if (item.kind === 'node-meta') {
      const name = item.oursStateName ?? item.theirsStateName;
      const field = item.metaField;
      if (name === undefined || field === undefined) continue;
      writePickedStateAttr(
        machine,
        name,
        pick,
        item.oursNodeMeta,
        item.theirsNodeMeta,
        (state, value) => {
          if (value) state[field] = value;
          else delete state[field];
        },
      );
      applied.push(item.id);
      continue;
    }

    if (item.kind === 'state') {
      const name = item.oursStateName ?? item.theirsStateName;
      if (name === undefined) continue;
      if (pick === 'ours') {
        if (item.oursPresent && isRemovalLabel(item.labelOurs)) {
          removeStateByName(machine, name);
        } else if (item.oursPresent) {
          ensureState(machine, item.oursStateName ?? name);
        } else if (item.theirsPresent) {
          removeStateByName(machine, name);
        }
      } else if (pick === 'theirs') {
        if (item.theirsPresent && isRemovalLabel(item.labelTheirs)) {
          removeStateByName(machine, name);
        } else if (item.theirsPresent) {
          ensureState(machine, item.theirsStateName ?? name);
        } else if (item.oursPresent && !isRemovalLabel(item.labelOurs)) {
          removeStateByName(machine, name);
        }
      } else if (pick === 'both') {
        if (item.oursStateName) ensureState(machine, item.oursStateName);
        if (item.theirsStateName) ensureState(machine, item.theirsStateName);
      }
      applied.push(item.id);
      continue;
    }

    if (item.kind === 'transition' || item.kind === 'condition') {
      const writePayload = (payload: SyncTransitionPayload): void => {
        if (item.kind === 'condition' || clashBoth(item)) replacePair(machine, payload);
        else addTransition(machine, payload);
      };
      if (pick === 'ours') {
        if (item.oursTransition && isRemovalLabel(item.labelOurs)) {
          removeTransition(machine, item.oursTransition);
        } else if (item.oursTransition) {
          writePayload(item.oursTransition);
        } else if (item.theirsTransition && !isRemovalLabel(item.labelTheirs)) {
          removeTransition(machine, item.theirsTransition);
        }
      } else if (pick === 'theirs') {
        if (item.theirsTransition && isRemovalLabel(item.labelTheirs)) {
          removeTransition(machine, item.theirsTransition);
        } else if (item.theirsTransition) {
          writePayload(item.theirsTransition);
        } else if (item.oursTransition && !isRemovalLabel(item.labelOurs)) {
          removeTransition(machine, item.oursTransition);
        }
      } else if (pick === 'both') {
        if (item.oursTransition && !isRemovalLabel(item.labelOurs)) {
          addTransition(machine, item.oursTransition);
        }
        if (item.theirsTransition && !isRemovalLabel(item.labelTheirs)) {
          addTransition(machine, item.theirsTransition);
        }
      }
      applied.push(item.id);
    }
  }

  next.current = machine;
  return { draft: next, applied, blocked };
}

export function applyDocSyncPicks(
  docDraft: StudioDocDraft,
  items: readonly SyncItem[],
  picks: Readonly<Record<string, SyncPick>>,
): ApplyDocSyncPicksResult {
  let next: StudioDocDraft = { ...docDraft };
  const applied: string[] = [];
  const blocked: Array<{ itemId: string; reason: string }> = [];
  for (const item of items) {
    if (item.kind !== 'doc-rule') continue;
    const pick = picks[item.id];
    if (pick === undefined) continue;
    if (pick === 'both') {
      blocked.push({ itemId: item.id, reason: SYNC_BOTH_BLOCKED_REASON });
      continue;
    }
    if (pick === 'theirs' && item.theirsText !== undefined) {
      next = { ...next, currentText: item.theirsText };
    }
    applied.push(item.id);
  }
  return { docDraft: next, applied, blocked };
}

export function hasOpenSyncSnapshot(doc: StudioStateDoc, machineKey: string): boolean {
  const openId = doc.syncOpen?.[machineKey];
  if (openId === undefined) return false;
  const tl = doc.timelines[machineKey];
  return tl?.entries.some((e) => e.id === openId) === true;
}

function canonicalMachineIr(ir: StudioMachineIR | null): string {
  if (ir === null) return 'null';
  const states = [...ir.states]
    .sort((a, b) => a.uid.localeCompare(b.uid))
    .map((s) => ({
      uid: s.uid,
      name: s.name,
      nodeKind: s.nodeKind,
      nestKey: s.nestKey,
      summary: s.summary,
      bind: s.bind,
      done: s.done,
      actor: s.actor,
    }));
  const transitions = [...ir.transitions]
    .sort((a, b) => a.uid.localeCompare(b.uid))
    .map((e) => ({
      uid: e.uid,
      fromUid: e.fromUid,
      event: e.event,
      condition: e.condition,
      action: e.action,
      actor: e.actor,
      edgeKind: e.edgeKind,
      meta: e.meta,
      verify: e.verify,
      toUid: e.toUid,
    }));
  return JSON.stringify({
    machineKey: ir.machineKey,
    capability: ir.capability,
    reqId: ir.reqId,
    ruleTitle: ir.ruleTitle,
    scenarioName: ir.scenarioName,
    graphKind: ir.graphKind ?? 'machine',
    initialStateUid: ir.initialStateUid,
    columns: ir.columns,
    states,
    transitions,
  });
}

/** Canonical semantic equality for two Studio machine IR snapshots (ignores layout coordinates). */
export function machineIrSemanticallyEquivalent(
  a: StudioMachineIR | null,
  b: StudioMachineIR | null,
): boolean {
  return canonicalMachineIr(a) === canonicalMachineIr(b);
}

export function snapshotBeforeSync(
  doc: StudioStateDoc,
  machineKey: string,
  nowIso: string,
): StudioStateDoc {
  if (hasOpenSyncSnapshot(doc, machineKey)) return doc;
  const current = doc.machines[machineKey]?.current ?? null;
  const timeline = doc.timelines[machineKey];
  const head = timeline?.entries[timeline.headIdx];
  const isSyncSnapshotHead =
    head?.branchRef === SYNC_SNAPSHOT_BRANCH_REF || head?.label === SYNC_SNAPSHOT_LABEL;
  if (
    timeline !== undefined &&
    head !== undefined &&
    !head.isBase &&
    isSyncSnapshotHead &&
    machineIrSemanticallyEquivalent(current, head.snapshot)
  ) {
    return {
      ...doc,
      updatedAt: nowIso,
      revision: (doc.revision ?? 0) + 1,
      syncOpen: { ...doc.syncOpen, [machineKey]: head.id },
    };
  }
  const snapped = recordWorldlineCommit(doc, machineKey, current, {
    label: SYNC_SNAPSHOT_LABEL,
    createdAt: nowIso,
    actor: 'human',
    branchRef: SYNC_SNAPSHOT_BRANCH_REF,
  });
  const tl = snapped.timelines[machineKey];
  const snapshotId = tl?.entries.at(-1)?.id;
  if (snapshotId === undefined) return snapped;
  return {
    ...snapped,
    syncOpen: { ...snapped.syncOpen, [machineKey]: snapshotId },
  };
}

export function closeSyncSnapshot(doc: StudioStateDoc, machineKey: string): StudioStateDoc {
  if (doc.syncOpen === undefined || doc.syncOpen[machineKey] === undefined) return doc;
  const next = { ...doc.syncOpen };
  delete next[machineKey];
  return { ...doc, syncOpen: Object.keys(next).length > 0 ? next : undefined };
}

/** Release every open sync snapshot in one pure pass (panel dismissal). */
export function closeAllSyncSnapshots(doc: StudioStateDoc): StudioStateDoc {
  let next = doc;
  for (const key of Object.keys(doc.syncOpen ?? {})) next = closeSyncSnapshot(next, key);
  return next;
}

export function picksMatchDiff(
  before: MachineDraft,
  after: MachineDraft,
  items: readonly SyncItem[],
  picks: Readonly<Record<string, SyncPick>>,
): boolean {
  const afterDiff = computeMachineDiff(after);
  const theirsNames = new Set(
    items
      .filter((i) => picks[i.id] === 'theirs' && i.theirsStateName)
      .map((i) => i.theirsStateName!),
  );
  for (const name of theirsNames) {
    if (!after.current?.states.some((s) => s.name === name)) return false;
  }
  const droppedOurs = items.filter(
    (i) => picks[i.id] === 'theirs' && i.oursPresent && !i.theirsPresent && i.oursStateName,
  );
  for (const item of droppedOurs) {
    if (after.current?.states.some((s) => s.name === item.oursStateName)) return false;
  }
  void before;
  void afterDiff;
  return true;
}
