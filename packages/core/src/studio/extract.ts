/**
 * Extract StudioMachineIR drafts from parsed SpecEntry[] (studio-core r128).
 * Reuses xstateTransitions.ts whitelist discovery — zero regex duplication.
 */
import { specIdOf } from '../spec/ir.ts';
import type { SpecEntry } from '../validation/validate.ts';
import {
  extractTransitions,
  FLOW_TAG,
  isJudgmentKind,
  NODES_TAG,
  parseNestRef,
  resolveFlowEdgeColumns,
  resolveGraphScope,
  resolveNodesColumns,
  resolveStateEdgeColumns,
  STATE_TAG,
} from '../validation/xstateTransitions.ts';
import {
  cloneMachineIR,
  makeMachineKey,
  type MachineDraft,
  type StudioMachineColumns,
  type StudioMachineIR,
  type StudioStateDoc,
  type StudioStateNode,
  type StudioTransitionEdge,
} from './model.ts';

export interface ExtractedStudioMachine {
  machine: StudioMachineIR;
  draft: MachineDraft;
}

function edgeColumnsFromScope(
  isFlow: boolean,
  cols: NonNullable<ReturnType<typeof resolveStateEdgeColumns>>,
): StudioMachineColumns {
  return {
    source: cols.from,
    label: cols.event,
    target: cols.to,
    ...(cols.condition !== undefined ? { condition: cols.condition } : {}),
    ...(cols.action !== undefined ? { action: cols.action } : {}),
    ...(cols.actor !== undefined ? { actor: cols.actor } : {}),
    ...(cols.edgeKind !== undefined ? { edgeKind: cols.edgeKind } : {}),
    ...(cols.meta !== undefined ? { meta: cols.meta } : {}),
    ...(cols.verify !== undefined ? { verify: cols.verify } : {}),
  };
}

/**
 * Extract all @flow/@state transition-table scenarios from SpecEntry[] into StudioMachineIRs.
 */
export function extractStudioMachines(entries: readonly SpecEntry[]): ExtractedStudioMachine[] {
  const results: ExtractedStudioMachine[] = [];

  for (const entry of entries) {
    const capability = specIdOf(entry);
    for (const rule of entry.doc.rules) {
      for (const sc of rule.scenarios) {
        const scope = resolveGraphScope(sc);
        if (scope !== FLOW_TAG && scope !== STATE_TAG) continue;

        const isFlow = scope === FLOW_TAG;
        const cols =
          sc.examples
            ?.map((ex) =>
              isFlow ? resolveFlowEdgeColumns(ex.headers) : resolveStateEdgeColumns(ex.headers),
            )
            .find((c) => c !== null) ?? null;
        if (!cols) continue;

        const rawTransitions = extractTransitions(sc);
        const stateUidByName = new Map<string, string>();
        const states: StudioStateNode[] = [];

        const ensureState = (rawName: string): string => {
          const name = rawName.trim();
          const existing = stateUidByName.get(name);
          if (existing !== undefined) return existing;
          const uid = `s${String(states.length + 1)}`;
          stateUidByName.set(name, uid);
          states.push({ uid, name });
          return uid;
        };

        const transitions: StudioTransitionEdge[] = rawTransitions.map((t, idx) => {
          const fromUid = ensureState(t.from);
          const toUid = ensureState(t.to);
          return {
            uid: `e${String(idx + 1)}`,
            fromUid,
            event: t.event.trim(),
            ...(t.condition?.trim() ? { condition: t.condition.trim() } : {}),
            ...(t.action?.trim() ? { action: t.action.trim() } : {}),
            ...(t.actor?.trim() ? { actor: t.actor.trim() } : {}),
            ...(t.edgeKind?.trim() ? { edgeKind: t.edgeKind.trim() } : {}),
            ...(t.meta?.trim() ? { meta: t.meta.trim() } : {}),
            ...(t.verify?.trim() ? { verify: t.verify.trim() } : {}),
            toUid,
          };
        });

        const initialStateUid = transitions[0]?.fromUid ?? states[0]?.uid ?? null;
        const machineKey = makeMachineKey(capability, rule.reqId || null, sc.name);
        const machine: StudioMachineIR = {
          machineKey,
          capability,
          reqId: rule.reqId || null,
          ruleTitle: rule.title,
          scenarioName: sc.name,
          ...(isFlow ? { graphKind: 'flow' as const } : { graphKind: 'machine' as const }),
          initialStateUid,
          columns: edgeColumnsFromScope(isFlow, cols),
          states,
          transitions,
        };

        const draft: MachineDraft = {
          mode: 'modify',
          baseline: cloneMachineIR(machine),
          current: cloneMachineIR(machine),
          sourceFile: entry.fileName,
        };

        results.push({ machine, draft });
      }
    }
  }

  applyNodeAttributes(results, entries);
  return results;
}

