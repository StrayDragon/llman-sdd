/**
 * Local Studio draft storage, Zod validation, and Git-like linear change timeline (studio-core r132).
 * Pure domain module — filesystem and clock access only via injected StudioStateIo.
 */
import { z } from 'zod';

import { REQ_ID_RE, allocateNextReqId } from '../spec/reqRef.ts';
import type { FsPort } from '../util/fsPort.ts';
import {
  cloneMachineDraft,
  cloneMachineIR,
  makeMachineKey,
  type MachineDraft,
  type MachineTimeline,
  type StudioMachineIR,
  type StudioStateDoc,
  type StudioStateNode,
  type EdgeBendOffset,
  type NodePosition,
} from './model.ts';

export const STUDIO_STATES_REL = '.llman-sdd/studio/states';

export type StudioStateIo = Pick<
  FsPort,
  | 'exists'
  | 'readText'
  | 'writeText'
  | 'rename'
  | 'listDir'
  | 'mkdirp'
  | 'remove'
  | 'currentPid'
  | 'now'
>;

export class StudioStateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StudioStateError';
  }
}

const STATE_ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/u;

export function validateStateId(stateId: string): string {
  const id = stateId.trim();
  if (!STATE_ID_RE.test(id)) {
    throw new StudioStateError(
      `invalid studio state id "${stateId}": must match ${STATE_ID_RE.source} (no path traversal)`,
    );
  }
  return id;
}

export function studioStateRelPath(stateId: string): string {
  return `${STUDIO_STATES_REL}/${validateStateId(stateId)}.json`;
}

const stateNodeSchema = z.object({
  uid: z.string().min(1),
  name: z.string(),
  nodeKind: z.string().optional(),
  nestKey: z.string().min(1).optional(),
  summary: z.string().optional(),
  done: z.string().optional(),
  actor: z.string().optional(),
});

const transitionEdgeSchema = z.object({
  uid: z.string().min(1),
  fromUid: z.string().min(1),
  event: z.string(),
  condition: z.string().optional(),
  action: z.string().optional(),
  actor: z.string().optional(),
  edgeKind: z.string().optional(),
  meta: z.string().optional(),
  verify: z.string().optional(),
  toUid: z.string().min(1),
});

const columnsSchema = z.object({
  source: z.string().min(1),
  label: z.string().min(1),
  target: z.string().min(1),
  condition: z.string().optional(),
  action: z.string().optional(),
  actor: z.string().optional(),
  edgeKind: z.string().optional(),
  meta: z.string().optional(),
  verify: z.string().optional(),
});

export const machineIrSchema = z.object({
  machineKey: z.string().min(1),
  capability: z.string().min(1),
  reqId: z.string().nullable(),
  ruleTitle: z.string(),
  scenarioName: z.string().min(1),
  graphKind: z.enum(['machine', 'flow']).optional(),
  initialStateUid: z.string().nullable(),
  columns: columnsSchema,
  states: z.array(stateNodeSchema),
  transitions: z.array(transitionEdgeSchema),
});

const machineDraftSchema = z.object({
  mode: z.enum(['modify', 'create', 'remove']),
  baseline: machineIrSchema.nullable(),
  current: machineIrSchema.nullable(),
  sourceFile: z.string().min(1),
});

const semanticAnchorSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('machine'), machineKey: z.string().min(1) }),
  z.object({
    kind: z.literal('state'),
    machineKey: z.string().min(1),
    stateUid: z.string().min(1),
  }),
  z.object({ kind: z.literal('edge'), machineKey: z.string().min(1), edgeUid: z.string().min(1) }),
  z.object({ kind: z.literal('forest'), capability: z.string().min(1) }),
  z.object({ kind: z.literal('macro-edge'), edgeId: z.string().min(1) }),
  z.object({
    kind: z.literal('doc'),
    capability: z.string().min(1),
    reqId: z.string().min(1).optional(),
  }),
]);

