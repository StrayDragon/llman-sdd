/**
 * Spec-level @flow F3/F4 warnings and nested-machine gates N1–N6 (validation r169).
 * Pure — no I/O. Lives in validation so it does not import studio (r72).
 */
import type { RuleIR, ScenarioIR } from '../spec/ir.ts';
import { ruleHasRunnableScenario, specIdOf } from '../spec/ir.ts';
import { buildReqRegistry } from '../spec/reqRegistry.ts';
import type { SpecEntry, ValidationItem } from './validate.ts';
import {
  extractTransitions,
  FLOW_TAG,
  STATE_TAG,
  isJudgmentKind,
  namedExitsInGraph,
  NODES_TAG,
  parseNestRef,
  parseVerifyPointers,
  resolveGraphScope,
  resolveNodesColumns,
  type TransitionEdge,
} from './xstateTransitions.ts';

function nestAnchor(cap: string, reqId: string): string {
  return `${cap}/transitions/${reqId}`;
}

export function parseMachineKeyParts(
  machineKey: string,
): { capability: string; reqId: string; scenarioName: string } | null {
  const parts = machineKey.split('/');
  if (parts.length < 3) return null;
  const capability = parts[0] ?? '';
  const reqId = parts[1] ?? '';
  const scenarioName = parts.slice(2).join('/');
  if (capability === '' || reqId === '' || scenarioName === '') return null;
  return { capability, reqId, scenarioName };
}

interface CatalogMachine {
  machineKey: string;
  capability: string;
  reqId: string;
  scenarioName: string;
  ruleTitle: string;
  graphKind: 'machine' | 'flow';
  states: Set<string>;
  judgments: Set<string>;
  outs: Map<string, number>;
  outgoingLabels: Map<string, Set<string>>;
  namedExits: Set<string>;
  transitions: TransitionEdge[];
}

function isEdgeScenario(sc: ScenarioIR): boolean {
  const scope = resolveGraphScope(sc);
  return scope === FLOW_TAG || scope === STATE_TAG;
}

function catalogMachines(entries: readonly SpecEntry[]): CatalogMachine[] {
  const catalog: CatalogMachine[] = [];
  for (const entry of entries) {
    const cap = specIdOf(entry);
    for (const rule of entry.doc.rules) {
      for (const sc of rule.scenarios) {
        if (!isEdgeScenario(sc)) continue;
        const transitions = extractTransitions(sc);
        const states = new Set<string>();
        const outs = new Map<string, number>();
        const outgoingLabels = new Map<string, Set<string>>();
        for (const t of transitions) {
          const from = t.from.trim();
          const to = t.to.trim();
          if (from !== '') states.add(from);
          if (to !== '') states.add(to);
          outs.set(from, (outs.get(from) ?? 0) + 1);
          const labels = outgoingLabels.get(from) ?? new Set<string>();
          labels.add(t.event.trim());
          outgoingLabels.set(from, labels);
        }
        catalog.push({
          machineKey: machineKeyOf(cap, rule.reqId, sc.name),
          capability: cap,
          reqId: rule.reqId,
          scenarioName: sc.name,
          ruleTitle: rule.title,
          graphKind: sc.tags.includes(FLOW_TAG) ? 'flow' : 'machine',
          states,
          judgments: new Set(),
          outs,
          outgoingLabels,
          namedExits: namedExitsInGraph(transitions),
          transitions,
        });
      }
    }
  }
  return catalog;
}

function machineKeyOf(cap: string, reqId: string, scenarioName: string): string {
  return `${cap}/${reqId || 'new'}/${scenarioName}`;
}

function resolveTargetMachine(
  catalog: readonly CatalogMachine[],
  ref: { reqId: string; scenarioName: string | null },
): CatalogMachine[] {
  return catalog.filter((m) => {
    if (m.reqId !== ref.reqId) return false;
    if (ref.scenarioName === null) return true;
    return m.scenarioName === ref.scenarioName;
  });
}

