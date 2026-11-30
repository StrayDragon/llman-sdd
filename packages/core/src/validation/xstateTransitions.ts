/**
 * Transition-table validation (validation r104, r124–r127): whitelist tag discovery
 * (@flow / @state / @nodes / @decision_table), zh-Hans column families only,
 * Examples-driven graph gates. Pure — no I/O.
 */
import { createGraph, addNode, addEdge, genBFS, hasPath } from '@statelyai/graph';

import type { RuleIR, ScenarioIR } from '../spec/ir.ts';
import type { ValidationItem } from './validate.ts';

export interface TransitionEdge {
  from: string;
  event: string;
  to: string;
  condition?: string;
  action?: string;
  actor?: string;
  edgeKind?: string;
  meta?: string;
  verify?: string;
}

export const FLOW_TAG = 'flow';
export const STATE_TAG = 'state';
export const NODES_TAG = 'nodes';
export const DECISION_TABLE_TAG = 'decision_table';

export const DIALECT_TAGS = [FLOW_TAG, STATE_TAG, NODES_TAG, DECISION_TABLE_TAG] as const;
export type DialectTag = (typeof DIALECT_TAGS)[number];

const STATE_EDGE_REQUIRED = ['当前', '触发', '目标'] as const;
const FLOW_EDGE_REQUIRED = ['当前步骤', '分支', '下一步'] as const;
const EDGE_OPTIONAL = ['条件', '动作', '执行方', '边类型', '元信息'] as const;
const FLOW_EDGE_OPTIONAL = [...EDGE_OPTIONAL, '验证'] as const;

const NODES_REQUIRED = ['节点'] as const;
const NODES_OPTIONAL = ['类型', '引用', '执行方', '人类说明', '落地锚点', '完成标准'] as const;

const FORBIDDEN_HEADERS = new Set([
  'from',
  'event',
  'to',
  'guard',
  'current',
  'trigger',
  'target',
  '初始状态',
  '事件',
  '目标状态',
  '守卫',
  'state',
  'submachine',
  'gateway',
  '状态',
  '子机',
  '网关',
]);

export const START_PSEUDO = '[开始]';
const END_NAMED_RE = /^\[结束:([^[\]]+)\]$/u;
const ABORT_NAMED_RE = /^\[终止:([^[\]]+)\]$/u;

export interface EdgeColumnMap {
  from: string;
  event: string;
  to: string;
  condition?: string;
  action?: string;
  actor?: string;
  edgeKind?: string;
  meta?: string;
  verify?: string;
}

export interface NodesColumnMap {
  node: string;
  nodeKind?: string;
  nestKey?: string;
  actor?: string;
  summary?: string;
  bind?: string;
  done?: string;
}

function headerIndex(headers: string[], name: string): number {
  return headers.indexOf(name);
}

function pickOptional(headers: string[], names: readonly string[]): Partial<EdgeColumnMap> {
  const out: Partial<EdgeColumnMap> = {};
  for (const n of names) {
    if (headers.includes(n)) {
      if (n === '条件') out.condition = n;
      else if (n === '动作') out.action = n;
      else if (n === '执行方') out.actor = n;
      else if (n === '边类型') out.edgeKind = n;
      else if (n === '元信息') out.meta = n;
      else if (n === '验证') out.verify = n;
    }
  }
  return out;
}

export function resolveStateEdgeColumns(headers: string[]): EdgeColumnMap | null {
  for (const req of STATE_EDGE_REQUIRED) {
    if (!headers.includes(req)) return null;
  }
  return {
    from: '当前',
    event: '触发',
    to: '目标',
    ...pickOptional(headers, EDGE_OPTIONAL),
  };
}

export function resolveFlowEdgeColumns(headers: string[]): EdgeColumnMap | null {
  for (const req of FLOW_EDGE_REQUIRED) {
    if (!headers.includes(req)) return null;
  }
  return {
    from: '当前步骤',
    event: '分支',
    to: '下一步',
    ...pickOptional(headers, FLOW_EDGE_OPTIONAL),
  };
}