const commentSchema = z.object({
  id: z.string().min(1),
  anchor: semanticAnchorSchema,
  author: z.enum(['human', 'agent']),
  body: z.string().min(1),
  createdAt: z.string().min(1),
  status: z.enum(['open', 'resolved']),
  replyTo: z.string().optional(),
  watchTag: z.string().min(1).optional(),
});

const revisionOpSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('add_state'), name: z.string() }).strict(),
  z.object({ op: z.literal('remove_state'), stateName: z.string() }).strict(),
  z.object({ op: z.literal('rename_state'), from: z.string(), to: z.string() }).strict(),
  z
    .object({
      op: z.literal('add_transition'),
      from: z.string(),
      event: z.string(),
      condition: z.string().optional(),
      to: z.string(),
    })
    .strict(),
  z
    .object({
      op: z.literal('remove_transition'),
      from: z.string(),
      event: z.string(),
      condition: z.string().optional(),
      to: z.string(),
    })
    .strict(),
  z
    .object({
      op: z.literal('update_transition'),
      match: z
        .object({
          from: z.string(),
          event: z.string(),
          condition: z.string().optional(),
          to: z.string(),
        })
        .strict(),
      next: z
        .object({
          from: z.string().optional(),
          event: z.string().optional(),
          condition: z.string().optional(),
          to: z.string().optional(),
        })
        .strict(),
    })
    .strict(),
]);

const revisionProposalSchema = z.object({
  id: z.string().min(1),
  machineKey: z.string().min(1),
  author: z.literal('agent'),
  source: z.enum(['agent', 'drift-trace']).optional(),
  rationale: z.string(),
  ops: z.array(revisionOpSchema),
  createdAt: z.string().min(1),
  status: z.enum(['pending', 'accepted', 'rejected']),
});

const timelineEntrySchema = z.object({
  seq: z.number().int().nonnegative(),
  id: z.string().min(1),
  label: z.string(),
  createdAt: z.string().min(1),
  isBase: z.boolean(),
  mode: z.enum(['modify', 'create', 'remove']),
  snapshot: machineIrSchema.nullable(),
  parentId: z.string().min(1).nullable().optional(),
  actor: z.enum(['human', 'agent']).optional(),
  branchRef: z.string().min(1).optional(),
});

const timelineSchema = z.object({
  entries: z.array(timelineEntrySchema).min(1),
  headIdx: z.number().int().nonnegative(),
});

const nodePositionSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
});

const edgeBendOffsetSchema = z.object({
  dx: z.number().finite(),
  dy: z.number().finite(),
});

const docDraftSchema = z.object({
  sourceFile: z.string().min(1),
  baseHash: z.string().min(1),
  currentText: z.string(),
  changeKind: z.enum(['wording', 'semantic']),
});

export const studioStateDocSchema = z.object({
  version: z.literal(1),
  id: z.string().regex(STATE_ID_RE),
  title: z.string().min(1),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  revision: z.number().int().nonnegative().optional(),
  baseHashes: z.record(z.string(), z.string()).optional(),
  machines: z.record(z.string(), machineDraftSchema),
  docDrafts: z.record(z.string(), docDraftSchema).optional(),
  timelines: z.record(z.string(), timelineSchema),
  layouts: z.record(z.string(), z.record(z.string(), nodePositionSchema)),
  edgeBends: z.record(z.string(), z.record(z.string(), edgeBendOffsetSchema)).optional(),
  comments: z.array(commentSchema),
  revisions: z.array(revisionProposalSchema),
  syncOpen: z.record(z.string(), z.string().min(1)).optional(),
});

export function buildInitialTimeline(draft: MachineDraft, createdAt: string): MachineTimeline {
  const baseSnapshot = draft.baseline
    ? cloneMachineIR(draft.baseline)
    : draft.current
      ? cloneMachineIR(draft.current)
      : null;
  return {
    entries: [
      {
        seq: 0,
        id: 'BASE',
        label: draft.mode === 'create' ? 'initial create draft' : `${draft.sourceFile} baseline`,
        createdAt,
        isBase: true,
        mode: draft.mode,
        snapshot: baseSnapshot,
      },
    ],
    headIdx: 0,
  };
}