function collectCyclePaths(edges: ReadonlyMap<string, string[]>): string[][] {
  const cycles: string[][] = [];
  const visited = new Set<string>();
  const stack: string[] = [];

  const dfs = (node: string): void => {
    if (visited.has(node)) return;
    stack.push(node);
    for (const next of edges.get(node) ?? []) {
      const idx = stack.indexOf(next);
      if (idx !== -1) {
        cycles.push([...stack.slice(idx), next]);
        continue;
      }
      if (!visited.has(next)) dfs(next);
    }
    stack.pop();
    visited.add(node);
  };

  for (const node of edges.keys()) dfs(node);
  return cycles;
}

const PLACEHOLDER_NAME_RE = /^(新状态|中间态|终态|新步骤|条件判断|state|step)\d+$/iu;

function applyNodeKindFlags(catalog: CatalogMachine[], entries: readonly SpecEntry[]): void {
  const hostsByRule = new Map<string, CatalogMachine[]>();
  for (const m of catalog) {
    const key = `${m.capability}\0${m.reqId}`;
    const list = hostsByRule.get(key) ?? [];
    list.push(m);
    hostsByRule.set(key, list);
  }
  for (const entry of entries) {
    const cap = specIdOf(entry);
    for (const rule of entry.doc.rules) {
      const hosts = hostsByRule.get(`${cap}\0${rule.reqId}`) ?? [];
      for (const sc of rule.scenarios) {
        if (!sc.tags.includes(NODES_TAG)) continue;
        for (const block of sc.examples ?? []) {
          const cols = resolveNodesColumns(block.headers);
          if (!cols || cols.nodeKind === undefined) continue;
          const nodeIdx = block.headers.indexOf(cols.node);
          const kindIdx = block.headers.indexOf(cols.nodeKind);
          for (const row of block.rows) {
            const stateName = (row[nodeIdx] ?? '').trim();
            if (stateName === '' || !isJudgmentKind(row[kindIdx] ?? '')) continue;
            const hit = hosts.filter((h) => h.states.has(stateName));
            if (hit.length === 1) hit[0]?.judgments.add(stateName);
          }
        }
      }
    }
  }
}

function emitFlowWarnings(catalog: readonly CatalogMachine[], items: ValidationItem[]): void {
  for (const m of catalog) {
    if (m.graphKind !== 'flow') continue;
    const id = nestAnchor(m.capability, m.reqId || m.ruleTitle);
    for (const name of m.judgments) {
      const outs = m.outs.get(name) ?? 0;
      if (outs < 2) {
        items.push({
          level: 'WARNING',
          id,
          message: `F3 judgment: step \`${name}\` has ${String(outs)} outgoing branch(es); expected >= 2`,
        });
      }
    }
    for (const name of m.states) {
      if (PLACEHOLDER_NAME_RE.test(name)) {
        items.push({
          level: 'WARNING',
          id,
          message: `F4 placeholder name: step \`${name}\` should be renamed to a concrete action`,
        });
      }
    }
  }
}

/**
 * N1–N6 plus @flow F3/F4 WARNINGs across a full spec set (global req registry).
 */
export function validateFlowAndNesting(entries: readonly SpecEntry[]): ValidationItem[] {
  const items: ValidationItem[] = [];
  const catalog = catalogMachines(entries);
  applyNodeKindFlags(catalog, entries);
  const registry = buildReqRegistry(entries);

  const byRuleHosts = new Map<string, CatalogMachine[]>();
  for (const machine of catalog) {
    const key = `${machine.capability}\0${machine.reqId}`;
    const list = byRuleHosts.get(key) ?? [];
    list.push(machine);
    byRuleHosts.set(key, list);
  }

  const nestEdges = new Map<string, string[]>();
  const addEdge = (from: string, to: string): void => {
    const list = nestEdges.get(from) ?? [];
    list.push(to);
    nestEdges.set(from, list);
  };

  for (const entry of entries) {
    const cap = specIdOf(entry);
    for (const rule of entry.doc.rules) {
      const hosts = byRuleHosts.get(`${cap}\0${rule.reqId}`) ?? [];
      const mapped = new Map<string, number>();

      for (const sc of rule.scenarios) {
        if (!sc.tags.includes(NODES_TAG)) continue;
        walkNodesRows(sc, rule, cap, hosts, catalog, registry, mapped, items, addEdge);
      }
    }
  }

  const seenCycle = new Set<string>();
  for (const cycle of collectCyclePaths(nestEdges)) {
    const path = cycle.join(' -> ');
    if (seenCycle.has(path)) continue;
    seenCycle.add(path);
    const start = parseMachineKeyParts(cycle[0] ?? '');
    const cap = start?.capability ?? cycle[0]?.split('/')[0] ?? 'unknown';
    const req = start?.reqId ?? 'unknown';
    items.push({
      level: 'ERROR',
      id: nestAnchor(cap, req),
      message: `nested machine cycle: ${path}`,
    });
  }

  emitN6ExitChecks(catalog, entries, items);
  emitFlowWarnings(catalog, items);
  emitVerifyPointerChecks(entries, items);
  return items;
}