function applyNodeAttributes(
  results: ExtractedStudioMachine[],
  entries: readonly SpecEntry[],
): void {
  const catalog = results.map((r) => r.machine);
  const hostsByRule = new Map<string, ExtractedStudioMachine[]>();
  for (const item of results) {
    const key = `${item.machine.capability}\0${item.machine.reqId ?? ''}`;
    const list = hostsByRule.get(key) ?? [];
    list.push(item);
    hostsByRule.set(key, list);
  }

  for (const entry of entries) {
    const capability = specIdOf(entry);
    for (const rule of entry.doc.rules) {
      const hosts = hostsByRule.get(`${capability}\0${rule.reqId}`) ?? [];
      if (hosts.length === 0) continue;
      for (const sc of rule.scenarios) {
        if (!sc.tags.includes(NODES_TAG)) continue;
        for (const block of sc.examples ?? []) {
          const cols = resolveNodesColumns(block.headers);
          if (!cols) continue;
          const nodeIdx = block.headers.indexOf(cols.node);
          const kindIdx = cols.nodeKind === undefined ? -1 : block.headers.indexOf(cols.nodeKind);
          const nestIdx = cols.nestKey === undefined ? -1 : block.headers.indexOf(cols.nestKey);
          const sumIdx = cols.summary === undefined ? -1 : block.headers.indexOf(cols.summary);
          const bindIdx = cols.bind === undefined ? -1 : block.headers.indexOf(cols.bind);
          const doneIdx = cols.done === undefined ? -1 : block.headers.indexOf(cols.done);
          const actorIdx = cols.actor === undefined ? -1 : block.headers.indexOf(cols.actor);
          for (const row of block.rows) {
            const stateName = (row[nodeIdx] ?? '').trim();
            if (stateName === '') continue;
            const hostsWithState = hosts.filter((h) =>
              h.machine.states.some((s) => s.name === stateName),
            );
            if (hostsWithState.length !== 1) continue;
            const host = hostsWithState[0];
            if (!host) continue;
            const state = host.machine.states.find((s) => s.name === stateName);
            if (!state) continue;
            if (kindIdx !== -1) {
              const kind = (row[kindIdx] ?? '').trim();
              if (kind !== '') state.nodeKind = kind;
              if (isJudgmentKind(kind)) state.nodeKind = '判断';
            }
            if (sumIdx !== -1) {
              const v = (row[sumIdx] ?? '').trim();
              if (v !== '') state.summary = v;
            }
            if (bindIdx !== -1) {
              const v = (row[bindIdx] ?? '').trim();
              if (v !== '') state.bind = v;
            }
            if (doneIdx !== -1) {
              const v = (row[doneIdx] ?? '').trim();
              if (v !== '') state.done = v;
            }
            if (actorIdx !== -1) {
              const v = (row[actorIdx] ?? '').trim();
              if (v !== '') state.actor = v;
            }
            const ref = parseNestRef(nestIdx === -1 ? '' : (row[nestIdx] ?? ''));
            if (ref === null || ref.reqId === '') continue;
            const targets = catalog.filter((m) => {
              if ((m.reqId ?? '') !== ref.reqId) return false;
              if (ref.scenarioName === null) return true;
              return m.scenarioName === ref.scenarioName;
            });
            if (targets.length !== 1) continue;
            const targetKey = targets[0]?.machineKey;
            if (targetKey) state.nestKey = targetKey;
          }
        }
      }
    }
  }

  for (const item of results) {
    item.draft.baseline = cloneMachineIR(item.machine);
    item.draft.current = cloneMachineIR(item.machine);
  }
}

export interface CreateMachineDraftInput {
  capability: string;
  ruleTitle: string;
  scenarioName: string;
  sourceFile?: string;
  reqId?: string | null;
  graphKind?: StudioMachineIR['graphKind'];
  columns?: StudioMachineColumns;
  states: Array<{
    name: string;
    initial?: boolean;
    nodeKind?: string;
    nestKey?: string;
    summary?: string;
    bind?: string;
    done?: string;
    actor?: string;
  }>;
  transitions: Array<{ from: string; event: string; condition?: string; to: string }>;
}