export interface CreateStudioStateDocInput {
  id: string;
  title: string;
  createdAt: string;
  drafts: readonly MachineDraft[];
}

export interface AllocatedReqId {
  /** Draft machine key before allocation (`draft:<capability>#<场景名>`). */
  machineKey: string;
  /** Newly allocated global `rN` id. */
  reqId: string;
}

/**
 * Rename freshly allocated drafts from `draft:<cap>#<场景名>` to `rN#<场景名>`
 * and carry the new identity through every keyed map (machines, timelines,
 * layouts, edge bends, sync sessions, comment anchors, revisions), every
 * `states[*].nestKey` link (including machines that keep their own key) and
 * every worldline `entry.snapshot` (`machineKey` / `reqId` / `nestKey`).
 * Pure — no I/O, no clock.
 */
export function applyAllocatedReqIds(
  doc: StudioStateDoc,
  allocations: readonly AllocatedReqId[],
): StudioStateDoc {
  const keyMap = new Map<string, string>();
  const reqIdByKey = new Map<string, string>();
  for (const allocation of allocations) {
    const draft = doc.machines[allocation.machineKey];
    const machine = draft?.current ?? draft?.baseline ?? null;
    if (machine === null) continue;
    const nextKey = makeMachineKey(machine.capability, allocation.reqId, machine.scenarioName);
    if (nextKey === allocation.machineKey) continue;
    keyMap.set(allocation.machineKey, nextKey);
    reqIdByKey.set(allocation.machineKey, allocation.reqId);
  }
  if (keyMap.size === 0) return doc;

  const renameKey = (key: string): string => keyMap.get(key) ?? key;
  const remapStates = (states: StudioStateNode[]): StudioStateNode[] =>
    states.map((state) => ({
      ...state,
      ...(state.nestKey !== undefined ? { nestKey: renameKey(state.nestKey) } : {}),
    }));
  const remapMachine = (
    machine: StudioMachineIR,
    reqId: string | undefined,
    nextKey: string,
  ): StudioMachineIR => ({
    ...machine,
    ...(reqId === undefined ? {} : { machineKey: nextKey, reqId }),
    states: remapStates(machine.states),
  });

  const machines: Record<string, MachineDraft> = {};
  for (const [key, draft] of Object.entries(doc.machines)) {
    const nextKey = renameKey(key);
    if (
      nextKey !== key &&
      (doc.machines[nextKey] !== undefined || machines[nextKey] !== undefined)
    ) {
      throw new Error(
        `applyAllocatedReqIds: renaming \`${key}\` to \`${nextKey}\` collides with an existing machine`,
      );
    }
    const reqId = reqIdByKey.get(key);
    machines[nextKey] = {
      ...draft,
      baseline: draft.baseline ? remapMachine(draft.baseline, reqId, nextKey) : null,
      current: draft.current ? remapMachine(draft.current, reqId, nextKey) : null,
    };
  }

  const timelines: Record<string, MachineTimeline> = {};
  for (const [key, timeline] of Object.entries(doc.timelines)) {
    timelines[renameKey(key)] = {
      ...timeline,
      entries: timeline.entries.map((entry) => {
        const snapshot = entry.snapshot;
        if (snapshot === null) return entry;
        const snapshotReqId = reqIdByKey.get(snapshot.machineKey);
        return {
          ...entry,
          snapshot: {
            ...snapshot,
            machineKey: renameKey(snapshot.machineKey),
            ...(snapshotReqId === undefined ? {} : { reqId: snapshotReqId }),
            states: remapStates(snapshot.states),
          },
        };
      }),
    };
  }
  const layouts: Record<string, Record<string, NodePosition>> = {};
  for (const [key, layout] of Object.entries(doc.layouts)) {
    layouts[renameKey(key)] = layout;
  }
  const edgeBends: Record<string, Record<string, EdgeBendOffset>> | undefined =
    doc.edgeBends === undefined
      ? undefined
      : Object.fromEntries(
          Object.entries(doc.edgeBends).map(([key, bends]) => [renameKey(key), bends]),
        );
  const syncOpen: Record<string, string> | undefined =
    doc.syncOpen === undefined
      ? undefined
      : Object.fromEntries(
          Object.entries(doc.syncOpen).map(([key, entryId]) => [renameKey(key), entryId]),
        );

  const comments = doc.comments.map((comment) => {
    const anchor = comment.anchor;
    if (!('machineKey' in anchor)) return comment;
    return { ...comment, anchor: { ...anchor, machineKey: renameKey(anchor.machineKey) } };
  });
  const revisions = doc.revisions.map((revision) => ({
    ...revision,
    machineKey: renameKey(revision.machineKey),
  }));

  return {
    ...doc,
    machines,
    timelines,
    layouts,
    ...(edgeBends !== undefined ? { edgeBends } : {}),
    ...(syncOpen !== undefined ? { syncOpen } : {}),
    comments,
    revisions,
  };
}