export function resolveNodesColumns(headers: string[]): NodesColumnMap | null {
  if (!headers.includes('节点')) return null;
  const map: NodesColumnMap = { node: '节点' };
  if (headers.includes('类型')) map.nodeKind = '类型';
  if (headers.includes('引用')) map.nestKey = '引用';
  if (headers.includes('执行方')) map.actor = '执行方';
  if (headers.includes('人类说明')) map.summary = '人类说明';
  if (headers.includes('落地锚点')) map.bind = '落地锚点';
  if (headers.includes('完成标准')) map.done = '完成标准';
  return map;
}

export function isNodesOutline(sc: ScenarioIR): boolean {
  return sc.tags.includes(NODES_TAG);
}

/** Whitelist dialect tags present on a scenario (excludes unknown legacy tags). */
export function dialectTagsOn(sc: ScenarioIR): DialectTag[] {
  return DIALECT_TAGS.filter((t) => sc.tags.includes(t));
}

export type GraphScope = DialectTag | 'skip' | 'conflict';

export function resolveGraphScope(sc: ScenarioIR): GraphScope {
  const hits = dialectTagsOn(sc);
  if (hits.length > 1) return 'conflict';
  if (hits.length === 1) return hits[0]!;
  return 'skip';
}

function expectedEdgeHeaders(isFlow: boolean): readonly string[] {
  return isFlow
    ? [...FLOW_EDGE_REQUIRED, ...FLOW_EDGE_OPTIONAL]
    : [...STATE_EDGE_REQUIRED, ...EDGE_OPTIONAL];
}

function collectUnsupportedEdgeHeaders(headers: string[], isFlow: boolean): string[] {
  const allowed = new Set<string>(expectedEdgeHeaders(isFlow));
  const bad: string[] = [];
  for (const h of headers) {
    if (FORBIDDEN_HEADERS.has(h) || !allowed.has(h)) bad.push(h);
  }
  return bad;
}

function collectUnsupportedNodesHeaders(headers: string[]): string[] {
  const allowed = new Set<string>([...NODES_REQUIRED, ...NODES_OPTIONAL]);
  const bad: string[] = [];
  for (const h of headers) {
    if (FORBIDDEN_HEADERS.has(h) || !allowed.has(h)) bad.push(h);
  }
  return bad;
}

function unsupportedHeadersMessage(scenarioName: string, bad: string[], expected: string): string {
  return `scenario \`${scenarioName}\` has unsupported column headers [${bad.join(', ')}] — expected zh-Hans columns: ${expected}; migrate from legacy from/event/to or 初始状态/事件/目标状态`;
}

export interface NestRef {
  reqId: string;
  scenarioName: string | null;
  raw: string;
}