/** Build a 0 -> 1 `mode: 'create'` draft with `baseline: null`. */
export function createMachineDraft(input: CreateMachineDraftInput): MachineDraft {
  const stateUidByName = new Map<string, string>();
  const states: StudioStateNode[] = [];
  let initialStateUid: string | null = null;

  for (const s of input.states) {
    const name = s.name.trim();
    if (stateUidByName.has(name)) continue;
    const uid = `s${String(states.length + 1)}`;
    stateUidByName.set(name, uid);
    states.push({
      uid,
      name,
      ...(s.nodeKind !== undefined && s.nodeKind !== '' ? { nodeKind: s.nodeKind } : {}),
      ...(s.nestKey !== undefined && s.nestKey !== '' ? { nestKey: s.nestKey } : {}),
      ...(s.summary !== undefined && s.summary !== '' ? { summary: s.summary } : {}),
      ...(s.bind !== undefined && s.bind !== '' ? { bind: s.bind } : {}),
      ...(s.done !== undefined && s.done !== '' ? { done: s.done } : {}),
      ...(s.actor !== undefined && s.actor !== '' ? { actor: s.actor } : {}),
    });
    if (s.initial && initialStateUid === null) initialStateUid = uid;
  }

  const ensureState = (rawName: string): string => {
    const name = rawName.trim();
    const existing = stateUidByName.get(name);
    if (existing !== undefined) return existing;
    const uid = `s${String(states.length + 1)}`;
    stateUidByName.set(name, uid);
    states.push({ uid, name });
    return uid;
  };

  const transitions: StudioTransitionEdge[] = input.transitions.map((t, idx) => {
    const fromUid = ensureState(t.from);
    const toUid = ensureState(t.to);
    const cond = t.condition?.trim();
    return {
      uid: `e${String(idx + 1)}`,
      fromUid,
      event: t.event.trim(),
      ...(cond !== undefined && cond !== '' ? { condition: cond } : {}),
      toUid,
    };
  });

  if (initialStateUid === null) {
    initialStateUid = transitions[0]?.fromUid ?? states[0]?.uid ?? null;
  }

  const isFlow = input.graphKind === 'flow';
  const hasCondition = transitions.some(
    (t) => t.condition !== undefined && t.condition.trim() !== '',
  );
  const columns: StudioMachineColumns = input.columns ?? {
    source: isFlow ? '当前步骤' : '当前',
    label: isFlow ? '分支' : '触发',
    target: isFlow ? '下一步' : '目标',
    ...(hasCondition ? { condition: '条件' } : {}),
  };

  const machine: StudioMachineIR = {
    machineKey: makeMachineKey(input.capability, input.reqId ?? null, input.scenarioName),
    capability: input.capability,
    reqId: input.reqId ?? null,
    ruleTitle: input.ruleTitle,
    scenarioName: input.scenarioName,
    ...(input.graphKind !== undefined ? { graphKind: input.graphKind } : {}),
    initialStateUid,
    columns,
    states,
    transitions,
  };

  return {
    mode: 'create',
    baseline: null,
    current: machine,
    sourceFile: input.sourceFile ?? `llmanspec/specs/${input.capability}.feature`,
  };
}

/**
 * Leftover workspace-draft may predate newly extracted graphs.
 * Fill missing keys from disk extract and restore `graphKind` when a leftover current omitted it.
 * Never overwrite a draft that already has states.
 */
export function fillMissingExtractedMachines(
  doc: StudioStateDoc,
  extracted: readonly ExtractedStudioMachine[],
): StudioStateDoc {
  let changed = false;
  const machines = { ...doc.machines };
  for (const { draft, machine } of extracted) {
    const key = machine.machineKey;
    const existing = machines[key];
    if (!existing || existing.current === null) {
      machines[key] = draft;
      changed = true;
      continue;
    }
    const fillKind = machine.graphKind;
    if (fillKind !== undefined && existing.current.graphKind === undefined) {
      machines[key] = {
        ...existing,
        current: { ...existing.current, graphKind: fillKind },
        baseline:
          existing.baseline !== null && existing.baseline.graphKind === undefined
            ? { ...existing.baseline, graphKind: fillKind }
            : existing.baseline,
      };
      changed = true;
    }
  }
  return changed ? { ...doc, machines } : doc;
}

/** Mark an existing machine draft as scheduled for removal (`mode: 'remove'`). */
export function markMachineRemoved(draft: MachineDraft): MachineDraft {
  return {
    mode: 'remove',
    baseline: draft.baseline ? cloneMachineIR(draft.baseline) : null,
    current: null,
    sourceFile: draft.sourceFile,
  };
}