export interface StudioApplyPlan {
  /** Drafts that received a freshly allocated `rN` (draft key → id). */
  allocations: AllocatedReqId[];
  /** Final used id set: disk ids + same-batch explicit ids + allocated ids. */
  usedReqIds: string[];
  /** Original draft key → remapped machine key (identity when unchanged). */
  keyMap: Record<string, string>;
  /** Fully remapped state doc (keys, reqId, machineKey, nestKey, timelines). */
  doc: StudioStateDoc;
}

/**
 * Pre-plan one `studio apply`: collect disk ids and same-batch explicit ids,
 * allocate `r<max+1>` for every create draft that still lacks one, then remap
 * the whole doc so cross-draft `nestKey` links resolve before rendering.
 * Pure — no I/O, no clock.
 */
export function planStudioApply(
  doc: StudioStateDoc,
  diskReqIds: Iterable<string>,
): StudioApplyPlan {
  const used: string[] = [];
  const seen = new Set<string>();
  const push = (id: string): void => {
    const trimmed = id.trim();
    if (!REQ_ID_RE.test(trimmed) || seen.has(trimmed)) return;
    seen.add(trimmed);
    used.push(trimmed);
  };
  for (const id of diskReqIds) push(id);

  const drafts = Object.entries(doc.machines);
  // Pass 1: same-batch create drafts that already carry a valid explicit id.
  for (const [, draft] of drafts) {
    const machine = draft.current ?? draft.baseline;
    if (draft.mode !== 'create' || machine === null) continue;
    push(machine.reqId ?? '');
  }

  // Pass 2: allocate for the remaining create drafts.
  const allocations: AllocatedReqId[] = [];
  for (const [machineKey, draft] of drafts) {
    const machine = draft.current ?? draft.baseline;
    if (draft.mode !== 'create' || machine === null) continue;
    if (REQ_ID_RE.test(machine.reqId?.trim() ?? '')) continue;
    const reqId = allocateNextReqId(used);
    push(reqId);
    allocations.push({ machineKey, reqId });
  }

  const keyMap: Record<string, string> = {};
  for (const [key] of drafts) keyMap[key] = key;
  for (const allocation of allocations) {
    const draft = doc.machines[allocation.machineKey];
    const machine = draft?.current ?? draft?.baseline ?? null;
    if (machine === null) continue;
    keyMap[allocation.machineKey] = makeMachineKey(
      machine.capability,
      allocation.reqId,
      machine.scenarioName,
    );
  }

  return {
    allocations,
    usedReqIds: used,
    keyMap,
    doc: allocations.length === 0 ? doc : applyAllocatedReqIds(doc, allocations),
  };
}