function emitVerifyPointerChecks(entries: readonly SpecEntry[], items: ValidationItem[]): void {
  const rulesByReq = new Map<string, { cap: string; rule: RuleIR }>();
  for (const entry of entries) {
    const cap = specIdOf(entry);
    for (const rule of entry.doc.rules) {
      if (rule.reqId !== '') rulesByReq.set(rule.reqId, { cap, rule });
    }
  }

  for (const entry of entries) {
    const cap = specIdOf(entry);
    for (const rule of entry.doc.rules) {
      for (const sc of rule.scenarios) {
        if (!sc.tags.includes(FLOW_TAG)) continue;
        for (const t of extractTransitions(sc)) {
          const pointers = parseVerifyPointers(t.verify ?? '');
          for (const ptr of pointers) {
            const id = nestAnchor(cap, rule.reqId || 'unknown');
            if (ptr.reqId === '') {
              items.push({
                level: 'ERROR',
                id,
                message: `verify pointer syntax: \`${ptr.raw}\` is not @req:<id>`,
              });
              continue;
            }
            const hit = rulesByReq.get(ptr.reqId);
            if (hit === undefined) {
              items.push({
                level: 'ERROR',
                id: nestAnchor(cap, ptr.reqId),
                message: `dangling verify pointer: ${ptr.raw}`,
              });
              continue;
            }
            if (ptr.scenarioName !== null) {
              const named = hit.rule.scenarios.find((s) => s.name === ptr.scenarioName);
              if (named === undefined) {
                items.push({
                  level: 'ERROR',
                  id: nestAnchor(cap, ptr.reqId),
                  message: `dangling verify pointer: ${ptr.raw}`,
                });
                continue;
              }
            }
            if (!ruleHasRunnableScenario(hit.rule)) {
              items.push({
                level: 'WARNING',
                id: nestAnchor(cap, ptr.reqId),
                message: `verify pointer unbound: ${ptr.raw}`,
              });
            }
          }
        }
      }
    }
  }
}

function emitN6ExitChecks(
  catalog: readonly CatalogMachine[],
  entries: readonly SpecEntry[],
  items: ValidationItem[],
): void {
  for (const entry of entries) {
    const cap = specIdOf(entry);
    for (const rule of entry.doc.rules) {
      const hosts = catalog.filter((m) => m.capability === cap && m.reqId === rule.reqId);
      for (const sc of rule.scenarios) {
        if (!sc.tags.includes(NODES_TAG)) continue;
        for (const block of sc.examples ?? []) {
          const cols = resolveNodesColumns(block.headers);
          if (!cols) continue;
          const nodeIdx = block.headers.indexOf(cols.node);
          const nestIdx = cols.nestKey === undefined ? -1 : block.headers.indexOf(cols.nestKey);
          if (nestIdx === -1) continue;
          for (const row of block.rows) {
            const stateName = (row[nodeIdx] ?? '').trim();
            const ref = parseNestRef(row[nestIdx] ?? '');
            if (ref === null || ref.reqId === '') continue;
            const targets = resolveTargetMachine(catalog, ref);
            if (targets.length !== 1) continue;
            const child = targets[0]!;
            if (child.namedExits.size === 0) continue;
            const hostHits = hosts.filter((h) => h.states.has(stateName));
            if (hostHits.length !== 1) continue;
            const host = hostHits[0]!;
            const labels = host.outgoingLabels.get(stateName) ?? new Set<string>();
            for (const exitName of child.namedExits) {
              if (!labels.has(exitName)) {
                items.push({
                  level: 'ERROR',
                  id: nestAnchor(cap, rule.reqId || rule.title),
                  message: `nested exit \`${exitName}\` from child \`${child.scenarioName}\` is not covered by outgoing triggers/branches on host node \`${stateName}\``,
                });
              }
            }
          }
        }
      }
    }
  }
}