/** Parse `@req:<id>` or `@req:<id>#<scenario>`. Invalid / empty → null. */
export function parseNestRef(cell: string): NestRef | null {
  const raw = cell.trim();
  if (raw === '') return null;
  const m = /^@req:([A-Za-z0-9_-]+)(?:#(.+))?$/u.exec(raw);
  if (!m?.[1]) return { reqId: '', scenarioName: null, raw };
  return { reqId: m[1], scenarioName: m[2]?.trim() ? m[2].trim() : null, raw };
}

/** Split a `验证` cell on whitespace into nest refs. Empty cell → []. Invalid token keeps reqId ''. */
export function parseVerifyPointers(cell: string): NestRef[] {
  const parts = cell
    .trim()
    .split(/\s+/u)
    .filter((p) => p !== '');
  const out: NestRef[] = [];
  for (const part of parts) {
    out.push(parseNestRef(part) ?? { reqId: '', scenarioName: null, raw: part });
  }
  return out;
}

export function isJudgmentKind(value: string): boolean {
  return value.trim() === '判断';
}

export function extractTransitions(sc: ScenarioIR): TransitionEdge[] {
  const transitions: TransitionEdge[] = [];
  const isFlow = sc.tags.includes(FLOW_TAG);
  for (const block of sc.examples ?? []) {
    const cols = isFlow
      ? resolveFlowEdgeColumns(block.headers)
      : resolveStateEdgeColumns(block.headers);
    if (!cols) continue;
    const fromIdx = headerIndex(block.headers, cols.from);
    const eventIdx = headerIndex(block.headers, cols.event);
    const toIdx = headerIndex(block.headers, cols.to);
    const condIdx = cols.condition === undefined ? -1 : headerIndex(block.headers, cols.condition);
    const actIdx = cols.action === undefined ? -1 : headerIndex(block.headers, cols.action);
    const actorIdx = cols.actor === undefined ? -1 : headerIndex(block.headers, cols.actor);
    const kindIdx = cols.edgeKind === undefined ? -1 : headerIndex(block.headers, cols.edgeKind);
    const metaIdx = cols.meta === undefined ? -1 : headerIndex(block.headers, cols.meta);
    const verifyIdx = cols.verify === undefined ? -1 : headerIndex(block.headers, cols.verify);
    for (const row of block.rows) {
      transitions.push({
        from: row[fromIdx] ?? '',
        event: row[eventIdx] ?? '',
        to: row[toIdx] ?? '',
        ...(condIdx === -1 ? {} : { condition: row[condIdx] ?? '' }),
        ...(actIdx === -1 ? {} : { action: row[actIdx] ?? '' }),
        ...(actorIdx === -1 ? {} : { actor: row[actorIdx] ?? '' }),
        ...(kindIdx === -1 ? {} : { edgeKind: row[kindIdx] ?? '' }),
        ...(metaIdx === -1 ? {} : { meta: row[metaIdx] ?? '' }),
        ...(verifyIdx === -1 ? {} : { verify: row[verifyIdx] ?? '' }),
      });
    }
  }
  return transitions;
}

export function namedExitsInGraph(transitions: readonly TransitionEdge[]): Set<string> {
  const names = new Set<string>();
  for (const t of transitions) {
    for (const cell of [t.from, t.to]) {
      const trimmed = cell.trim();
      const endM = END_NAMED_RE.exec(trimmed);
      const abortM = ABORT_NAMED_RE.exec(trimmed);
      if (endM?.[1]) names.add(endM[1].trim());
      if (abortM?.[1]) names.add(abortM[1].trim());
    }
  }
  return names;
}

function distinctNodes(transitions: readonly TransitionEdge[]): Set<string> {
  const nodes = new Set<string>();
  for (const t of transitions) {
    if (t.from.trim() !== '') nodes.add(t.from.trim());
    if (t.to.trim() !== '') nodes.add(t.to.trim());
  }
  return nodes;
}

function resolveInitialState(transitions: readonly TransitionEdge[]): string {
  const nodes = distinctNodes(transitions);
  if (nodes.has(START_PSEUDO)) return START_PSEUDO;
  return transitions[0]?.from.trim() ?? '';
}

function isTerminalNode(name: string, outDegree: number): boolean {
  const trimmed = name.trim();
  if (trimmed === '[结束]' || trimmed === '[终止]') return true;
  if (END_NAMED_RE.test(trimmed) || ABORT_NAMED_RE.test(trimmed)) return true;
  return outDegree === 0;
}

function anchor(cap: string, rule: RuleIR): string {
  return `${cap}/transitions/${rule.reqId || rule.title}`;
}

const DEFAULT_ROW_MARKERS = new Set(['*', '—', '-', '缺省']);

function isDefaultDecisionRow(row: readonly string[], condColCount: number): boolean {
  for (let i = 0; i < condColCount; i += 1) {
    const cell = (row[i] ?? '').trim();
    if (DEFAULT_ROW_MARKERS.has(cell)) return true;
  }
  return false;
}

/**
 * Single source of truth for `spec transitions` introspection (peripheral r105).
 */
export const TRANSITIONS_INTROSPECTION = {
  note: '本命令只打印图怎么校验，不导出边。validate 通过只说明表格结构合法，不说明代码按表执行。',
  columnFamilies: {
    state: {
      required: [...STATE_EDGE_REQUIRED],
      optional: [...EDGE_OPTIONAL],
    },
    flow: {
      required: [...FLOW_EDGE_REQUIRED],
      optional: [...FLOW_EDGE_OPTIONAL],
    },
    nodes: {
      required: [...NODES_REQUIRED],
      optional: [...NODES_OPTIONAL],
    },
  },
  discovery:
    'whitelist scenario tags only — @flow @state @nodes @decision_table; no header sniffing; untagged examples tables are never scoped in',
  tags: [
    {
      tag: '@state',
      semantics: 'state-machine edge table — E1–E4 on zh-Hans 当前/触发/目标 columns',
    },
    { tag: '@flow', semantics: 'flowchart edge table — E1–E3 plus F3/F4 warnings, skip E4' },
    {
      tag: '@nodes',
      semantics: 'node attribute table — N1–N6, A1 warning; never an edge or decision table',
    },
    { tag: '@decision_table', semantics: 'decision table — D1/D2 gates' },
  ],
  gates: [
    'E1 structure (non-empty Examples, zh-Hans columns, 0-step dialect outline, >=2 distinct nodes)',
    'E2 determinism (当前, 触发, 条件) unless @nodes marks 类型=并行',
    'E3 reachability at [开始] or first-row 当前',
    'E4 terminal/liveness (skipped for @flow)',
    'F3 (warning, @flow) nodeKind 判断 out-degree < 2',
    'F4 (warning, @flow) placeholder step names',
    'N1–N5 nested @req references via 引用 column',
    'N6 nested exit: parent edges must cover [结束:X]/[终止:Y] named in child',
    'D1/D2 decision table shape and consistency',
    'A1 (warning) leaf lacking 引用 with empty 人类说明 and 落地锚点',
  ],
} as const;

export function validateDecisionScenario(
  cap: string,
  rule: RuleIR,
  sc: ScenarioIR,
): ValidationItem[] {
  const items: ValidationItem[] = [];
  const id = anchor(cap, rule);
  const push = (message: string): void => {
    items.push({ level: 'ERROR', id, message });
  };

  if (sc.stepCount > 0) {
    push(`decision-table scenario \`${sc.name}\` dialect outline must not carry placeholder steps`);
    return items;
  }

  const block = sc.examples?.[0];
  if (!block || block.headers.length < 2 || block.rows.length < 2) {
    push(
      `decision-table scenario \`${sc.name}\` decision table requires at least 2 columns and 2 data rows`,
    );
    return items;
  }

  const outCol = block.headers.length - 1;
  const condColCount = outCol;
  const tupleToOutcome = new Map<string, string>();
  for (const row of block.rows) {
    if (isDefaultDecisionRow(row, condColCount)) continue;
    const tuple = row
      .slice(0, outCol)
      .map((c) => c.trim())
      .join('\0');
    const outcome = (row[outCol] ?? '').trim();
    const prev = tupleToOutcome.get(tuple);
    if (prev !== undefined && prev !== outcome) {
      push(
        `decision-table scenario \`${sc.name}\` decision table: conflicting outcomes for the same condition tuple`,
      );
      return items;
    }
    tupleToOutcome.set(tuple, outcome);
  }
  return items;
}

function parallelSourcesInRule(rule: RuleIR): Set<string> {
  const parallel = new Set<string>();
  for (const sc of rule.scenarios) {
    if (!sc.tags.includes(NODES_TAG)) continue;
    for (const block of sc.examples ?? []) {
      const cols = resolveNodesColumns(block.headers);
      if (!cols) continue;
      const nodeIdx = headerIndex(block.headers, cols.node);
      const kindIdx = cols.nodeKind === undefined ? -1 : headerIndex(block.headers, cols.nodeKind);
      if (kindIdx === -1) continue;
      for (const row of block.rows) {
        const kind = (row[kindIdx] ?? '').trim();
        if (kind === '并行') {
          const name = (row[nodeIdx] ?? '').trim();
          if (name !== '') parallel.add(name);
        }
      }
    }
  }
  return parallel;
}

/** E1–E4 for one edge outline; returns ERROR items only. */
export function validateTransitionScenario(
  cap: string,
  rule: RuleIR,
  sc: ScenarioIR,
  parallelSources?: Set<string>,
): ValidationItem[] {
  const items: ValidationItem[] = [];
  const id = anchor(cap, rule);
  const push = (message: string): void => {
    items.push({ level: 'ERROR', id, message });
  };

  const isFlow = sc.tags.includes(FLOW_TAG);

  if (sc.stepCount > 0) {
    push(`transition scenario \`${sc.name}\` dialect outline must not carry placeholder steps`);
    return items;
  }

  for (const block of sc.examples ?? []) {
    const bad = collectUnsupportedEdgeHeaders(block.headers, isFlow);
    if (bad.length > 0) {
      const expected = expectedEdgeHeaders(isFlow).join(', ');
      push(unsupportedHeadersMessage(sc.name, bad, expected));
      return items;
    }
  }

  const transitions = extractTransitions(sc);
  const nodes = distinctNodes(transitions);

  const cols =
    sc.examples
      ?.map((ex) =>
        isFlow ? resolveFlowEdgeColumns(ex.headers) : resolveStateEdgeColumns(ex.headers),
      )
      .find((c) => c !== null) ?? null;

  const e1Table =
    !sc.runnable ||
    !sc.examples ||
    sc.examples.length === 0 ||
    cols === null ||
    transitions.length < 1 ||
    transitions.some((t) => t.from.trim() === '' || t.event.trim() === '' || t.to.trim() === '') ||
    nodes.size < 2;

  if (e1Table) {
    push(
      `transition scenario \`${sc.name}\` requires a runnable non-empty Examples table with columns [from, event, to] and at least 2 distinct states`,
    );
    return items;
  }

  const parallel = parallelSources ?? parallelSourcesInRule(rule);

  const seen = new Map<string, string>();
  for (const t of transitions) {
    const src = t.from.trim();
    if (parallel.has(src)) continue;
    const key = `${src}\0${t.event.trim()}\0${t.condition?.trim() ?? ''}`;
    const prevTo = seen.get(key);
    if (prevTo !== undefined) {
      const condPart = t.condition?.trim() ? ` [${t.condition.trim()}]` : '';
      push(
        `non-deterministic or duplicate transition in \`${sc.name}\`: state \`${src}\` on event \`${t.event.trim()}\`${condPart} has conflicting targets`,
      );
      return items;
    }
    seen.set(key, t.to.trim());
  }

  const initial = resolveInitialState(transitions);

  const graph = createGraph();
  for (const s of nodes) addNode(graph, { id: s });
  let edgeSeq = 0;
  for (const t of transitions) {
    addEdge(graph, {
      id: `e${String(edgeSeq++)}`,
      sourceId: t.from.trim(),
      targetId: t.to.trim(),
    });
  }

  const reachable = new Set(
    [...genBFS(graph, initial)]
      .map((n) => (typeof n === 'object' && n !== null && 'id' in n ? String(n.id) : String(n)))
      .filter((nid) => nid !== ''),
  );
  const unreachable = [...nodes].filter((s) => !reachable.has(s));
  if (unreachable.length > 0) {
    push(
      `unreachable state(s) in transition table \`${sc.name}\` from initial state \`${initial}\`: ${unreachable.join(', ')}`,
    );
    return items;
  }

  const outTargets = new Map<string, Set<string>>();
  const outDegree = new Map<string, number>();
  for (const t of transitions) {
    const from = t.from.trim();
    const set = outTargets.get(from) ?? new Set<string>();
    set.add(t.to.trim());
    outTargets.set(from, set);
    outDegree.set(from, (outDegree.get(from) ?? 0) + 1);
  }

  if (isFlow) {
    return items;
  }

  const terminalStates = [...nodes].filter((s) => isTerminalNode(s, outDegree.get(s) ?? 0));

  if (terminalStates.length > 0) {
    const deadlocks = [...nodes].filter(
      (s) =>
        !isTerminalNode(s, outDegree.get(s) ?? 0) &&
        !terminalStates.some((term) => hasPath(graph, s, term)),
    );
    if (deadlocks.length > 0) {
      push(
        `deadlock state(s) in transition table \`${sc.name}\` (cannot reach any terminal state): ${deadlocks.join(', ')}`,
      );
      return items;
    }
  } else {
    const trapped = [...nodes].filter((s) => s !== initial && !hasPath(graph, s, initial));
    if (trapped.length > 0) {
      push(
        `trap state(s) in transition table \`${sc.name}\` (cannot return to the initial state \`${initial}\`): ${trapped.join(', ')}`,
      );
      return items;
    }
  }

  return items;
}

export function validateNodesScenario(cap: string, rule: RuleIR, sc: ScenarioIR): ValidationItem[] {
  const items: ValidationItem[] = [];
  const id = anchor(cap, rule);
  const push = (level: 'ERROR' | 'WARNING', message: string): void => {
    items.push({ level, id, message });
  };

  if (sc.stepCount > 0) {
    push('ERROR', `nodes scenario \`${sc.name}\` dialect outline must not carry placeholder steps`);
    return items;
  }

  for (const block of sc.examples ?? []) {
    const bad = collectUnsupportedNodesHeaders(block.headers);
    if (bad.length > 0) {
      const expected = [...NODES_REQUIRED, ...NODES_OPTIONAL].join(', ');
      push('ERROR', unsupportedHeadersMessage(sc.name, bad, expected));
      return items;
    }
  }

  const cols =
    sc.examples?.map((ex) => resolveNodesColumns(ex.headers)).find((c) => c !== null) ?? null;
  if (!sc.runnable || !sc.examples || sc.examples.length === 0 || cols === null) {
    push(
      'ERROR',
      `nodes scenario \`${sc.name}\` requires a runnable Examples table with a 节点 column`,
    );
    return items;
  }

  const nodeIdx = headerIndex(sc.examples[0]!.headers, cols.node);
  const nestIdx =
    cols.nestKey === undefined ? -1 : headerIndex(sc.examples[0]!.headers, cols.nestKey);
  const sumIdx =
    cols.summary === undefined ? -1 : headerIndex(sc.examples[0]!.headers, cols.summary);
  const bindIdx = cols.bind === undefined ? -1 : headerIndex(sc.examples[0]!.headers, cols.bind);

  for (const block of sc.examples) {
    for (const row of block.rows) {
      const nestCell = nestIdx === -1 ? '' : (row[nestIdx] ?? '');
      const ref = parseNestRef(nestCell);
      const hasNest = ref !== null && ref.reqId !== '';
      if (hasNest) continue;
      const summary = sumIdx === -1 ? '' : (row[sumIdx] ?? '').trim();
      const bind = bindIdx === -1 ? '' : (row[bindIdx] ?? '').trim();
      const nodeName = (row[nodeIdx] ?? '').trim();
      if (summary === '' && bind === '') {
        push(
          'WARNING',
          `A1: leaf node \`${nodeName}\` in \`${sc.name}\` lacks 人类说明 and 落地锚点`,
        );
      }
    }
  }
  return items;
}

export function validateTransitionsForRule(cap: string, rule: RuleIR): ValidationItem[] {
  const items: ValidationItem[] = [];
  const parallel = parallelSourcesInRule(rule);
  for (const sc of rule.scenarios) {
    const scope = resolveGraphScope(sc);
    if (scope === 'conflict') {
      items.push({
        level: 'ERROR',
        id: anchor(cap, rule),
        message: `scenario \`${sc.name}\` carries conflicting dialect tags — keep exactly one of @flow/@state/@nodes/@decision_table`,
      });
      continue;
    }
    if (scope === 'skip') continue;
    if (scope === DECISION_TABLE_TAG) {
      items.push(...validateDecisionScenario(cap, rule, sc));
      continue;
    }
    if (scope === NODES_TAG) {
      items.push(...validateNodesScenario(cap, rule, sc));
      continue;
    }
    if (scope === FLOW_TAG || scope === STATE_TAG) {
      items.push(...validateTransitionScenario(cap, rule, sc, parallel));
    }
  }
  return items;
}