export function createStudioStateDoc(input: CreateStudioStateDocInput): StudioStateDoc {
  const id = validateStateId(input.id);
  const machines: Record<string, MachineDraft> = {};
  const timelines: Record<string, MachineTimeline> = {};
  const layouts: Record<string, Record<string, { x: number; y: number }>> = {};

  for (const draft of input.drafts) {
    const key = draft.current?.machineKey ?? draft.baseline?.machineKey;
    if (!key) continue;
    machines[key] = cloneMachineDraft(draft);
    timelines[key] = buildInitialTimeline(draft, input.createdAt);
    layouts[key] = {};
  }

  return {
    version: 1,
    id,
    title: input.title.trim() || id,
    createdAt: input.createdAt,
    updatedAt: input.createdAt,
    machines,
    timelines,
    layouts,
    comments: [],
    revisions: [],
  };
}

/**
 * Commit a semantic machine edit onto the Git-like linear timeline.
 * Truncates any future redo entries beyond `headIdx` and advances `headIdx` to the new commit.
 */
export function recordTimelineCommit(
  doc: StudioStateDoc,
  machineKey: string,
  nextMachine: StudioMachineIR | null,
  input: { label: string; createdAt: string; mode?: MachineDraft['mode'] },
): StudioStateDoc {
  const existingDraft = doc.machines[machineKey];
  if (!existingDraft) {
    throw new StudioStateError(`machine not found in state doc: ${machineKey}`);
  }
  const nextMode = input.mode ?? existingDraft.mode;
  const nextDraft: MachineDraft = {
    ...cloneMachineDraft(existingDraft),
    mode: nextMode,
    current: nextMachine ? cloneMachineIR(nextMachine) : null,
  };

  const existingTl =
    doc.timelines[machineKey] ?? buildInitialTimeline(existingDraft, doc.createdAt);
  const entries = existingTl.entries.slice(0, existingTl.headIdx + 1);
  const seq = entries.length;
  entries.push({
    seq,
    id: `#${String(seq)}`,
    label: input.label.trim() || `edit #${String(seq)}`,
    createdAt: input.createdAt,
    isBase: false,
    mode: nextMode,
    snapshot: nextMachine ? cloneMachineIR(nextMachine) : null,
  });

  return {
    ...doc,
    updatedAt: input.createdAt,
    revision: (doc.revision ?? 0) + 1,
    machines: { ...doc.machines, [machineKey]: nextDraft },
    timelines: { ...doc.timelines, [machineKey]: { entries, headIdx: entries.length - 1 } },
  };
}

/**
 * Non-destructive multi-branch Worldline commit (studio-web r146).
 * Appends a new snapshot linked to `parentId` (defaulting to current head) without truncating
 * sibling human or agent branches.
 */
export function recordWorldlineCommit(
  doc: StudioStateDoc,
  machineKey: string,
  nextMachine: StudioMachineIR | null,
  input: {
    label: string;
    createdAt: string;
    actor?: 'human' | 'agent';
    parentId?: string | null;
    branchRef?: string;
    mode?: MachineDraft['mode'];
    annotation?: boolean;
  },
): StudioStateDoc {
  const existingDraft = doc.machines[machineKey];
  if (!existingDraft) {
    throw new StudioStateError(`machine not found in state doc: ${machineKey}`);
  }
  const nextMode = input.mode ?? existingDraft.mode;
  const nextDraft: MachineDraft = {
    ...cloneMachineDraft(existingDraft),
    mode: nextMode,
    current: nextMachine ? cloneMachineIR(nextMachine) : null,
  };
  const existingTl =
    doc.timelines[machineKey] ?? buildInitialTimeline(existingDraft, doc.createdAt);
  const currentHead = existingTl.entries[existingTl.headIdx];
  const parentId = input.parentId !== undefined ? input.parentId : (currentHead?.id ?? 'BASE');
  const seq = existingTl.entries.length;
  const entries = [
    ...existingTl.entries,
    {
      seq,
      id: `#${String(seq)}`,
      label: input.label.trim() || `branch #${String(seq)}`,
      createdAt: input.createdAt,
      isBase: false,
      mode: nextMode,
      snapshot: nextMachine ? cloneMachineIR(nextMachine) : null,
      parentId,
      actor: input.actor ?? 'human',
      ...(input.branchRef !== undefined ? { branchRef: input.branchRef } : {}),
      ...(input.annotation === true ? { annotation: true } : {}),
    },
  ];
  return {
    ...doc,
    updatedAt: input.createdAt,
    revision: (doc.revision ?? 0) + 1,
    machines: { ...doc.machines, [machineKey]: nextDraft },
    timelines: { ...doc.timelines, [machineKey]: { entries, headIdx: entries.length - 1 } },
  };
}

