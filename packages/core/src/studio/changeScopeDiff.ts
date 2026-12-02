import type { CapabilityDoc, RuleIR } from '../spec/ir.ts';
/**
 * Pure-domain `.feature` fine-grained diff extractor for Studio change scope (studio-web r199).
 * Extracts touched `@req` IDs and graph anchors (`@state` / `@flow` / `@decision_table`)
 * with strictly zero I/O or wall-clock dependencies.
 */
import { parseCapability } from '../spec/parser.ts';
import type { SpecEntry } from '../validation/validate.ts';
import type { StudioChangeItemStatus } from './contracts.ts';
import { extractDecisionTables } from './decisionTree.ts';
import { extractStudioMachines } from './extract.ts';
import type { StudioMachineIR } from './model.ts';

export interface FeatureChangeDiffResult {
  touchedReqIds: string[];
  reqStatuses: Record<string, StudioChangeItemStatus>;
  touchedGraphIds: string[];
  graphStatuses: Record<string, StudioChangeItemStatus>;
  baseMachines: Record<string, StudioMachineIR>;
}

function serializeRule(rule: RuleIR): string {
  return JSON.stringify({
    reqId: rule.reqId,
    title: rule.title.trim(),
    description: rule.description.trim(),
    tags: [...rule.tags].sort(),
    scenarios: rule.scenarios.map((sc) => ({
      name: sc.name.trim(),
      tags: [...sc.tags].sort(),
      steps: sc.steps.map((s) => `${s.kind} ${s.text.trim()}`),
      examples: (sc.examples ?? []).map((ex) => ({
        headers: ex.headers.map((h) => h.trim()),
        rows: ex.rows.map((r) => r.map((c) => c.trim())),
      })),
    })),
  });
}

function parseDocSafe(raw: string | null): CapabilityDoc | null {
  if (!raw || raw.trim() === '') return null;
  try {
    return parseCapability(raw);
  } catch {
    return null;
  }
}

function extractGraphFingerprints(
  doc: CapabilityDoc | null,
  capId: string,
): { fingerprints: Map<string, string>; machines: Map<string, StudioMachineIR> } {
  const fingerprints = new Map<string, string>();
  const machines = new Map<string, StudioMachineIR>();
  if (!doc) return { fingerprints, machines };

  const entry: SpecEntry = {
    fileName: `${capId}.feature`,
    specId: capId,
    doc,
  };

  for (const extracted of extractStudioMachines([entry])) {
    const m = extracted.machine;
    machines.set(m.machineKey, m);
    fingerprints.set(
      m.machineKey,
      JSON.stringify({
        graphKind: m.graphKind ?? 'machine',
        reqId: m.reqId,
        ruleTitle: m.ruleTitle,
        scenarioName: m.scenarioName,
        states: m.states.map((s) => ({
          name: s.name,
          nodeKind: s.nodeKind ?? null,
          actor: s.actor ?? null,
          nestKey: s.nestKey ?? null,
          summary: s.summary ?? null,
        })),
        transitions: m.transitions.map((t) => ({
          from: m.states.find((s) => s.uid === t.fromUid)?.name ?? t.fromUid,
          to: m.states.find((s) => s.uid === t.toUid)?.name ?? t.toUid,
          event: t.event,
          condition: t.condition ?? null,
          action: t.action ?? null,
          actor: t.actor ?? null,
          edgeKind: t.edgeKind ?? null,
          verify: t.verify ?? null,
        })),
      }),
    );
  }

  for (const dt of extractDecisionTables(doc)) {
    fingerprints.set(
      `decision:${dt.id}`,
      JSON.stringify({
        reqId: dt.reqId,
        title: dt.title,
        headers: dt.headers,
        rows: dt.rows,
      }),
    );
  }

  return { fingerprints, machines };
}

/**
 * Pure domain diff between `baseRaw` (merge-base version or null when newly added)
 * and `currentRaw` (working-tree version or null when deleted).
 */
export function computeFeatureChangeDiff(
  baseRaw: string | null,
  currentRaw: string | null,
  capId = 'spec',
): FeatureChangeDiffResult {
  const baseDoc = parseDocSafe(baseRaw);
  const currentDoc = parseDocSafe(currentRaw);

  const effectiveCapId = currentDoc?.featureName?.trim() || baseDoc?.featureName?.trim() || capId;

  const baseRules = new Map<string, string>();
  for (const r of baseDoc?.rules ?? []) {
    if (r.reqId) baseRules.set(r.reqId, serializeRule(r));
  }

  const currentRules = new Map<string, string>();
  const currentRuleOrder: string[] = [];
  for (const r of currentDoc?.rules ?? []) {
    if (r.reqId) {
      currentRules.set(r.reqId, serializeRule(r));
      currentRuleOrder.push(r.reqId);
    }
  }

  const touchedReqIds: string[] = [];
  const reqStatuses: Record<string, StudioChangeItemStatus> = {};

  for (const reqId of currentRuleOrder) {
    const prev = baseRules.get(reqId);
    const next = currentRules.get(reqId)!;
    if (prev === undefined) {
      touchedReqIds.push(reqId);
      reqStatuses[reqId] = 'added';
    } else if (prev !== next) {
      touchedReqIds.push(reqId);
      reqStatuses[reqId] = 'modified';
    }
  }

  for (const [reqId] of baseRules) {
    if (!currentRules.has(reqId)) {
      touchedReqIds.push(reqId);
      reqStatuses[reqId] = 'deleted';
    }
  }

  const baseExtracted = extractGraphFingerprints(baseDoc, effectiveCapId);
  const currentExtracted = extractGraphFingerprints(currentDoc, effectiveCapId);
  const baseGraphs = baseExtracted.fingerprints;
  const currentGraphs = currentExtracted.fingerprints;

  const touchedGraphIds: string[] = [];
  const graphStatuses: Record<string, StudioChangeItemStatus> = {};
  const baseMachines: Record<string, StudioMachineIR> = {};

  for (const [graphId, fp] of currentGraphs) {
    const prev = baseGraphs.get(graphId);
    if (prev === undefined) {
      touchedGraphIds.push(graphId);
      graphStatuses[graphId] = 'added';
    } else if (prev !== fp) {
      touchedGraphIds.push(graphId);
      graphStatuses[graphId] = 'modified';
      const baseIr = baseExtracted.machines.get(graphId);
      if (baseIr) baseMachines[graphId] = baseIr;
    }
  }

  for (const [graphId] of baseGraphs) {
    if (!currentGraphs.has(graphId)) {
      touchedGraphIds.push(graphId);
      graphStatuses[graphId] = 'deleted';
    }
  }

  return {
    touchedReqIds,
    reqStatuses,
    touchedGraphIds,
    graphStatuses,
    baseMachines,
  };
}