function walkNodesRows(
  sc: ScenarioIR,
  rule: RuleIR,
  cap: string,
  hosts: readonly CatalogMachine[],
  catalog: readonly CatalogMachine[],
  registry: ReturnType<typeof buildReqRegistry>,
  mapped: Map<string, number>,
  items: ValidationItem[],
  addEdge: (from: string, to: string) => void,
): void {
  for (const block of sc.examples ?? []) {
    const cols = resolveNodesColumns(block.headers);
    if (!cols) continue;
    const nodeIdx = block.headers.indexOf(cols.node);
    const nestIdx = cols.nestKey === undefined ? -1 : block.headers.indexOf(cols.nestKey);

    for (const row of block.rows) {
      const stateName = (row[nodeIdx] ?? '').trim();
      if (stateName === '') continue;
      const hostsWithState = hosts.filter((m) => m.states.has(stateName));
      const prev = mapped.get(stateName) ?? 0;
      mapped.set(stateName, prev + 1);

      if (hostsWithState.length === 0) {
        items.push({
          level: 'ERROR',
          id: nestAnchor(cap, rule.reqId || rule.title),
          message: `host state \`${stateName}\` in \`${sc.name}\` does not exist in the host machine`,
        });
      } else if (hostsWithState.length > 1) {
        items.push({
          level: 'ERROR',
          id: nestAnchor(cap, rule.reqId || rule.title),
          message: `host state \`${stateName}\` is ambiguous across multiple machines in the same rule`,
        });
      }
      if (prev >= 1) {
        items.push({
          level: 'ERROR',
          id: nestAnchor(cap, rule.reqId || rule.title),
          message: `host state \`${stateName}\` is mapped more than once in the same rule`,
        });
      }
      if (hostsWithState.length !== 1 || prev >= 1) continue;

      const nestCell = nestIdx === -1 ? '' : (row[nestIdx] ?? '');
      const ref = parseNestRef(nestCell);
      if (ref === null) continue;
      if (ref.reqId === '') {
        items.push({
          level: 'ERROR',
          id: nestAnchor(cap, rule.reqId || rule.title),
          message: `dangling nested machine reference in \`${sc.name}\`: \`${ref.raw}\` is not a valid @req handle`,
        });
        continue;
      }
      if (!registry.byId.has(ref.reqId)) {
        items.push({
          level: 'ERROR',
          id: nestAnchor(cap, rule.reqId || rule.title),
          message: `dangling nested machine reference in \`${sc.name}\`: \`@req:${ref.reqId}\` does not exist`,
        });
        continue;
      }
      const targets = resolveTargetMachine(catalog, ref);
      if (targets.length === 0) {
        items.push({
          level: 'ERROR',
          id: nestAnchor(cap, rule.reqId || rule.title),
          message: `dangling nested machine reference in \`${sc.name}\`: rule \`${ref.reqId}\` has no state machine`,
        });
        continue;
      }
      if (targets.length > 1) {
        items.push({
          level: 'ERROR',
          id: nestAnchor(cap, rule.reqId || rule.title),
          message: `dangling nested machine reference in \`${sc.name}\`: rule \`${ref.reqId}\` has no unique state machine`,
        });
        continue;
      }
      const host = hostsWithState[0];
      const target = targets[0];
      if (host && target) addEdge(host.machineKey, target.machineKey);
    }
  }
}