/** Non-destructively switch the active head pointer to any node in the Worldline tree. */
export function switchWorldlineHead(
  doc: StudioStateDoc,
  machineKey: string,
  targetIdx: number,
  updatedAt: string,
): StudioStateDoc {
  const draft = doc.machines[machineKey];
  const tl = doc.timelines[machineKey];
  if (!draft || !tl) throw new StudioStateError(`timeline not found for machine: ${machineKey}`);
  const target = tl.entries[targetIdx];
  if (!target) throw new StudioStateError(`timeline index out of range: ${String(targetIdx)}`);
  const nextDraft: MachineDraft = {
    ...cloneMachineDraft(draft),
    mode: target.mode,
    current: target.snapshot ? cloneMachineIR(target.snapshot) : null,
  };
  return {
    ...doc,
    updatedAt,
    revision: (doc.revision ?? 0) + 1,
    machines: { ...doc.machines, [machineKey]: nextDraft },
    timelines: { ...doc.timelines, [machineKey]: { ...tl, headIdx: targetIdx } },
  };
}

/** Non-destructive read-only snapshot preview at any timeline index. */
export function previewTimelineEntry(
  doc: StudioStateDoc,
  machineKey: string,
  index: number,
): MachineDraft {
  const draft = doc.machines[machineKey];
  const tl = doc.timelines[machineKey];
  if (!draft || !tl) throw new StudioStateError(`timeline not found for machine: ${machineKey}`);
  const entry = tl.entries[index];
  if (!entry) throw new StudioStateError(`timeline index out of range: ${String(index)}`);
  return {
    mode: entry.mode,
    baseline: draft.baseline ? cloneMachineIR(draft.baseline) : null,
    current: entry.snapshot ? cloneMachineIR(entry.snapshot) : null,
    sourceFile: draft.sourceFile,
  };
}

function stepTimeline(
  doc: StudioStateDoc,
  machineKey: string,
  delta: -1 | 1,
  updatedAt: string,
): StudioStateDoc {
  const draft = doc.machines[machineKey];
  const tl = doc.timelines[machineKey];
  if (!draft || !tl) throw new StudioStateError(`timeline not found for machine: ${machineKey}`);
  const nextIdx = tl.headIdx + delta;
  const target = tl.entries[nextIdx];
  if (!target) return doc;
  const nextDraft: MachineDraft = {
    ...cloneMachineDraft(draft),
    mode: target.mode,
    current: target.snapshot ? cloneMachineIR(target.snapshot) : null,
  };
  return {
    ...doc,
    updatedAt,
    machines: { ...doc.machines, [machineKey]: nextDraft },
    timelines: { ...doc.timelines, [machineKey]: { ...tl, headIdx: nextIdx } },
  };
}

export function undoTimeline(
  doc: StudioStateDoc,
  machineKey: string,
  updatedAt: string,
): StudioStateDoc {
  return stepTimeline(doc, machineKey, -1, updatedAt);
}

export function redoTimeline(
  doc: StudioStateDoc,
  machineKey: string,
  updatedAt: string,
): StudioStateDoc {
  return stepTimeline(doc, machineKey, 1, updatedAt);
}

/**
 * Roll back a machine draft to any historical checkpoint (or index 0 to restore BASE).
 * Rolling back to index 0 resets `headIdx = 0`; rolling back to a non-base checkpoint appends a rollback commit.
 */
export function rollbackTimeline(
  doc: StudioStateDoc,
  machineKey: string,
  targetIdx: number,
  rolledBackAt: string,
): StudioStateDoc {
  const draft = doc.machines[machineKey];
  const tl = doc.timelines[machineKey];
  if (!draft || !tl) throw new StudioStateError(`timeline not found for machine: ${machineKey}`);
  const target = tl.entries[targetIdx];
  if (!target) throw new StudioStateError(`timeline index out of range: ${String(targetIdx)}`);

  if (targetIdx === 0) {
    const baseDraft: MachineDraft = {
      ...cloneMachineDraft(draft),
      mode: target.mode,
      current: target.snapshot ? cloneMachineIR(target.snapshot) : null,
    };
    return {
      ...doc,
      updatedAt: rolledBackAt,
      machines: { ...doc.machines, [machineKey]: baseDraft },
      timelines: { ...doc.timelines, [machineKey]: { ...tl, headIdx: 0 } },
    };
  }

  return recordTimelineCommit(doc, machineKey, target.snapshot, {
    label: `rollback to ${target.id} (${target.label})`,
    createdAt: rolledBackAt,
    mode: target.mode,
  });
}

export function parseStudioStateDoc(rawJson: string): StudioStateDoc {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (error) {
    throw new StudioStateError(
      `invalid studio state JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const checked = studioStateDocSchema.safeParse(parsed);
  if (!checked.success) {
    const first = checked.error.issues[0];
    throw new StudioStateError(
      `invalid studio state schema at ${first?.path.join('.') || '<root>'}: ${first?.message ?? 'unknown error'}`,
    );
  }
  return checked.data as StudioStateDoc;
}

export function readStudioState(io: StudioStateIo, stateId: string): StudioStateDoc {
  const rel = studioStateRelPath(stateId);
  if (!io.exists(rel)) {
    throw new StudioStateError(`studio state not found: ${stateId}`);
  }
  return parseStudioStateDoc(io.readText(rel));
}

let writeSeq = 0;

/**
 * Atomically persist a StudioStateDoc via sibling `.tmp.<pid>.<seq>` + `rename`.
 * Lazily creates `.llman-sdd/studio/states/` only on write.
 */
export function writeStudioState(io: StudioStateIo, doc: StudioStateDoc): string {
  const checked = studioStateDocSchema.safeParse(doc);
  if (!checked.success) {
    const first = checked.error.issues[0];
    throw new StudioStateError(
      `refusing to write invalid studio state at ${first?.path.join('.') || '<root>'}: ${first?.message ?? 'unknown error'}`,
    );
  }
  const targetRel = studioStateRelPath(doc.id);
  io.mkdirp(STUDIO_STATES_REL);
  writeSeq += 1;
  const tmpRel = `${STUDIO_STATES_REL}/.${doc.id}.tmp.${String(io.currentPid())}.${String(writeSeq)}`;
  io.writeText(tmpRel, `${JSON.stringify(doc, null, 2)}\n`);
  io.rename(tmpRel, targetRel);
  return targetRel;
}

export interface StudioStateSummary {
  id: string;
  title: string;
  machineCount: number;
  updatedAt: string;
}

export function listStudioStates(io: StudioStateIo): StudioStateSummary[] {
  if (!io.exists(STUDIO_STATES_REL)) return [];
  const names = io.listDir(STUDIO_STATES_REL);
  const summaries: StudioStateSummary[] = [];
  for (const name of names.toSorted()) {
    if (!name.endsWith('.json') || name.startsWith('.')) continue;
    const id = name.slice(0, -'.json'.length);
    if (!STATE_ID_RE.test(id)) continue;
    const doc = readStudioState(io, id);
    summaries.push({
      id: doc.id,
      title: doc.title,
      machineCount: Object.keys(doc.machines).length,
      updatedAt: doc.updatedAt,
    });
  }
  return summaries;
}

export function deleteStudioState(io: StudioStateIo, stateId: string): boolean {
  const rel = studioStateRelPath(stateId);
  if (!io.exists(rel)) return false;
  io.remove(rel);
  return true;
}
